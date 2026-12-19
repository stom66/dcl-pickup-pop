import { engine, Entity, InputModifier, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ProgressionSettings as PS } from 'src/shared/progression'
import { timers, TimerId } from 'src/shared/utils/timers'

import { Clouds } from 'src/client/bubbles/clouds'
import { Reindeer } from 'src/client/bubbles/reindeer'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'


type QueuedShot = {
	from   : Vector3
	lookAt : Vector3
	holdMs : number
	onStart?: () => void
}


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
	let deferredColor : number | null = null
	let deferTimer    : TimerId | null = null
	/** True while `playShot` is waiting for the camera to be free. */
	let shotTarget    : Entity | null = null
	let shotOrigin    : Vector3 | null = null
	let shotWaiting   = false
	const shotQueue   : QueuedShot[] = []
	let otherCinematic: () => boolean = () => false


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
	 * replaces it.
	 */
	export function play(color: number): void {
		if (camera === null && otherCinematic()) {
			const first   = deferredColor === null
			deferredColor = color
			scheduleDeferred()
			if (first) console.log('UnlockCamera: play: waiting for the current shot, colour', color)
			return
		}
		deferredColor = null

		const cloud = CHRISTMAS_REINDEER ? Reindeer.getBaseReindeer(color) : Clouds.getBaseCloud(color)
		if (cloud === null) {
			console.log('UnlockCamera: play: no sky source for colour', color)
			return
		}

		// A fresh entity per shot: the camera reads its look-at target and lens only when it becomes active
		if (camera !== null) release()
		camera = engine.addEntity()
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

		if (endTimer !== null) timers.clearTimeout(endTimer)
		endTimer = timers.setTimeout(() => {
			endTimer = null
			release()
			flushShotQueue()
		}, PS.CLOUD_EMERGE_MS + LINGER_MS)
		console.log('UnlockCamera: play: following the cloud for colour', color)
	}


	// MARK: playShot
	/**
	 * A still shot from `from` looking at `lookAt` (both world positions),
	 * holding the view and freezing the avatar for `holdMs`. Waits for a
	 * shot already playing to end first, including the shop opening and a
	 * colour unlock that is itself waiting, so one shot plays at a time.
	 * `onStart` runs as the shot begins.
	 */
	export function playShot(
		from    : Vector3,
		lookAt  : Vector3,
		holdMs  : number,
		onStart?: () => void
	): void {
		if (camera !== null || otherCinematic() || deferredColor !== null || shotWaiting) {
			shotQueue.push({ from, lookAt, holdMs, onStart })
			shotWaiting = true
			scheduleShotQueue()
			return
		}
		startShot(from, lookAt, holdMs, onStart)
	}


	// MARK: startShot
	/** Plays one still shot now. The camera is free. */
	function startShot(
		from    : Vector3,
		lookAt  : Vector3,
		holdMs  : number,
		onStart?: () => void
	): void {
		shotWaiting = false

		const target = engine.addEntity()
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
		onStart?.()

		if (endTimer !== null) timers.clearTimeout(endTimer)
		endTimer = timers.setTimeout(() => {
			endTimer = null
			release()
			flushShotQueue()
		}, holdMs)
		console.log('UnlockCamera: playShot: holding for', holdMs, 'ms')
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
		startShot(next.from, next.lookAt, next.holdMs, next.onStart)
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
		play(deferredColor)
	}


	// MARK: release
	/**
	 * Hands the view and the controls back. The camera entity is removed a
	 * second later so the view can blend back first.
	 */
	function release(): void {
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
