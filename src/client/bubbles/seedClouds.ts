import { engine, Entity, Material, MeshRenderer, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'

import { BoostKind, getBoostUntil } from 'src/shared/boosts'
import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBoosts } from 'src/shared/components/definitions/shared.playerRewards'
import { getSeedLead, SpecialPopSettings as SP } from 'src/shared/specialPops'
import { clockSync } from 'src/shared/utils/clockSync'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { PUFFS } from 'src/client/bubbles/clouds'
import { getLocalUserId } from 'src/client/localPlayer'


type SeedCloud = {
	parent : Entity
	puffs  : Entity[]
	/** Where the player was last frame, for their speed. */
	lastX  : number
	lastZ  : number
	vx     : number
	vz     : number
	/** 0 hidden to 1 full size. */
	size   : number
	seen   : boolean
}


// MARK: Vars
const CLOUD_Y     = BS.FLOOR_Y + SP.SEED_CLOUD_HEIGHT
/** Size next to a sky cloud. */
const CLOUD_SCALE = 0.35
const CLOUD_COLOR = Color4.create(0.5, 0.56, 0.7, 1)
const CLOUD_GLOW  = Color3.create(0.3, 0.35, 0.5)
/** Seconds to grow in, and to shrink away. */
const GROW_S      = 0.4
/** How fast the measured speed follows the real one, per second. */
const TURN_RATE   = 6


/**
 * The small rain cloud a cloud seed puts over a player. Every client shows
 * every player's cloud, from their synced `PlayerBoosts`. It leads a running
 * player a little, because the pops take time to fall; the server drops the
 * rain with the same lead (`BubbleManager.flushSeedRain`).
 */
export namespace SeedClouds {

	const clouds = new Map<string, SeedCloud>()


	// MARK: init
	export function init(): void {
		engine.addSystem(update, undefined, 'SeedClouds.update')
	}


	// MARK: update
	function update(dt: number): void {
		for (const cloud of clouds.values()) cloud.seen = false

		const now     = Date.now() - clockSync.getOffset()
		const localId = getLocalUserId()
		if (localId) follow(localId, engine.PlayerEntity, now, dt)
		for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			if (entity === engine.PlayerEntity || isSameUserId(identity.address, localId)) continue
			follow(identity.address, entity, now, dt)
		}

		for (const [key, cloud] of clouds) {
			if (!cloud.seen) shrink(key, cloud, dt)
		}
	}


	// MARK: follow
	/** Keeps a player's cloud over them while their seed runs. */
	function follow(
		userId: string,
		player: Entity,
		now   : number,
		dt    : number
	): void {
		if (getBoostUntil(ComponentStore.getOrNull(PlayerBoosts, userId), BoostKind.CLOUD) <= now) return
		const position = Transform.getOrNull(player)?.position
		if (!position) return

		const key = normalizeUserId(userId)
		let cloud = clouds.get(key)
		if (!cloud) {
			cloud = createCloud(position.x, position.z)
			clouds.set(key, cloud)
		}
		cloud.seen = true

		if (dt > 0) {
			const blend = Math.min(1, dt * TURN_RATE)
			cloud.vx += ((position.x - cloud.lastX) / dt - cloud.vx) * blend
			cloud.vz += ((position.z - cloud.lastZ) / dt - cloud.vz) * blend
		}
		cloud.lastX = position.x
		cloud.lastZ = position.z
		cloud.size  = Math.min(1, cloud.size + dt / GROW_S)

		const lead      = getSeedLead(cloud.vx, cloud.vz, SP.SEED_FALL_MS)
		const transform = Transform.getMutable(cloud.parent)
		transform.position = Vector3.create(position.x + lead.x, CLOUD_Y, position.z + lead.z)
		setSize(transform, cloud.size)
	}


	// MARK: shrink
	/** Shrinks a finished cloud where it is, then removes it. */
	function shrink(
		key  : string,
		cloud: SeedCloud,
		dt   : number
	): void {
		cloud.size -= dt / GROW_S
		if (cloud.size > 0) {
			setSize(Transform.getMutable(cloud.parent), cloud.size)
			return
		}
		for (const puff of cloud.puffs) engine.removeEntity(puff)
		engine.removeEntity(cloud.parent)
		clouds.delete(key)
	}


	// MARK: setSize
	function setSize(
		transform: { scale: Vector3 },
		size     : number
	): void {
		const scale = CLOUD_SCALE * size
		if (transform.scale.x !== scale) transform.scale = Vector3.create(scale, scale, scale)
	}


	// MARK: createCloud
	function createCloud(
		x: number,
		z: number
	): SeedCloud {
		const parent = engine.addEntity()
		Transform.create(parent, { position: Vector3.create(x, CLOUD_Y, z), scale: Vector3.Zero() })

		const puffs: Entity[] = []
		for (const puff of PUFFS) {
			const entity = engine.addEntity()
			Transform.create(entity, { parent, position: puff.offset, scale: puff.scale })
			MeshRenderer.setSphere(entity)
			Material.setPbrMaterial(entity, {
				albedoColor      : CLOUD_COLOR,
				emissiveColor    : CLOUD_GLOW,
				emissiveIntensity: 0.5,
				roughness        : 1,
				metallic         : 0,
				castShadows      : false,
			})
			puffs.push(entity)
		}
		return { parent, puffs, lastX: x, lastZ: z, vx: 0, vz: 0, size: 0, seen: true }
	}
}
