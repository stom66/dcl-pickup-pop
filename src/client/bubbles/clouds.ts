import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, getCloudPosition } from 'src/shared/bubbles'
import { clockSync } from 'src/shared/utils/clockSync'


// Puffs that make up one cloud: offset and scale, relative to the cloud centre
const PUFFS: { offset: Vector3, scale: Vector3 }[] = [
	{ offset: Vector3.create( 0.0, 0.0,  0.0), scale: Vector3.create(7.0, 3.2, 6.0) },
	{ offset: Vector3.create( 3.2, 0.4,  0.8), scale: Vector3.create(5.0, 3.0, 4.6) },
	{ offset: Vector3.create(-3.0, 0.2, -0.6), scale: Vector3.create(5.4, 2.8, 4.8) },
	{ offset: Vector3.create( 0.6, 1.4, -1.2), scale: Vector3.create(4.6, 3.0, 4.2) },
	{ offset: Vector3.create(-0.8, 0.3,  2.4), scale: Vector3.create(4.8, 2.6, 4.0) },
]

const CLOUD_Y = BS.CLOUD_HEIGHT + 1.2


/**
 * Rain clouds. Their paths come from `getCloudPosition` and the synced server
 * clock, so each client draws them where the server drops bubbles.
 */
export namespace Clouds {

	const parents: Entity[] = []


	// MARK: init
	/**
	 * Creates the clouds and the system that moves them.
	 */
	export function init(): void {
		if (parents.length > 0) return

		const white = Color4.create(1, 1, 1, 1)
		for (let i = 0; i < BS.CLOUD_COUNT; i++) {
			const parent = engine.addEntity()
			Transform.create(parent, { position: Vector3.create(0, CLOUD_Y, 0) })
			parents.push(parent)

			for (const puff of PUFFS) {
				const entity = engine.addEntity()
				Transform.create(entity, {
					parent,
					position: puff.offset,
					rotation: Quaternion.fromEulerDegrees(0, i * 47, 0),
					scale   : puff.scale,
				})
				MeshRenderer.setSphere(entity)
				Material.setPbrMaterial(entity, {
					albedoColor      : white,
					emissiveColor    : Color3.create(0.9, 0.93, 1),
					emissiveIntensity: 0.35,
					roughness        : 1,
					metallic         : 0,
				})
			}
		}

		engine.addSystem(update, undefined, 'Clouds.update')
	}


	// MARK: update
	function update(): void {
		const serverNow = Date.now() - clockSync.getOffset()
		for (let i = 0; i < parents.length; i++) {
			const position = getCloudPosition(i, serverNow)
			Transform.getMutable(parents[i]).position = Vector3.create(position.x, CLOUD_Y, position.z)
		}
	}
}
