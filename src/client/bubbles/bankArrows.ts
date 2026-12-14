import { engine, Entity, Font, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { FONT_AWESOME_SOLID, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { getTankPosition, TankSettings as TS } from 'src/shared/tanks'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Tanks } from 'src/client/bubbles/tanks'


type Point = { x: number, z: number }
type PathSample = { x: number, z: number, dist: number }


// MARK: Vars
const ARROW_SPACING     = 3.5
const MAX_ARROW_COUNT   = 40
const PATH_SAMPLE_COUNT = 48
const ARROW_GLYPH       = ''
const ARROW_FONT_SIZE   = 5
const ARROW_SCALE       = 2.6
const ARROW_Y           = BS.FLOOR_Y + 0.12
const ARROW_COLOR       = Color4.fromHexString('#3dff6eff')
const ARRIVE_DISTANCE   = 3
// The trail ends on the floor in front of the tank, toward the middle of the hall
const TARGET_FORWARD    = TS.RADIUS + 1.5
const FULL_HINT_MS      = 5000
const HIDDEN_SCALE      = Vector3.create(0, 0, 0)


/**
 * Floor arrows for a new player: while they only have red unlocked and
 * their backpack is full, a trail of chevrons on the floor leads from
 * them to the red tank, and the banner tells them to bank there. The trail
 * curves out of the direction they face, like the guidance trail in the
 * Kaiju scene, and is local to each player.
 */
export namespace BankArrows {

	const markers    : Entity[] = []
	const pathSamples: PathSample[] = []
	let smoothPlayer : Point | null = null
	let wasFull      = false
	let didInit      = false


	// MARK: init
	/**
	 * Starts the arrow system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(update, undefined, 'BankArrows.update')
	}


	// MARK: update
	function update(dt: number): void {
		const full   = isFullOnRed()
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (full && !wasFull) Tanks.showHint('YOUR BACKPACK IS FULL!   BANK THEM AT THE RED TANK', ARROW_COLOR, FULL_HINT_MS)
		wasFull = full

		if (!full || player === null) {
			smoothPlayer = null
			hideFrom(0)
			return
		}

		const tank   = getTankPosition(0)
		const target = { x: tank.x, z: tank.z - TARGET_FORWARD }
		const blend  = Math.min(1, 1 - Math.exp(-Math.max(0, dt) * 12))
		if (smoothPlayer === null) smoothPlayer = { x: player.position.x, z: player.position.z }
		else {
			smoothPlayer.x += (player.position.x - smoothPlayer.x) * blend
			smoothPlayer.z += (player.position.z - smoothPlayer.z) * blend
		}

		const start    = smoothPlayer
		const dx       = target.x - start.x
		const dz       = target.z - start.z
		const distance = Math.hypot(dx, dz)
		if (distance < ARRIVE_DISTANCE) {
			hideFrom(0)
			return
		}

		const direction = { x: dx / distance, z: dz / distance }
		const facing    = Vector3.rotate(Vector3.Forward(), player.rotation)
		const facingLen = Math.hypot(facing.x, facing.z)
		let heading     = facingLen > 0.001 ? { x: facing.x / facingLen, z: facing.z / facingLen } : direction
		if (heading.x * direction.x + heading.z * direction.z < 0.15) heading = direction

		const side     = { x: -heading.z, z: heading.x }
		const bend     = Math.max(-1, Math.min(1, side.x * direction.x + side.z * direction.z)) * Math.min(distance * 0.16, 16)
		const lead     = Math.min(distance * 0.28, 20)
		const approach = Math.min(distance * 0.22, 16)
		const controlA = { x: start.x + heading.x * lead, z: start.z + heading.z * lead }
		const controlB = { x: target.x - direction.x * approach + side.x * bend, z: target.z - direction.z * approach + side.z * bend }
		const length   = buildPath(start, controlA, controlB, target)

		// Fixed distances from the player keep nearby chevrons still as the path shortens
		const count = Math.min(MAX_ARROW_COUNT, Math.max(0, Math.floor((length - ARROW_SPACING * 0.5) / ARROW_SPACING)))
		while (markers.length < count) markers.push(createMarker())
		for (let index = 0; index < count; index++) {
			const sample = sampleAt((index + 0.5) * ARROW_SPACING)
			if (sample === null) {
				Transform.getMutable(markers[index]).scale = HIDDEN_SCALE
				continue
			}
			placeMarker(markers[index], sample.x, sample.z, Math.atan2(sample.tx, sample.tz) * 180 / Math.PI)
		}
		hideFrom(count)
	}


	// MARK: isFullOnRed
	/** True while the local player has only red unlocked and a full backpack. */
	function isFullOnRed(): boolean {
		if (BubbleField.getLocalUnlocked() !== 1) return false
		if (BubbleField.getLocalStats().backpackCapacity <= 0) return false
		return BubbleField.getLocalRoom() <= 0
	}


	// MARK: createMarker
	function createMarker(): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, { scale: HIDDEN_SCALE })
		TextShape.create(entity, {
			text        : ARROW_GLYPH,
			fontSize    : ARROW_FONT_SIZE,
			font        : Font.F_SANS_SERIF,
			fontSrc     : FONT_AWESOME_SOLID,
			textColor   : ARROW_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		return entity
	}


	// MARK: placeMarker
	function placeMarker(
		entity: Entity,
		x     : number,
		z     : number,
		yaw   : number
	): void {
		const transform    = Transform.getMutable(entity)
		transform.position = Vector3.create(x, ARROW_Y, z)
		// Pitch -90 lays the glyph flat; yaw + 180 points the chevron along the path, away from the player
		transform.rotation = Quaternion.fromEulerDegrees(-90, yaw + 180, 0)
		transform.scale    = Vector3.create(ARROW_SCALE, ARROW_SCALE, ARROW_SCALE)
	}


	// MARK: hideFrom
	function hideFrom(first: number): void {
		for (let index = first; index < markers.length; index++) {
			const transform = Transform.getMutable(markers[index])
			if (transform.scale.x !== 0) transform.scale = HIDDEN_SCALE
		}
	}


	// MARK: buildPath
	/** Rebuilds arc-length samples along the curve from the player. Returns its length. */
	function buildPath(
		start   : Point,
		controlA: Point,
		controlB: Point,
		target  : Point
	): number {
		pathSamples.length = 0
		let previous = curvePoint(start, controlA, controlB, target, 0)
		let length   = 0
		pathSamples.push({ x: previous.x, z: previous.z, dist: 0 })
		for (let step = 1; step <= PATH_SAMPLE_COUNT; step++) {
			const point = curvePoint(start, controlA, controlB, target, step / PATH_SAMPLE_COUNT)
			length     += Math.hypot(point.x - previous.x, point.z - previous.z)
			pathSamples.push({ x: point.x, z: point.z, dist: length })
			previous    = point
		}
		return length
	}


	// MARK: sampleAt
	/** A point and forward tangent at a distance along the path, or null past its end. */
	function sampleAt(along: number): { x: number, z: number, tx: number, tz: number } | null {
		if (pathSamples.length < 2 || along < 0 || along > pathSamples[pathSamples.length - 1].dist) return null
		for (let index = 1; index < pathSamples.length; index++) {
			const next = pathSamples[index]
			if (along > next.dist) continue
			const prev    = pathSamples[index - 1]
			const alpha   = (along - prev.dist) / (next.dist - prev.dist || 1)
			const tangent = Math.hypot(next.x - prev.x, next.z - prev.z) || 1
			return {
				x : prev.x + (next.x - prev.x) * alpha,
				z : prev.z + (next.z - prev.z) * alpha,
				tx: (next.x - prev.x) / tangent,
				tz: (next.z - prev.z) / tangent,
			}
		}
		return null
	}


	// MARK: curvePoint
	/** A point on the cubic Bezier guide curve. */
	function curvePoint(
		start   : Point,
		controlA: Point,
		controlB: Point,
		target  : Point,
		t       : number
	): Point {
		const u = 1 - t
		const a = u * u * u
		const b = 3 * u * u * t
		const c = 3 * u * t * t
		const d = t * t * t
		return {
			x: start.x * a + controlA.x * b + controlB.x * c + target.x * d,
			z: start.z * a + controlA.z * b + controlB.z * c + target.z * d,
		}
	}
}
