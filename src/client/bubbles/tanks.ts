import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, GltfContainer, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import type { GameIconId } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS, POP_COLORS, WHITE_POP } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { getObjective, Objective } from 'src/shared/progression'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { getTankCapacity, getTankPosition, getTankRadius, getTankScale, isNearTank, isPipeOn, TankSettings as TS } from 'src/shared/tanks'
import type { NotifyBubblesTankLaunchPayload } from 'src/shared/types/shared-types'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { timers } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { applyRingMaterial, RING_ROTATION } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { ClientMessaging } from 'src/client/clientMessaging'
import { getLocalUserId } from 'src/client/localPlayer'


type Tank = {
	/** Outer and glass radius: each colour's pod is a little wider than the last. */
	radius     : number
	glassRadius: number
	glass      : Entity
	pad        : Entity
	fill       : Entity
	label      : Entity
	barFill    : Entity
	barRoot    : Entity
	barText    : Entity
	barShown   : string
	mouth      : Entity
	sky        : Entity
	color      : Color4
	shown      : number
	labelText  : string
	/** Fill the label was last built for, -1 when locked. */
	labelKey   : number
	flashUntil : number
	flashing   : boolean
	locked     : boolean
	drainStart : number
	drainFrom  : number
}


export type TankBanner = {
	text   : string
	color  : Color4
	until  : number
	unlock?: { title: string, icon: GameIconId, cinematic: boolean }
}


// MARK: Vars
const FILL_INSET        = 0.86
const FILL_LERP         = 5
const LABEL_HEIGHT      = 0.8
const LABEL_FORWARD     = 4.6
const BAR_HEIGHT        = 2.4
const BAR_FORWARD       = 3.4
const BAR_WIDTH         = 3.2
const BAR_THICK         = 0.32
const BAR_BACK_COLOR    = Color4.create(0.08, 0.09, 0.11, 1)
const FRAME_SRC         = 'assets/gltf/factory/tank-pod.gltf'
// The pod model's pipe runs along +y in Blender; this turns it to run north (+z)
const FRAME_ROTATION    = Quaternion.fromEulerDegrees(0, 180, 0)
const GLASS_ALPHA       = 0.22
const GLASS_SPAN        = TS.GLASS_TOP - TS.GLASS_BOTTOM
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
 * which rises smoothly as they bank, with its name and count on a label in
 * front of it. Walking onto a tank's pad asks the server to bank that
 * colour; when the backpack count for it drops, the client flies those pops
 * from the player into the tank's mouth. A launch
 * (`NOTIFY_BUBBLES_TANK_LAUNCH`) flashes the tank and, when the next tank
 * is still locked, sends a fountain of pops up its pipe, with a banner
 * for the local player. The next locked tank shows an unlock bar: how
 * many tanks of the newest colour are sent.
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

		for (const event of [ClientEvents.CINEMATIC_EXIT, ClientEvents.CINEMATIC_SKIP]) {
			eventBus.on(event, () => {
				if (banner?.unlock?.cinematic) banner = null
			})
		}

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
	 * Show a HUD hint or a centred unlock notice with a heading.
	 */
	export function showHint(
		text   : string,
		color  : Color4,
		ms     : number = HINT_MS,
		unlock?: TankBanner['unlock'],
	): void {
		if (!unlock && getBanner()?.unlock?.cinematic) return
		banner = { text, color, until: Date.now() + ms, unlock }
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

		const isLocal  = isSameUserId(data.userId, getLocalUserId())
		const position = getTankPosition(data.color)

		tank.flashUntil = Date.now() + FLASH_MS
		// A tank whose pipe is on sends its pops sideways into the next tank
		if (!isLocal || !isPipeOn(data.color, BubbleField.getLocalUnlocked())) {
			BubbleField.launchFlights(data.color, position.x, BS.FLOOR_Y + TS.HEIGHT, position.z, tank.sky, LAUNCH_POPS, LAUNCH_SPREAD_MS, LAUNCH_FLIGHT_MS, isLocal, tank.radius * 2)
		}

		if (isLocal) {
			// The full column rises up the pipe and away; the fill then starts over
			tank.drainStart = Date.now()
			tank.drainFrom  = Math.max(tank.shown, 1)
			showHint(`${POP_COLORS[data.color].name.toUpperCase()} TANK SENT!   +${formatNumber(data.xp)} XP`, tank.color, BANNER_MS)
		}
		console.log('Tanks: handleLaunch: colour', data.color, 'xp', data.xp, 'local', isLocal)
	}


	// MARK: update
	function update(dt: number): void {
		const userId    = getLocalUserId()
		const fill      = BubbleField.getTankFill(userId)
		const now       = Date.now()
		const unlocked  = BubbleField.getLocalUnlocked()
		const objective = getLocalObjective(userId)

		const range = BubbleField.getLocalStats().depositRange
		if (range !== appliedRange) applyRange(range)

		tanks.forEach((tank, index) => {
			updateLock(tank, index >= unlocked)
			updateFill(tank, tank.locked ? 0 : fill[index] / getTankCapacity(index), dt, now)
			updateLabel(tank, index, fill[index])
			updateUnlockBar(tank, index, unlocked, objective)
			updateFlash(tank, now)
		})

		announceUnlocks(userId, unlocked, objective)
		detectDeposits(userId, now)
		tryAutoBank(userId, unlocked, range, now)
	}


	// MARK: getLocalObjective
	/** The local player's current objective. */
	function getLocalObjective(userId: string | undefined): Objective {
		const stats = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		return getObjective({
			unlockedColors : BubbleField.getLocalUnlocked(),
			launchesByColor: stats?.launchesByColor ?? [],
		})
	}


	// MARK: announceUnlocks
	/**
	 * Banners for the local player: a first-visit hint, and each new colour
	 * unlocked (its tank flashes and the camera follows its new cloud).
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
		// Ascending starts over from the first colour; its unlocks play again
		if (unlocked < seenUnlocked) {
			seenUnlocked = unlocked
			return
		}
		if (unlocked === seenUnlocked) return

		const color  = unlocked - 1
		seenUnlocked = unlocked
		tanks[color].flashUntil = Date.now() + FLASH_MS
		playColourUnlock(color)
	}


	// MARK: playColourUnlock
	/** Replay the sky shot and message without changing the player's colours. */
	export function playColourUnlock(color: number): void {
		UnlockCamera.play(color, (cinematic) => {
			const name   = POP_COLORS[color].name
			const source = CHRISTMAS_REINDEER ? 'reindeer' : 'cloud'
			showHint(`Collect ${name.toLowerCase()} pops from the new ${source}.`, Color4.fromHexString(`${POP_COLORS[color].hex}ff`), UNLOCK_BANNER_MS, {
				title: `${name.toUpperCase()} UNLOCKED!`,
				icon : 'bubbles',
				cinematic,
			})
			PopAudio.playUnlock()
		})
	}


	// MARK: tryAutoBank
	/**
	 * Walking onto an unlocked tank's pad banks that colour. One request per
	 * tank until the server answers, so standing on the pad does not spam it.
	 */
	function tryAutoBank(
		userId  : string | undefined,
		unlocked: number,
		range   : number,
		now     : number
	): void {
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player || !userId) return

		const carried = BubbleField.getCarried(userId)
		const white   = carried[WHITE_POP] ?? 0
		for (let color = 0; color < unlocked; color++) {
			if ((carried[color] ?? 0) <= 0 && white <= 0) continue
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
				const top       = TS.GLASS_BOTTOM + tank.drainFrom * GLASS_SPAN
				const bottom    = TS.GLASS_BOTTOM + (top - TS.GLASS_BOTTOM) * t * t
				const width     = tank.glassRadius * 2 * FILL_INSET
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

		const height    = Math.max(0, tank.shown) * GLASS_SPAN
		const width     = tank.glassRadius * 2 * FILL_INSET
		const transform = Transform.getMutable(tank.fill)
		transform.position = Vector3.create(0, TS.GLASS_BOTTOM + height / 2, 0)
		transform.scale    = height > 0.01 ? Vector3.create(width, height, width) : Vector3.Zero()
	}


	// MARK: updateLabel
	function updateLabel(
		tank : Tank,
		index: number,
		fill : number
	): void {
		// Build the string only when what it shows changes
		const key = tank.locked ? -1 : fill
		if (key === tank.labelKey) return
		tank.labelKey = key

		const name = POP_COLORS[index].name.toUpperCase()
		const text = tank.locked
			? `${name}\nLOCKED`
			: `${name}\n${formatNumber(fill)} / ${formatNumber(getTankCapacity(index))}`
		if (text === tank.labelText) return
		tank.labelText = text
		TextShape.getMutable(tank.label).text = text
	}


	// MARK: updateUnlockBar
	/**
	 * Shows the unlock bar in front of the next locked tank only: the
	 * newest colour's tanks sent out of those needed. Writes only on change.
	 */
	function updateUnlockBar(
		tank     : Tank,
		index    : number,
		unlocked : number,
		objective: Objective
	): void {
		const show = index === unlocked && objective.kind === 'launch'
		const key  = objective.kind === 'launch' && show ? `${objective.color}:${objective.launched}/${objective.needed}` : ''
		if (key === tank.barShown) return
		tank.barShown = key

		Transform.getMutable(tank.barRoot).scale = show ? Vector3.One() : Vector3.Zero()
		if (!show || objective.kind !== 'launch') return

		const share   = Math.max(0, Math.min(1, objective.launched / objective.needed))
		const width   = BAR_WIDTH * share
		const fill    = Transform.getMutable(tank.barFill)
		fill.position = Vector3.create(-BAR_WIDTH / 2 + width / 2, 0, -0.02)
		fill.scale    = share > 0 ? Vector3.create(width, BAR_THICK * 0.7, 0.08) : Vector3.Zero()

		const color = POP_COLORS[objective.color]
		const tint  = Color4.fromHexString(`${color.hex}ff`)
		Material.setPbrMaterial(tank.barFill, {
			albedoColor      : tint,
			emissiveColor    : Color3.create(tint.r, tint.g, tint.b),
			emissiveIntensity: 1.2,
			castShadows      : false,
		})
		const text     = TextShape.getMutable(tank.barText)
		text.text      = `SEND ${formatNumber(objective.needed)} ${color.name.toUpperCase()} TANKS TO UNLOCK\n${formatNumber(objective.launched)} / ${formatNumber(objective.needed)}`
		text.textColor = tint
	}


	// MARK: updateLock
	/**
	 * Greys out a locked tank and hides its pad. Writes only on change.
	 */
	function updateLock(
		tank  : Tank,
		locked: boolean
	): void {
		if (locked === tank.locked && (Transform.get(tank.pad).scale.z === 0) === locked) return
		tank.locked = locked
		applyGlass(tank.glass, locked ? LOCKED_COLOR : tank.color, locked ? LOCKED_GLOW : GLASS_GLOW)
		const pad = Transform.getMutable(tank.pad)
		const d   = (tank.radius + Math.max(0, appliedRange)) * 2
		pad.scale = locked ? Vector3.Zero() : Vector3.create(d, d, 1)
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
	 * walked onto that tank, the server banked it: fly those pops in. White
	 * pops go into the tank asked most recently.
	 */
	function detectDeposits(
		userId: string | undefined,
		now   : number
	): void {
		const carried = BubbleField.getCarried(userId)
		const before  = lastCarried
		lastCarried   = carried
		if (before === null) return

		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player) return

		const white   = Math.max(0, before[WHITE_POP] - carried[WHITE_POP])
		let whiteInto = -1
		if (white > 0) {
			for (let at = 0; at < POP_COLORS.length; at++) {
				if (now - bankAskedAt[at] > BANK_WAIT_MS) continue
				if (whiteInto === -1 || bankAskedAt[at] > bankAskedAt[whiteInto]) whiteInto = at
			}
		}

		for (let at = 0; at < POP_COLORS.length; at++) {
			const banked = before[at] - carried[at] + (at === whiteInto ? white : 0)
			if (banked <= 0) continue
			if (now - bankAskedAt[at] > BANK_WAIT_MS) continue
			bankAskedAt[at] = 0
			flyDeposit(at, banked, player.position)
		}
	}


	// MARK: applyRange
	/**
	 * Sizes every tank's pad ring to the local player's deposit range.
	 */
	function applyRange(range: number): void {
		appliedRange = range

		for (const tank of tanks) {
			const diameter = (tank.radius + range) * 2
			const pad      = Transform.getMutable(tank.pad)
			if (pad.scale.z !== 0) pad.scale = Vector3.create(diameter, diameter, 1)
		}
	}


	// MARK: flyDeposit
	/**
	 * Flies banked pops of colour `color` from the player into its tank's
	 * mouth, with underwater bubbles (not pops) as they land: once as the
	 * first arrive and again as the last do.
	 */
	export function flyDeposit(
		color   : number,
		banked  : number,
		position: Vector3
	): void {
		BubbleField.launchFlights(
			color,
			position.x,
			position.y + 1,
			position.z,
			tanks[color].mouth,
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
		const position    = getTankPosition(index)
		const scale       = getTankScale(index)
		const radius      = getTankRadius(index)
		const glassRadius = TS.GLASS_RADIUS * scale
		const root        = engine.addEntity()
		Transform.create(root, { position: Vector3.create(position.x, BS.FLOOR_Y, position.z) })

		// The pod: base, cap, and the pipe up through the ceiling and north
		// off the edge of the factory. Its glass is the tinted cylinder below.
		const frame = engine.addEntity()
		Transform.create(frame, { parent: root, rotation: FRAME_ROTATION, scale: Vector3.create(scale, 1, scale) })
		GltfContainer.create(frame, { src: FRAME_SRC, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })

		// Invisible cylinder, solid to walk into. The pad around it banks on its own.
		const body = engine.addEntity()
		Transform.create(body, {
			parent  : root,
			position: Vector3.create(0, TS.HEIGHT / 2, 0),
			scale   : Vector3.create(radius * 2, TS.HEIGHT, radius * 2),
		})
		MeshCollider.setCylinder(body, 0.5, 0.5, [ColliderLayer.CL_PHYSICS])

		// Glass in the pod's window, tinted with the colour
		const glass = engine.addEntity()
		Transform.create(glass, {
			parent  : root,
			position: Vector3.create(0, TS.GLASS_BOTTOM + GLASS_SPAN / 2, 0),
			scale   : Vector3.create(glassRadius * 2, GLASS_SPAN, glassRadius * 2),
		})
		MeshRenderer.setCylinder(glass, 0.5, 0.5)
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

		// Name and fill count above the tank, pulled toward the middle of the
		// hall (south) so the text never cuts into the glass or the pipe
		const label = engine.addEntity()
		Transform.create(label, { parent: root, position: Vector3.create(0, TS.HEIGHT + LABEL_HEIGHT, -LABEL_FORWARD * scale) })
		TextShape.create(label, {
			text        : '',
			fontSize    : 6,
			textColor   : color,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

		// Unlock bar in front of the tank, hidden until it is the next to unlock
		const barRoot = engine.addEntity()
		Transform.create(barRoot, { parent: root, position: Vector3.create(0, BAR_HEIGHT, -BAR_FORWARD * scale), scale: Vector3.Zero() })
		const barBack = engine.addEntity()
		Transform.create(barBack, { parent: barRoot, scale: Vector3.create(BAR_WIDTH + 0.12, BAR_THICK, 0.06) })
		MeshRenderer.setBox(barBack)
		Material.setPbrMaterial(barBack, { albedoColor: BAR_BACK_COLOR, roughness: 0.8, metallic: 0, castShadows: false })
		const barFill = engine.addEntity()
		Transform.create(barFill, { parent: barRoot, scale: Vector3.Zero() })
		MeshRenderer.setBox(barFill)
		const barText = engine.addEntity()
		Transform.create(barText, { parent: barRoot, position: Vector3.create(0, 0.75, 0) })
		TextShape.create(barText, {
			text        : '',
			fontSize    : 2.6,
			textColor   : color,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(barText, { billboardMode: BillboardMode.BM_Y })

		// Flight targets: the mouth for deposits, the pipe's bend for launches.
		// Flights read a target's Transform as world space, so these have no
		// parent, and they aim ZOOM_TARGET_LIFT above a target, so they sit that
		// much lower.
		const mouth = engine.addEntity()
		Transform.create(mouth, { position: Vector3.create(position.x, BS.FLOOR_Y + TS.HEIGHT + 0.3 - BS.ZOOM_TARGET_LIFT, position.z) })
		const sky = engine.addEntity()
		Transform.create(sky, { position: Vector3.create(position.x, BS.FLOOR_Y + TS.PIPE_BEND - BS.ZOOM_TARGET_LIFT, position.z) })

		return { radius, glassRadius, glass, pad, fill, label, barFill, barRoot, barText, barShown: '-', mouth, sky, color, shown: 0, labelText: '', labelKey: Number.NaN, flashUntil: 0, flashing: false, locked: false, drainStart: 0, drainFrom: 0 }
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
