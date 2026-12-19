import { ColliderLayer, EasingFunction, engine, Entity, GltfContainer, InputModifier, MainCamera, Transform, Tween, VirtualCamera } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { isShopOpen, SHOP_DOOR, ShopDoorSettings as DS } from 'src/shared/shop'
import { timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { RoombaCounter } from 'src/client/bubbles/roombaCounter'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'


type DoorState = 'unknown' | 'closed' | 'waiting' | 'opening' | 'open'


// MARK: Vars
const LEAF_SRC        = ['assets/gltf/factory/door-double-l.gltf', 'assets/gltf/factory/door-double-r.gltf']
// Each leaf slides away from the middle. The engine mirrors glTF x, so the left leaf (model -x) sits on +x
const LEAF_SIDE       = [1, -1]
// Saved progress lands shortly after the stats appear; wait for it, as the tanks do
const SETTLE_MS       = 4000
// Gives the new-cloud shot a moment to start when a second colour opens the shop
const WAIT_MS         = 600
// The shot stands in the hall, west of the door and a little south, looking at it
const CAMERA_POSITION = Vector3.create(SHOP_DOOR.x - 15, BS.FLOOR_Y + 3.5, SHOP_DOOR.z - 5)
const CAMERA_TARGET   = Vector3.create(SHOP_DOOR.x, BS.FLOOR_Y + 3, SHOP_DOOR.z)
const CAMERA_FOV      = 60
const BLEND_IN_S      = 1.2
const OPEN_DELAY_MS   = 1600
const OPEN_MS         = 1600
// After the doors open, the camera flies in: to the doorway, through it, then onto the Roomba counter
const FLY_START_MS    = OPEN_DELAY_MS + OPEN_MS + 500
const FLY_LEGS        = [
	{ position: Vector3.create(SHOP_DOOR.x - 4, BS.FLOOR_Y + 2.4, SHOP_DOOR.z), seconds: 1.1 },
	{ position: Vector3.create(SHOP_DOOR.x + 5, BS.FLOOR_Y + 2.6, SHOP_DOOR.z - 1), seconds: 1.2 },
]
const COUNTER_BLEND_S = 1.6
const COUNTER_HOLD_MS = 3800
const BANNER_MS       = 4000
const BANNER_COLOR    = Color4.fromHexString('#3dff6eff')
const ROOMBA_COLOR    = Color4.fromHexString('#7cf27cff')


/**
 * The shop's doors. The shop starts shut for a new player: a double door
 * closes the doorway, each player seeing their own. It opens once
 * `isShopOpen` holds: the backpack can hold the first ability's price, or a
 * second colour is unlocked. Then a short shot looks at the doorway from
 * the hall while the door slides open, with "THE SHOP IS OPEN!", and the
 * camera flies in through the doorway to the Roomba counter, saying that
 * Roombas are now for sale. When a
 * second colour opens it, the new-cloud shot (`UnlockCamera`) plays first.
 * A player whose shop is already open finds the doorway open, and once
 * open it stays open, through ascension too.
 */
export namespace ShopDoor {

	const leaves    : Entity[] = []
	let doorRoot    : Entity | null = null
	let state       : DoorState = 'unknown'
	let statsSeenAt = 0
	let waitingAt   = 0
	let didInit     = false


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


	// MARK: update
	function update(): void {
		if (state === 'open' || state === 'opening') return

		const userId = getPlayer()?.userId
		const stats  = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		if (stats === null) return
		const now = Date.now()
		if (statsSeenAt === 0) statsSeenAt = now
		if (now - statsSeenAt < SETTLE_MS) return

		const open = isShopOpen(BubbleField.getLocalUnlocked(), BubbleField.getLocalStats().backpackCapacity, stats.ascensions ?? 0)

		if (state === 'unknown') {
			if (open) state = 'open'
			else {
				buildDoor()
				state = 'closed'
			}
			console.log('ShopDoor: update: the shop starts', state)
			return
		}

		if (state === 'closed') {
			if (!open) return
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


	// MARK: playOpening
	/**
	 * The opening shot: the view cuts to the hall camera on the doorway and
	 * the avatar stands still; the door slides open with a fanfare and the
	 * banner. Then the camera flies through the doorway and settles on the
	 * Roomba counter, saying Roombas are for sale, before the view and the
	 * controls come back.
	 */
	function playOpening(): void {
		state = 'opening'
		console.log('ShopDoor: playOpening: the shop opens')

		const counter  = RoombaCounter.getShot()
		const created  : Entity[] = []
		const doorAim  = addPoint(CAMERA_TARGET, created)
		const shopAim  = addPoint(counter.at, created)

		cutTo(CAMERA_POSITION, doorAim, BLEND_IN_S, created)
		InputModifier.createOrReplace(engine.PlayerEntity, {
			mode: InputModifier.Mode.Standard({ disableAll: true }),
		})

		timers.setTimeout(() => {
			leaves.forEach((leaf, index) => {
				Tween.createOrReplace(leaf, {
					mode          : Tween.Mode.Move({ start: Vector3.Zero(), end: Vector3.create(LEAF_SIDE[index] * DS.SLIDE, 0, 0) }),
					duration      : OPEN_MS,
					easingFunction: EasingFunction.EF_EASESINE,
				})
			})
			PopAudio.playUnlock()
			Tanks.showHint('THE SHOP IS OPEN!', BANNER_COLOR, BANNER_MS)
		}, OPEN_DELAY_MS)

		// Fly in: each leg blends from the last camera to the next, all looking at the counter
		let at = FLY_START_MS
		for (const leg of FLY_LEGS) {
			timers.setTimeout(() => cutTo(leg.position, shopAim, leg.seconds, created), at)
			at += leg.seconds * 1000
		}
		timers.setTimeout(() => {
			cutTo(counter.from, shopAim, COUNTER_BLEND_S, created)
			// The leaves are out of sight inside the wall by now
			removeDoor()
		}, at)
		at += COUNTER_BLEND_S * 1000

		timers.setTimeout(() => {
			PopAudio.playUnlock()
			Tanks.showHint('YOU CAN NOW BUY A ROOMBA!   PICK ONE AT THE ROOMBA COUNTER', ROOMBA_COLOR, BANNER_MS)
		}, at - 300)
		at += COUNTER_HOLD_MS

		timers.setTimeout(() => {
			const main = MainCamera.getMutableOrNull(engine.CameraEntity)
			if (main) main.virtualCameraEntity = undefined
			InputModifier.deleteFrom(engine.PlayerEntity)
			state = 'open'

			// Drop the cameras and aim points once the view has blended back
			timers.setTimeout(() => {
				for (const entity of created) engine.removeEntity(entity)
			}, 1000)
		}, at)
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
