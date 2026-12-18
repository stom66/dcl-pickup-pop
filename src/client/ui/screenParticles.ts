import { engine, Transform, UiCanvasInformation } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { easingFunctions } from '@stom66/dcl-ui-component-kit'

import { RAIN_COLORS } from 'src/shared/bubbles'

import { BubbleField } from 'src/client/bubbles/bubbleField'


// MARK: Vars
const MAX_PARTICLES  = 256
/** Vertical field of view the projection assumes; the Explorer does not expose its own. */
const CAMERA_FOV_DEG = 60
const EDGE_MARGIN    = 0.03
/** Sparks in one celebration burst. */
const BURST_COUNT    = 64
const POP_TINTS      = RAIN_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))
const SPARK_TINTS    = [Color4.fromHexString('#ffd257ff'), Color4.fromHexString('#fff4b0ff'), Color4.fromHexString('#7fd8ffff'), Color4.White()]


/** A point on screen, as fractions of the screen: 0,0 top left, 1,1 bottom right. */
export type ScreenPoint = {
	x: number
	y: number
}


/** One particle as the particle layer draws it this frame. */
export type ScreenParticle = {
	key  : string
	icon : string
	x    : number
	y    : number
	size : number
	color: Color4
}


type Particle = {
	id       : number
	icon     : string
	color    : Color4
	size     : number
	startAt  : number
	duration : number
	from     : ScreenPoint
	/** A fixed end point, or null to follow `toWorld` on screen. */
	to       : ScreenPoint | null
	toWorld  : Vector3 | null
	/** Follow the backpack icon, which the HUD moves. */
	toPack   : boolean
	/** Sideways bow of the path, in screen heights. */
	bend     : number
	/** Size at the end, as a share of `size`. */
	endScale : number
	kind     : 'spark' | 'fly'
}


/**
 * Short-lived on-screen particles, drawn by `ParticlesLayer`: celebration
 * sparks bursting from a point, pops streaming from a point into the
 * backpack icon, and pops flying from the backpack bar to a point in the
 * world when pops are spent. Positions are fractions of the screen, so
 * they do not depend on the UI's virtual pixel size.
 */
export namespace ScreenParticles {

	const live: Particle[] = []
	let nextId = 1
	// Where the HUD draws the backpack bar; the HUD sets it each frame
	let pack = { centerY: 0.92, halfWidth: 0.14, iconX: 0.42 }


	// MARK: setPackAnchor
	/**
	 * Tells the particles where the HUD's backpack is, in the HUD's virtual
	 * pixels: the bar's middle height above the bottom of the screen, the
	 * row's width, the virtual canvas height, and the backpack icon's
	 * centre measured from the left of that row.
	 */
	export function setPackAnchor(
		bottomPx      : number,
		widthPx       : number,
		canvasHeightPx: number,
		iconCenterPx  : number
	): void {
		const canvasW = canvasHeightPx * getAspect()
		pack = {
			centerY  : 1 - bottomPx / canvasHeightPx,
			halfWidth: (widthPx / 2) / canvasW,
			iconX    : 0.5 + (iconCenterPx - widthPx / 2) / canvasW,
		}
	}


	// MARK: burst
	/**
	 * Celebration sparks flying out from `at` and fading. With `rim` (in
	 * screen heights) they start on a ring that far out, so they burst from
	 * around something drawn at `at` rather than from behind it.
	 */
	export function burst(
		at   : ScreenPoint,
		count: number = BURST_COUNT,
		rim  : number = 0
	): void {
		const now    = Date.now()
		const aspect = getAspect()

		for (let i = 0; i < count; i++) {
			const angle    = (i / count) * Math.PI * 2 + Math.random() * 0.4
			const distance = rim + 0.1 + Math.random() * 0.14
			const start    = rim * (0.85 + Math.random() * 0.3)
			add({
				icon    : Math.random() < 0.6 ? 'star' : 'circle',
				color   : SPARK_TINTS[i % SPARK_TINTS.length],
				size    : 14 + Math.random() * 16,
				startAt : now + Math.random() * 60,
				duration: 520 + Math.random() * 280,
				from    : { x: at.x + Math.cos(angle) * start / aspect, y: at.y + Math.sin(angle) * start },
				to      : { x: at.x + Math.cos(angle) * distance / aspect, y: at.y + Math.sin(angle) * distance },
				toWorld : null,
				toPack  : false,
				bend    : 0,
				endScale: 0.4,
				kind    : 'spark',
			})
		}
	}


	// MARK: confetti
	/**
	 * Confetti in the pop colours bursting from `at` and drifting down as it
	 * fades. Pieces are squares and circles of mixed sizes. `drop` is how
	 * far below `at` the pieces are pushed, in screen heights; 0 keeps the
	 * burst centred on `at`.
	 */
	export function confetti(
		at   : ScreenPoint,
		count: number = BURST_COUNT,
		drop : number = 0.06,
	): void {
		const now    = Date.now()
		const aspect = getAspect()

		for (let i = 0; i < count; i++) {
			const angle    = Math.random() * Math.PI * 2
			const distance = 0.08 + Math.random() * 0.16
			const fall     = drop > 0 ? drop + Math.random() * drop : 0
			add({
				icon    : Math.random() < 0.6 ? 'square' : 'circle',
				color   : POP_TINTS[i % POP_TINTS.length],
				size    : 10 + Math.random() * 12,
				startAt : now + Math.random() * 80,
				duration: 800 + Math.random() * 500,
				from    : at,
				// Biased downward, so it reads as falling confetti rather than sparks
				to      : { x: at.x + Math.cos(angle) * distance / aspect, y: at.y + Math.sin(angle) * distance * 0.7 + fall },
				toWorld : null,
				toPack  : false,
				bend    : (Math.random() * 2 - 1) * 0.05,
				endScale: 0.6,
				kind    : 'spark',
			})
		}
	}


	// MARK: spendTo
	/**
	 * Pops leaving the backpack bar and flying into `target` (a world
	 * position, such as a shop computer) on screen. More pops for bigger
	 * prices, coloured like the pops the player carries.
	 */
	export function spendTo(
		target: Vector3,
		cost  : number
	): void {
		const now   = Date.now()
		const count = Math.max(6, Math.min(24, Math.round(Math.sqrt(cost))))
		const tints = carriedTints()

		for (let i = 0; i < count; i++) {
			add({
				icon    : 'circle',
				color   : tints[Math.floor(Math.random() * tints.length)],
				size    : 48 + Math.random() * 30,
				startAt : now + i * 35,
				duration: 560 + Math.random() * 200,
				from    : { x: 0.5 + (Math.random() * 2 - 1) * pack.halfWidth, y: pack.centerY },
				to      : null,
				toWorld : target,
				toPack  : false,
				bend    : (Math.random() * 2 - 1) * 0.18,
				endScale: 0.35,
				kind    : 'fly',
			})
		}
	}


	// MARK: streamToPack
	/**
	 * A guided stream of pops from `from` into the backpack icon. They share
	 * one curved path and leave one after another, following the icon if the
	 * HUD moves. `pops` only decides how many are drawn.
	 */
	export function streamToPack(
		from : ScreenPoint,
		color: Color4,
		pops : number
	): void {
		if (pops <= 0) return

		const now   = Date.now()
		const count = Math.max(10, Math.min(36, Math.round(6 + Math.sqrt(pops) * 2)))
		const bend  = (Math.random() < 0.5 ? -1 : 1) * 0.16

		for (let i = 0; i < count; i++) {
			add({
				icon    : 'circle',
				color,
				size    : 33 + Math.random() * 21,
				startAt : now + i * 42,
				duration: 720 + Math.random() * 140,
				from,
				to      : null,
				toWorld : null,
				toPack  : true,
				bend    : bend + (Math.random() * 2 - 1) * 0.025,
				endScale: 0.4,
				kind    : 'fly',
			})
		}
	}


	// MARK: sample
	/**
	 * The particles to draw this frame. Drops finished ones.
	 */
	export function sample(): ScreenParticle[] {
		const now = Date.now()
		const out: ScreenParticle[] = []

		for (let i = live.length - 1; i >= 0; i--) {
			const particle = live[i]
			const t = (now - particle.startAt) / particle.duration
			if (t >= 1) {
				live.splice(i, 1)
				continue
			}
			if (t < 0) continue

			const end = particle.toPack
				? { x: pack.iconX, y: pack.centerY }
				: particle.to ?? (particle.toWorld ? worldToScreen(particle.toWorld) : null) ?? particle.from
			const point = particle.kind === 'spark'
				? lerpPoint(particle.from, end, easingFunctions.easeOutCubic(t))
				: bowPoint(particle.from, end, particle.bend, easingFunctions.easeInQuad(t))
			const fade  = particle.kind === 'spark' ? 1 - Math.max(0, (t - 0.4) / 0.6) : Math.min(1, t * 8) * (1 - Math.max(0, (t - 0.85) / 0.15))
			const scale = 1 + (particle.endScale - 1) * t

			out.push({
				key  : `particle-${particle.id}`,
				icon : particle.icon,
				x    : point.x,
				y    : point.y,
				size : particle.size * scale,
				color: Color4.create(particle.color.r, particle.color.g, particle.color.b, particle.color.a * fade),
			})
		}
		return out
	}


	// MARK: worldToScreen
	/**
	 * Where a world position shows on screen, from the camera's transform
	 * and `CAMERA_FOV_DEG`. Points off screen or behind the camera are held
	 * at the nearest screen edge, so pops still fly toward them.
	 */
	export function worldToScreen(position: Vector3): ScreenPoint | null {
		const camera = Transform.getOrNull(engine.CameraEntity)
		if (!camera) return null

		const inverse = Quaternion.create(-camera.rotation.x, -camera.rotation.y, -camera.rotation.z, camera.rotation.w)
		const local   = Vector3.rotate(Vector3.subtract(position, camera.position), inverse)
		const tanY    = Math.tan((CAMERA_FOV_DEG * Math.PI / 180) / 2)
		const aspect  = getAspect()

		let x = local.x / (tanY * aspect)
		let y = local.y / tanY
		if (local.z > 0.1) {
			x /= local.z
			y /= local.z
		} else {
			// Behind the camera: push it to the edge on the same side, or the bottom when dead behind
			if (x === 0 && y === 0) y = -1
			const length = Math.hypot(x, y)
			x = (x / length) * 2
			y = (y / length) * 2
		}

		return {
			x: clamp(0.5 + x * 0.5, EDGE_MARGIN, 1 - EDGE_MARGIN),
			y: clamp(0.5 - y * 0.5, EDGE_MARGIN, 1 - EDGE_MARGIN),
		}
	}


	// MARK: add
	function add(particle: Omit<Particle, 'id'>): void {
		if (live.length >= MAX_PARTICLES) live.shift()
		live.push({ ...particle, id: nextId++ })
	}


	// MARK: carriedTints
	/** Colours of the pops the local player carries, one entry per colour held. */
	function carriedTints(): Color4[] {
		const carried = BubbleField.getCarried(getPlayer()?.userId)
		const tints   = POP_TINTS.filter((_, index) => (carried[index] ?? 0) > 0)
		return tints.length > 0 ? tints : [POP_TINTS[0]]
	}


	// MARK: getAspect
	/** Screen width over height. */
	export function getAspect(): number {
		const canvas = UiCanvasInformation.getOrNull(engine.RootEntity)
		return canvas && canvas.height > 0 ? canvas.width / canvas.height : 16 / 9
	}
}


// MARK: lerpPoint
function lerpPoint(
	a: ScreenPoint,
	b: ScreenPoint,
	t: number
): ScreenPoint {
	return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}


// MARK: bowPoint
/** A point on a curve from `a` to `b` that bows sideways by `bend`. */
function bowPoint(
	a   : ScreenPoint,
	b   : ScreenPoint,
	bend: number,
	t   : number
): ScreenPoint {
	const mid     = lerpPoint(a, b, 0.5)
	const control = { x: mid.x + bend, y: mid.y - Math.abs(bend) * 0.5 }
	const u       = 1 - t
	return {
		x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
		y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
	}
}


// MARK: clamp
function clamp(
	value: number,
	min  : number,
	max  : number
): number {
	return Math.min(max, Math.max(min, value))
}
