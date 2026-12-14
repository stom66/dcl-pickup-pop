import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, InputAction, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { DYNAPUFF_FONT } from 'src/shared/fonts'
import { getTankPosition, TankSettings as TS } from 'src/shared/tanks'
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
const SKY_HEIGHT        = 60
const GLASS_ALPHA       = 0.22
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
/** E reaches the tank from anywhere on its pad (distance to the glass surface). */
/** Pointer reach past the deposit range: the ray hits the tank's wall. */
const BANK_REACH_EXTRA  = 1


/**
 * The colour tanks in the world. Each shows the local player's own fill,
 * which rises smoothly as they bank. Pressing E on a tank asks the server to
 * bank that colour; when the backpack count for it drops, the client flies
 * those pops from the player into the tank's mouth. A launch
 * (`NOTIFY_BUBBLES_TANK_LAUNCH`) flashes the tank and fires a fountain of
 * pops into the sky, with a banner for the local player.
 */
export namespace Tanks {

	const tanks      : Tank[] = []
	const bankAskedAt: number[] = POP_COLORS.map(() => 0)
	let lastCarried  : number[] | null = null
	let banner       : TankBanner | null = null
	let appliedRange = -1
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
	 * Shows a short message in the banner slot.
	 */
	export function showHint(
		text : string,
		color: Color4
	): void {
		banner = { text, color, until: Date.now() + HINT_MS }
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
			banner = {
				text : `${POP_COLORS[data.color].name.toUpperCase()} TANK LAUNCHED!   +${data.xp} XP`,
				color: tank.color,
				until: Date.now() + BANNER_MS,
			}
		}
		console.log('Tanks: handleLaunch: colour', data.color, 'xp', data.xp, 'local', isLocal)
	}


	// MARK: update
	function update(dt: number): void {
		const userId = getPlayer()?.userId
		const fill   = BubbleField.getTankFill(userId)
		const now    = Date.now()

		const range = BubbleField.getLocalStats().depositRange
		if (range !== appliedRange) applyRange(range)

		tanks.forEach((tank, index) => {
			updateFill(tank, fill[index] / TS.CAPACITY, dt)
			updateLabel(tank, index, fill[index])
			updateFlash(tank, now)
		})

		detectDeposits(userId, now)
	}


	// MARK: requestBank
	/**
	 * E on a tank: asks the server to bank that colour, or says the pack has
	 * none of it.
	 */
	function requestBank(color: number): void {
		const carried = BubbleField.getCarried(getPlayer()?.userId)[color]
		if (carried <= 0) {
			banner = {
				text : `No ${POP_COLORS[color].name.toLowerCase()} pops in your pack`,
				color: tanks[color].color,
				until: Date.now() + HINT_MS,
			}
			return
		}

		bankAskedAt[color] = Date.now()
		ClientMessaging.requestBubblesBank(color)
	}


	// MARK: updateFill
	/** Eases the fill column toward the banked fraction. */
	function updateFill(
		tank  : Tank,
		target: number,
		dt    : number
	): void {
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
		tank : Tank,
		index: number,
		fill : number
	): void {
		const text = `${POP_COLORS[index].name.toUpperCase()}\n${fill} / ${TS.CAPACITY}`
		if (text === tank.labelText) return
		tank.labelText = text
		TextShape.getMutable(tank.label).text = text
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
		applyGlass(tank.glass, tank.color, flashing ? FLASH_GLOW : GLASS_GLOW)
	}


	// MARK: detectDeposits
	/**
	 * When the local backpack count of a colour drops soon after the player
	 * pressed E on that tank, the server banked it: fly those pops in.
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

		for (let at = 0; at < carried.length; at++) {
			const banked = before[at] - carried[at]
			if (banked <= 0 || now - bankAskedAt[at] > BANK_WAIT_MS) continue
			bankAskedAt[at] = 0
			flyDeposit(at, banked, player.position)
		}
	}


	// MARK: applyRange
	/**
	 * Sets every tank's E reach and pad ring to the local player's deposit
	 * range. Re-registering the pointer event replaces the old one.
	 */
	function applyRange(range: number): void {
		appliedRange = range
		const diameter = (TS.RADIUS + range) * 2

		tanks.forEach((tank, index) => {
			Transform.getMutable(tank.pad).scale = Vector3.create(diameter, diameter, 1)
			pointerEventsSystem.onPointerDown(
				{
					entity: tank.glass,
					opts  : {
						button      : InputAction.IA_PRIMARY,
						hoverText   : `Bank ${POP_COLORS[index].name.toLowerCase()} pops`,
						maxDistance : range + BANK_REACH_EXTRA,
						showFeedback: true,
					},
				},
				() => requestBank(index)
			)
		})
	}


	// MARK: flyDeposit
	/**
	 * Flies banked pops from the player into a tank's mouth, with underwater
	 * bubbles (not pops) as they land: once as the first arrive and again
	 * as the last do.
	 */
	function flyDeposit(
		at      : number,
		banked  : number,
		position: Vector3
	): void {
		BubbleField.launchFlights(
			at,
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

		// Glass shell, solid to walk into, and E on it banks this colour
		const glass = engine.addEntity()
		Transform.create(glass, {
			parent  : root,
			position: Vector3.create(0, TS.HEIGHT / 2, 0),
			scale   : Vector3.create(TS.RADIUS * 2, TS.HEIGHT, TS.RADIUS * 2),
		})
		MeshRenderer.setCylinder(glass, 0.5, 0.5)
		MeshCollider.setCylinder(glass, 0.5, 0.5, [ColliderLayer.CL_PHYSICS, ColliderLayer.CL_POINTER])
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
		Transform.create(sky, { position: Vector3.create(position.x, SKY_HEIGHT - BS.ZOOM_TARGET_LIFT, position.z) })

		return { glass, pad, fill, label, mouth, sky, color, shown: 0, labelText: '', flashUntil: 0, flashing: false }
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
