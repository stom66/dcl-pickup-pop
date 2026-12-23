import { ColliderLayer, EasingFunction, engine, Entity, GltfContainer, InputModifier, MainCamera, Transform, Tween, VirtualCamera } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { getRoombaSpot, isShopOpen, LeaderboardWallSettings as LW, MilestoneWallSettings as MW, RoombaCounterSettings as RC, SHOP_DOOR, ShopDoorSettings as DS } from 'src/shared/shop'
import { TimerId, timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { getLocalUserId } from 'src/client/localPlayer'


type DoorState = 'unknown' | 'closed' | 'waiting' | 'opening' | 'open'


// MARK: Vars
const LEAF_SRC        = ['assets/gltf/factory/door-double-l.gltf', 'assets/gltf/factory/door-double-r.gltf']
// Each leaf slides away from the middle. The engine mirrors glTF x, so the left leaf (model -x) sits on +x
const LEAF_SIDE       = [1, -1]
// Saved progress lands shortly after the stats appear; wait for it, as the tanks do
const SETTLE_MS       = 4000
// Gives another cinematic a moment to start before the door shot
const WAIT_MS         = 600
// The shot stands in the hall, west of the door and a little south, looking at it
const CAMERA_POSITION = Vector3.create(SHOP_DOOR.x - 15, BS.FLOOR_Y + 3.5, SHOP_DOOR.z - 5)
const CAMERA_TARGET   = Vector3.create(SHOP_DOOR.x, BS.FLOOR_Y + 3, SHOP_DOOR.z)
const CAMERA_FOV      = 60
const BLEND_IN_S      = 1.2
const OPEN_DELAY_MS   = 1600
const OPEN_MS         = 1600
const FLY_START_MS    = OPEN_DELAY_MS + OPEN_MS + 1000
const BANNER_COLOR    = Color4.fromHexString('#3dff6eff')
const RED             = getRoombaSpot(0)
const RED_TARGET      = Vector3.create(RED.x, BS.FLOOR_Y + RC.PODIUM_HEIGHT + RC.HOVER, RED.z)
const LEADERBOARD_Z   = (LW.CENTER_Z[0] + LW.CENTER_Z[1]) / 2


/** The first shop unlock reveals the Roomba counter and both wall displays. */
export namespace ShopDoor {

	let cancelOpening: (() => void) | null = null
	const leaves    : Entity[] = []
	let doorRoot    : Entity | null = null
	let state       : DoorState = 'unknown'
	let statsSeenAt = 0
	let waitingAt   = 0
	let didInit     = false
	let previewing  = false


	// MARK: init
	/**
	 * Starts the door system. The door is built once the local player's
	 * saved progress has settled. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		UnlockCamera.setOtherCinematic(() => state === 'opening')
		engine.addSystem(update, undefined, 'ShopDoor.update')
	}


	// MARK: isOpen
	/**
	 * True once the doorway is open for the local player and its shot is over.
	 */
	export function isOpen(): boolean {
		return state === 'open'
	}


	// MARK: isCinematic
	/**
	 * True from the moment the opening shot is due until it hands the view
	 * back. The wait before the cut counts too, so nothing else takes the
	 * screen in that gap.
	 */
	export function isCinematic(): boolean {
		return state === 'waiting' || state === 'opening'
	}


	// MARK: skip
	/** Ends the opening shot now, leaving the doorway as the full shot would. */
	export function skip(): void {
		cancelOpening?.()
	}


	// MARK: isTouring
	/** Keep the counter and boards visible while the camera tours the shop. */
	export function isTouring(): boolean {
		return state === 'opening'
	}


	// MARK: update
	function update(): void {
		if (previewing) return
		const userId = getLocalUserId()
		const stats  = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		if (stats === null) return
		const now = Date.now()
		if (statsSeenAt === 0) statsSeenAt = now
		if (now - statsSeenAt < SETTLE_MS) return

		const open = isShopOpen(BubbleField.getLocalStats().level, stats.ascensions ?? 0)

		if (state === 'unknown') {
			if (open) state = 'open'
			else {
				buildDoor()
				state = 'closed'
			}
			console.log('ShopDoor: update: the shop starts', state)
			return
		}

		if (!open) {
			if (state === 'closed') return
			cancelOpening?.()
			removeDoor()
			buildDoor()
			state = 'closed'
			return
		}
		if (state === 'open' || state === 'opening') return

		if (state === 'closed') {
			state     = 'waiting'
			waitingAt = now
			return
		}

		// Waiting: let the new-cloud shot start and finish first
		if (now - waitingAt < WAIT_MS || UnlockCamera.isPlaying()) return
		playOpening()
	}


	// MARK: buildDoor
	/** The closed double door in the doorway, solid to the player. Its leaves are children of one root. */
	function buildDoor(): void {
		doorRoot = engine.addEntity()
		Transform.create(doorRoot, {
			position: Vector3.create(DS.X, BS.FLOOR_Y, SHOP_DOOR.z),
			rotation: Quaternion.fromEulerDegrees(0, 90, 0),
			scale   : Vector3.create(DS.SCALE.x, DS.SCALE.y, DS.SCALE.z),
		})
		for (const src of LEAF_SRC) {
			const leaf = engine.addEntity()
			Transform.create(leaf, { parent: doorRoot })
			GltfContainer.create(leaf, {
				src,
				visibleMeshesCollisionMask  : ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER,
				invisibleMeshesCollisionMask: 0,
			})
			leaves.push(leaf)
		}
	}


	// MARK: removeDoor
	function removeDoor(): void {
		if (doorRoot !== null) engine.removeEntityWithChildren(doorRoot)
		doorRoot      = null
		leaves.length = 0
	}


	// MARK: previewOpening
	/** Replay the door animation locally, then restore the original doorway. */
	export function previewOpening(): void {
		if (isCinematic() || UnlockCamera.isPlaying()) return
		if (doorRoot === null) buildDoor()
		previewing = true
		playOpening()
	}


	// MARK: playOpening
	function playOpening(): void {
		const previous = state
		state = 'opening'
		console.log('ShopDoor: playOpening: the shop opens')

		const scheduled: TimerId[] = []
		const created  : Entity[] = []
		const doorAim  = addPoint(CAMERA_TARGET, created)

		cutTo(CAMERA_POSITION, doorAim, BLEND_IN_S, created)
		InputModifier.createOrReplace(engine.PlayerEntity, {
			mode: InputModifier.Mode.Standard({ disableAll: true }),
		})

		scheduled.push(timers.setTimeout(() => {
			leaves.forEach((leaf, index) => {
				Tween.createOrReplace(leaf, {
					mode          : Tween.Mode.Move({ start: Vector3.Zero(), end: Vector3.create(LEAF_SIDE[index] * DS.SLIDE, 0, 0) }),
					duration      : OPEN_MS,
					easingFunction: EasingFunction.EF_EASESINE,
				})
			})
			PopAudio.playUnlock()
			Tanks.showHint('', BANNER_COLOR, FLY_START_MS - OPEN_DELAY_MS, { title: 'The shop is now available.', icon: 'shop', cinematic: true })
		}, OPEN_DELAY_MS))

		let at = FLY_START_MS


		// MARK: move
		function move(
			from   : Vector3,
			target : Vector3 | Entity,
			seconds: number,
		): void {
			const aim = typeof target === 'number' ? target : addPoint(target, created)
			scheduled.push(timers.setTimeout(() => cutTo(from, aim, seconds, created), at))
			at += seconds * 1000
		}


		// MARK: card
		function card(
			title: string,
			ms   : number,
			icon : 'shop' | 'vacuum-cleaner' = 'shop',
		): void {
			scheduled.push(timers.setTimeout(() => {
				Tanks.showHint('', BANNER_COLOR, ms, { title, icon, cinematic: true })
			}, at))
			at += ms
		}

		// Cross the jamb on its centre line in both directions.
		const inside = Vector3.create(DS.X + 4, BS.FLOOR_Y + 2.5, SHOP_DOOR.z)
		move(Vector3.create(DS.X - 3, BS.FLOOR_Y + 2.5, SHOP_DOOR.z), RED_TARGET, 1.1)
		move(inside, RED_TARGET, 0.9)
		scheduled.push(timers.setTimeout(removeDoor, at))
		move(Vector3.create(RC.COUNTER_X - 2, BS.FLOOR_Y + 2.3, RED.z), RED_TARGET, 2)
		card('You can now buy a Roomba to help you pick up pops.', 3200, 'vacuum-cleaner')
		card('Roombas scoop up pops for you, straight into your backpack.', 3500, 'vacuum-cleaner')

		move(Vector3.create(LW.X + 10, BS.FLOOR_Y + 3, LEADERBOARD_Z), Vector3.create(LW.X, BS.FLOOR_Y + LW.LIFT + 3, LEADERBOARD_Z), 2.3)
		card("There's also a leaderboard in here.", 2500)
		move(Vector3.create(MW.X + 12, BS.FLOOR_Y + 4, MW.CENTER_Z), Vector3.create(MW.X, BS.FLOOR_Y + MW.LIFT + 3.4, MW.CENTER_Z), 2.3)
		card('You can track your milestones here.', 2500)

		move(inside, CAMERA_TARGET, 1.7)
		move(Vector3.create(DS.X - 2, BS.FLOOR_Y + 2.5, SHOP_DOOR.z), engine.PlayerEntity, 1)
		at += 400

		// MARK: finishOpening
		function finishOpening(): void {
			cancelOpening = null
			const main = MainCamera.getMutableOrNull(engine.CameraEntity)
			if (main) main.virtualCameraEntity = undefined
			InputModifier.deleteFrom(engine.PlayerEntity)
			removeDoor()
			state = previewing ? previous : 'open'
			if (previewing && previous === 'closed') buildDoor()
			previewing = false

			// Drop the cameras and aim points once the view has blended back
			timers.setTimeout(() => {
				for (const entity of created) engine.removeEntity(entity)
			}, 1000)
		}

		cancelOpening = () => {
			for (const id of scheduled) timers.clearTimeout(id)
			finishOpening()
		}
		scheduled.push(timers.setTimeout(finishOpening, at))
	}


	// MARK: addPoint
	/** An empty entity at `position` for a camera to look at. */
	function addPoint(
		position: Vector3,
		created : Entity[]
	): Entity {
		const point = engine.addEntity()
		Transform.create(point, { position })
		created.push(point)
		return point
	}


	// MARK: cutTo
	/**
	 * Makes a new camera at `position` looking at `lookAt` the active one,
	 * blending from the current view over `seconds`. A fresh entity each
	 * time: a camera reads its target and blend only when it becomes active.
	 */
	function cutTo(
		position: Vector3,
		lookAt  : Entity,
		seconds : number,
		created : Entity[]
	): void {
		const camera = engine.addEntity()
		Transform.create(camera, { position })
		VirtualCamera.create(camera, {
			lookAtEntity     : lookAt,
			fov              : CAMERA_FOV,
			defaultTransition: { transitionMode: VirtualCamera.Transition.Time(seconds) },
		})
		MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
		created.push(camera)
	}
}
