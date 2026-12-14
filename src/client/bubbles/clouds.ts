import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, getCloudPosition, getExtraCloudPosition } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { clockSync } from 'src/shared/utils/clockSync'
import { activeExtraUntil } from 'src/shared/weather'


// Puffs that make up one cloud: offset and scale, relative to the cloud centre
const PUFFS: { offset: Vector3, scale: Vector3 }[] = [
	{ offset: Vector3.create( 0.0, 0.0,  0.0), scale: Vector3.create(7.0, 3.2, 6.0) },
	{ offset: Vector3.create( 3.2, 0.4,  0.8), scale: Vector3.create(5.0, 3.0, 4.6) },
	{ offset: Vector3.create(-3.0, 0.2, -0.6), scale: Vector3.create(5.4, 2.8, 4.8) },
	{ offset: Vector3.create( 0.6, 1.4, -1.2), scale: Vector3.create(4.6, 3.0, 4.2) },
	{ offset: Vector3.create(-0.8, 0.3,  2.4), scale: Vector3.create(4.8, 2.6, 4.0) },
]

const CLOUD_Y     = BS.CLOUD_HEIGHT + 1.2
const BASE_COLOR  = Color4.create(1, 1, 1, 1)
const EXTRA_COLOR = Color4.create(0.82, 0.86, 0.95, 1)


type CloudView = {
	parent: Entity
	puffs : Entity[]
}


/**
 * Rain clouds. Base paths come from `getCloudPosition`. Summoned clouds
 * follow `getExtraCloudPosition` for the same expiry seed the server drops
 * under, so the extra rain falls out of the cloud the buyer can see.
 */
export namespace Clouds {

	const bases  : CloudView[] = []
	const extras = new Map<number, CloudView>()


	// MARK: init
	/**
	 * Creates the base clouds and the system that moves them, including
	 * any summoned clouds.
	 */
	export function init(): void {
		if (bases.length > 0) return

		for (let i = 0; i < BS.CLOUD_COUNT; i++) bases.push(createCloud(false, i))
		engine.addSystem(update, undefined, 'Clouds.update')
	}


	// MARK: update
	function update(): void {
		const serverNow = Date.now() - clockSync.getOffset()
		for (let i = 0; i < bases.length; i++) {
			const position = getCloudPosition(i, serverNow)
			Transform.getMutable(bases[i].parent).position = Vector3.create(position.x, CLOUD_Y, position.z)
		}

		const weather = ComponentStore.getOrNull(SharedWeather)
		const alive   = activeExtraUntil(weather?.extraUntil, serverNow)
		const keep    = new Set(alive)

		for (const [seed, view] of extras) {
			if (keep.has(seed)) continue
			destroyCloud(view)
			extras.delete(seed)
		}

		for (const seed of alive) {
			let view = extras.get(seed)
			if (!view) {
				view = createCloud(true, seed)
				extras.set(seed, view)
			}
			const position = getExtraCloudPosition(seed, serverNow)
			Transform.getMutable(view.parent).position = Vector3.create(position.x, CLOUD_Y, position.z)
		}
	}


	// MARK: createCloud
	function createCloud(
		extra: boolean,
		seed : number
	): CloudView {
		const parent = engine.addEntity()
		Transform.create(parent, { position: Vector3.create(0, CLOUD_Y, 0) })

		const color    = extra ? EXTRA_COLOR : BASE_COLOR
		const emissive = extra ? Color3.create(0.55, 0.62, 0.78) : Color3.create(0.9, 0.93, 1)
		const puffs: Entity[] = []

		for (const puff of PUFFS) {
			const entity = engine.addEntity()
			Transform.create(entity, {
				parent,
				position: puff.offset,
				rotation: Quaternion.fromEulerDegrees(0, (seed % 360) * 47, 0),
				scale   : puff.scale,
			})
			MeshRenderer.setSphere(entity)
			Material.setPbrMaterial(entity, {
				albedoColor      : color,
				emissiveColor    : emissive,
				emissiveIntensity: extra ? 0.55 : 0.35,
				roughness        : 1,
				metallic         : 0,
			})
			puffs.push(entity)
		}

		return { parent, puffs }
	}


	// MARK: destroyCloud
	function destroyCloud(view: CloudView): void {
		for (const puff of view.puffs) engine.removeEntity(puff)
		engine.removeEntity(view.parent)
	}
}
