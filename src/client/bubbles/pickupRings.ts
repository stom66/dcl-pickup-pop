import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { getLocalUserId } from 'src/client/localPlayer'


type Ring = {
	entity  : Entity
	parent  : Entity
	localY  : number
	diameter: number
	seen    : boolean
}


// MARK: Vars
const RING_TEXTURE = 'assets/images/pickup-ring.png'
const RING_Y       = BS.FLOOR_Y + 0.04
const Y_EPSILON    = 0.01
const SETTLE_MS    = 180
const LOCAL_COLOR  = Color4.fromHexString('#7fd8ff')
const REMOTE_COLOR = Color4.fromHexString('#ffffffb0')

/** Lays a plane flat on the ground. */
export const RING_ROTATION = Quaternion.fromEulerDegrees(90, 0, 0)


/**
 * Flat circle under every player showing their pickup range, sized from the
 * player's stats. Each ring is parented to its player's entity so the
 * renderer moves it with the avatar in the same frame; copying the position
 * from the scene instead trails a frame or more behind. Only the local height
 * is corrected from the scene, to keep the ring on the ground during a jump.
 */
export namespace PickupRings {

	const rings = new Map<string, Ring>()
	let pulseAt = 0
	let peak    = 0
	let riseMs  = 0


	// MARK: init
	/**
	 * Starts the system that places and sizes the rings.
	 */
	export function init(): void {
		engine.addSystem(update, undefined, 'PickupRings.update')
	}


	// MARK: pulse
	/** Expand the local pickup ring once without changing normal pickup reach. */
	export function pulse(radius: number): void {
		const base = BubbleField.getLocalStats().pickupDiameter
		pulseAt = Date.now()
		peak    = radius * 2
		riseMs  = 120 + Math.max(0, radius - base / 2) * 1000 / BS.PULSE_WAVE_SPEED
	}


	// MARK: localDiameter
	/** Ease out to the peak, then ease in to the current base diameter. */
	function localDiameter(base: number): number {
		const age = Date.now() - pulseAt
		if (age >= riseMs + SETTLE_MS || peak <= base) return base

		const t = age < riseMs ? age / riseMs : 1 + (age - riseMs) / SETTLE_MS
		return base + (peak - base) * Math.sin(t * Math.PI / 2)
	}


	// MARK: update
	function update(): void {
		for (const ring of rings.values()) ring.seen = false

		const localId = getLocalUserId()
		const local   = Transform.getOrNull(engine.PlayerEntity)
		if (localId && local) {
			placeRing(localId, engine.PlayerEntity, local.position.y, localDiameter(BubbleField.getLocalStats().pickupDiameter), true)
		}

		for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			if (entity === engine.PlayerEntity || isSameUserId(identity.address, localId)) continue
			const transform = Transform.getOrNull(entity)
			if (!transform) continue
			placeRing(identity.address, entity, transform.position.y, BubbleField.getStatsFor(identity.address).pickupDiameter, false)
		}

		for (const [key, ring] of rings) {
			if (ring.seen) continue
			engine.removeEntity(ring.entity)
			rings.delete(key)
		}
	}


	// MARK: placeRing
	function placeRing(
		userId  : string,
		parent  : Entity,
		playerY : number,
		diameter: number,
		isLocal : boolean
	): void {
		const key = normalizeUserId(userId)

		let ring = rings.get(key)
		if (!ring) {
			ring = { entity: createRingEntity(isLocal), parent: parent, localY: NaN, diameter: 0, seen: true }
			rings.set(key, ring)
		}
		ring.seen = true

		const localY = RING_Y - playerY
		const parentChanged = ring.parent !== parent
		if (!parentChanged && Math.abs(ring.localY - localY) <= Y_EPSILON && ring.diameter === diameter) return

		ring.parent   = parent
		ring.localY   = localY
		ring.diameter = diameter

		const transform = Transform.getMutable(ring.entity)
		transform.parent   = parent
		transform.position = Vector3.create(0, localY, 0)
		transform.scale    = Vector3.create(diameter, diameter, 1)
	}


	// MARK: createRingEntity
	function createRingEntity(isLocal: boolean): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, { rotation: RING_ROTATION })
		MeshRenderer.setPlane(entity)
		applyRingMaterial(entity, isLocal ? LOCAL_COLOR : REMOTE_COLOR, 1.2)
		return entity
	}
}


// MARK: applyRingMaterial
/**
 * Hollow ring material. PBR with alpha blend is the combination that honours
 * the texture's own alpha; the basic material ignores it without an alpha
 * mask and draws a solid square.
 */
export function applyRingMaterial(
	entity   : Entity,
	color    : Color4,
	intensity: number
): void {
	Material.setPbrMaterial(entity, {
		texture          : Material.Texture.Common({ src: RING_TEXTURE }),
		albedoColor      : color,
		emissiveColor    : Color3.create(color.r, color.g, color.b),
		emissiveIntensity: intensity,
		emissiveTexture  : Material.Texture.Common({ src: RING_TEXTURE }),
		transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
		metallic         : 0,
		roughness        : 1,
		castShadows      : false,
	})
}
