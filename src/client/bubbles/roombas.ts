import { Billboard, BillboardMode, ColliderLayer, EasingFunction, engine, Entity, Font, InputAction, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform, Tween, TweenLoop, TweenSequence } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { SharedRoombas } from 'src/shared/components/definitions/shared.roombas'
import { FONT_AWESOME_SOLID, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { getRoombaCap, getRoombaCost, getRoombaRefund, getRoombaSpeed, getRoombaSpeedCost, roombaKickLanding, RoombaSettings as RS } from 'src/shared/gadgets'
import { ROOMBA_SPEED_SPOT, RoombaCounterSettings, SHOP_DOOR, ShopSettings } from 'src/shared/shop'
import { sumCounts } from 'src/shared/tanks'
import type { NotifyRoombasCollectPayload } from 'src/shared/types/shared-types'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { timers } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'
import { userProfileCache } from 'src/shared/utils/userProfileCache'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { createShopComputer, getComputerScreenPosition, setComputerScreenColor, setShopComputerVisible, ShopComputer } from 'src/client/bubbles/computerScreen'
import { DustSprites } from 'src/client/bubbles/dustSprites'
import { applyRingMaterial } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { CounterDisplay, RoombaCounter } from 'src/client/bubbles/roombaCounter'
import { createRoombaKit, ROOMBA_KIT_PARTS, RoombaKit, setRoombaKitRank } from 'src/client/bubbles/roombaKit'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


type RoombaView = {
	/** Moves and hops; the body, lid, portrait, intake, hit and bang sit under it. */
	root          : Entity
	body          : Entity
	lid           : Entity
	portrait      : Entity
	intake        : Entity
	/** Invisible click sphere, so a Roomba is easy to kick. */
	hit           : Entity
	kit           : RoombaKit
	/** The glowing base band, while the owner has Roomba lights. */
	lights        : Entity[]
	x             : number
	z             : number
	heading       : number
	targetX       : number
	targetZ       : number
	targetH       : number
	owner         : string
	color         : number
	/** True while the Kick prompt is on this Roomba. */
	kickable      : boolean
	/** Exclamation mark above the portrait while a kick is showing. */
	bang          : Entity
	bangUntil     : number
	/** Height above the floor during a kick. Zero when it is not jumping. */
	hop           : number
	/** Last synced kick count. A change means the server accepted a kick. */
	kicks         : number
	followFromX   : number
	followFromZ   : number
	followFromH   : number
	followToX     : number
	followToZ     : number
	followToH     : number
	followStarted : number
	followDuration: number
	/** Owner's name above the portrait, for every player. */
	nameTag       : Entity
	nameShown     : string
	nameCheckAt   : number
	/** Gold ring and chevron on the local player's own Roombas. Null until the local player is known. */
	ownMarks      : Entity[] | null
	/** The local purchase intro while it plays, or null. */
	delivery      : Delivery | null
	/** Tall beam from `locate`, or null. */
	beam          : Entity | null
	beamUntil     : number
}


/**
 * The local intro for a Roomba the local player just bought: it hops off
 * the counter, waits a beat under a banner, then dashes out of the shop
 * door to where the server already has it, just outside. Only the buyer
 * sees this; the server and other players have it outside the door.
 */
type Delivery = {
	started : number
	lastStep: number
	fromX   : number
	fromY   : number
	fromZ   : number
	landX   : number
	landZ   : number
	landed  : boolean
	/** When the next dust puff of the trail may appear, in milliseconds. */
	nextPuff: number
	label   : Entity | null
}


type PendingKick = {
	x      : number
	z      : number
	heading: number
	/** Drop the prediction after this, if the server never confirms it. */
	until  : number
	/** Ignore another click until this, matching the server cooldown. */
	readyAt: number
}


type KickFlight = {
	fromX   : number
	fromZ   : number
	fromH   : number
	toX     : number
	toZ     : number
	toH     : number
	started : number
	duration: number
	landed  : boolean
	effects : boolean
	/** When the next trail cloud may appear, in milliseconds. */
	nextPuff: number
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
	kicks  : number
}


// MARK: Vars
const BODY_HEIGHT     = 0.22
const LID_HEIGHT      = 0.06
const PORTRAIT_SIZE   = 0.55
const PORTRAIT_Y      = BODY_HEIGHT + LID_HEIGHT + 0.08 + PORTRAIT_SIZE / 2
const TO_OWNER_MS     = 900
const TO_OWNER_MAX    = 6
const BODY_COLOR      = Color4.fromHexString('#2b2f38ff')
const LOCKED_COLOR    = Color4.create(0.35, 0.37, 0.4, 1)
const HINT_COLOR      = Color4.fromHexString('#ff4d4dff')
const SPEED_COLOR     = Color4.fromHexString('#ffd23dff')
const LIGHTS_COLOR    = Color4.fromHexString('#fff27cff')
// Roomba lights: a glowing band wrapped round the base of the body, a little wider than it
const LIGHT_BAND      = Vector3.create(RS.SIZE + 0.06, 0.07, RS.SIZE + 0.06)
const LIGHT_BAND_AT   = Vector3.create(0, -BODY_HEIGHT / 2 + 0.05, 0)
const LIGHT_GLOW      = 3
/** Centre of the click sphere, above the floor so a standing look hits it. */
const HIT_LIFT        = 0.9
/** How long a full-length kick takes to travel, in milliseconds. */
const KICK_FLIGHT_MS  = 900
/** How long the exclamation mark stays up, in milliseconds. */
const BANG_MS         = 700
/** Size of the exclamation mark. 1 is the size it was drawn at. */
const BANG_SCALE      = 1
/** How long a local landing waits for the server before giving up. */
const KICK_PREDICT_MS = 1500
/** Trail clouds start once the Roomba is this far above its usual height. */
const PUFF_MIN_HOP    = 0.25
const BANG_COLOR      = Color4.fromHexString('#ffe566ff')
/** Local offsets from the root, which sits at the centre of the body. */
const LID_AT          = Vector3.create(0, BODY_HEIGHT / 2 + LID_HEIGHT / 2, 0)
const PORTRAIT_AT     = Vector3.create(0, PORTRAIT_Y - BODY_HEIGHT / 2, 0)
const INTAKE_AT       = Vector3.create(0, BODY_HEIGHT / 2 - BS.ZOOM_TARGET_LIFT, 0)
const HIT_AT          = Vector3.create(0, HIT_LIFT - BODY_HEIGHT / 2, 0)
const BANG_AT_Y       = PORTRAIT_Y - BODY_HEIGHT / 2 + PORTRAIT_SIZE * 0.55
/** Skip a follow tween when the snapshot barely moved. */
const FOLLOW_EPS      = 0.005
// Ownership: the local player's own Roombas get a gold ring and a bobbing chevron
const OWN_COLOR       = Color4.fromHexString('#ffc93cff')
const OWN_RING_SIZE   = 1.5
const OWN_RING_AT     = Vector3.create(0, -BODY_HEIGHT / 2 + 0.02, 0)
const OWN_RING_GLOW   = 2.2
const FLAT            = Quaternion.fromEulerDegrees(90, 0, 0)
const NAME_AT         = Vector3.create(0, PORTRAIT_AT.y + PORTRAIT_SIZE / 2 + 0.16, 0)
const NAME_FONT_SIZE  = 1.2
const NAME_COLOR      = Color4.fromHexString('#f4f7fbff')
const NAME_CHECK_MS   = 1000
const CHEVRON_GLYPH   = '\uf078'
const CHEVRON_AT      = Vector3.create(0, NAME_AT.y + 0.42, 0)
const CHEVRON_BOB     = 0.18
const CHEVRON_BOB_MS  = 600
const CHEVRON_SIZE    = 2.4
// Purchase intro (local only)
/** A buy counts as ours when its Roomba shows up within this long. */
const DELIVERY_CLAIM_MS = 6000
const DELIVERY_HOP_MS   = 800
const DELIVERY_ARC      = 1.2
const DELIVERY_PAUSE_MS = 500
/** Dash speed out of the shop, metres per second. */
const DELIVERY_SPEED    = 16
const DELIVERY_PUFF_MS  = 60
const DELIVERY_HINT_MS  = 5000
const DELIVERY_TURN     = 10
/** Lands this far in front of the counter, on the shop floor. */
const DELIVERY_LAND_GAP = 2.2
const DELIVERY_LABEL_AT = Vector3.create(0, CHEVRON_AT.y + 0.6, 0)
/** The doorway shot: hop, beat and dash, about 26 m at `DELIVERY_SPEED`, plus a short hold. */
const DELIVERY_SHOT_MS  = 3400
const DELIVERY_SKIP_HOLD_S = 0.65
const DELIVERY_CONFETTI = 40
// Locate beam, from the Roomba tally
const BEAM_MS         = 5000
const BEAM_HEIGHT     = 40
const BEAM_WIDTH      = 0.25
const BEAM_COLOR      = Color4.create(1, 0.79, 0.24, 0.45)


/**
 * Roomba shops and Roomba models. At the Roomba counter (`RoombaCounter`)
 * a display Roomba per colour sells Roombas of that colour for pops from
 * the backpack (E; the server checks everything), once the colour is
 * unlocked, and buys one back (F) for half the latest price, paid in pops
 * of its colour. Each label ends the colour's name with how many of that
 * colour the player owns. While they own one, it also says to press F to
 * sell it. The price doubles with each Roomba the local player owns,
 * of any colour, so every display shows their own next price. Each Roomba's
 * lid glows in its colour; with Roomba lights (the seventh upgrade at the
 * Roomba computer) each also gets a band round its base glowing in its colour.
 * Roombas follow `SharedRoombas`, tweening from one snapshot to the next. When one picks
 * pops up they fly into it, and for the local player's own Roombas a few
 * then fly on to the player, since they land in the backpack.
 * Another player's Roomba shows a left-click Kick prompt. The kick plays
 * from where that Roomba is: it arcs to the landing, a dust ring faces
 * the camera at the kick and again where it stops, a few dust clouds stay
 * behind in the air, an exclamation mark pops up, and a droid bark comes
 * from it. The same punt plays for everyone once the server has checked
 * `REQUEST_ROOMBAS_KICK`.
 * Every Roomba shows its owner's name above the portrait; the local
 * player's own also get a gold floor ring and a bobbing gold chevron.
 * When the local player buys one, only they see it hop off the counter
 * under a "Your ... Roomba!" banner and dash out of the shop door with a
 * dust trail (`Delivery`), watched by a short camera shot from the doorway.
 * The server spawns bought Roombas just outside the door.
 */
export namespace Roombas {

	const views        = new Map<number, RoombaView>()
	const pendingKicks = new Map<number, PendingKick>()
	const flights      = new Map<number, KickFlight>()
	const shops        : ShopView[] = []
	let latest         : RoombaState[] = []
	let speedShop      : SpeedShopView | null = null
	let counterShown   = true
	/** The local player's last buy, until its Roomba shows up. */
	let pendingBuy     : { color: number, at: number } | null = null
	let upgradesShown  = true
	let didInit        = false


	// MARK: init
	/**
	 * Builds the shop computers, follows `SharedRoombas` and starts the system.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		DustSprites.init()
		for (let color = 0; color < POP_COLORS.length; color++) shops.push(createShop(color))
		speedShop = { computer: createShopComputer(ROOMBA_SPEED_SPOT, SPEED_COLOR), shown: '' }
		setComputerScreenColor(speedShop.computer, SPEED_COLOR, 1.2)
		setCounterVisible(false)
		setUpgradeVisible(false)
		ComponentStore.onChange(SharedRoombas, (data) => {
			latest = (data?.roombas ?? []).map((roomba) => ({ ...roomba }))
		})
		engine.addSystem(update, undefined, 'Roombas.update')
	}


	// MARK: setCounterVisible
	/**
	 * Shows or hides the Roomba counter for the local player.
	 */
	export function setCounterVisible(shown: boolean): void {
		if (counterShown === shown) return
		counterShown = shown
		RoombaCounter.setVisible(shown)
		if (!shown) {
			for (const shop of shops) {
				shop.labelText = ''
				shop.hoverText = ''
				shop.sellText  = ''
			}
			return
		}
		updateShops()
	}


	// MARK: setUpgradeVisible
	/**
	 * Shows or hides the Roomba upgrade computer for the local player.
	 */
	export function setUpgradeVisible(shown: boolean): void {
		if (speedShop === null || upgradesShown === shown) return
		upgradesShown = shown
		setShopComputerVisible(speedShop.computer, shown)
	}


	// MARK: getOwnedCount
	/**
	 * How many Roombas the local player owns, of every colour.
	 */
	export function getOwnedCount(): number {
		const userId = getLocalUserId()
		let count = 0
		for (const roomba of latest) if (isSameUserId(roomba.owner, userId)) count += 1
		return count
	}


	// MARK: getOwnedOfColor
	/**
	 * How many Roombas of `color` the local player owns.
	 */
	export function getOwnedOfColor(color: number): number {
		const userId = getLocalUserId()
		let count = 0
		for (const roomba of latest) if (roomba.color === color && isSameUserId(roomba.owner, userId)) count += 1
		return count
	}


	// MARK: getNextCost
	/**
	 * Price of the local player's next Roomba of this colour.
	 */
	export function getNextCost(color: number): number {
		return getRoombaCost(getOwnedOfColor(color), color)
	}


	// MARK: handleCollect
	/**
	 * A Roomba took pops: they fly into it, and for the local player's own
	 * Roomba a few fly on to the player.
	 */
	export function handleCollect(data: NotifyRoombasCollectPayload): void {
		const view = views.get(data.roombaId)
		// During the intro the model is still on its way, so the pops just float off
		if (view?.delivery) {
			BubbleField.handleRoombaCollect(data, null)
			return
		}
		BubbleField.handleRoombaCollect(data, view?.intake ?? null)
		if (!view || !isSameUserId(view.owner, getLocalUserId())) return

		const count = Math.min(data.ids.length, TO_OWNER_MAX)
		timers.setTimeout(() => {
			BubbleField.launchFlights(view.color, view.x, BS.FLOOR_Y + BODY_HEIGHT + 0.2, view.z, engine.PlayerEntity, count, 300, TO_OWNER_MS, false, 0.3)
		}, 350)
	}


	// MARK: update
	function update(): void {
		if (counterShown) updateShops()
		if (upgradesShown) updateSpeedShop()

		const seen = new Set<number>()
		const now  = Date.now()
		for (const roomba of latest) {
			seen.add(roomba.id)
			let view = views.get(roomba.id)
			if (!view) {
				view = createRoomba(roomba.owner, roomba.color, roomba.x, roomba.z, roomba.heading, roomba.kicks)
				views.set(roomba.id, view)
				claimDelivery(view, now)
			}
			const kicked = roomba.kicks !== view.kicks
			view.kicks   = roomba.kicks
			view.targetX = roomba.x
			view.targetZ = roomba.z
			view.targetH = roomba.heading
			syncKickTarget(view, roomba.id)
			if (view.delivery) stepDelivery(view, now)
			else {
				const pending = holdPendingKick(roomba.id, kicked, view, now)
				followKick(view, roomba.id, roomba.x, roomba.z, roomba.heading, pending, kicked)
				if (stepKick(view, roomba.id, now)) placeRoomba(view)
				else followRoomba(view, now)
			}
			syncOwnMarks(view)
			syncNameTag(view, now)
			stepBeam(view, now)
			syncKit(view)
			setRoombaKitRank(view.kit, speedRankOf(view.owner), BODY_HEIGHT)
			setLights(view, hasLights(view.owner))
			stepBang(view, now)
		}

		for (const [id, view] of views) {
			if (seen.has(id)) continue
			pointerEventsSystem.removeOnPointerDown(view.hit)
			stopFollow(view)
			engine.removeEntityWithChildren(view.root)
			views.delete(id)
			pendingKicks.delete(id)
			flights.delete(id)
		}
	}


	// MARK: followRoomba
	/**
	 * Advances the snapshot tween clock, and starts a new tween when the
	 * target changes. The renderer moves the root and turns the body.
	 */
	function followRoomba(
		view: RoombaView,
		now : number
	): void {
		stepFollow(view, now)
		if (view.followToX === view.targetX && view.followToZ === view.targetZ && view.followToH === view.targetH) return
		startFollow(view, now)
	}


	// MARK: startFollow
	/**
	 * Tweens a Roomba from where it is to the latest snapshot, over one sync
	 * interval. A tiny move is written at once, with no tween.
	 */
	function startFollow(
		view: RoombaView,
		now : number
	): void {
		const fromX = view.x
		const fromZ = view.z
		const fromH = view.heading
		const toX   = view.targetX
		const toZ   = view.targetZ
		const toH   = view.targetH
		const dx    = toX - fromX
		const dz    = toZ - fromZ
		const turn  = wrapTurn(toH - fromH)

		view.followFromX    = fromX
		view.followFromZ    = fromZ
		view.followFromH    = fromH
		view.followToX      = toX
		view.followToZ      = toZ
		view.followToH      = toH
		view.followStarted  = now
		view.followDuration = RS.SYNC_INTERVAL_MS
		view.hop            = 0
		stopFollow(view)
		placeRoomba(view)

		if (dx * dx + dz * dz < FOLLOW_EPS * FOLLOW_EPS && Math.abs(turn) < FOLLOW_EPS) {
			view.x       = toX
			view.z       = toZ
			view.heading = toH
			placeRoomba(view)
			return
		}

		view.followDuration = RS.SYNC_INTERVAL_MS
		const duration      = RS.SYNC_INTERVAL_MS
		if (dx * dx + dz * dz >= FOLLOW_EPS * FOLLOW_EPS) {
			Tween.createOrReplace(view.root, {
				mode          : Tween.Mode.Move({
					start: Vector3.create(fromX, BS.FLOOR_Y + BODY_HEIGHT / 2, fromZ),
					end  : Vector3.create(toX, BS.FLOOR_Y + BODY_HEIGHT / 2, toZ),
				}),
				duration      : duration,
				easingFunction: EasingFunction.EF_LINEAR,
				currentTime   : 0,
				playing       : true,
			})
		} else if (Tween.has(view.root)) {
			Tween.deleteFrom(view.root)
		}

		if (Math.abs(turn) >= FOLLOW_EPS) {
			Tween.createOrReplace(view.body, {
				mode          : Tween.Mode.Rotate({
					start: Quaternion.fromEulerDegrees(0, (fromH * 180) / Math.PI, 0),
					end  : Quaternion.fromEulerDegrees(0, ((fromH + turn) * 180) / Math.PI, 0),
				}),
				duration      : duration,
				easingFunction: EasingFunction.EF_LINEAR,
				currentTime   : 0,
				playing       : true,
			})
		} else if (Tween.has(view.body)) {
			Tween.deleteFrom(view.body)
		}
	}


	// MARK: stepFollow
	/** Keeps the gameplay pose on the same line as the snapshot tween. */
	function stepFollow(
		view: RoombaView,
		now : number
	): void {
		if (view.followDuration <= 0) return

		const t    = Math.min(1, (now - view.followStarted) / view.followDuration)
		const turn = wrapTurn(view.followToH - view.followFromH)
		view.x       = view.followFromX + (view.followToX - view.followFromX) * t
		view.z       = view.followFromZ + (view.followToZ - view.followFromZ) * t
		view.heading = view.followFromH + turn * t
		view.hop     = 0
		if (t >= 1) stopFollow(view)
	}


	// MARK: stopFollow
	/** Drops the snapshot tweens so a kick or a removal can write the pose. */
	function stopFollow(view: RoombaView): void {
		if (Tween.has(view.root)) Tween.deleteFrom(view.root)
		if (Tween.has(view.body)) Tween.deleteFrom(view.body)
		view.followDuration = 0
	}


	// MARK: wrapTurn
	/** Shortest signed turn from one heading to another, in radians. */
	function wrapTurn(turn: number): number {
		while (turn > Math.PI) turn -= Math.PI * 2
		while (turn < -Math.PI) turn += Math.PI * 2
		return turn
	}


	// MARK: placeRoomba
	/** Writes a Roomba root and heading. Children keep their local offsets. */
	function placeRoomba(view: RoombaView): void {
		const root      = Transform.getMutable(view.root)
		root.position   = Vector3.create(view.x, BS.FLOOR_Y + BODY_HEIGHT / 2 + view.hop, view.z)
		Transform.getMutable(view.body).rotation = Quaternion.fromEulerDegrees(0, (view.heading * 180) / Math.PI, 0)
		syncKit(view)
	}


	// MARK: syncKit
	/** Turns the kit with the body so stripes, the spoiler and lights keep facing forward. */
	function syncKit(view: RoombaView): void {
		Transform.getMutable(view.kit.root).rotation = Transform.get(view.body).rotation
	}


	// MARK: holdPendingKick
	/**
	 * Keeps a local kick on its landing until the server's kick count goes up
	 * (`confirmed`), or the wait runs out (`rejected`).
	 */
	function holdPendingKick(
		id    : number,
		kicked: boolean,
		view  : RoombaView,
		now   : number
	): 'none' | 'held' | 'confirmed' | 'rejected' {
		const pending = pendingKicks.get(id)
		if (!pending) return 'none'

		if (kicked) {
			pendingKicks.delete(id)
			return 'confirmed'
		}
		if (now >= pending.until) {
			pendingKicks.delete(id)
			return 'rejected'
		}

		view.targetX = pending.x
		view.targetZ = pending.z
		view.targetH = pending.heading
		return 'held'
	}


	// MARK: followKick
	/**
	 * Starts a punt from where the Roomba is when the server's kick count went
	 * up, or keeps one already playing. Any other jump, however long (a lag
	 * spike, say), is left to the normal follow tween. A rejected local kick
	 * slides back without the dust, the mark or the bark.
	 */
	function followKick(
		view   : RoombaView,
		id     : number,
		x      : number,
		z      : number,
		heading: number,
		pending: 'none' | 'held' | 'confirmed' | 'rejected',
		kicked : boolean
	): void {
		const flight = flights.get(id)
		if (pending === 'confirmed' && flight) {
			flight.toX = x
			flight.toZ = z
			flight.toH = heading
			return
		}
		if (pending === 'rejected') {
			aimFlight(view, id, x, z, heading, false)
			return
		}
		if (flight) return

		if (kicked && pending === 'none') aimFlight(view, id, x, z, heading, true)
	}


	// MARK: aimFlight
	/**
	 * Arcs a Roomba from its current spot to a landing. The first call with
	 * effects plays the dust, the exclamation mark and the bark. A later call
	 * only changes where it is going.
	 */
	function aimFlight(
		view   : RoombaView,
		id     : number,
		toX    : number,
		toZ    : number,
		toH    : number,
		effects: boolean
	): void {
		const existing = flights.get(id)
		if (existing) {
			existing.fromX    = view.x
			existing.fromZ    = view.z
			existing.fromH    = view.heading
			existing.toX      = toX
			existing.toZ      = toZ
			existing.toH      = toH
			existing.started  = Date.now()
			existing.landed   = false
			existing.nextPuff = Date.now()
			const dist        = Math.hypot(toX - view.x, toZ - view.z)
			existing.duration = Math.max(140, KICK_FLIGHT_MS * Math.min(1, dist / RS.KICK_DISTANCE))
			stopFollow(view)
			if (!effects) {
				existing.effects = false
				view.bangUntil   = 0
			}
			return
		}

		flights.set(id, {
			fromX   : view.x,
			fromZ   : view.z,
			fromH   : view.heading,
			toX     : toX,
			toZ     : toZ,
			toH     : toH,
			started : Date.now(),
			duration: KICK_FLIGHT_MS,
			landed  : false,
			effects : effects,
			nextPuff: Date.now(),
		})
		stopFollow(view)
		if (!effects) return

		DustSprites.playRing(view.x, view.z)
		view.bangUntil = Date.now() + BANG_MS
		PopAudio.playKick(view.x, BS.FLOOR_Y + 0.6, view.z)
	}


	// MARK: stepKick
	/**
	 * Advances a punt. While it is in the air it leaves a few dust clouds
	 * behind. At the end of one that everyone should see, the dust ring plays
	 * again where the Roomba stops. Returns whether a punt is running.
	 */
	function stepKick(
		view: RoombaView,
		id  : number,
		now : number
	): boolean {
		const flight = flights.get(id)
		if (!flight) return false

		const t     = Math.min(1, (now - flight.started) / flight.duration)
		const along = t * t * (3 - 2 * t)
		view.x   = flight.fromX + (flight.toX - flight.fromX) * along
		view.z   = flight.fromZ + (flight.toZ - flight.fromZ) * along
		view.hop = RS.KICK_ARC_HEIGHT * 4 * t * (1 - t)

		view.heading = flight.fromH + wrapTurn(flight.toH - flight.fromH) * Math.min(1, along * 1.6)

		if (t < 1) {
			if (flight.effects && view.hop >= PUFF_MIN_HOP && now >= flight.nextPuff) {
				flight.nextPuff = now + DustSprites.PUFF_EVERY_MS
				DustSprites.playPuff(view.x, BS.FLOOR_Y + BODY_HEIGHT / 2 + view.hop, view.z)
			}
			return true
		}

		view.x       = flight.toX
		view.z       = flight.toZ
		view.heading = flight.toH
		view.hop     = 0
		if (flight.effects && !flight.landed) DustSprites.playRing(flight.toX, flight.toZ)
		flights.delete(id)
		return false
	}


	// MARK: stepBang
	/** Pops the exclamation mark above the portrait, then tucks it away. */
	function stepBang(
		view: RoombaView,
		now : number
	): void {
		if (view.bangUntil === 0) return

		const transform = Transform.getMutable(view.bang)
		const left      = view.bangUntil - now
		if (left <= 0) {
			transform.scale = Vector3.Zero()
			view.bangUntil  = 0
			return
		}

		const t     = 1 - left / BANG_MS
		const pop   = t < 0.12 ? (t / 0.12) * 1.2 : t < 0.7 ? 1.2 - (t - 0.12) * 0.3 : Math.max(0, (1 - t) / 0.3)
		const scale = pop * BANG_SCALE
		transform.position = Vector3.create(0, BANG_AT_Y + t * 0.35, 0)
		transform.scale    = Vector3.create(scale, scale, scale)
	}


	// MARK: syncKickTarget
	/**
	 * Shows the left-click Kick prompt on another player's Roomba, on an
	 * invisible sphere. Own Roombas stay unclickable. Writes only on change.
	 */
	function syncKickTarget(
		view: RoombaView,
		id  : number
	): void {
		const kickable = isOtherOwner(view.owner)
		if (kickable === view.kickable) return
		view.kickable = kickable

		pointerEventsSystem.removeOnPointerDown(view.hit)
		if (!kickable) {
			MeshCollider.deleteFrom(view.hit)
			return
		}

		MeshCollider.setSphere(view.hit, ColliderLayer.CL_POINTER)
		pointerEventsSystem.onPointerDown(
			{
				entity: view.hit,
				opts  : {
					button      : InputAction.IA_POINTER,
					hoverText   : 'Kick',
					maxDistance : RS.KICK_RANGE,
					showFeedback: true,
				},
			},
			() => tryKick(id)
		)
	}


	// MARK: tryKick
	/**
	 * Punts another player's Roomba from where it is, then asks the server
	 * to check the same landing. A click during the cooldown is ignored.
	 */
	function tryKick(id: number): void {
		const view = views.get(id)
		if (!view || !isOtherOwner(view.owner)) return

		const now     = Date.now()
		const pending = pendingKicks.get(id)
		if (pending && now < pending.readyAt) return

		const dir = lookDirection()
		if (!dir) return
		const landing = roombaKickLanding(view.x, view.z, dir.x, dir.z)
		if (landing === null) return

		pendingKicks.set(id, {
			x      : landing.x,
			z      : landing.z,
			heading: landing.heading,
			until  : now + KICK_PREDICT_MS,
			readyAt: now + RS.KICK_COOLDOWN_MS,
		})
		view.targetX = landing.x
		view.targetZ = landing.z
		view.targetH = landing.heading
		aimFlight(view, id, landing.x, landing.z, landing.heading, true)
		placeRoomba(view)
		ClientMessaging.requestRoombasKick(id, dir.x, dir.z)
		console.log('Roombas: tryKick:', id, landing.x, landing.z)
	}


	// MARK: lookDirection
	/**
	 * Horizontal direction the camera is facing. Falls back to the body
	 * when the camera looks straight up or down.
	 */
	function lookDirection(): { x: number, z: number } | null {
		const camera   = Transform.getOrNull(engine.CameraEntity)
		const player   = Transform.getOrNull(engine.PlayerEntity)
		const rotation = camera?.rotation ?? player?.rotation
		if (!rotation) return null

		const forward = Vector3.rotate(Vector3.Forward(), rotation)
		let x         = forward.x
		let z         = forward.z
		let length    = Math.hypot(x, z)
		if (length < 0.05 && player) {
			const facing = Vector3.rotate(Vector3.Forward(), player.rotation)
			x      = facing.x
			z      = facing.z
			length = Math.hypot(x, z)
		}
		if (length < 0.01) return null
		return { x: x / length, z: z / length }
	}


	// MARK: isOtherOwner
	/** True when this Roomba belongs to someone other than the local player. */
	function isOtherOwner(owner: string): boolean {
		const userId = getLocalUserId()
		if (!userId) return false
		return !isSameUserId(owner, userId)
	}


	// MARK: createRoomba
	function createRoomba(
		owner  : string,
		color  : number,
		x      : number,
		z      : number,
		heading: number,
		kicks  : number
	): RoombaView {
		const accent = popColor(color)

		const root = engine.addEntity()
		Transform.create(root, { position: Vector3.create(x, BS.FLOOR_Y + BODY_HEIGHT / 2, z) })

		const body = engine.addEntity()
		Transform.create(body, {
			parent  : root,
			rotation: Quaternion.fromEulerDegrees(0, (heading * 180) / Math.PI, 0),
			scale   : Vector3.create(RS.SIZE, BODY_HEIGHT, RS.SIZE),
		})
		MeshRenderer.setBox(body)
		Material.setPbrMaterial(body, { albedoColor: BODY_COLOR, metallic: 0.4, roughness: 0.4, castShadows: false })

		// The lid glows in the colour of the pops this Roomba collects
		const lid = engine.addEntity()
		Transform.create(lid, { parent: root, position: Vector3.create(LID_AT.x, LID_AT.y, LID_AT.z), scale: Vector3.create(RS.SIZE * 0.6, LID_HEIGHT, RS.SIZE * 0.6) })
		MeshRenderer.setCylinder(lid, 0.5, 0.5)
		Material.setPbrMaterial(lid, {
			albedoColor      : accent,
			emissiveColor    : Color3.create(accent.r, accent.g, accent.b),
			emissiveIntensity: 1.5,
			castShadows      : false,
		})

		const portrait = engine.addEntity()
		Transform.create(portrait, {
			parent  : root,
			position: Vector3.create(PORTRAIT_AT.x, PORTRAIT_AT.y, PORTRAIT_AT.z),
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
		Transform.create(intake, { parent: root, position: Vector3.create(INTAKE_AT.x, INTAKE_AT.y, INTAKE_AT.z) })

		const hit = engine.addEntity()
		Transform.create(hit, {
			parent  : root,
			position: Vector3.create(HIT_AT.x, HIT_AT.y, HIT_AT.z),
			scale   : Vector3.create(RS.KICK_HIT_DIAMETER, RS.KICK_HIT_DIAMETER, RS.KICK_HIT_DIAMETER),
		})

		const bang = engine.addEntity()
		Transform.create(bang, { parent: root, scale: Vector3.Zero() })
		TextShape.create(bang, {
			text        : '!',
			fontSize    : 2,
			font        : Font.F_SANS_SERIF,
			textColor   : BANG_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(bang, { billboardMode: BillboardMode.BM_ALL })

		const nameTag = engine.addEntity()
		Transform.create(nameTag, { parent: root, position: NAME_AT })
		TextShape.create(nameTag, {
			text        : '',
			fontSize    : NAME_FONT_SIZE,
			font        : Font.F_SANS_SERIF,
			textColor   : NAME_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(nameTag, { billboardMode: BillboardMode.BM_Y })

		const kit = createRoombaKit(accent, root)
		Transform.getMutable(kit.root).rotation = Quaternion.fromEulerDegrees(0, (heading * 180) / Math.PI, 0)
		setRoombaKitRank(kit, speedRankOf(owner), BODY_HEIGHT)

		return {
			root, body, lid, portrait, intake, hit, kit, lights: [],
			x, z, heading, targetX: x, targetZ: z, targetH: heading,
			owner, color, kickable: false, bang, bangUntil: 0, hop: 0, kicks,
			followFromX: x, followFromZ: z, followFromH: heading,
			followToX: x, followToZ: z, followToH: heading,
			followStarted: 0, followDuration: 0,
			nameTag, nameShown: '', nameCheckAt: 0, ownMarks: null,
			delivery: null, beam: null, beamUntil: 0,
		}
	}


	// MARK: locate
	/**
	 * Lights a tall gold beam over each of the local player's Roombas of
	 * `color` for a few seconds, so they can be found from anywhere.
	 */
	export function locate(color: number): void {
		const now   = Date.now()
		let   found = 0
		for (const view of views.values()) {
			if (view.color !== color || isOtherOwner(view.owner)) continue
			found += 1
			view.beamUntil = now + BEAM_MS
			if (view.beam !== null) continue
			const beam = engine.addEntity()
			Transform.create(beam, {
				parent  : view.root,
				position: Vector3.create(0, BEAM_HEIGHT / 2, 0),
				scale   : Vector3.create(BEAM_WIDTH, BEAM_HEIGHT, BEAM_WIDTH),
			})
			MeshRenderer.setCylinder(beam, 0.5, 0.5)
			Material.setPbrMaterial(beam, {
				albedoColor      : BEAM_COLOR,
				emissiveColor    : Color3.create(BEAM_COLOR.r, BEAM_COLOR.g, BEAM_COLOR.b),
				emissiveIntensity: 2,
				transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
				castShadows      : false,
			})
			view.beam = beam
		}
		const name = POP_COLORS[color]?.name ?? ''
		if (found > 0) Tanks.showHint(`Your ${name.toLowerCase()} Roomba${found > 1 ? 's are' : ' is'} marked with a gold beam`, OWN_COLOR)
	}


	// MARK: stepBeam
	/** Takes a locate beam down once its time is up. */
	function stepBeam(
		view: RoombaView,
		now : number
	): void {
		if (view.beam === null || now < view.beamUntil) return
		engine.removeEntity(view.beam)
		view.beam = null
	}


	// MARK: syncNameTag
	/** Keeps the owner's name above the portrait, checked about once a second. */
	function syncNameTag(
		view: RoombaView,
		now : number
	): void {
		if (now < view.nameCheckAt) return
		view.nameCheckAt = now + NAME_CHECK_MS
		const name = userProfileCache.getCachedDisplayName(view.owner)
		if (name === view.nameShown) return
		view.nameShown = name
		const text = TextShape.getMutable(view.nameTag)
		text.text      = name
		text.textColor = isOtherOwner(view.owner) ? NAME_COLOR : OWN_COLOR
	}


	// MARK: syncOwnMarks
	/**
	 * Gives the local player's own Roombas a gold ring on the floor and a
	 * gold chevron bobbing over the name. Decided once, when the local
	 * player is known. Emissive only, no light source.
	 */
	function syncOwnMarks(view: RoombaView): void {
		if (view.ownMarks !== null) return
		const userId = getLocalUserId()
		if (!userId) return
		if (!isSameUserId(view.owner, userId)) {
			view.ownMarks = []
			return
		}

		const ring = engine.addEntity()
		Transform.create(ring, {
			parent  : view.root,
			position: OWN_RING_AT,
			rotation: FLAT,
			scale   : Vector3.create(OWN_RING_SIZE, OWN_RING_SIZE, 1),
		})
		MeshRenderer.setPlane(ring)
		applyRingMaterial(ring, OWN_COLOR, OWN_RING_GLOW)

		const chevron = engine.addEntity()
		Transform.create(chevron, { parent: view.root, position: CHEVRON_AT })
		TextShape.create(chevron, {
			text        : CHEVRON_GLYPH,
			fontSize    : CHEVRON_SIZE,
			font        : Font.F_SANS_SERIF,
			fontSrc     : FONT_AWESOME_SOLID,
			textColor   : OWN_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(chevron, { billboardMode: BillboardMode.BM_Y })
		Tween.create(chevron, {
			mode          : Tween.Mode.Move({
				start: CHEVRON_AT,
				end  : Vector3.create(CHEVRON_AT.x, CHEVRON_AT.y + CHEVRON_BOB, CHEVRON_AT.z),
			}),
			duration      : CHEVRON_BOB_MS,
			easingFunction: EasingFunction.EF_EASESINE,
		})
		TweenSequence.create(chevron, { sequence: [], loop: TweenLoop.TL_YOYO })

		view.ownMarks = [ring, chevron]
		syncNameTagColor(view)
	}


	// MARK: syncNameTagColor
	/** Forces the next name check, so the tag picks up the gold of the local player's own Roombas. */
	function syncNameTagColor(view: RoombaView): void {
		view.nameShown   = ''
		view.nameCheckAt = 0
	}


	// MARK: claimDelivery
	/**
	 * Starts the intro on a newly seen Roomba when it is the one the local
	 * player just bought.
	 */
	function claimDelivery(
		view: RoombaView,
		now : number
	): void {
		const buy = pendingBuy
		if (buy === null) return
		if (now - buy.at > DELIVERY_CLAIM_MS) {
			pendingBuy = null
			return
		}
		if (buy.color !== view.color || isOtherOwner(view.owner)) return
		pendingBuy = null
		startDelivery(view, now)
	}


	// MARK: startDelivery
	/**
	 * The new Roomba pops off its colour's display on the counter, under a
	 * "Your ... Roomba!" banner, with the unlock fanfare, while a short
	 * camera shot from the doorway watches it.
	 */
	function startDelivery(
		view: RoombaView,
		now : number
	): void {
		const anchor = shops[view.color]?.display.anchor
		const restY  = BS.FLOOR_Y + BODY_HEIGHT / 2
		const fromX  = anchor?.x ?? view.x
		const fromY  = anchor?.y ?? restY
		const fromZ  = anchor?.z ?? view.z
		const landX  = RoombaCounterSettings.COUNTER_X - RoombaCounterSettings.COUNTER_DEPTH / 2 - DELIVERY_LAND_GAP
		const landZ  = fromZ

		const name  = POP_COLORS[view.color].name
		const label = engine.addEntity()
		Transform.create(label, { parent: view.root, position: DELIVERY_LABEL_AT })
		TextShape.create(label, {
			text        : `Your ${name} Roomba!`,
			fontSize    : 2.4,
			font        : Font.F_SANS_SERIF,
			textColor   : OWN_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

		stopFollow(view)
		view.delivery = { started: now, lastStep: now, nextPuff: 0, fromX, fromY, fromZ, landX, landZ, landed: false, label }
		view.x       = fromX
		view.z       = fromZ
		view.hop     = fromY - restY
		view.heading = -Math.PI / 2
		placeRoomba(view)
		PopAudio.playUnlock()

		// Inside the doorway, looking back at the counter, so it zooms toward and past the camera
		const from = Vector3.create(SHOP_DOOR.x + 4, BS.FLOOR_Y + 2.2, SHOP_DOOR.z + 3)
		const at   = Vector3.create(landX, BS.FLOOR_Y + 0.8, landZ)
		UnlockCamera.playShot(from, at, DELIVERY_SHOT_MS, undefined, undefined, DELIVERY_SKIP_HOLD_S)
	}


	// MARK: stepDelivery
	/**
	 * Advances the intro: the hop off the counter, a beat on the shop
	 * floor, then a dash out of the door with a dust trail, ending where
	 * the server has it, just outside the door.
	 */
	function stepDelivery(
		view: RoombaView,
		now : number
	): void {
		const d = view.delivery
		if (d === null) return
		const dt    = Math.max(0, now - d.lastStep) / 1000
		d.lastStep  = now
		const t     = now - d.started
		const restY = BS.FLOOR_Y + BODY_HEIGHT / 2

		if (t < DELIVERY_HOP_MS) {
			const k = t / DELIVERY_HOP_MS
			view.x   = d.fromX + (d.landX - d.fromX) * k
			view.z   = d.fromZ + (d.landZ - d.fromZ) * k
			view.hop = (d.fromY - restY) * (1 - k) + DELIVERY_ARC * 4 * k * (1 - k)
			placeRoomba(view)
			return
		}

		if (!d.landed) {
			d.landed = true
			view.x   = d.landX
			view.z   = d.landZ
			view.hop = 0
			DustSprites.playRing(d.landX, d.landZ)
			const screen = ScreenParticles.worldToScreen(Vector3.create(d.landX, restY + 0.5, d.landZ))
			if (screen !== null) ScreenParticles.confetti(screen, DELIVERY_CONFETTI)
			const name = POP_COLORS[view.color].name.toLowerCase()
			Tanks.showHint(`Your Roomba collects ${name} pops and sends them to your backpack`, popColor(view.color), DELIVERY_HINT_MS)
		}

		if (t < DELIVERY_HOP_MS + DELIVERY_PAUSE_MS) {
			placeRoomba(view)
			return
		}

		if (d.label !== null) {
			engine.removeEntity(d.label)
			d.label = null
		}

		// Out of the door to the live target, which the server put just outside it
		const path = [
			{ x: d.landX, z: d.landZ },
			{ x: SHOP_DOOR.x + 2, z: SHOP_DOOR.z },
			{ x: view.targetX, z: view.targetZ },
		]
		let left = ((t - DELIVERY_HOP_MS - DELIVERY_PAUSE_MS) / 1000) * DELIVERY_SPEED
		for (let i = 1; i < path.length; i++) {
			const a   = path[i - 1]
			const b   = path[i]
			const len = Math.hypot(b.x - a.x, b.z - a.z)
			if (len < 0.001) continue
			if (left > len) {
				left -= len
				continue
			}
			const k    = left / len
			view.x     = a.x + (b.x - a.x) * k
			view.z     = a.z + (b.z - a.z) * k
			const want = Math.atan2(b.x - a.x, b.z - a.z)
			view.heading += wrapTurn(want - view.heading) * Math.min(1, dt * DELIVERY_TURN)
			if (now >= d.nextPuff) {
				d.nextPuff = now + DELIVERY_PUFF_MS
				DustSprites.playPuff(view.x, BS.FLOOR_Y + 0.15, view.z)
			}
			placeRoomba(view)
			return
		}
		finishDelivery(view)
	}


	// MARK: finishDelivery
	/** Hands the Roomba back to the snapshots where the server has it. */
	function finishDelivery(view: RoombaView): void {
		if (view.delivery?.label) engine.removeEntity(view.delivery.label)
		view.delivery       = null
		view.x              = view.targetX
		view.z              = view.targetZ
		view.heading        = view.targetH
		view.hop            = 0
		view.followFromX    = view.targetX
		view.followFromZ    = view.targetZ
		view.followFromH    = view.targetH
		view.followToX      = view.targetX
		view.followToZ      = view.targetZ
		view.followToH      = view.targetH
		view.followDuration = 0
		placeRoomba(view)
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
		return getRoombaCap(BubbleField.getPerks(getLocalUserId()))
	}


	// MARK: updateShops
	/**
	 * Shows the local player's next price on each unlocked colour's display,
	 * with how many of that colour they own on the first line. At the cap
	 * the price drops off and the count stays. Locked colours stay grey.
	 * A colour they own also says to press F to sell one. Writes only on change.
	 */
	function updateShops(): void {
		const owned    = getOwnedCount()
		const cap      = getLocalCap()
		const unlocked = BubbleField.getLocalUnlocked()
		const soldOut  = owned >= cap

		shops.forEach((shop, color) => {
			const colorOwned = getOwnedOfColor(color)
			const cost       = getRoombaCost(colorOwned, color)
			updateSell(shop, color, getRoombaRefund(colorOwned, color))

			const name       = POP_COLORS[color].name.toUpperCase()
			const lower      = POP_COLORS[color].name.toLowerCase()
			const locked     = color >= unlocked
			RoombaCounter.setDisplayVisible(color, !locked)
			if (locked) {
				shop.labelText = ''
				shop.hoverText = ''
				return
			}
			const canSell    = colorOwned > 0
			const sell       = canSell ? '\nPress F to sell' : ''
			const title      = `${name} ROOMBA`
			const ownedLine  = `${formatNumber(colorOwned)} owned`
			const text       = soldOut
				? `${ownedLine}\n${title}${sell}`
				: `${ownedLine}\n${title}\n${formatNumber(cost)} pops${sell}`
			if (text === shop.labelText) return

			shop.labelText = text
			TextShape.getMutable(shop.display.label).text = text
			if (shop.hoverText === '') applyShopLook(shop, color, false)

			const action = soldOut ? 'You own every Roomba' : `Buy a ${lower} Roomba (${formatNumber(cost)} pops)`
			const hover  = canSell ? `${action}  ·  Press F to sell a Roomba` : action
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
				() => { if (!ScreenStage.isCinematic()) tryBuy(color) }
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
		const has  = color < BubbleField.getLocalUnlocked() && getOwnedOfColor(color) > 0
		const text = has ? `Press F to sell a Roomba (+${formatNumber(refund)} pops)` : ''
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
	/** Shows a colour's display Roomba for sale. */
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
			Tanks.showHint(`You already have ${formatNumber(getLocalCap())} Roombas`, HINT_COLOR)
			return
		}

		const cost    = getNextCost(color)
		const carried = sumCounts(BubbleField.getCarried(getLocalUserId()))
		if (carried < cost) {
			Tanks.showHint(`A Roomba costs ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		pendingBuy = { color, at: Date.now() }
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

		const refund = getRoombaRefund(getOwnedOfColor(color), color)
		if (BubbleField.getLocalRoom() < refund) {
			Tanks.showHint(`Make room in your backpack first - selling gives ${formatNumber(refund)} pops`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasSell(color)
		const shop   = shops[color]
		const screen = shop ? ScreenParticles.worldToScreen(shop.display.anchor) : null
		if (screen !== null) ScreenParticles.burst(screen)
		Tanks.showHint(`${name} Roomba sold for ${formatNumber(refund)} pops`, popColor(color))
	}


	// MARK: updateSpeedShop
	/**
	 * Shows the local player's next Roomba upgrade on the upgrade computer:
	 * speed ranks one to six, then lights as number seven. Writes only on
	 * change.
	 */
	function updateSpeedShop(): void {
		if (speedShop === null) return
		const shop   = speedShop
		const rank   = speedRankOf(getLocalUserId())
		const lights = hasLights(getLocalUserId())
		const total  = RS.MAX_SPEED_RANK + 1
		const speed  = rank < RS.MAX_SPEED_RANK
		const text   = getOwnedCount() === 0
			? 'ROOMBA UPGRADE\nbuy a Roomba first'
			: speed
				? `ROOMBA UPGRADE ${formatNumber(rank + 1)} / ${formatNumber(total)}\n${formatNumber(getRoombaSpeedCost(rank))} pops\nadds ${ROOMBA_KIT_PARTS[rank]}`
				: lights
					? `ROOMBA UPGRADE\n${formatNumber(total)} / ${formatNumber(total)}\nmaxed`
					: `ROOMBA UPGRADE ${formatNumber(total)} / ${formatNumber(total)}\n${formatNumber(RS.LIGHTS_COST)} pops\nadds lights`
		if (text === shop.shown) return
		shop.shown = text
		TextShape.getMutable(shop.computer.label).text = text
		setComputerScreenColor(shop.computer, speed || getOwnedCount() === 0 ? SPEED_COLOR : LIGHTS_COLOR, 1.2)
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
			() => {
				if (ScreenStage.isCinematic()) return
				if (speedRankOf(getLocalUserId()) < RS.MAX_SPEED_RANK) trySpeed()
				else tryLights()
			}
		)
	}


	// MARK: trySpeed
	/** Asks the server for the next Roomba speed rank, or explains why not. */
	function trySpeed(): void {
		if (getOwnedCount() === 0) {
			Tanks.showHint('Buy a Roomba before upgrading its speed', HINT_COLOR)
			return
		}
		const rank = speedRankOf(getLocalUserId())
		if (rank >= RS.MAX_SPEED_RANK) {
			Tanks.showHint('Your Roombas are as fast as they get', HINT_COLOR)
			return
		}

		const cost    = getRoombaSpeedCost(rank)
		const carried = sumCounts(BubbleField.getCarried(getLocalUserId()))
		if (carried < cost) {
			Tanks.showHint(`That upgrade costs ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasUpgrade()
		if (speedShop !== null) ScreenParticles.spendTo(getComputerScreenPosition(speedShop.computer), cost)
		const speed = Math.round(getRoombaSpeed(rank + 1) / getRoombaSpeed(0) * 100)
		Tanks.showHint(`Roombas got ${ROOMBA_KIT_PARTS[rank]}! Now ${speed}% speed`, SPEED_COLOR)
	}


	// MARK: tryLights
	/**
	 * Asks the server for Roomba lights, the seventh upgrade, or explains
	 * why not.
	 */
	function tryLights(): void {
		if (hasLights(getLocalUserId())) {
			Tanks.showHint('Your Roombas already have lights', HINT_COLOR)
			return
		}
		if (getOwnedCount() === 0) {
			Tanks.showHint('Buy a Roomba before giving it lights', HINT_COLOR)
			return
		}
		if (speedRankOf(getLocalUserId()) < RS.MAX_SPEED_RANK) {
			Tanks.showHint('Finish the speed upgrades first', HINT_COLOR)
			return
		}

		const cost    = RS.LIGHTS_COST
		const carried = sumCounts(BubbleField.getCarried(getLocalUserId()))
		if (carried < cost) {
			Tanks.showHint(`Roomba lights cost ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestRoombasLights()
		if (speedShop !== null) ScreenParticles.spendTo(getComputerScreenPosition(speedShop.computer), cost)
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
