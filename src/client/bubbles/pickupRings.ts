import { ColliderLayer, engine, Entity, GltfContainer, GltfNodeModifiers, Material, MaterialTransparencyMode, PlayerIdentityData, TextureWrapMode, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector2, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { clampUnlocked } from 'src/shared/progression'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { getLocalUserId } from 'src/client/localPlayer'


type Ring = {
	entity  : Entity
	parent  : Entity
	localY  : number
	diameter: number
	unlocked: number
	seen    : boolean
}


// MARK: Vars
const RING_TEXTURE = 'assets/images/pickup-ring.png'
const RING_Y       = BS.FLOOR_Y + 0.04
const Y_EPSILON    = 0.01
const SETTLE_MS    = 180

/** Ring model, 1 unit across. Its U coordinate runs from the inner edge to the outer edge. */
const RING_MODEL   = 'assets/gltf/pickup-ring.gltf'
/** One equal band per `POP_COLORS` entry, in order from the left. */
const RING_COLORS  = 'assets/images/pickup-ring-colors.png'
const RING_GLOW    = 1.2
const LOCAL_ALPHA  = 1
const REMOTE_ALPHA = 0.25
/** Stops the outer edge just short of the next band, so a locked colour never bleeds in. */
const BAND_INSET   = 0.005

/** Lays a plane flat on the ground. */
export const RING_ROTATION = Quaternion.fromEulerDegrees(90, 0, 0)


/**
 * Ring under every player showing their pickup range, sized from the
 * player's stats and striped with the pop colours they have unlocked. Other
 * players' rings are faint. Each ring is parented to its player's entity so the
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
			ring = { entity: createRingEntity(), parent: parent, localY: NaN, diameter: 0, unlocked: 0, seen: true }
			rings.set(key, ring)
		}
		ring.seen = true

		const unlocked = clampUnlocked(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.unlockedColors)
		if (ring.unlocked !== unlocked) {
			ring.unlocked = unlocked
			applyUnlockedColors(ring.entity, unlocked, isLocal ? LOCAL_ALPHA : REMOTE_ALPHA)
		}

		const localY = RING_Y - playerY
		const parentChanged = ring.parent !== parent
		if (!parentChanged && Math.abs(ring.localY - localY) <= Y_EPSILON && ring.diameter === diameter) return

		ring.parent   = parent
		ring.localY   = localY
		ring.diameter = diameter

		const transform = Transform.getMutable(ring.entity)
		transform.parent   = parent
		transform.position = Vector3.create(0, localY, 0)
		transform.scale    = Vector3.create(diameter, 1, diameter)
	}


	// MARK: createRingEntity
	function createRingEntity(): Entity {
		const entity = engine.addEntity()
		Transform.create(entity)
		GltfContainer.create(entity, {
			src                         : RING_MODEL,
			visibleMeshesCollisionMask  : ColliderLayer.CL_NONE,
			invisibleMeshesCollisionMask: ColliderLayer.CL_NONE,
		})
		return entity
	}


	// MARK: applyUnlockedColors
	/**
	 * Stretches the first `unlocked` bands of the colour strip across the
	 * ring. The glow follows the base texture's tiling in the Explorer.
	 */
	function applyUnlockedColors(
		entity  : Entity,
		unlocked: number,
		alpha   : number
	): void {
		const texture = Material.Texture.Common({
			src     : RING_COLORS,
			wrapMode: TextureWrapMode.TWM_CLAMP,
			tiling  : Vector2.create(unlocked / POP_COLORS.length - BAND_INSET, 1),
		})
		GltfNodeModifiers.createOrReplace(entity, {
			modifiers: [{
				path       : '',
				castShadows: false,
				material   : {
					material: {
						$case: 'pbr',
						pbr  : {
							texture          : texture,
							albedoColor      : Color4.create(1, 1, 1, alpha),
							emissiveColor    : Color3.White(),
							emissiveIntensity: RING_GLOW,
							emissiveTexture  : texture,
							transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
							metallic         : 0,
							roughness        : 1,
							castShadows      : false,
						},
					},
				},
			}],
		})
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
