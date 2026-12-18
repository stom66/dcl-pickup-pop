import { Billboard, BillboardMode, engine, Entity, InputAction, Material, MeshRenderer, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { SharedRoombas } from 'src/shared/components/definitions/shared.roombas'
import { getRoombaCap, getRoombaCost, getRoombaRefund, getRoombaSpeed, getRoombaSpeedCost, RoombaSettings as RS } from 'src/shared/gadgets'
import { ROOMBA_LIGHTS_SPOT, ROOMBA_SPEED_SPOT, ShopSettings } from 'src/shared/shop'
import { sumCounts } from 'src/shared/tanks'
import type { NotifyRoombasCollectPayload } from 'src/shared/types/shared-types'
import { timers } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'
import { userProfileCache } from 'src/shared/utils/userProfileCache'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { createShopComputer, getComputerScreenPosition, setComputerScreenColor, ShopComputer } from 'src/client/bubbles/computerScreen'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { CounterDisplay, RoombaCounter } from 'src/client/bubbles/roombaCounter'
import { createRoombaKit, placeRoombaKit, removeRoombaKit, ROOMBA_KIT_PARTS, RoombaKit, setRoombaKitRank } from 'src/client/bubbles/roombaKit'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'


type RoombaView = {
	body    : Entity
	lid     : Entity
	portrait: Entity
	intake  : Entity
	kit     : RoombaKit
	/** The glowing base band, while the owner has Roomba lights. */
	lights  : Entity[]
	x       : number
	z       : number
	heading : number
	targetX : number
	targetZ : number
	targetH : number
	owner   : string
	color   : number
}


type ShopView = {
	display  : CounterDisplay
	labelText: string
	hoverText: string
	sellText : string
}


type SpeedShopView = {
	computer: ShopComputer
	shown   : string
}


type RoombaState = {
	id     : number
	owner  : string
	color  : number
	x      : number
	z      : number
	heading: number
}


// MARK: Vars
const BODY_HEIGHT    = 0.22
const LID_HEIGHT     = 0.06
const PORTRAIT_SIZE  = 0.55
const PORTRAIT_Y     = BODY_HEIGHT + LID_HEIGHT + 0.08 + PORTRAIT_SIZE / 2
const EASE           = 8
const TO_OWNER_MS    = 900
const TO_OWNER_MAX   = 6
const BODY_COLOR     = Color4.fromHexString('#2b2f38ff')
const LOCKED_COLOR   = Color4.create(0.35, 0.37, 0.4, 1)
const HINT_COLOR     = Color4.fromHexString('#ff4d4dff')
const SPEED_COLOR    = Color4.fromHexString('#ffd23dff')
const LIGHTS_COLOR   = Color4.fromHexString('#fff27cff')
// Roomba lights: a glowing band wrapped round the base of the body, a little wider than it
const LIGHT_BAND     = Vector3.create(RS.SIZE + 0.06, 0.07, RS.SIZE + 0.06)
const LIGHT_BAND_AT  = Vector3.create(0, -BODY_HEIGHT / 2 + 0.05, 0)
const LIGHT_GLOW     = 3


/**
 * Roomba shops and Roomba models. At the Roomba counter (`RoombaCounter`)
 * a display Roomba per colour sells Roombas of that colour for pops from
 * the backpack (E; the server checks everything), once the colour is
 * unlocked, and buys one back (F) for half the latest price, paid in pops
 * of its colour. The price doubles with each Roomba the local player owns,
 * of any colour, so every display shows their own next price. Each Roomba's
 * lid glows in its colour; with Roomba lights (bought once at its computer)
 * each also gets a band round its base glowing in its colour.
 * Roombas follow `SharedRoombas`, easing toward each update. When one picks
 * pops up they fly into it, and for the local player's own Roombas a few
 * then fly on to the player, since they land in the backpack.
 */
export namespace Roombas {

	const views    = new Map<number, RoombaView>()
	const shops    : ShopView[] = []
	let latest     : RoombaState[] = []
	let speedShop  : SpeedShopView | null = null
	let lightsShop : SpeedShopView | null = null
	let didInit    = false


	// MARK: init
	/**
	 * Builds the shop computers, follows `SharedRoombas` and starts the system.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (let color = 0; color < POP_COLORS.length; color++) shops.push(createShop(color))
		speedShop = { computer: createShopComputer(ROOMBA_SPEED_SPOT, SPEED_COLOR), shown: '' }
		setComputerScreenColor(speedShop.computer, SPEED_COLOR, 1.2)
		lightsShop = { computer: createShopComputer(ROOMBA_LIGHTS_SPOT, LIGHTS_COLOR), shown: '' }
		setComputerScreenColor(lightsShop.computer, LIGHTS_COLOR, 1.2)
		ComponentStore.onChange(SharedRoombas, (data) => {
			latest = (data?.roombas ?? []).map((roomba) => ({ ...roomba }))
		})
		engine.addSystem(update, undefined, 'Roombas.update')
	}


	// MARK: getOwnedCount
	/**
	 * How many Roombas the local player owns, of every colour.
	 */
	export function getOwnedCount(): number {
		const userId = getPlayer()?.userId
		let count = 0
		for (const roomba of latest) if (isSameUserId(roomba.owner, userId)) count += 1
		return count
	}


	// MARK: getOwnedOfColor
	/**
	 * How many Roombas of `color` the local player owns.
	 */
	export function getOwnedOfColor(color: number): number {
		const userId = getPlayer()?.userId
		let count = 0
		for (const roomba of latest) if (roomba.color === color && isSameUserId(roomba.owner, userId)) count += 1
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
	 * Roomba a few fly on to the player.
	 */
	export function handleCollect(data: NotifyRoombasCollectPayload): void {
		const view = views.get(data.roombaId)
		BubbleField.handleRoombaCollect(data, view?.intake ?? null)
		if (!view || !isSameUserId(view.owner, getPlayer()?.userId)) return

		const count = Math.min(data.ids.length, TO_OWNER_MAX)
		timers.setTimeout(() => {
			BubbleField.launchFlights(view.color, view.x, BS.FLOOR_Y + BODY_HEIGHT + 0.2, view.z, engine.PlayerEntity, count, 300, TO_OWNER_MS, false, 0.3)
		}, 350)
	}


	// MARK: update
	function update(dt: number): void {
		updateShops()
		updateSpeedShop()
		updateLightsShop()

		const seen = new Set<number>()
		for (const roomba of latest) {
			seen.add(roomba.id)
			let view = views.get(roomba.id)
			if (!view) {
				view = createRoomba(roomba.owner, roomba.color, roomba.x, roomba.z)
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
			setLights(view, false)
			removeRoombaKit(view.kit)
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
		body.position  = Vector3.create(view.x, BS.FLOOR_Y + BODY_HEIGHT / 2, view.z)
		body.rotation  = rotation

		const lid      = Transform.getMutable(view.lid)
		lid.position   = Vector3.create(view.x, BS.FLOOR_Y + BODY_HEIGHT + LID_HEIGHT / 2, view.z)

		// The kit is rebuilt only when the owner's speed rank changes
		placeRoombaKit(view.kit, body.position, rotation)
		setRoombaKitRank(view.kit, speedRankOf(view.owner), BODY_HEIGHT)
		setLights(view, hasLights(view.owner))

		// Billboard owns the portrait's rotation, so only the position is copied
		Transform.getMutable(view.portrait).position = Vector3.create(view.x, BS.FLOOR_Y + PORTRAIT_Y, view.z)

		// Flights aim ZOOM_TARGET_LIFT above their target
		Transform.getMutable(view.intake).position = Vector3.create(view.x, BS.FLOOR_Y + BODY_HEIGHT - BS.ZOOM_TARGET_LIFT, view.z)
	}


	// MARK: createRoomba
	function createRoomba(
		owner: string,
		color: number,
		x    : number,
		z    : number
	): RoombaView {
		const accent = popColor(color)

		const body = engine.addEntity()
		Transform.create(body, { position: Vector3.create(x, BS.FLOOR_Y + BODY_HEIGHT / 2, z), scale: Vector3.create(RS.SIZE, BODY_HEIGHT, RS.SIZE) })
		MeshRenderer.setBox(body)
		Material.setPbrMaterial(body, { albedoColor: BODY_COLOR, metallic: 0.4, roughness: 0.4, castShadows: false })

		// The lid glows in the colour of the pops this Roomba collects
		const lid = engine.addEntity()
		Transform.create(lid, { position: Vector3.create(x, BS.FLOOR_Y + BODY_HEIGHT + LID_HEIGHT / 2, z), scale: Vector3.create(RS.SIZE * 0.6, LID_HEIGHT, RS.SIZE * 0.6) })
		MeshRenderer.setCylinder(lid, 0.5, 0.5)
		Material.setPbrMaterial(lid, {
			albedoColor      : accent,
			emissiveColor    : Color3.create(accent.r, accent.g, accent.b),
			emissiveIntensity: 1.5,
			castShadows      : false,
		})

		const portrait = engine.addEntity()
		Transform.create(portrait, {
			position: Vector3.create(x, BS.FLOOR_Y + PORTRAIT_Y, z),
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
		Transform.create(intake, { position: Vector3.create(x, BS.FLOOR_Y + BODY_HEIGHT - BS.ZOOM_TARGET_LIFT, z) })

		const kit = createRoombaKit(accent)
		placeRoombaKit(kit, Vector3.create(x, BS.FLOOR_Y + BODY_HEIGHT / 2, z), Quaternion.Identity())
		setRoombaKitRank(kit, speedRankOf(owner), BODY_HEIGHT)

		return { body, lid, portrait, intake, kit, lights: [], x, z, heading: 0, targetX: x, targetZ: z, targetH: 0, owner, color }
	}


	// MARK: setLights
	/**
	 * Adds or removes a Roomba's lights: a band round the base of its body,
	 * glowing in its pop colour (emissive only, no light source), on the kit
	 * root so it follows the body. Does nothing when unchanged.
	 */
	function setLights(
		view: RoombaView,
		on  : boolean
	): void {
		if (on === view.lights.length > 0) return
		if (!on) {
			for (const entity of view.lights) engine.removeEntity(entity)
			view.lights.length = 0
			return
		}

		const accent = popColor(view.color)
		const glow   = Color3.create(accent.r, accent.g, accent.b)

		const band = engine.addEntity()
		Transform.create(band, { parent: view.kit.root, position: LIGHT_BAND_AT, scale: LIGHT_BAND })
		MeshRenderer.setBox(band)
		Material.setPbrMaterial(band, {
			albedoColor      : accent,
			emissiveColor    : glow,
			emissiveIntensity: LIGHT_GLOW,
			castShadows      : false,
		})

		view.lights.push(band)
	}


	// MARK: hasLights
	/** True when a player has bought Roomba lights. */
	function hasLights(userId: string | undefined): boolean {
		if (!userId) return false
		return ComponentStore.getOrNull(PlayerBubbleStats, userId)?.roombaLights === true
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
			texture          : Material.Texture.Common({ src: url }),
			emissiveTexture  : Material.Texture.Common({ src: url }),
			emissiveIntensity: 0.65,
			emissiveColor    : Color3.White(),
			albedoColor      : Color4.White(),
			roughness        : 1,
			metallic         : 0,
			castShadows      : false,
		})
	}


	// MARK: createShop
	/**
	 * A colour's display Roomba behind the counter, with a label; clicking
	 * it buys.
	 */
	function createShop(color: number): ShopView {
		RoombaCounter.init()
		return { display: RoombaCounter.getDisplay(color), labelText: '', hoverText: '', sellText: '' }
	}


	// MARK: getLocalCap
	/**
	 * Roombas the local player may own at once, with their Roomba perks.
	 */
	export function getLocalCap(): number {
		return getRoombaCap(BubbleField.getPerks(getPlayer()?.userId))
	}


	// MARK: updateShops
	/**
	 * Shows the local player's next price on each unlocked colour's display,
	 * and greys out the locked ones. Writes only on change.
	 */
	function updateShops(): void {
		const owned    = getOwnedCount()
		const cap      = getLocalCap()
		const unlocked = BubbleField.getLocalUnlocked()
		const soldOut  = owned >= cap
		const cost     = getRoombaCost(owned)
		const refund   = getRoombaRefund(owned)

		shops.forEach((shop, color) => {
			updateSell(shop, color, refund)

			const name   = POP_COLORS[color].name.toUpperCase()
			const locked = color >= unlocked
			const text   = locked
				? `${name} ROOMBA\nLOCKED`
				: soldOut
					? `${name} ROOMBA\n${owned} / ${cap} owned`
					: `${name} ROOMBA\n${cost} pops`
			if (text === shop.labelText) return

			const wasLocked = shop.labelText === '' || shop.labelText.endsWith('LOCKED')
			shop.labelText = text
			TextShape.getMutable(shop.display.label).text = text
			if (wasLocked !== locked || shop.hoverText === '') applyShopLook(shop, color, locked)

			const hover = locked
				? `Unlock ${POP_COLORS[color].name.toLowerCase()} first`
				: soldOut ? 'You own every Roomba' : `Buy a ${POP_COLORS[color].name.toLowerCase()} Roomba (${cost} pops)`
			if (hover === shop.hoverText) return
			shop.hoverText = hover
			pointerEventsSystem.onPointerDown(
				{
					entity: shop.display.click,
					opts  : {
						button      : InputAction.IA_PRIMARY,
						hoverText   : hover,
						maxDistance : ShopSettings.RANGE,
						showFeedback: true,
					},
				},
				() => tryBuy(color)
			)
		})
	}


	// MARK: updateSell
	/**
	 * Offers F to sell one of the local player's Roombas of `color` at its
	 * display while they own one, for `refund` pops. Writes only on change.
	 */
	function updateSell(
		shop  : ShopView,
		color : number,
		refund: number
	): void {
		const has  = getOwnedOfColor(color) > 0
		const text = has ? `Sell a ${POP_COLORS[color].name.toLowerCase()} Roomba (+${refund} pops)` : ''
		if (text === shop.sellText) return
		shop.sellText = text

		pointerEventsSystem.removeOnPointerUp(shop.display.click)
		if (!has) return
		pointerEventsSystem.onPointerUp(
			{
				entity: shop.display.click,
				opts  : {
					button      : InputAction.IA_SECONDARY,
					hoverText   : text,
					maxDistance : ShopSettings.RANGE,
					showFeedback: true,
				},
			},
			() => trySell(color)
		)
	}


	// MARK: applyShopLook
	/** Shows a colour's display Roomba for sale, or see-through and padlocked with a grey label while the colour is locked. */
	function applyShopLook(
		shop  : ShopView,
		color : number,
		locked: boolean
	): void {
		RoombaCounter.setLocked(color, locked)
		TextShape.getMutable(shop.display.label).textColor = locked ? LOCKED_COLOR : popColor(color)
	}


	// MARK: tryBuy
	/** Asks the server for a Roomba of `color`, or explains why not. */
	function tryBuy(color: number): void {
		const name = POP_COLORS[color].name
		if (color >= BubbleField.getLocalUnlocked()) {
			Tanks.showHint(`Unlock ${name.toLowerCase()} before buying its Roomba`, HINT_COLOR)
			return
		}
		if (getOwnedCount() >= getLocalCap()) {
			Tanks.showHint(`You already have ${getLocalCap()} Roombas`, HINT_COLOR)
			return
		}

		const cost    = getNextCost()
		const carried = sumCounts(BubbleField.getCarried(getPlayer()?.userId))
		if (carried < cost) {
			Tanks.showHint(`A Roomba costs ${cost} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasBuy(color)
		const shop = shops[color]
		if (shop) ScreenParticles.spendTo(shop.display.anchor, cost)
		Tanks.showHint(`${name} Roomba bought!`, popColor(color))
	}


	// MARK: trySell
	/** Asks the server to sell a Roomba of `color`, or explains why not. */
	function trySell(color: number): void {
		const name = POP_COLORS[color].name
		if (getOwnedOfColor(color) === 0) {
			Tanks.showHint(`You have no ${name.toLowerCase()} Roomba to sell`, HINT_COLOR)
			return
		}

		const refund = getRoombaRefund(getOwnedCount())
		if (BubbleField.getLocalRoom() < refund) {
			Tanks.showHint(`Make room in your backpack first - selling gives ${refund} pops`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasSell(color)
		const shop   = shops[color]
		const screen = shop ? ScreenParticles.worldToScreen(shop.display.anchor) : null
		if (screen !== null) ScreenParticles.burst(screen)
		Tanks.showHint(`${name} Roomba sold for ${refund} pops`, popColor(color))
	}


	// MARK: updateSpeedShop
	/**
	 * Shows the local player's next Roomba speed rank, its price and the
	 * part it adds on the speed computer. Writes only on change.
	 */
	function updateSpeedShop(): void {
		if (speedShop === null) return
		const shop  = speedShop
		const rank  = speedRankOf(getPlayer()?.userId)
		const text  = getOwnedCount() === 0
			? 'ROOMBA SPEED\nbuy a Roomba first'
			: rank >= RS.MAX_SPEED_RANK
				? `ROOMBA SPEED\n${RS.MAX_SPEED_RANK} / ${RS.MAX_SPEED_RANK}\nmaxed`
				: `ROOMBA SPEED ${rank + 1} / ${RS.MAX_SPEED_RANK}\n${getRoombaSpeedCost(rank)} pops\nadds ${ROOMBA_KIT_PARTS[rank]}`
		if (text === shop.shown) return
		shop.shown = text
		TextShape.getMutable(shop.computer.label).text = text
		pointerEventsSystem.onPointerDown(
			{
				entity: shop.computer.model,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : text.replace(/\n/g, '  ·  '),
					maxDistance : ShopSettings.RANGE,
					showFeedback: true,
				},
			},
			() => trySpeed()
		)
	}


	// MARK: trySpeed
	/** Asks the server for the next Roomba speed rank, or explains why not. */
	function trySpeed(): void {
		if (getOwnedCount() === 0) {
			Tanks.showHint('Buy a Roomba before upgrading its speed', HINT_COLOR)
			return
		}
		const rank = speedRankOf(getPlayer()?.userId)
		if (rank >= RS.MAX_SPEED_RANK) {
			Tanks.showHint('Your Roombas are as fast as they get', HINT_COLOR)
			return
		}

		const cost    = getRoombaSpeedCost(rank)
		const carried = sumCounts(BubbleField.getCarried(getPlayer()?.userId))
		if (carried < cost) {
			Tanks.showHint(`That upgrade costs ${cost} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasUpgrade()
		if (speedShop !== null) ScreenParticles.spendTo(getComputerScreenPosition(speedShop.computer), cost)
		const speed = Math.round(getRoombaSpeed(rank + 1) / getRoombaSpeed(0) * 100)
		Tanks.showHint(`Roombas got ${ROOMBA_KIT_PARTS[rank]}! Now ${speed}% speed`, SPEED_COLOR)
	}


	// MARK: updateLightsShop
	/**
	 * Shows whether the local player has Roomba lights, or their price, on
	 * the lights computer. Writes only on change.
	 */
	function updateLightsShop(): void {
		if (lightsShop === null) return
		const shop = lightsShop
		const text = hasLights(getPlayer()?.userId)
			? 'ROOMBA LIGHTS\nowned'
			: getOwnedCount() === 0
				? 'ROOMBA LIGHTS\nbuy a Roomba first'
				: `ROOMBA LIGHTS\n${RS.LIGHTS_COST} pops\nlight up in their pop colour`
		if (text === shop.shown) return
		shop.shown = text
		TextShape.getMutable(shop.computer.label).text = text
		pointerEventsSystem.onPointerDown(
			{
				entity: shop.computer.model,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : text.replace(/\n/g, '  ·  '),
					maxDistance : ShopSettings.RANGE,
					showFeedback: true,
				},
			},
			() => tryLights()
		)
	}


	// MARK: tryLights
	/** Asks the server for Roomba lights, or explains why not. */
	function tryLights(): void {
		if (hasLights(getPlayer()?.userId)) {
			Tanks.showHint('Your Roombas already have lights', HINT_COLOR)
			return
		}
		if (getOwnedCount() === 0) {
			Tanks.showHint('Buy a Roomba before giving it lights', HINT_COLOR)
			return
		}

		const cost    = RS.LIGHTS_COST
		const carried = sumCounts(BubbleField.getCarried(getPlayer()?.userId))
		if (carried < cost) {
			Tanks.showHint(`Roomba lights cost ${cost} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasLights()
		if (lightsShop !== null) ScreenParticles.spendTo(getComputerScreenPosition(lightsShop.computer), cost)
		PopAudio.playUnlock()
		Tanks.showHint('Roombas got lights! They now glow in the colour of their pops', LIGHTS_COLOR)
	}


	// MARK: speedRankOf
	/** A player's Roomba speed rank, 0 when unknown. */
	function speedRankOf(userId: string | undefined): number {
		if (!userId) return 0
		return ComponentStore.getOrNull(PlayerBubbleStats, userId)?.roombaSpeedRank ?? 0
	}


	// MARK: popColor
	function popColor(color: number): Color4 {
		return Color4.fromHexString(`${POP_COLORS[color % POP_COLORS.length].hex}ff`)
	}
}
