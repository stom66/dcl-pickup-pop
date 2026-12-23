import { engine, Entity, InputModifier, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ProgressionSettings as PS } from 'src/shared/progression'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import type { ShopStation } from 'src/shared/shop'
import { timers, TimerId } from 'src/shared/utils/timers'

import { Clouds } from 'src/client/bubbles/clouds'
import { Reindeer } from 'src/client/bubbles/reindeer'


type PreviewTarget = ShopStation | 'ascension' | 'pipe' | number

type CameraShot = {
	from    : Vector3
	lookAt  : Vector3
	holdMs  : number
	onStart?: () => void
}

type QueuedShot = CameraShot & { onEnd?: () => void, skipHoldS?: number }


// MARK: Vars
// The shot stands on the south side of the hall, below and in front of the vent
const CAMERA_POSITION = Vector3.create(PS.VENT_X, BS.FLOOR_Y + 5, PS.VENT_Z - 20)
const CAMERA_FOV      = 60
const BLEND_IN_S      = 1.2
// Holds a moment after the cloud reaches its path
const LINGER_MS       = 2000


/**
 * The celebration shot when the local player unlocks a colour: the view
 * cuts to a camera below the ceiling vent that follows the new cloud as it
 * drops out and drifts to its path, and the avatar stands still meanwhile.
 * The view returns by itself after `CLOUD_EMERGE_MS` plus a short hold.
 * A shot waits while the shop-opening cinematic has the camera.
 */
export namespace UnlockCamera {

	let camera        : Entity | null = null
	let endTimer      : TimerId | null = null
	let deferredColor : { color: number, onStart: (cinematic: boolean) => void } | null = null
	let deferTimer    : TimerId | null = null
	/** True while `playShot` is waiting for the camera to be free. */
	let shotTarget    : Entity | null = null
	let shotOrigin    : Vector3 | null = null
	let shotWaiting   = false
	let inSequence    = false
	/** What the shot on camera, or its whole sequence, runs when it ends. */
	let shotEnd       : (() => void) | null = null
	let sequenceEnd   : (() => void) | null = null
	/** Seconds the skip button is held for the shot on camera, or null for the usual time. */
	let shotSkipHoldS : number | null = null
	const shotQueue   : QueuedShot[] = []
	let otherCinematic: () => boolean = () => false
	let previewTarget : PreviewTarget | null = null


	// MARK: preview
	/** Reveal just the subject of a debug replay until the camera releases it. */
	export function preview(
		target: PreviewTarget,
		play  : () => void,
	): void {
		if (isPlaying() || otherCinematic()) return
		previewTarget = target
		try {
			play()
		} finally {
			if (camera === null) previewTarget = null
		}
	}


	// MARK: isPreviewing
	/** A visual override only. The player's unlocks stay unchanged. */
	export function isPreviewing(target: PreviewTarget): boolean {
		return previewTarget === target
	}


	// MARK: setOtherCinematic
	/**
	 * Registers another shot that holds the camera, so `play` and `playShot`
	 * wait for it. The shop opening reports itself here.
	 */
	export function setOtherCinematic(isPlaying: () => boolean): void {
		otherCinematic = isPlaying
	}


	// MARK: play
	/**
	 * Starts the shot on a colour's base cloud. A second call during a shot
	 * switches to the newer cloud and restarts the timer. Waits when another
	 * cinematic has the camera, and keeps the queued colour so a newer call
	 * replaces it. If there is no sky target, announce the unlock without a shot.
	 */
	export function play(
		color  : number,
		onStart: (cinematic: boolean) => void,
	): void {
		if (inSequence || (camera === null && otherCinematic())) {
			const first   = deferredColor === null
			deferredColor = { color, onStart }
			scheduleDeferred()
			if (first) console.log('UnlockCamera: play: waiting for the current shot, colour', color)
			return
		}
		deferredColor = null

		const cloud = CHRISTMAS_REINDEER ? Reindeer.getBaseReindeer(color) : Clouds.getBaseCloud(color)
		if (cloud === null) {
			onStart(false)
			console.log('UnlockCamera: play: no sky source for colour', color)
			return
		}

		// A fresh entity per shot: the camera reads its look-at target and lens only when it becomes active
		if (camera !== null) release()
		shotEnd = null
		camera  = engine.addEntity()
		Transform.create(camera, { position: CAMERA_POSITION })
		VirtualCamera.create(camera, {
			lookAtEntity     : cloud,
			fov              : CAMERA_FOV,
			defaultTransition: { transitionMode: VirtualCamera.Transition.Time(BLEND_IN_S) },
		})
		MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
		InputModifier.createOrReplace(engine.PlayerEntity, {
			mode: InputModifier.Mode.Standard({ disableAll: true }),
		})

		onStart(true)
		if (endTimer !== null) timers.clearTimeout(endTimer)
		endTimer = timers.setTimeout(() => {
			endTimer = null
			release()
			flushShotQueue()
		}, PS.CLOUD_EMERGE_MS + LINGER_MS)
		console.log('UnlockCamera: play: following the cloud for colour', color)
	}


	// MARK: playSequence
	/** Queue a continuous series of shots. Hold unlocks until the last shot ends. */
	export function playSequence(
		shots: CameraShot[],
		onEnd: () => void
	): void {
		const [first, ...remaining] = shots
		if (!first) return


		// MARK: advance
		function advance(): void {
			const next = remaining.shift()
			if (next) {
				startShot(next.from, next.lookAt, next.holdMs, next.onStart, advance)
				return
			}
			inSequence  = false
			sequenceEnd = null
			release()
			onEnd()
		}

		playShot(first.from, first.lookAt, first.holdMs, () => {
			inSequence  = true
			sequenceEnd = onEnd
			first.onStart?.()
		}, advance)
	}


	// MARK: playShot
	/**
	 * A still shot from `from` looking at `lookAt` (both world positions),
	 * holding the view and freezing the avatar for `holdMs`. Waits for a
	 * shot already playing to end first, including the shop opening and a
	 * colour unlock that is itself waiting, so one shot plays at a time.
	 * `onStart` runs as the shot begins. `skipHoldS` shortens the hold on
	 * the skip button, for a shot too brief for the usual one.
	 */
	export function playShot(
		from      : Vector3,
		lookAt    : Vector3,
		holdMs    : number,
		onStart?  : () => void,
		onEnd?    : () => void,
		skipHoldS?: number
	): void {
		if (camera !== null || otherCinematic() || deferredColor !== null || shotWaiting) {
			shotQueue.push({ from, lookAt, holdMs, onStart, onEnd, skipHoldS })
			shotWaiting = true
			scheduleShotQueue()
			return
		}
		startShot(from, lookAt, holdMs, onStart, onEnd, skipHoldS)
	}


	// MARK: startShot
	/** Plays one still shot now. A sequence may replace the camera already in use. */
	function startShot(
		from      : Vector3,
		lookAt    : Vector3,
		holdMs    : number,
		onStart?  : () => void,
		onEnd?    : () => void,
		skipHoldS?: number
	): void {
		shotWaiting   = false
		shotEnd       = onEnd ?? null
		shotSkipHoldS = skipHoldS ?? null

		const previousCam    = camera
		const previousTarget = shotTarget
		const target         = engine.addEntity()
		shotOrigin = from
		shotTarget = target
		Transform.create(target, { position: lookAt })
		camera = engine.addEntity()
		Transform.create(camera, { position: from })
		VirtualCamera.create(camera, {
			lookAtEntity     : target,
			fov              : CAMERA_FOV,
			defaultTransition: { transitionMode: VirtualCamera.Transition.Time(BLEND_IN_S) },
		})
		MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
		InputModifier.createOrReplace(engine.PlayerEntity, {
			mode: InputModifier.Mode.Standard({ disableAll: true }),
		})
		if (previousTarget !== null) timers.setTimeout(() => engine.removeEntity(previousTarget), 1000)
		if (previousCam !== null) timers.setTimeout(() => engine.removeEntity(previousCam), 1000)
		onStart?.()

		if (endTimer !== null) timers.clearTimeout(endTimer)
		endTimer = timers.setTimeout(() => {
			endTimer = null
			if (inSequence) {
				onEnd?.()
				return
			}
			release()
			onEnd?.()
			flushShotQueue()
		}, holdMs)
		console.log('UnlockCamera: playShot: holding for', holdMs, 'ms')
	}


	// MARK: skip
	/**
	 * Ends what is on camera now: one shot, or a whole sequence with its
	 * cleanup. Shots still queued behind it play as usual.
	 */
	export function skip(): void {
		if (camera === null) return
		const onEnd = inSequence ? sequenceEnd : shotEnd
		if (endTimer !== null) timers.clearTimeout(endTimer)
		endTimer    = null
		inSequence  = false
		sequenceEnd = null
		shotEnd     = null
		release()
		onEnd?.()
		flushShotQueue()
		console.log('UnlockCamera: skip: ended early')
	}


	// MARK: getSkipHoldS
	/** Seconds to hold the skip button for the shot on camera, or null for the usual time. */
	export function getSkipHoldS(): number | null {
		return shotSkipHoldS
	}


	// MARK: cancelShot
	/** Withdraws a still shot by its original camera position object. */
	export function cancelShot(from: Vector3): void {
		const index = shotQueue.findIndex(shot => shot.from === from)
		if (index >= 0) shotQueue.splice(index, 1)
		shotWaiting = shotQueue.length > 0
		if (shotOrigin !== from) return
		if (endTimer !== null) timers.clearTimeout(endTimer)
		endTimer = null
		release()
	}


	// MARK: scheduleShotQueue
	/** Tries the queued still shots again shortly. */
	function scheduleShotQueue(): void {
		timers.setTimeout(flushShotQueue, 500)
	}


	// MARK: flushShotQueue
	/** Starts the next queued still shot when the camera is free. */
	function flushShotQueue(): void {
		if (shotQueue.length === 0) {
			shotWaiting = false
			return
		}
		if (camera !== null || otherCinematic() || deferredColor !== null) {
			shotWaiting = true
			scheduleShotQueue()
			return
		}
		const next = shotQueue.shift()
		if (next === undefined) {
			shotWaiting = false
			return
		}
		startShot(next.from, next.lookAt, next.holdMs, next.onStart, next.onEnd, next.skipHoldS)
	}


	// MARK: isPlaying
	/** True while a shot holds the view, or is waiting for its turn. */
	export function isPlaying(): boolean {
		return camera !== null || deferredColor !== null || shotWaiting
	}


	// MARK: scheduleDeferred
	/** Queues another try of a colour unlock that is waiting for the camera. */
	function scheduleDeferred(): void {
		if (deferTimer !== null) return
		deferTimer = timers.setTimeout(flushDeferred, 500)
	}


	// MARK: flushDeferred
	function flushDeferred(): void {
		deferTimer = null
		if (deferredColor === null) return
		if (camera !== null || otherCinematic()) {
			scheduleDeferred()
			return
		}
		play(deferredColor.color, deferredColor.onStart)
	}


	// MARK: release
	/**
	 * Hands the view and the controls back. The camera entity is removed a
	 * second later so the view can blend back first.
	 */
	function release(): void {
		previewTarget = null
		shotSkipHoldS = null
		const main = MainCamera.getMutableOrNull(engine.CameraEntity)
		if (main) main.virtualCameraEntity = undefined
		InputModifier.deleteFrom(engine.PlayerEntity)

		const target = shotTarget
		const old    = camera
		shotOrigin = null
		shotTarget = null
		if (target !== null) timers.setTimeout(() => engine.removeEntity(target), 1000)
		camera    = null
		if (old !== null) timers.setTimeout(() => engine.removeEntity(old), 1000)
	}
}
