import { engine, Entity, InputModifier, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ProgressionSettings as PS } from 'src/shared/progression'
import { timers, TimerId } from 'src/shared/utils/timers'

import { Clouds } from 'src/client/bubbles/clouds'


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
 */
export namespace UnlockCamera {

	let camera  : Entity | null = null
	let endTimer: TimerId | null = null


	// MARK: play
	/**
	 * Starts the shot on a colour's base cloud. A second call during a shot
	 * switches to the newer cloud and restarts the timer.
	 */
	export function play(color: number): void {
		const cloud = Clouds.getBaseCloud(color)
		if (cloud === null) {
			console.log('UnlockCamera: play: no cloud for colour', color)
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
		}, PS.CLOUD_EMERGE_MS + LINGER_MS)
		console.log('UnlockCamera: play: following the cloud for colour', color)
	}


	// MARK: playShot
	/**
	 * A still shot from `from` looking at `lookAt` (both world positions),
	 * holding the view and freezing the avatar for `holdMs`. Waits for a
	 * shot already playing to end first, so a colour unlock's cloud shot
	 * plays out before this one. `onStart` runs as the shot begins.
	 */
	export function playShot(
		from    : Vector3,
		lookAt  : Vector3,
		holdMs  : number,
		onStart?: () => void
	): void {
		if (camera !== null) {
			timers.setTimeout(() => playShot(from, lookAt, holdMs, onStart), 500)
			return
		}

		const target = engine.addEntity()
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
			timers.setTimeout(() => engine.removeEntity(target), 1000)
		}, holdMs)
		console.log('UnlockCamera: playShot: holding for', holdMs, 'ms')
	}


	// MARK: isPlaying
	/** True while the shot holds the view. */
	export function isPlaying(): boolean {
		return camera !== null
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

		const old = camera
		camera    = null
		if (old !== null) timers.setTimeout(() => engine.removeEntity(old), 1000)
	}
}
