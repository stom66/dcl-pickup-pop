import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, InputAction, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { getPipeCenter, getPipeValve, getTankPosition, getTankScale, isPipeOn, PipeSettings as PS, TankSettings as TS } from 'src/shared/tanks'
import { timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { ClientMessaging } from 'src/client/clientMessaging'


type PipeView = {
	from      : number
	pipe      : Entity
	glass     : Entity
	fill      : Entity
	wheel     : Entity
	label     : Entity
	/** Flight target at the middle of the holding tank. */
	inlet     : Entity
	/** What is drawn now, so writes happen only on change. */
	shownOn   : boolean
	shownFill : number
	shownLabel: string
	hover     : string
	/** While a bank flows through, the holding tank shows full until this time. */
	busyUntil : number
}


// MARK: Vars
const METAL_COLOR      = Color4.create(0.42, 0.45, 0.5, 1)
const WHEEL_OFF_COLOR  = Color4.fromHexString('#c0392bff')
const GLASS_ALPHA      = 0.25
const PIPE_GLOW_ON     = 1.6
const WHEEL_SPIN       = 90
const POST_RADIUS      = 0.08
const WHEEL_THICK      = 0.12
const PIPE_SINK        = 0.15
const FILL_INSET       = 0.82
const FLY_MAX          = 30
const FLY_SPREAD_MS    = 600
const FLY_FLIGHT_MS    = 700
const HOP_MS           = 900
const TRANSFER_HOLD_MS = 300
const HINT_COLOR       = Color4.fromHexString('#ff4d4dff')
const OK_COLOR         = Color4.fromHexString('#7cf27cff')
const INTRO_HOLD_MS    = 4500
const INTRO_BANNER_MS  = 7000
const SETTLE_MS        = 4000
const SHOT_DELAY_MS    = 600


/**
 * Converter pipes in the world (`PipeSettings`), one between each tank and
 * the next. Each shows the local player's own state: the pipe glows in the
 * next colour while on, its valve wheel turns, and the clear holding tank
 * in its middle shows the pops waiting there (a third or two thirds full).
 * Clicking the valve turns the pipe on or off. While a bank flows through,
 * pops fly from the player into the holding tank and on up the chain, and
 * the holding tank stays full until the last of them land, then shows what
 * is left over, so it never flickers. The first time the local player
 * unlocks a second colour, a shot shows the first valve.
 */
export namespace Pipes {

	const views    : PipeView[] = []
	let seenUnlock = 0
	let statsSeen  = 0
	let didInit    = false


	// MARK: init
	/**
	 * Builds the five pipes and starts their system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (let from = 0; from < POP_COLORS.length - 1; from++) views.push(createPipe(from))
		Tanks.setPipeBankHandler(playBank)
		engine.addSystem(update, undefined, 'Pipes.update')
	}


	// MARK: isOn
	/**
	 * True when the local player's pipe from `from` is on and can carry pops.
	 */
	export function isOn(from: number): boolean {
		const stats = getLocalStats()
		return isPipeOn(stats?.pipesOn ?? 0, from, BubbleField.getLocalUnlocked())
	}


	// MARK: playBank
	/**
	 * Plays a bank of `banked` pops of `color` that the server sent up the
	 * local player's pipes: they fly from the player into the holding tank,
	 * then hop up each pipe that is on, as the next colour, into the tank
	 * where they stop. Every holding tank on the way shows full until the
	 * pops have passed. Returns false, playing nothing, when the colour's
	 * pipe is off, so the caller flies the pops straight into the tank.
	 */
	export function playBank(
		color   : number,
		banked  : number,
		position: Vector3
	): boolean {
		if (!isOn(color)) return false

		const now  = Date.now()
		let at     = color
		let delay  = 0
		let amount = banked

		BubbleField.launchFlights(at, position.x, position.y + 1, position.z, views[at].inlet, Math.min(FLY_MAX, Math.max(1, amount)), FLY_SPREAD_MS, FLY_FLIGHT_MS, false)
		delay += FLY_FLIGHT_MS + FLY_SPREAD_MS

		while (isOn(at)) {
			const view   = views[at]
			const next   = at + 1
			const out    = Math.floor(amount / PS.RATIO)
			const target = isOn(next) ? views[next].inlet : Tanks.getMouth(next)
			view.busyUntil = Math.max(view.busyUntil, now + delay + HOP_MS + TRANSFER_HOLD_MS)

			const inlet = Transform.get(view.inlet).position
			const count = Math.min(FLY_MAX, Math.max(1, out))
			const start = delay
			if (target !== null) {
				timers.setTimeout(() => {
					BubbleField.launchFlights(next, inlet.x, inlet.y + BS.ZOOM_TARGET_LIFT, inlet.z, target, count, FLY_SPREAD_MS, HOP_MS, false, 0.3)
				}, start)
			}

			delay += HOP_MS + FLY_SPREAD_MS / 2
			amount = Math.max(1, out)
			at     = next
		}

		timers.setTimeout(() => PopAudio.playDeposit(), delay)
		return true
	}


	// MARK: update
	function update(dt: number): void {
		const stats    = getLocalStats()
		const unlocked = BubbleField.getLocalUnlocked()
		const now      = Date.now()
		const mask     = stats?.pipesOn ?? 0
		const held     = stats?.pipeHeld ?? []

		for (const view of views) {
			const open = view.from + 1 < unlocked
			const on   = isPipeOn(mask, view.from, unlocked)
			const fill = now < view.busyUntil ? PS.RATIO : Math.max(0, Math.min(PS.RATIO, held[view.from] ?? 0))
			updateLook(view, on, open)
			updateFill(view, fill)
			updateLabel(view, on, open, fill)
			if (on) spinWheel(view, dt)
		}

		announceFirstPipe(stats !== null, unlocked)
	}


	// MARK: getLocalStats
	function getLocalStats() {
		const userId = getPlayer()?.userId
		return userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
	}


	// MARK: announceFirstPipe
	/**
	 * When the local player unlocks their second colour, a shot of the
	 * first valve plays after the cloud shot, and a banner says the pipe
	 * can now convert their pops. Saved progress already past that point
	 * plays nothing.
	 */
	function announceFirstPipe(
		hasStats: boolean,
		unlocked: number
	): void {
		if (!hasStats) return
		const now = Date.now()
		if (statsSeen === 0) statsSeen = now
		if (now - statsSeen < SETTLE_MS) return

		if (seenUnlock === 0) {
			seenUnlock = unlocked
			return
		}
		// Ascending starts over from the first colour, so the shot plays again
		if (unlocked < seenUnlock) {
			seenUnlock = unlocked
			return
		}
		if (unlocked === seenUnlock) return

		const was  = seenUnlock
		seenUnlock = unlocked
		if (was !== 1 || unlocked < 2) return

		const valve = getPipeValve(0)
		const from  = Vector3.create(valve.x - 3, BS.FLOOR_Y + 3.2, valve.z - 7)
		const at    = Vector3.create(valve.x, BS.FLOOR_Y + PS.VALVE_Y + 0.8, valve.z)
		// Starts a moment later, so the new colour's cloud shot goes first and this one waits for it
		timers.setTimeout(() => {
			UnlockCamera.playShot(from, at, INTRO_HOLD_MS, () => {
				const name = POP_COLORS[1].name.toUpperCase()
				PopAudio.playChime()
				Tanks.showHint(`YOU CAN NOW CONVERT YOUR POPS!   TURN ON THE CONVERSION PIPE TO SEND RED POPS TO ${name}`, Color4.fromHexString(`${POP_COLORS[1].hex}ff`), INTRO_BANNER_MS)
			})
		}, SHOT_DELAY_MS)
	}


	// MARK: updateLook
	/**
	 * Lights the pipe and wheel in the next colour while on; plain metal
	 * while off. Rebinds the valve's hover text. Writes only on change.
	 */
	function updateLook(
		view: PipeView,
		on  : boolean,
		open: boolean
	): void {
		const next  = POP_COLORS[view.from + 1].name.toUpperCase()
		const hover = !open ? `Unlock ${next} to use this pipe` : on ? 'Disable converter pipe' : 'Enable converter pipe'
		if (hover !== view.hover) {
			view.hover = hover
			bindValve(view, hover)
		}
		if (on === view.shownOn) return
		view.shownOn = on

		const tint = Color4.fromHexString(`${POP_COLORS[view.from + 1].hex}ff`)
		applyMetal(view.pipe, on ? tint : METAL_COLOR, on ? PIPE_GLOW_ON : 0)
		applyMetal(view.wheel, on ? tint : WHEEL_OFF_COLOR, on ? PIPE_GLOW_ON : 0.3)
	}


	// MARK: updateFill
	/** Shows `fill` of `RATIO` pops in the holding tank. Writes only on change. */
	function updateFill(
		view: PipeView,
		fill: number
	): void {
		if (fill === view.shownFill) return
		view.shownFill = fill

		const span      = PS.MINI_HEIGHT * FILL_INSET
		const height    = span * fill / PS.RATIO
		const width     = PS.MINI_RADIUS * 2 * FILL_INSET
		const transform = Transform.getMutable(view.fill)
		transform.position = Vector3.create(0, -span / 2 + height / 2, 0)
		transform.scale    = height > 0.01 ? Vector3.create(width, height, width) : Vector3.Zero()
	}


	// MARK: updateLabel
	function updateLabel(
		view: PipeView,
		on  : boolean,
		open: boolean,
		fill: number
	): void {
		const next = POP_COLORS[view.from + 1].name.toUpperCase()
		const text = !open
			? `CONVERTER\nLOCKED`
			: on
				? `CONVERTING TO ${next}\n${fill} / ${PS.RATIO}`
				: `CONVERTER OFF\n${PS.RATIO} : 1`
		if (text === view.shownLabel) return
		view.shownLabel = text
		TextShape.getMutable(view.label).text = text
	}


	// MARK: spinWheel
	function spinWheel(
		view: PipeView,
		dt  : number
	): void {
		const transform = Transform.getMutable(view.wheel)
		transform.rotation = Quaternion.multiply(transform.rotation, Quaternion.fromEulerDegrees(0, WHEEL_SPIN * dt, 0))
	}


	// MARK: bindValve
	function bindValve(
		view : PipeView,
		hover: string
	): void {
		pointerEventsSystem.removeOnPointerDown(view.wheel)
		pointerEventsSystem.onPointerDown(
			{
				entity: view.wheel,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : hover,
					maxDistance : PS.RANGE,
					showFeedback: true,
				},
			},
			() => toggle(view)
		)
	}


	// MARK: toggle
	/** Asks the server to flip a pipe, or explains why it cannot. */
	function toggle(view: PipeView): void {
		const next = POP_COLORS[view.from + 1].name
		if (view.from + 1 >= BubbleField.getLocalUnlocked()) {
			Tanks.showHint(`Unlock ${next.toLowerCase()} before using this pipe`, HINT_COLOR)
			return
		}

		const on = !isOn(view.from)
		ClientMessaging.requestPipesSet(view.from, on)
		const from = POP_COLORS[view.from].name.toLowerCase()
		Tanks.showHint(
			on ? `Converter on: banked ${from} pops go to ${next.toLowerCase()}, ${PS.RATIO} to 1` : `Converter off: ${from} pops stay in the ${from} tank`,
			on ? OK_COLOR : HINT_COLOR
		)
	}


	// MARK: createPipe
	function createPipe(from: number): PipeView {
		const center = getPipeCenter(from)
		const valve  = getPipeValve(from)
		// Ends sink into each pod's glass, which is narrower than its base at this height
		const left   = getTankPosition(from).x + TS.GLASS_RADIUS * getTankScale(from) - PIPE_SINK
		const right  = getTankPosition(from + 1).x - TS.GLASS_RADIUS * getTankScale(from + 1) + PIPE_SINK
		const y      = BS.FLOOR_Y + PS.Y
		const source = Color4.fromHexString(`${POP_COLORS[from].hex}ff`)
		const next   = Color4.fromHexString(`${POP_COLORS[from + 1].hex}ff`)

		// The pipe, lying along x from one tank wall to the next
		const pipe = engine.addEntity()
		Transform.create(pipe, {
			position: Vector3.create((left + right) / 2, y, center.z),
			rotation: Quaternion.fromEulerDegrees(0, 0, 90),
			scale   : Vector3.create(PS.RADIUS * 2, right - left, PS.RADIUS * 2),
		})
		MeshRenderer.setCylinder(pipe)
		applyMetal(pipe, METAL_COLOR, 0)

		// The clear holding tank at its middle, with its fill column
		const glass = engine.addEntity()
		Transform.create(glass, {
			position: Vector3.create(center.x, y, center.z),
			scale   : Vector3.create(PS.MINI_RADIUS * 2, PS.MINI_HEIGHT, PS.MINI_RADIUS * 2),
		})
		MeshRenderer.setCylinder(glass)
		Material.setPbrMaterial(glass, {
			albedoColor      : Color4.create(0.85, 0.95, 1, GLASS_ALPHA),
			emissiveColor    : Color3.create(source.r, source.g, source.b),
			emissiveIntensity: 0.15,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			metallic         : 0,
			roughness        : 0.1,
			castShadows      : false,
		})

		const fillRoot = engine.addEntity()
		Transform.create(fillRoot, { position: Vector3.create(center.x, y, center.z) })
		const fill = engine.addEntity()
		Transform.create(fill, { parent: fillRoot, scale: Vector3.Zero() })
		MeshRenderer.setCylinder(fill)
		Material.setPbrMaterial(fill, {
			albedoColor      : source,
			emissiveColor    : Color3.create(source.r, source.g, source.b),
			emissiveIntensity: 0.9,
			metallic         : 0,
			roughness        : 0.4,
			castShadows      : false,
		})

		// The valve: a post in front of the holding tank, and a wheel facing the hall
		const post = engine.addEntity()
		Transform.create(post, {
			position: Vector3.create(valve.x, BS.FLOOR_Y + PS.VALVE_Y / 2, valve.z),
			scale   : Vector3.create(POST_RADIUS * 2, PS.VALVE_Y, POST_RADIUS * 2),
		})
		MeshRenderer.setCylinder(post)
		applyMetal(post, METAL_COLOR, 0)

		const wheelRoot = engine.addEntity()
		Transform.create(wheelRoot, {
			position: Vector3.create(valve.x, BS.FLOOR_Y + PS.VALVE_Y, valve.z - POST_RADIUS),
			rotation: Quaternion.fromEulerDegrees(90, 0, 0),
		})
		const wheel = engine.addEntity()
		Transform.create(wheel, {
			parent: wheelRoot,
			scale : Vector3.create(PS.VALVE_RADIUS * 2, WHEEL_THICK, PS.VALVE_RADIUS * 2),
		})
		MeshRenderer.setCylinder(wheel)
		MeshCollider.setCylinder(wheel, 0.5, 0.5, [ColliderLayer.CL_POINTER])
		applyMetal(wheel, WHEEL_OFF_COLOR, 0.3)

		// Label above the holding tank
		const label = engine.addEntity()
		Transform.create(label, { position: Vector3.create(center.x, y + PS.MINI_HEIGHT / 2 + 0.7, center.z) })
		TextShape.create(label, {
			text        : '',
			fontSize    : 2.6,
			textColor   : next,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

		// Flights read a target's Transform as world space and aim ZOOM_TARGET_LIFT above it
		const inlet = engine.addEntity()
		Transform.create(inlet, { position: Vector3.create(center.x, y - BS.ZOOM_TARGET_LIFT, center.z) })

		return { from, pipe, glass, fill, wheel, label, inlet, shownOn: true, shownFill: -1, shownLabel: '', hover: '', busyUntil: 0 }
	}


	// MARK: applyMetal
	function applyMetal(
		entity: Entity,
		color : Color4,
		glow  : number
	): void {
		Material.setPbrMaterial(entity, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: glow,
			metallic         : 0.6,
			roughness        : 0.35,
			castShadows      : false,
		})
	}
}
