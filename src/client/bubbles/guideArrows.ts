import { engine, Entity, Font, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { FONT_AWESOME_SOLID, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { AbilityId, getAbilityCost } from 'src/shared/gadgets'
import { ABILITY_SPOTS, getShopSpotFront, isInShop, SHOP_DOOR } from 'src/shared/shop'
import { getTankPosition, TankSettings as TS } from 'src/shared/tanks'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Mortar } from 'src/client/bubbles/mortar'
import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { ShopStations } from 'src/client/bubbles/shopStations'
import { Tanks } from 'src/client/bubbles/tanks'
import { ScreenStage } from 'src/client/ui/screenStage'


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
// The bank trail ends on the floor in front of the tank, toward the middle of the hall
const TARGET_FORWARD    = TS.RADIUS + 1.5
// An ability trail ends where the player stands to use the computer
const SHOP_FORWARD      = 1.8
const FULL_HINT_MS      = 5000
const ABILITY_HINT_MS   = 4500
const HIDDEN_SCALE      = Vector3.create(0, 0, 0)
// How far the trail's start or goal (metres) or facing (unit vector) must move before it is laid out again
const LAYOUT_EPSILON    = 0.01
const HEADING_EPSILON   = 0.002
// Points either side of the shop door; a trail between the hall and the shop passes through both
const DOOR_HALL         = { x: SHOP_DOOR.x - 3, z: SHOP_DOOR.z }
const DOOR_SHOP         = { x: SHOP_DOOR.x + 3, z: SHOP_DOOR.z }
const ABILITY_ORDER     : AbilityId[] = ['pulse', 'mortar']
const ABILITY_HINTS     : Record<AbilityId, string> = {
	pulse : 'AUTO PULSE UNLOCKED!',
	mortar: 'ZOOP UNLOCKED!',
}
const ABILITY_COLORS    : Record<AbilityId, Color4> = {
	pulse : Color4.fromHexString('#7fe7ffff'),
	mortar: Color4.fromHexString('#ff7a3dff'),
}


/**
 * Floor arrows that lead the local player somewhere, one goal at a time,
 * like the guidance trail in the Kaiju scene:
 *
 * 1. While they only have red unlocked and their backpack is full, to the
 *    red tank, with a banner telling them to bank there.
 * 2. Otherwise, once the shop is open (`ShopDoor`) and the ability stall
 *    is unlocked, their backpack can hold an ability's price and they do
 *    not own it yet, to that ability's computer in the shop, Auto pulse
 *    first. The banner announces each ability once a session, when it
 *    first becomes affordable.
 *
 * The trail curves out of the direction the player faces, and passes
 * through the shop door when the player and the goal are on different
 * sides of it. Each player sees only their own.
 */
export namespace GuideArrows {

	const markers    : Entity[] = []
	const pathSamples: PathSample[] = []
	const announced  = new Set<AbilityId>()
	let smoothPlayer : Point | null = null
	/** Markers that may be visible: indexes at or past this are already hidden. */
	let shownCount   = 0
	/** Inputs the trail was last laid out for; the layout is skipped while they hold still. */
	let laidOut      : { sx: number, sz: number, tx: number, tz: number, hx: number, hz: number, stops: number } | null = null
	let wasFull      = false
	let previewBank  = false
	let didInit      = false


	// MARK: init
	/**
	 * Starts the arrow system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(update, undefined, 'GuideArrows.update')
	}


	// MARK: previewBankRoute
	/** Show the red tank route during the factory tour. */
	export function previewBankRoute(show: boolean): void {
		previewBank = show
	}


	// MARK: update
	function update(dt: number): void {
		if (!previewBank && ScreenStage.isCinematic()) {
			hideFrom(0)
			return
		}
		const full   = isFullOnRed()
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!previewBank) {
			if (full && !wasFull) Tanks.showHint('YOUR BACKPACK IS FULL!   BANK THEM AT THE RED TANK', ARROW_COLOR, FULL_HINT_MS)
			wasFull = full
			if (!full) announceAbilities()
		}

		const target = previewBank || full ? getBankTarget() : getAbilityTarget()
		if (target === null || player === null) {
			smoothPlayer = null
			hideFrom(0)
			return
		}

		const blend = Math.min(1, 1 - Math.exp(-Math.max(0, dt) * 12))
		if (smoothPlayer === null) smoothPlayer = { x: player.position.x, z: player.position.z }
		else {
			smoothPlayer.x += (player.position.x - smoothPlayer.x) * blend
			smoothPlayer.z += (player.position.z - smoothPlayer.z) * blend
		}

		const start = smoothPlayer
		const route = getRoute(start, target)
		if (route.length === 1 && Math.hypot(target.x - start.x, target.z - start.z) < ARRIVE_DISTANCE) {
			hideFrom(0)
			return
		}

		// The curve runs to the first point of the route; any further points are straight lines
		const first     = route[0]
		const dx        = first.x - start.x
		const dz        = first.z - start.z
		const distance  = Math.max(0.001, Math.hypot(dx, dz))
		const direction = route.length > 1 ? unit(route[1].x - first.x, route[1].z - first.z) : { x: dx / distance, z: dz / distance }
		const facing    = Vector3.rotate(Vector3.Forward(), player.rotation)
		const facingLen = Math.hypot(facing.x, facing.z)
		let heading     = facingLen > 0.001 ? { x: facing.x / facingLen, z: facing.z / facingLen } : direction
		if (heading.x * dx + heading.z * dz < 0.15 * distance) heading = { x: dx / distance, z: dz / distance }

		// Standing still with the same goal and facing: the trail is already in place
		if (laidOut !== null
			&& Math.abs(laidOut.sx - start.x) < LAYOUT_EPSILON && Math.abs(laidOut.sz - start.z) < LAYOUT_EPSILON
			&& Math.abs(laidOut.tx - target.x) < LAYOUT_EPSILON && Math.abs(laidOut.tz - target.z) < LAYOUT_EPSILON
			&& Math.abs(laidOut.hx - heading.x) < HEADING_EPSILON && Math.abs(laidOut.hz - heading.z) < HEADING_EPSILON
			&& laidOut.stops === route.length) return
		laidOut = { sx: start.x, sz: start.z, tx: target.x, tz: target.z, hx: heading.x, hz: heading.z, stops: route.length }

		const side     = { x: -heading.z, z: heading.x }
		const bend     = Math.max(-1, Math.min(1, side.x * direction.x + side.z * direction.z)) * Math.min(distance * 0.16, 16)
		const lead     = Math.min(distance * 0.28, 20)
		const approach = Math.min(distance * 0.22, 16)
		const controlA = { x: start.x + heading.x * lead, z: start.z + heading.z * lead }
		const controlB = { x: first.x - direction.x * approach + side.x * bend, z: first.z - direction.z * approach + side.z * bend }
		let length     = buildPath(start, controlA, controlB, first)
		for (let index = 1; index < route.length; index++) length = appendLine(route[index])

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
		shownCount = count
	}


	// MARK: isFullOnRed
	/** True while the local player has only red unlocked and a full backpack. */
	function isFullOnRed(): boolean {
		if (BubbleField.getLocalUnlocked() !== 1) return false
		return BubbleField.isLocalPackFull()
	}


	// MARK: isAbilityDue
	/** True when the backpack can hold an ability's price and the player does not own it. */
	function isAbilityDue(id: AbilityId): boolean {
		// Waits for the shop's doors, so the banner follows "THE SHOP IS OPEN!"
		if (!ShopDoor.isOpen()) return false
		if (!ShopStations.isStationOpen('abilities')) return false
		if (BubbleField.localOwns(id)) return false
		return BubbleField.getLocalStats().backpackCapacity >= getAbilityCost(id)
	}


	// MARK: announceAbilities
	/** Shows the banner for an ability the first time this session it becomes affordable. */
	function announceAbilities(): void {
		if (!PlayerAbilities.canShowAbilityHint() || Tanks.getBanner()?.unlock) return
		for (const id of ABILITY_ORDER) {
			if (announced.has(id) || !isAbilityDue(id)) continue
			announced.add(id)
			showAbilityHint(id)
			return
		}
	}


	// MARK: showAbilityHint
	/** Show the same ability glyph as the hotbar, including during previews. */
	export function showAbilityHint(
		id       : AbilityId,
		cinematic: boolean = false,
	): void {
		Tanks.showHint('Follow the arrows to buy it in the shop.', ABILITY_COLORS[id], ABILITY_HINT_MS, {
			title: ABILITY_HINTS[id],
			icon : id === 'pulse' ? PlayerAbilities.PULSE_ICON : Mortar.ICON,
			cinematic,
		})
	}


	// MARK: getBankTarget
	/** Destination on the red tank's banking pad. */
	export function getBankTarget(): Point {
		const tank = getTankPosition(0)
		return { x: tank.x, z: tank.z - TARGET_FORWARD }
	}


	// MARK: getAbilityTarget
	/** In front of the first ability's computer that is affordable and not owned, or null. */
	function getAbilityTarget(): Point | null {
		for (const id of ABILITY_ORDER) {
			if (isAbilityDue(id)) return getShopSpotFront(ABILITY_SPOTS[id], SHOP_FORWARD)
		}
		return null
	}


	// MARK: getRoute
	/** The points a trail passes after leaving the player: through the shop door when it must. */
	function getRoute(
		from: Point,
		to  : Point
	): Point[] {
		const fromShop = isInShop(from.x)
		if (fromShop === isInShop(to.x)) return [to]

		// A player already at the doorway skips its near side, so the trail never doubles back
		const near = fromShop ? DOOR_SHOP : DOOR_HALL
		const far  = fromShop ? DOOR_HALL : DOOR_SHOP
		if (Math.hypot(near.x - from.x, near.z - from.z) < ARRIVE_DISTANCE) return [far, to]
		return [near, far, to]
	}


	// MARK: unit
	function unit(
		x: number,
		z: number
	): Point {
		const length = Math.hypot(x, z) || 1
		return { x: x / length, z: z / length }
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
		// Only markers below shownCount can be visible; reading the rest every frame cost a write each
		for (let index = first; index < Math.min(shownCount, markers.length); index++) {
			if (Transform.get(markers[index]).scale.x !== 0) Transform.getMutable(markers[index]).scale = HIDDEN_SCALE
		}
		if (first < shownCount) shownCount = first
		// Hidden markers need a fresh layout when they come back
		if (first === 0) laidOut = null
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


	// MARK: appendLine
	/** Adds a straight run from the end of the path to `point`. Returns the new length. */
	function appendLine(point: Point): number {
		const last   = pathSamples[pathSamples.length - 1]
		const length = last.dist + Math.hypot(point.x - last.x, point.z - last.z)
		pathSamples.push({ x: point.x, z: point.z, dist: length })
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
