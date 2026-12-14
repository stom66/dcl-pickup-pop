import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, InputAction, Material, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedRoombas } from 'src/shared/components/definitions/shared.roombas'
import { DYNAPUFF_FONT } from 'src/shared/fonts'
import { getRoombaCost, RoombaSettings as RS } from 'src/shared/gadgets'
import { sumCounts } from 'src/shared/tanks'
import type { NotifyRoombasCollectPayload } from 'src/shared/types/shared-types'
import { timers } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'
import { userProfileCache } from 'src/shared/utils/userProfileCache'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'


type RoombaView = {
	body    : Entity
	lid     : Entity
	portrait: Entity
	intake  : Entity
	x      : number
	z      : number
	heading: number
	targetX: number
	targetZ: number
	targetH: number
	owner  : string
}


// MARK: Vars
const BODY_HEIGHT    = 0.22
const LID_HEIGHT     = 0.06
const PORTRAIT_SIZE  = 0.55
const PORTRAIT_Y     = BODY_HEIGHT + LID_HEIGHT + 0.08 + PORTRAIT_SIZE / 2
const EASE           = 8
const TO_TANK_MS     = 900
const TO_TANK_MAX    = 3
const SHOP_COLOR     = Color4.fromHexString('#ffd257ff')
const BODY_COLOR     = Color4.fromHexString('#2b2f38ff')
const OWN_COLOR      = Color4.fromHexString('#7fd8ffff')
const OTHER_COLOR    = Color4.fromHexString('#ffffffff')
const HINT_COLOR     = Color4.fromHexString('#ff4d4dff')


/**
 * Roomba shop and Roomba models. The kiosk on the west edge sells a Roomba
 * for pops from the backpack (E on the kiosk; the server checks everything).
 * The price doubles with each Roomba the local player owns, so the kiosk's
 * label and hover text show their own next price. Roombas follow `SharedRoombas`, easing toward each update.
 * When one picks pops up they fly into it, and for the local player's own
 * Roombas a few then fly on into the matching tanks.
 */
export namespace Roombas {

	const views    = new Map<number, RoombaView>()
	let latest     : { id: number, owner: string, x: number, z: number, heading: number }[] = []
	let kiosk      : Entity | null = null
	let shopLabel  : Entity | null = null
	let shownOwned = -1
	let didInit    = false


	// MARK: init
	/**
	 * Builds the shop kiosk, follows `SharedRoombas` and starts the system.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		createShop()
		ComponentStore.onChange(SharedRoombas, (data) => {
			latest = (data?.roombas ?? []).map((roomba) => ({ ...roomba }))
		})
		engine.addSystem(update, undefined, 'Roombas.update')
	}


	// MARK: getOwnedCount
	/**
	 * How many Roombas the local player owns.
	 */
	export function getOwnedCount(): number {
		const userId = getPlayer()?.userId
		let count = 0
		for (const roomba of latest) if (isSameUserId(roomba.owner, userId)) count += 1
		return count
	}


	// MARK: getNextCost
	/**
	 * Price of the local player's next Roomba.
	 */
	export function getNextCost(): number {
		return getRoombaCost(getOwnedCount())
	}


	// MARK: handleCollect
	/**
	 * A Roomba took pops: they fly into it, and for the local player's own
	 * Roomba a few fly on to the matching tanks.
	 */
	export function handleCollect(data: NotifyRoombasCollectPayload): void {
		const view     = views.get(data.roombaId)
		const perColor = new Map<number, number>()
		for (const id of data.ids) {
			const color = BubbleField.getColorOf(id)
			if (color >= 0) perColor.set(color, (perColor.get(color) ?? 0) + 1)
		}

		BubbleField.handleRoombaCollect(data, view?.intake ?? null)
		if (!view || !isSameUserId(view.owner, getPlayer()?.userId)) return

		timers.setTimeout(() => {
			for (const [color, count] of perColor) {
				const mouth = Tanks.getMouth(color)
				if (mouth === null) continue
				BubbleField.launchFlights(color, view.x, BODY_HEIGHT + 0.2, view.z, mouth, Math.min(count, TO_TANK_MAX), 300, TO_TANK_MS, false, 0.3)
			}
		}, 350)
	}


	// MARK: update
	function update(dt: number): void {
		const seen  = new Set<number>()
		const owned = getOwnedCount()
		if (owned !== shownOwned) updateShop(owned)

		for (const roomba of latest) {
			seen.add(roomba.id)
			let view = views.get(roomba.id)
			if (!view) {
				view = createRoomba(roomba.owner, roomba.x, roomba.z)
				views.set(roomba.id, view)
			}
			view.targetX = roomba.x
			view.targetZ = roomba.z
			view.targetH = roomba.heading
			easeRoomba(view, dt)
		}

		for (const [id, view] of views) {
			if (seen.has(id)) continue
			engine.removeEntity(view.body)
			engine.removeEntity(view.lid)
			engine.removeEntity(view.portrait)
			engine.removeEntity(view.intake)
			views.delete(id)
		}
	}


	// MARK: easeRoomba
	/** Moves a Roomba model toward its last synced position and heading. */
	function easeRoomba(
		view: RoombaView,
		dt  : number
	): void {
		const k = Math.min(1, dt * EASE)
		view.x += (view.targetX - view.x) * k
		view.z += (view.targetZ - view.z) * k

		let turn = view.targetH - view.heading
		while (turn > Math.PI) turn -= Math.PI * 2
		while (turn < -Math.PI) turn += Math.PI * 2
		view.heading += turn * k

		const rotation = Quaternion.fromEulerDegrees(0, (view.heading * 180) / Math.PI, 0)
		const body     = Transform.getMutable(view.body)
		body.position  = Vector3.create(view.x, BODY_HEIGHT / 2, view.z)
		body.rotation  = rotation

		const lid      = Transform.getMutable(view.lid)
		lid.position   = Vector3.create(view.x, BODY_HEIGHT + LID_HEIGHT / 2, view.z)

		// Billboard owns the portrait's rotation, so only the position is copied
		Transform.getMutable(view.portrait).position = Vector3.create(view.x, PORTRAIT_Y, view.z)

		// Flights aim ZOOM_TARGET_LIFT above their target
		Transform.getMutable(view.intake).position = Vector3.create(view.x, BODY_HEIGHT - BS.ZOOM_TARGET_LIFT, view.z)
	}


	// MARK: createRoomba
	function createRoomba(
		owner: string,
		x    : number,
		z    : number
	): RoombaView {
		const own    = isSameUserId(owner, getPlayer()?.userId)
		const accent = own ? OWN_COLOR : OTHER_COLOR

		const body = engine.addEntity()
		Transform.create(body, { position: Vector3.create(x, BODY_HEIGHT / 2, z), scale: Vector3.create(RS.SIZE, BODY_HEIGHT, RS.SIZE) })
		MeshRenderer.setBox(body)
		Material.setPbrMaterial(body, { albedoColor: BODY_COLOR, metallic: 0.4, roughness: 0.4, castShadows: false })

		const lid = engine.addEntity()
		Transform.create(lid, { position: Vector3.create(x, BODY_HEIGHT + LID_HEIGHT / 2, z), scale: Vector3.create(RS.SIZE * 0.6, LID_HEIGHT, RS.SIZE * 0.6) })
		MeshRenderer.setCylinder(lid, 0.5, 0.5)
		Material.setPbrMaterial(lid, {
			albedoColor      : accent,
			emissiveColor    : Color3.create(accent.r, accent.g, accent.b),
			emissiveIntensity: 1.5,
			castShadows      : false,
		})

		const portrait = engine.addEntity()
		Transform.create(portrait, {
			position: Vector3.create(x, PORTRAIT_Y, z),
			scale   : Vector3.create(PORTRAIT_SIZE, PORTRAIT_SIZE, 1),
		})
		MeshRenderer.setPlane(portrait)
		Billboard.create(portrait, { billboardMode: BillboardMode.BM_ALL })
		Material.setPbrMaterial(portrait, {
			albedoColor: accent,
			roughness  : 1,
			metallic   : 0,
			castShadows: false,
		})
		userProfileCache.whenAvatarUrlAvailable(owner, () => applyPortrait(portrait, owner))

		const intake = engine.addEntity()
		Transform.create(intake, { position: Vector3.create(x, BODY_HEIGHT - BS.ZOOM_TARGET_LIFT, z) })

		return { body, lid, portrait, intake, x, z, heading: 0, targetX: x, targetZ: z, targetH: 0, owner }
	}


	// MARK: applyPortrait
	/** Paints the owner's face onto the plane, once the profile snapshot exists. */
	function applyPortrait(
		portrait: Entity,
		owner   : string
	): void {
		let live = false
		for (const view of views.values()) if (view.portrait === portrait) live = true
		if (!live) return

		const url = userProfileCache.getCachedAvatarUrl(owner)
		if (!url) return

		Material.setPbrMaterial(portrait, {
			texture         : Material.Texture.Common({ src: url }),
			emissiveTexture : Material.Texture.Common({ src: url }),
			emissiveIntensity: 0.65,
			emissiveColor   : Color3.White(),
			albedoColor     : Color4.White(),
			roughness       : 1,
			metallic        : 0,
			castShadows     : false,
		})
	}


	// MARK: createShop
	/** The kiosk: a glowing crate with a label; E on it buys a Roomba. */
	function createShop(): void {
		const size = RS.SHOP_SIZE
		kiosk      = engine.addEntity()
		Transform.create(kiosk, {
			position: Vector3.create(RS.SHOP_X, size / 2, RS.SHOP_Z),
			scale   : Vector3.create(size, size, size),
		})
		MeshRenderer.setBox(kiosk)
		MeshCollider.setBox(kiosk, [ColliderLayer.CL_PHYSICS, ColliderLayer.CL_POINTER])
		Material.setPbrMaterial(kiosk, {
			albedoColor      : SHOP_COLOR,
			emissiveColor    : Color3.create(SHOP_COLOR.r, SHOP_COLOR.g, SHOP_COLOR.b),
			emissiveIntensity: 0.4,
			metallic         : 0.2,
			roughness        : 0.5,
		})

		shopLabel = engine.addEntity()
		Transform.create(shopLabel, { position: Vector3.create(RS.SHOP_X, size + 1.1, RS.SHOP_Z) })
		TextShape.create(shopLabel, {
			text        : 'ROOMBA SHOP',
			fontSize    : 4,
			textColor   : SHOP_COLOR,
			outlineWidth: 0.2,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(shopLabel, { billboardMode: BillboardMode.BM_Y })
		updateShop(0)
	}


	// MARK: updateShop
	/** Shows the local player's next price (or sold out) on the kiosk. */
	function updateShop(owned: number): void {
		if (kiosk === null || shopLabel === null) return
		shownOwned = owned

		const soldOut = owned >= RS.MAX_PER_PLAYER
		const cost    = getRoombaCost(owned)
		TextShape.getMutable(shopLabel).text = soldOut
			? `ROOMBA SHOP\n${owned} / ${RS.MAX_PER_PLAYER} owned`
			: `ROOMBA SHOP\n${cost} pops  (${owned} / ${RS.MAX_PER_PLAYER})`

		pointerEventsSystem.onPointerDown(
			{
				entity: kiosk,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : soldOut ? 'You own every Roomba' : `Buy a Roomba (${cost} pops)`,
					maxDistance : RS.SHOP_RANGE,
					showFeedback: true,
				},
			},
			() => tryBuy()
		)
	}


	// MARK: tryBuy
	/** Asks the server for a Roomba, or explains why not. */
	function tryBuy(): void {
		if (getOwnedCount() >= RS.MAX_PER_PLAYER) {
			Tanks.showHint(`You already have ${RS.MAX_PER_PLAYER} Roombas`, HINT_COLOR)
			return
		}

		const cost    = getNextCost()
		const carried = sumCounts(BubbleField.getCarried(getPlayer()?.userId))
		if (carried < cost) {
			Tanks.showHint(`A Roomba costs ${cost} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasBuy()
		Tanks.showHint('Roomba bought!', SHOP_COLOR)
	}
}
