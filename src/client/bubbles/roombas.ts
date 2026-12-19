import { Billboard, BillboardMode, ColliderLayer, EasingFunction, engine, Entity, Font, InputAction, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform, Tween } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector2, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { SharedRoombas } from 'src/shared/components/definitions/shared.roombas'
import { TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { getRoombaCap, getRoombaCost, getRoombaRefund, getRoombaSpeed, getRoombaSpeedCost, roombaKickLanding, RoombaSettings as RS } from 'src/shared/gadgets'
import { ROOMBA_SPEED_SPOT, ShopSettings } from 'src/shared/shop'
import { sumCounts } from 'src/shared/tanks'
import type { NotifyRoombasCollectPayload } from 'src/shared/types/shared-types'
import { timers } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'
import { userProfileCache } from 'src/shared/utils/userProfileCache'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { createShopComputer, getComputerScreenPosition, setComputerScreenColor, ShopComputer } from 'src/client/bubbles/computerScreen'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { CounterDisplay, RoombaCounter } from 'src/client/bubbles/roombaCounter'
import { createRoombaKit, ROOMBA_KIT_PARTS, RoombaKit, setRoombaKitRank } from 'src/client/bubbles/roombaKit'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'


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
	followFromX   : number
	followFromZ   : number
	followFromH   : number
	followToX     : number
	followToZ     : number
	followToH     : number
	followStarted : number
	followDuration: number
}


type PendingKick = {
	x      : number
	z      : number
	heading: number
	fromX  : number
	fromZ  : number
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


type DustSprite = {
	entity : Entity
	frame  : number
	acc    : number
	active : boolean
	anchorX: number
	anchorY: number
	anchorZ: number
	size   : number
	/** Stays on the line from the anchor to the camera. Trail clouds do not. */
	follow : boolean
	sheet  : string
	cols   : number
	rows   : number
	frames : number
	fps    : number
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
/** A synced jump at least this long is a kick, played from where the Roomba is. */
const KICK_SNAP       = 2.5
/** How long a full-length kick takes to travel, in milliseconds. */
const KICK_FLIGHT_MS  = 900
/** How long the exclamation mark stays up, in milliseconds. */
const BANG_MS         = 700
/** Size of the exclamation mark. 1 is the size it was drawn at. */
const BANG_SCALE      = 1
/** Server position counts as the predicted landing inside this distance. */
const KICK_CONFIRM    = 2
/** And it must have moved at least this far from where the kick started. */
const KICK_MOVED      = 1.5
/** How long a local landing waits for the server before giving up. */
const KICK_PREDICT_MS = 1500
const DUST_SHEET      = 'assets/images/ui-component-kit/sprites-kaiju-stomp-ring.png'
const DUST_COLS       = 8
const DUST_ROWS       = 8
/** The sheet is 8×8; the last three cells are empty. */
const DUST_FRAMES     = 61
const DUST_FPS        = 40
const DUST_SIZE       = 2.4
const DUST_POOL       = 6
/** A dust plane stays at least this far in front of the camera, in metres. */
const DUST_CAMERA_GAP = 1.2
const PUFF_SHEET      = 'assets/images/ui-component-kit/sprites-kaiju-dust-puff.png'
const PUFF_COLS       = 8
const PUFF_ROWS       = 8
/** The sheet is 8×8; the last four cells are empty. */
const PUFF_FRAMES     = 60
const PUFF_FPS        = 40
const PUFF_SIZE       = 0.7
const PUFF_POOL       = 12
/** Gap between trail clouds, in milliseconds. */
const PUFF_EVERY_MS   = 20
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
 */
export namespace Roombas {

	const views        = new Map<number, RoombaView>()
	const pendingKicks = new Map<number, PendingKick>()
	const flights      = new Map<number, KickFlight>()
	const dusts        : DustSprite[] = []
	const puffs        : DustSprite[] = []
	let dustNext       = 0
	let puffNext       = 0
	const shops        : ShopView[] = []
	let latest         : RoombaState[] = []
	let speedShop      : SpeedShopView | null = null
	let didInit        = false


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

		const seen = new Set<number>()
		const now  = Date.now()
		stepDust(dt)
		for (const roomba of latest) {
			seen.add(roomba.id)
			let view = views.get(roomba.id)
			if (!view) {
				view = createRoomba(roomba.owner, roomba.color, roomba.x, roomba.z, roomba.heading)
				views.set(roomba.id, view)
			}
			view.targetX = roomba.x
			view.targetZ = roomba.z
			view.targetH = roomba.heading
			const pending = holdPendingKick(roomba.id, roomba.x, roomba.z, view, now)
			followKick(view, roomba.id, roomba.x, roomba.z, roomba.heading, pending)
			syncKickTarget(view, roomba.id)
			if (stepKick(view, roomba.id, now)) placeRoomba(view)
			else followRoomba(view, now)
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
	}


	// MARK: holdPendingKick
	/**
	 * Keeps a local kick on its landing until the server position arrives
	 * there (`confirmed`), or the wait runs out (`rejected`).
	 */
	function holdPendingKick(
		id  : number,
		x   : number,
		z   : number,
		view: RoombaView,
		now : number
	): 'none' | 'held' | 'confirmed' | 'rejected' {
		const pending = pendingKicks.get(id)
		if (!pending) return 'none'

		const arrived = Math.hypot(x - pending.x, z - pending.z)
		const moved   = Math.hypot(x - pending.fromX, z - pending.fromZ)
		if (arrived <= KICK_CONFIRM && moved >= KICK_MOVED) {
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
	 * Starts a punt from where the Roomba is, or keeps one already playing.
	 * A rejected local kick slides back without the dust, the mark or the bark.
	 */
	function followKick(
		view   : RoombaView,
		id     : number,
		x      : number,
		z      : number,
		heading: number,
		pending: 'none' | 'held' | 'confirmed' | 'rejected'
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

		const jump = Math.hypot(view.targetX - view.x, view.targetZ - view.z)
		if (jump >= KICK_SNAP) aimFlight(view, id, view.targetX, view.targetZ, view.targetH, true)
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

		playDust(view.x, view.z)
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
				flight.nextPuff = now + PUFF_EVERY_MS
				playPuff(view.x, BS.FLOOR_Y + BODY_HEIGHT / 2 + view.hop, view.z)
			}
			return true
		}

		view.x       = flight.toX
		view.z       = flight.toZ
		view.heading = flight.toH
		view.hop     = 0
		if (flight.effects && !flight.landed) playDust(flight.toX, flight.toZ)
		flights.delete(id)
		return false
	}


	// MARK: playDust
	/**
	 * Plays the stomp dust ring at a Roomba on the floor. The plane faces the
	 * camera and is slid toward it, so it still reads as coming from the
	 * Roomba and the ground does not cut it off. The sheet is
	 * `sprites-kaiju-stomp-ring.png`, 8×8, 61 frames.
	 */
	function playDust(
		x: number,
		z: number
	): void {
		const dust = borrowSprite(dusts, dustNext, DUST_POOL, () => createSprite(DUST_SHEET, DUST_COLS, DUST_ROWS, DUST_FRAMES, DUST_FPS))
		dustNext += 1
		dust.follow  = true
		dust.size    = DUST_SIZE
		dust.anchorX = x
		dust.anchorY = BS.FLOOR_Y + BODY_HEIGHT / 2
		dust.anchorZ = z
		placeDust(dust)
		paintDust(dust)
	}


	// MARK: playPuff
	/**
	 * Leaves one small dust cloud at a point in the air. It stays there, in
	 * world space, and faces the camera. The sheet is
	 * `sprites-kaiju-dust-puff.png`, 8×8, 60 frames.
	 */
	function playPuff(
		x: number,
		y: number,
		z: number
	): void {
		const dust = borrowSprite(puffs, puffNext, PUFF_POOL, () => createSprite(PUFF_SHEET, PUFF_COLS, PUFF_ROWS, PUFF_FRAMES, PUFF_FPS))
		puffNext += 1
		dust.follow  = false
		dust.size    = PUFF_SIZE * (0.85 + Math.random() * 0.4)
		dust.anchorX = x + (Math.random() - 0.5) * 0.3
		dust.anchorY = y
		dust.anchorZ = z + (Math.random() - 0.5) * 0.3
		placeDust(dust)
		paintDust(dust)
	}


	// MARK: stepDust
	/** Advances every playing dust sprite by one sheet frame. */
	function stepDust(dt: number): void {
		stepSprites(dusts, dt)
		stepSprites(puffs, dt)
	}


	// MARK: stepSprites
	/**
	 * Advances one pool. A sprite that follows the camera is placed again
	 * each frame; a trail cloud keeps the spot it was given.
	 */
	function stepSprites(
		sprites: DustSprite[],
		dt     : number
	): void {
		for (const dust of sprites) {
			if (!dust.active) continue
			if (dust.follow) placeDust(dust)
			dust.acc += dt
			const step = 1 / dust.fps
			while (dust.acc >= step) {
				dust.acc   -= step
				dust.frame += 1
				if (dust.frame >= dust.frames) {
					dust.active = false
					Transform.getMutable(dust.entity).scale = Vector3.Zero()
					break
				}
				paintDust(dust)
			}
		}
	}


	// MARK: borrowSprite
	/** Takes the next sprite in a pool, creating the pool on first use. */
	function borrowSprite(
		pool : DustSprite[],
		index: number,
		count: number,
		make : () => DustSprite
	): DustSprite {
		if (pool.length === 0) {
			for (let n = 0; n < count; n++) pool.push(make())
		}
		const dust  = pool[index % pool.length]
		dust.frame  = 0
		dust.acc    = 0
		dust.active = true
		return dust
	}


	// MARK: createSprite
	/**
	 * A camera-facing plane for one cell of a sprite sheet. Hidden until played.
	 */
	function createSprite(
		sheet : string,
		cols  : number,
		rows  : number,
		frames: number,
		fps   : number
	): DustSprite {
		const entity = engine.addEntity()
		Transform.create(entity, { scale: Vector3.Zero() })
		MeshRenderer.setPlane(entity)
		Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
		const dust: DustSprite = {
			entity,
			frame  : 0,
			acc    : 0,
			active : false,
			anchorX: 0,
			anchorY: 0,
			anchorZ: 0,
			size   : 1,
			follow : false,
			sheet,
			cols,
			rows,
			frames,
			fps,
		}
		paintDust(dust)
		return dust
	}


	// MARK: placeDust
	/**
	 * Slides a billboard from its anchor toward the camera until the quad is
	 * above the floor, then shrinks it so it still looks `size` metres across
	 * at the anchor. Moving along the view keeps it over the Roomba.
	 */
	function placeDust(dust: DustSprite): void {
		const transform = Transform.getMutable(dust.entity)
		const camera    = Transform.getOrNull(engine.CameraEntity)
		if (!camera) {
			transform.position = Vector3.create(dust.anchorX, Math.max(dust.anchorY, BS.FLOOR_Y + dust.size * 0.5), dust.anchorZ)
			transform.scale    = Vector3.create(dust.size, dust.size, 1)
			return
		}

		const toCam = Vector3.subtract(camera.position, Vector3.create(dust.anchorX, dust.anchorY, dust.anchorZ))
		const dist  = Vector3.length(toCam)
		if (dist < 0.25) {
			transform.position = Vector3.create(dust.anchorX, dust.anchorY, dust.anchorZ)
			transform.scale    = Vector3.create(dust.size, dust.size, 1)
			return
		}

		const dirY  = toCam.y / dist
		const horiz = Math.sqrt(Math.max(0, 1 - dirY * dirY))
		const drop  = dust.size * 0.5 * horiz
		const need  = BS.FLOOR_Y + 0.04 - dust.anchorY + drop
		let slide   = 0
		if (need > 0 && dirY > 0.02) slide = need / (dirY + drop / dist)
		const room = dist - DUST_CAMERA_GAP
		if (slide > room) slide = Math.max(0, room)

		const along = slide / dist
		const shown = dust.size * (1 - along)
		transform.position = Vector3.create(dust.anchorX + toCam.x * along, dust.anchorY + toCam.y * along, dust.anchorZ + toCam.z * along)
		transform.scale    = Vector3.create(shown, shown, 1)
	}


	// MARK: paintDust
	/** Shows one cell of a dust sheet. Rows run from the top of the image. */
	function paintDust(dust: DustSprite): void {
		const col     = dust.frame % dust.cols
		const row     = Math.floor(dust.frame / dust.cols)
		const tiling  = Vector2.create(1 / dust.cols, 1 / dust.rows)
		const offset  = Vector2.create(col / dust.cols, 1 - (row + 1) / dust.rows)
		const texture = Material.Texture.Common({ src: dust.sheet, offset, tiling })
		Material.setPbrMaterial(dust.entity, {
			texture,
			albedoColor      : Color4.White(),
			emissiveTexture  : texture,
			emissiveColor    : Color3.create(0.85, 0.8, 0.7),
			emissiveIntensity: 0.45,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			metallic         : 0,
			roughness        : 1,
			castShadows      : false,
		})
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
			fromX  : view.x,
			fromZ  : view.z,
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
		const userId = getPlayer()?.userId
		if (!userId) return false
		return !isSameUserId(owner, userId)
	}


	// MARK: createRoomba
	function createRoomba(
		owner  : string,
		color  : number,
		x      : number,
		z      : number,
		heading: number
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

		const kit = createRoombaKit(accent, body)
		setRoombaKitRank(kit, speedRankOf(owner), BODY_HEIGHT)

		return {
			root, body, lid, portrait, intake, hit, kit, lights: [],
			x, z, heading, targetX: x, targetZ: z, targetH: heading,
			owner, color, kickable: false, bang, bangUntil: 0, hop: 0,
			followFromX: x, followFromZ: z, followFromH: heading,
			followToX: x, followToZ: z, followToH: heading,
			followStarted: 0, followDuration: 0,
		}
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
	 * with how many of that colour they own at the end of the name. At the
	 * cap the price drops off and the count stays. Locked colours stay grey.
	 * A colour they own also says to press F to sell one. Writes only on change.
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

			const name       = POP_COLORS[color].name.toUpperCase()
			const lower      = POP_COLORS[color].name.toLowerCase()
			const locked     = color >= unlocked
			const colorOwned = getOwnedOfColor(color)
			const canSell    = !locked && colorOwned > 0
			const sell       = canSell ? '\nPress F to sell' : ''
			const title      = `${name} ROOMBA · ${colorOwned}`
			const text       = locked
				? `${name} ROOMBA\nLOCKED`
				: soldOut
					? `${title}${sell}`
					: `${title}\n${cost} pops${sell}`
			if (text === shop.labelText) return

			const wasLocked = shop.labelText === '' || shop.labelText.endsWith('LOCKED')
			shop.labelText = text
			TextShape.getMutable(shop.display.label).text = text
			if (wasLocked !== locked || shop.hoverText === '') applyShopLook(shop, color, locked)

			const action = soldOut ? 'You own every Roomba' : `Buy a ${lower} Roomba (${cost} pops)`
			const hover  = locked
				? `Unlock ${lower} first`
				: canSell ? `${action}  ·  Press F to sell a Roomba` : action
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
		const text = has ? `Press F to sell a Roomba (+${refund} pops)` : ''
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
	 * Shows the local player's next Roomba upgrade on the upgrade computer:
	 * speed ranks one to six, then lights as number seven. Writes only on
	 * change.
	 */
	function updateSpeedShop(): void {
		if (speedShop === null) return
		const shop   = speedShop
		const rank   = speedRankOf(getPlayer()?.userId)
		const lights = hasLights(getPlayer()?.userId)
		const total  = RS.MAX_SPEED_RANK + 1
		const speed  = rank < RS.MAX_SPEED_RANK
		const text   = getOwnedCount() === 0
			? 'ROOMBA UPGRADE\nbuy a Roomba first'
			: speed
				? `ROOMBA UPGRADE ${rank + 1} / ${total}\n${getRoombaSpeedCost(rank)} pops\nadds ${ROOMBA_KIT_PARTS[rank]}`
				: lights
					? `ROOMBA UPGRADE\n${total} / ${total}\nmaxed`
					: `ROOMBA UPGRADE ${total} / ${total}\n${RS.LIGHTS_COST} pops\nadds lights`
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
				if (speedRankOf(getPlayer()?.userId) < RS.MAX_SPEED_RANK) trySpeed()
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


	// MARK: tryLights
	/**
	 * Asks the server for Roomba lights, the seventh upgrade, or explains
	 * why not.
	 */
	function tryLights(): void {
		if (hasLights(getPlayer()?.userId)) {
			Tanks.showHint('Your Roombas already have lights', HINT_COLOR)
			return
		}
		if (getOwnedCount() === 0) {
			Tanks.showHint('Buy a Roomba before giving it lights', HINT_COLOR)
			return
		}
		if (speedRankOf(getPlayer()?.userId) < RS.MAX_SPEED_RANK) {
			Tanks.showHint('Finish the speed upgrades first', HINT_COLOR)
			return
		}

		const cost    = RS.LIGHTS_COST
		const carried = sumCounts(BubbleField.getCarried(getPlayer()?.userId))
		if (carried < cost) {
			Tanks.showHint(`Roomba lights cost ${cost} pops - you carry ${carried}`, HINT_COLOR)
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
