import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, GltfContainer, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { DYNAPUFF_FONT } from 'src/shared/fonts'
import { getObjective, Objective } from 'src/shared/progression'
import { getTankPosition, isNearTank, sumCounts, TankSettings as TS } from 'src/shared/tanks'
import type { NotifyBubblesTankLaunchPayload } from 'src/shared/types/shared-types'
import { timers } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { applyRingMaterial, RING_ROTATION } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ClientMessaging } from 'src/client/clientMessaging'


type Tank = {
	glass      : Entity
	pad        : Entity
	fill       : Entity
	label      : Entity
	mouth      : Entity
	sky        : Entity
	color      : Color4
	shown      : number
	labelText  : string
	flashUntil : number
	flashing   : boolean
	locked     : boolean
	drainStart : number
	drainFrom  : number
}


export type TankBanner = {
	text : string
	color: Color4
	until: number
}


// MARK: Vars
const FILL_INSET        = 0.86
const FILL_LERP         = 5
const LABEL_HEIGHT      = 1.6
const FRAME_SRC         = 'assets/gltf/factory/tank-frame.gltf'
const GLASS_ALPHA       = 0.22
const LOCKED_COLOR      = Color4.create(0.35, 0.37, 0.4, 1)
const LOCKED_GLOW       = 0.05
const DRAIN_MS          = 1200
const UNLOCK_BANNER_MS  = 5000
const INTRO_HINT_MS     = 7000
const SETTLE_MS         = 4000
const GLASS_GLOW        = 0.25
const FLASH_GLOW        = 3
const FLASH_MS          = 1400
const DEPOSIT_MAX_FLY   = 40
const DEPOSIT_SPREAD_MS = 700
const DEPOSIT_FLIGHT_MS = 650
const LAUNCH_POPS       = 80
const LAUNCH_SPREAD_MS  = 1400
const LAUNCH_FLIGHT_MS  = 1300
const BANNER_MS         = 3500
const HINT_MS           = 1500
const BANK_WAIT_MS      = 3000


/**
 * The colour tanks in the world. Each shows the local player's own fill,
 * which rises smoothly as they bank. Walking onto a tank's pad asks the
 * server to bank that colour; when the backpack count for it drops, the
 * client flies those pops from the player into the tank's mouth. A launch
 * (`NOTIFY_BUBBLES_TANK_LAUNCH`) flashes the tank and fires a fountain of
 * pops into the sky, with a banner for the local player.
 */
export namespace Tanks {

	const tanks      : Tank[] = []
	const bankAskedAt: number[] = POP_COLORS.map(() => 0)
	let lastCarried  : number[] | null = null
	let banner       : TankBanner | null = null
	let appliedRange = -1
	let seenUnlocked = 0
	let statsSeenAt  = 0
	let introShown   = false
	let didInit      = false


	// MARK: init
	/**
	 * Builds the six tanks and starts their system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		POP_COLORS.forEach((popColor, index) => tanks.push(createTank(index, Color4.fromHexString(`${popColor.hex}ff`))))
		engine.addSystem(update, undefined, 'Tanks.update')
	}


	// MARK: getMouth
	/**
	 * Flight target at the top of a colour's tank.
	 */
	export function getMouth(color: number): Entity | null {
		return tanks[color]?.mouth ?? null
	}


	// MARK: showHint
	/**
	 * Shows a message in the banner slot, for `ms` (a short hint by default).
	 */
	export function showHint(
		text : string,
		color: Color4,
		ms   : number = HINT_MS
	): void {
		banner = { text, color, until: Date.now() + ms }
	}


	// MARK: getBanner
	/**
	 * The local player's latest launch message while it is showing, or null.
	 */
	export function getBanner(): TankBanner | null {
		if (banner !== null && Date.now() > banner.until) banner = null
		return banner
	}


	// MARK: handleLaunch
	/**
	 * Plays a tank launch: flash, and a fountain of pops from the tank to the
	 * sky. The local player also gets a banner and the pop sounds.
	 */
	export function handleLaunch(data: NotifyBubblesTankLaunchPayload): void {
		const tank = tanks[data.color]
		if (!tank) return

		const isLocal  = isSameUserId(data.userId, getPlayer()?.userId)
		const position = getTankPosition(data.color)

		tank.flashUntil = Date.now() + FLASH_MS
		BubbleField.launchFlights(data.color, position.x, TS.HEIGHT, position.z, tank.sky, LAUNCH_POPS, LAUNCH_SPREAD_MS, LAUNCH_FLIGHT_MS, isLocal, TS.RADIUS * 2)

		if (isLocal) {
			// The full column rises up the pipe and away; the fill then starts over
			tank.drainStart = Date.now()
			tank.drainFrom  = Math.max(tank.shown, 1)
			banner = {
				text : `${POP_COLORS[data.color].name.toUpperCase()} TANK SENT!   +${data.xp} XP`,
				color: tank.color,
				until: Date.now() + BANNER_MS,
			}
		}
		console.log('Tanks: handleLaunch: colour', data.color, 'xp', data.xp, 'local', isLocal)
	}


	// MARK: update
	function update(dt: number): void {
		const userId    = getPlayer()?.userId
		const fill      = BubbleField.getTankFill(userId)
		const now       = Date.now()
		const unlocked  = BubbleField.getLocalUnlocked()
		const objective = getLocalObjective(userId)

		const range = BubbleField.getLocalStats().depositRange
		if (range !== appliedRange) applyRange(range)

		tanks.forEach((tank, index) => {
			updateLock(tank, index >= unlocked, index === unlocked && objective.kind === 'unlock')
			updateFill(tank, tank.locked ? 0 : fill[index] / TS.CAPACITY, dt, now)
			updateLabel(tank, index, fill[index], objective)
			updateFlash(tank, now)
		})

		announceUnlocks(userId, unlocked, objective)
		detectDeposits(userId, unlocked, now)
		tryAutoBank(userId, unlocked, objective, range, now)
	}


	// MARK: getLocalObjective
	/** The local player's current objective. */
	function getLocalObjective(userId: string | undefined): Objective {
		const stats = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		return getObjective({
			unlockedColors : BubbleField.getLocalUnlocked(),
			unlockPaid     : stats?.unlockPaid ?? 0,
			launchesByColor: stats?.launchesByColor ?? [],
		})
	}


	// MARK: announceUnlocks
	/**
	 * Banners for the local player: a first-visit hint, and each new colour
	 * unlocked (its tank flashes).
	 */
	function announceUnlocks(
		userId   : string | undefined,
		unlocked : number,
		objective: Objective
	): void {
		// Saved progress lands shortly after the stats appear; wait for it
		if (!userId || ComponentStore.getOrNull(PlayerBubbleStats, userId) === null) return
		const now = Date.now()
		if (statsSeenAt === 0) statsSeenAt = now
		if (now - statsSeenAt < SETTLE_MS) return

		if (seenUnlocked === 0) {
			seenUnlocked = unlocked
			if (!introShown && objective.kind === 'launch' && objective.color === 0 && objective.launched === 0) {
				introShown = true
				showHint('COLLECT RED POPS, THEN RUN ONTO THE RED TANK', tanks[0].color, INTRO_HINT_MS)
			}
			return
		}
		if (unlocked <= seenUnlocked) return

		const color  = unlocked - 1
		seenUnlocked = unlocked
		tanks[color].flashUntil = Date.now() + FLASH_MS
		showHint(`${POP_COLORS[color].name.toUpperCase()} UNLOCKED!   WATCH THE VENT`, tanks[color].color, UNLOCK_BANNER_MS)
		PopAudio.playDeposit()
	}


	// MARK: tryAutoBank
	/**
	 * Walking onto an unlocked tank's pad banks that colour. Walking onto the
	 * next locked tank, once the objective is done, pays backpack pops of any
	 * colour toward unlocking it. One request per tank until the server
	 * answers, so standing on the pad does not spam it.
	 */
	function tryAutoBank(
		userId   : string | undefined,
		unlocked : number,
		objective: Objective,
		range    : number,
		now      : number
	): void {
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player || !userId) return

		const carried = BubbleField.getCarried(userId)
		const total   = sumCounts(carried)
		for (let color = 0; color < POP_COLORS.length; color++) {
			const paying = color === unlocked && objective.kind === 'unlock'
			if (color >= unlocked && !paying) continue
			if ((paying ? total : carried[color] ?? 0) <= 0) continue
			if (now - bankAskedAt[color] < BANK_WAIT_MS) continue
			if (!isNearTank(color, player.position.x, player.position.z, range)) continue

			bankAskedAt[color] = now
			ClientMessaging.requestBubblesBank(color)
		}
	}


	// MARK: updateFill
	/**
	 * Eases the fill column toward the banked fraction. After a launch the
	 * column first drains up into the pipe, its bottom rising to the top.
	 */
	function updateFill(
		tank  : Tank,
		target: number,
		dt    : number,
		now   : number
	): void {
		if (tank.drainStart > 0) {
			const t = (now - tank.drainStart) / DRAIN_MS
			if (t < 1) {
				const top       = tank.drainFrom * TS.HEIGHT
				const bottom    = top * t * t
				const width     = TS.RADIUS * 2 * FILL_INSET
				const transform = Transform.getMutable(tank.fill)
				transform.position = Vector3.create(0, (top + bottom) / 2, 0)
				transform.scale    = Vector3.create(width, Math.max(0.01, top - bottom), width)
				return
			}
			tank.drainStart = 0
			tank.shown      = 0
		}

		const next = tank.shown + (target - tank.shown) * Math.min(1, dt * FILL_LERP)
		if (Math.abs(next - tank.shown) < 0.0005 && Math.abs(target - next) < 0.0005) return
		tank.shown = Math.abs(target - next) < 0.0005 ? target : next

		const height    = Math.max(0, tank.shown) * TS.HEIGHT
		const width     = TS.RADIUS * 2 * FILL_INSET
		const transform = Transform.getMutable(tank.fill)
		transform.position = Vector3.create(0, height / 2, 0)
		transform.scale    = height > 0.01 ? Vector3.create(width, height, width) : Vector3.Zero()
	}


	// MARK: updateLabel
	function updateLabel(
		tank     : Tank,
		index    : number,
		fill     : number,
		objective: Objective
	): void {
		const name = POP_COLORS[index].name.toUpperCase()
		let text   = `${name}\n${fill} / ${TS.CAPACITY}`
		if (objective.kind === 'unlock' && objective.color === index) text = `${name}\nUNLOCK ${objective.paid} / ${objective.cost}`
		else if (tank.locked) text = `${name}\nLOCKED`
		if (text === tank.labelText) return
		tank.labelText = text
		TextShape.getMutable(tank.label).text = text
	}


	// MARK: updateLock
	/**
	 * Greys out a locked tank and hides its pad, except the next tank while
	 * it can be paid for. Writes only on change.
	 */
	function updateLock(
		tank    : Tank,
		locked  : boolean,
		payable : boolean
	): void {
		const padOn = !locked || payable
		if (locked === tank.locked && (Transform.get(tank.pad).scale.z === 0) === !padOn) return
		tank.locked = locked
		applyGlass(tank.glass, locked ? LOCKED_COLOR : tank.color, locked ? LOCKED_GLOW : GLASS_GLOW)
		const pad = Transform.getMutable(tank.pad)
		const d   = (TS.RADIUS + Math.max(0, appliedRange)) * 2
		pad.scale = padOn ? Vector3.create(d, d, 1) : Vector3.Zero()
	}


	// MARK: updateFlash
	/** Brightens the glass while a launch plays; writes only on change. */
	function updateFlash(
		tank: Tank,
		now : number
	): void {
		const flashing = now < tank.flashUntil
		if (flashing === tank.flashing) return
		tank.flashing = flashing
		if (tank.locked && !flashing) applyGlass(tank.glass, LOCKED_COLOR, LOCKED_GLOW)
		else applyGlass(tank.glass, tank.color, flashing ? FLASH_GLOW : GLASS_GLOW)
	}


	// MARK: detectDeposits
	/**
	 * When the local backpack count of a colour drops soon after the player
	 * walked onto that tank, the server banked it: fly those pops in. A drop
	 * while paying for the next tank flies every colour spent into it.
	 */
	function detectDeposits(
		userId  : string | undefined,
		unlocked: number,
		now     : number
	): void {
		const carried = BubbleField.getCarried(userId)
		const before  = lastCarried
		lastCarried   = carried
		if (before === null) return

		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player) return

		const paying = unlocked < tanks.length && now - bankAskedAt[unlocked] <= BANK_WAIT_MS
		for (let at = 0; at < carried.length; at++) {
			const banked = before[at] - carried[at]
			if (banked <= 0) continue
			if (paying) {
				flyDeposit(at, unlocked, banked, player.position)
				continue
			}
			if (now - bankAskedAt[at] > BANK_WAIT_MS) continue
			bankAskedAt[at] = 0
			flyDeposit(at, at, banked, player.position)
		}
		if (paying && sumCounts(before) > sumCounts(carried)) bankAskedAt[unlocked] = 0
	}


	// MARK: applyRange
	/**
	 * Sizes every tank's pad ring to the local player's deposit range.
	 */
	function applyRange(range: number): void {
		appliedRange = range
		const diameter = (TS.RADIUS + range) * 2

		for (const tank of tanks) {
			const pad = Transform.getMutable(tank.pad)
			if (pad.scale.z !== 0) pad.scale = Vector3.create(diameter, diameter, 1)
		}
	}


	// MARK: flyDeposit
	/**
	 * Flies banked pops of colour `color` from the player into tank `at`'s
	 * mouth, with underwater bubbles (not pops) as they land: once as the
	 * first arrive and again as the last do.
	 */
	function flyDeposit(
		color   : number,
		at      : number,
		banked  : number,
		position: Vector3
	): void {
		BubbleField.launchFlights(
			color,
			position.x,
			position.y + 1,
			position.z,
			tanks[at].mouth,
			Math.min(banked, DEPOSIT_MAX_FLY),
			DEPOSIT_SPREAD_MS,
			DEPOSIT_FLIGHT_MS,
			false
		)

		timers.setTimeout(() => PopAudio.playDeposit(), DEPOSIT_FLIGHT_MS)
		if (banked > 1) timers.setTimeout(() => PopAudio.playDeposit(), DEPOSIT_FLIGHT_MS + DEPOSIT_SPREAD_MS)
	}


	// MARK: createTank
	function createTank(
		index: number,
		color: Color4
	): Tank {
		const position = getTankPosition(index)
		const root     = engine.addEntity()
		Transform.create(root, { position: Vector3.create(position.x, 0, position.z) })

		// Canister frame: plinth, struts, collars and the pipe up to the ceiling
		const frame = engine.addEntity()
		Transform.create(frame, { parent: root })
		GltfContainer.create(frame, { src: FRAME_SRC, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })

		// Glass shell, solid to walk into. The pad around it banks on its own.
		const glass = engine.addEntity()
		Transform.create(glass, {
			parent  : root,
			position: Vector3.create(0, TS.HEIGHT / 2, 0),
			scale   : Vector3.create(TS.RADIUS * 2, TS.HEIGHT, TS.RADIUS * 2),
		})
		MeshRenderer.setCylinder(glass, 0.5, 0.5)
		MeshCollider.setCylinder(glass, 0.5, 0.5, [ColliderLayer.CL_PHYSICS])
		applyGlass(glass, color, GLASS_GLOW)

		// Fill column, grows with the banked amount
		const fill = engine.addEntity()
		Transform.create(fill, { parent: root, scale: Vector3.Zero() })
		MeshRenderer.setCylinder(fill, 0.5, 0.5)
		Material.setPbrMaterial(fill, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: 0.8,
			metallic         : 0,
			roughness        : 0.4,
			castShadows      : false,
		})

		// Banking pad on the ground, sized to the local deposit range by applyRange
		const pad = engine.addEntity()
		Transform.create(pad, {
			parent  : root,
			position: Vector3.create(0, 0.05, 0),
			rotation: RING_ROTATION,
		})
		MeshRenderer.setPlane(pad)
		applyRingMaterial(pad, color, 1.4)

		// Name and fill count above the tank
		const label = engine.addEntity()
		Transform.create(label, { parent: root, position: Vector3.create(0, TS.HEIGHT + LABEL_HEIGHT, 0) })
		TextShape.create(label, {
			text        : '',
			fontSize    : 6,
			textColor   : color,
			outlineWidth: 0.2,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

		// Flight targets: the mouth for deposits, the sky for launches. Flights
		// read a target's Transform as world space, so these have no parent, and
		// they aim ZOOM_TARGET_LIFT above a target, so they sit that much lower.
		const mouth = engine.addEntity()
		Transform.create(mouth, { position: Vector3.create(position.x, TS.HEIGHT + 0.3 - BS.ZOOM_TARGET_LIFT, position.z) })
		const sky = engine.addEntity()
		Transform.create(sky, { position: Vector3.create(position.x, TS.PIPE_TOP - BS.ZOOM_TARGET_LIFT, position.z) })

		return { glass, pad, fill, label, mouth, sky, color, shown: 0, labelText: '', flashUntil: 0, flashing: false, locked: false, drainStart: 0, drainFrom: 0 }
	}


	// MARK: applyGlass
	function applyGlass(
		entity: Entity,
		color : Color4,
		glow  : number
	): void {
		Material.setPbrMaterial(entity, {
			albedoColor      : Color4.create(color.r, color.g, color.b, GLASS_ALPHA),
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: glow,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			metallic         : 0,
			roughness        : 0.1,
			castShadows      : false,
		})
	}
}
