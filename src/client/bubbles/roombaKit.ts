import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { RoombaSettings as RS } from 'src/shared/gadgets'


/**
 * The speed parts on one Roomba: a root that follows the body (centre of
 * the body, front toward local +z) and the parts for its owner's rank.
 */
export type RoombaKit = {
	root  : Entity
	parts : Entity[]
	rank  : number
	accent: Color4
}


// MARK: Vars
const HALF_SIZE      = RS.SIZE / 2
const STRIPE_WIDTH   = 0.07
const STRIPE_HEIGHT  = 0.012
const STRIPE_GAP     = 0.09
const EXHAUST_SIZE   = 0.07
const EXHAUST_LENGTH = 0.16
const EXHAUST_GAP    = 0.12
const WHEEL_SIZE     = 0.2
const WHEEL_SPREAD   = RS.SIZE + 0.12
const WHEEL_Z        = -0.26
const STRIPE_COLOR   = Color4.create(0.95, 0.95, 0.95, 1)
const CHROME_COLOR   = Color4.create(0.8, 0.82, 0.85, 1)
const RUBBER_COLOR   = Color4.create(0.05, 0.05, 0.06, 1)
const NO_ROTATION    = Quaternion.Identity()
// Cylinders stand on local Y; these lay one along Z (exhausts) or along X (the axle)
const ALONG_Z        = Quaternion.fromEulerDegrees(90, 0, 0)
const ALONG_X        = Quaternion.fromEulerDegrees(0, 0, 90)
const WING_TILT      = Quaternion.fromEulerDegrees(-8, 0, 0)


/** What each speed rank adds, for the purchase message. */
export const ROOMBA_KIT_PARTS = [
	'a go-faster stripe',
	'a second go-faster stripe',
	'a spoiler',
	'an exhaust',
	'twin exhausts',
	'back wheels',
]


// MARK: createRoombaKit
/**
 * Creates an empty kit for a Roomba, with its colour `accent` for the
 * spoiler. Place it with `placeRoombaKit` and dress it with `setRoombaKitRank`.
 */
export function createRoombaKit(accent: Color4): RoombaKit {
	const root = engine.addEntity()
	Transform.create(root)
	return { root, parts: [], rank: 0, accent }
}


// MARK: placeRoombaKit
/**
 * Moves a kit's root to the centre of its Roomba's body, turned to `rotation`.
 */
export function placeRoombaKit(
	kit     : RoombaKit,
	position: Vector3,
	rotation: Quaternion
): void {
	const transform    = Transform.getMutable(kit.root)
	transform.position = position
	transform.rotation = rotation
}


// MARK: setRoombaKitRank
/**
 * Rebuilds a kit's parts for a speed rank, each rank adding to the last:
 * 1 a stripe along the top, 2 a second stripe, 3 a spoiler at the back,
 * 4 an exhaust, 5 twin exhausts in its place, 6 wheels on an axle through
 * the back. `bodyHeight` is the Roomba body's height. Does nothing when the
 * rank is unchanged.
 */
export function setRoombaKitRank(
	kit       : RoombaKit,
	rank      : number,
	bodyHeight: number
): void {
	const clamped = Math.max(0, Math.min(RS.MAX_SPEED_RANK, Math.floor(rank) || 0))
	if (clamped === kit.rank) return
	kit.rank = clamped

	for (const part of kit.parts) engine.removeEntity(part)
	kit.parts.length = 0

	const top = bodyHeight / 2

	// Stripes along the top, front to back; the second moves the first aside
	const stripes = Math.min(clamped, 2)
	for (let index = 0; index < stripes; index++) {
		const x = stripes === 1 ? 0 : (index === 0 ? -STRIPE_GAP : STRIPE_GAP)
		addBox(kit, Vector3.create(x, top + STRIPE_HEIGHT / 2, 0), Vector3.create(STRIPE_WIDTH, STRIPE_HEIGHT, RS.SIZE), NO_ROTATION, STRIPE_COLOR, 0.3)
	}

	// Spoiler: a wing on two struts over the back edge
	if (clamped >= 3) {
		addBox(kit, Vector3.create(-0.26, top + 0.05, -0.34), Vector3.create(0.03, 0.1, 0.04), NO_ROTATION, kit.accent, 0.4)
		addBox(kit, Vector3.create(0.26, top + 0.05, -0.34), Vector3.create(0.03, 0.1, 0.04), NO_ROTATION, kit.accent, 0.4)
		addBox(kit, Vector3.create(0, top + 0.11, -0.36), Vector3.create(0.66, 0.02, 0.14), WING_TILT, kit.accent, 0.4)
	}

	// Exhausts out of the back: one, then a pair in its place
	const exhausts = clamped >= 5 ? 2 : clamped >= 4 ? 1 : 0
	for (let index = 0; index < exhausts; index++) {
		const x = exhausts === 1 ? 0 : (index === 0 ? -EXHAUST_GAP : EXHAUST_GAP)
		addCylinder(kit, Vector3.create(x, -0.02, -HALF_SIZE - EXHAUST_LENGTH / 2 + 0.03), Vector3.create(EXHAUST_SIZE, EXHAUST_LENGTH, EXHAUST_SIZE), ALONG_Z, CHROME_COLOR)
	}

	// Back wheels: one cylinder through the body, sticking out each side, resting on the floor
	if (clamped >= 6) {
		addCylinder(kit, Vector3.create(0, -top + WHEEL_SIZE / 2, WHEEL_Z), Vector3.create(WHEEL_SIZE, WHEEL_SPREAD, WHEEL_SIZE), ALONG_X, RUBBER_COLOR)
	}
}


// MARK: removeRoombaKit
/**
 * Removes a kit's root and parts.
 */
export function removeRoombaKit(kit: RoombaKit): void {
	for (const part of kit.parts) engine.removeEntity(part)
	kit.parts.length = 0
	engine.removeEntity(kit.root)
}


// MARK: addBox
function addBox(
	kit     : RoombaKit,
	position: Vector3,
	scale   : Vector3,
	rotation: Quaternion,
	color   : Color4,
	glow    : number
): void {
	const part = engine.addEntity()
	Transform.create(part, { parent: kit.root, position, scale, rotation })
	MeshRenderer.setBox(part)
	Material.setPbrMaterial(part, {
		albedoColor      : color,
		emissiveColor    : Color3.create(color.r, color.g, color.b),
		emissiveIntensity: glow,
		metallic         : 0.2,
		roughness        : 0.4,
		castShadows      : false,
	})
	kit.parts.push(part)
}


// MARK: addCylinder
function addCylinder(
	kit     : RoombaKit,
	position: Vector3,
	scale   : Vector3,
	rotation: Quaternion,
	color   : Color4
): void {
	const part = engine.addEntity()
	Transform.create(part, { parent: kit.root, position, scale, rotation })
	MeshRenderer.setCylinder(part, 0.5, 0.5)
	Material.setPbrMaterial(part, {
		albedoColor: color,
		metallic   : color === CHROME_COLOR ? 1 : 0,
		roughness  : color === CHROME_COLOR ? 0.2 : 0.9,
		castShadows: false,
	})
	kit.parts.push(part)
}
