import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, getCloudPosition, getExtraCloudPosition, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { ProgressionSettings as PS } from 'src/shared/progression'
import { clockSync } from 'src/shared/utils/clockSync'
import { activeExtraUntil } from 'src/shared/weather'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'


// Puffs that make up one cloud: offset and scale, relative to the cloud centre
export const PUFFS: { offset: Vector3, scale: Vector3 }[] = [
	{ offset: Vector3.create( 0.0, 0.0,  0.0), scale: Vector3.create(7.0, 3.2, 6.0) },
	{ offset: Vector3.create( 3.2, 0.4,  0.8), scale: Vector3.create(5.0, 3.0, 4.6) },
	{ offset: Vector3.create(-3.0, 0.2, -0.6), scale: Vector3.create(5.4, 2.8, 4.8) },
	{ offset: Vector3.create( 0.6, 1.4, -1.2), scale: Vector3.create(4.6, 3.0, 4.2) },
	{ offset: Vector3.create(-0.8, 0.3,  2.4), scale: Vector3.create(4.8, 2.6, 4.0) },
]

const CLOUD_Y     = BS.FLOOR_Y + BS.CLOUD_HEIGHT
const EXTRA_COLOR = Color4.create(0.82, 0.86, 0.95, 1)
const TINT        = 0.85
const START_SCALE = 0.15
const VENT_Y      = BS.FLOOR_Y + PS.VENT_Y
// Clouds already unlocked when the player arrives appear in place
const ARRIVE_MS   = 10000


type CloudView = {
	parent   : Entity
	puffs    : Entity[]
	shown    : boolean
	emergeAt : number
}


/**
 * Rain clouds. Each colour has a base cloud on the path `getCloudPosition`
 * gives for its index, tinted with the colour, and shown once the local
 * player has unlocked that colour, so it reads as that pop colour. A newly unlocked cloud drops out of the
 * ceiling vent and grows as it moves onto its path; the server holds its
 * rain for the same time. Summoned clouds follow `getExtraCloudPosition`
 * for the same expiry seed the server drops under, so the extra rain falls
 * out of the cloud the buyer can see.
 */
export namespace Clouds {

	const bases  : CloudView[] = []
	const extras = new Map<number, CloudView>()
	let startedAt = 0


	// MARK: init
	/**
	 * Creates the base clouds and the system that moves them, including
	 * any summoned clouds.
	 */
	export function init(): void {
		if (bases.length > 0) return

		startedAt = Date.now()
		for (let i = 0; i < POP_COLORS.length; i++) {
			const view = createCloud(false, i)
			Transform.getMutable(view.parent).scale = Vector3.Zero()
			bases.push(view)
		}
		engine.addSystem(update, undefined, 'Clouds.update')
	}


	// MARK: getBaseCloud
	/**
	 * The entity a colour's base cloud moves on, for the unlock camera to
	 * follow. Null before `init`.
	 */
	export function getBaseCloud(color: number): Entity | null {
		if (UnlockCamera.isPreviewing(color) && bases[color]) bases[color].shown = false
		return bases[color]?.parent ?? null
	}


	// MARK: update
	function update(): void {
		const now       = Date.now()
		const serverNow = now - clockSync.getOffset()
		const unlocked  = BubbleField.getLocalUnlocked()
		for (let i = 0; i < bases.length; i++) {
			updateBase(bases[i], i < unlocked || UnlockCamera.isPreviewing(i), getCloudPosition(i, serverNow), now)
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


	// MARK: updateBase
	/**
	 * Moves a colour's cloud along its path. While it emerges it travels from
	 * the vent mouth to the path and grows to full size.
	 */
	function updateBase(
		view    : CloudView,
		visible : boolean,
		position: { x: number, z: number },
		now     : number
	): void {
		const transform = Transform.getMutable(view.parent)
		if (!visible) {
			if (view.shown) transform.scale = Vector3.Zero()
			view.shown = false
			return
		}

		if (!view.shown) {
			view.shown    = true
			view.emergeAt = now - startedAt < ARRIVE_MS ? 0 : now
		}

		const t    = view.emergeAt === 0 ? 1 : Math.min(1, (now - view.emergeAt) / PS.CLOUD_EMERGE_MS)
		const ease = t * t * (3 - 2 * t)
		const size = START_SCALE + (1 - START_SCALE) * ease
		transform.position = Vector3.create(
			PS.VENT_X + (position.x - PS.VENT_X) * ease,
			VENT_Y + (CLOUD_Y - VENT_Y) * ease,
			PS.VENT_Z + (position.z - PS.VENT_Z) * ease
		)
		transform.scale = Vector3.create(size, size, size)
	}


	// MARK: createCloud
	function createCloud(
		extra: boolean,
		seed : number
	): CloudView {
		const parent = engine.addEntity()
		Transform.create(parent, { position: Vector3.create(0, CLOUD_Y, 0) })

		const pop      = extra ? null : Color4.fromHexString(`${POP_COLORS[seed % POP_COLORS.length].hex}ff`)
		const color    = pop === null ? EXTRA_COLOR : Color4.create(1 + (pop.r - 1) * TINT, 1 + (pop.g - 1) * TINT, 1 + (pop.b - 1) * TINT, 1)
		const emissive = extra ? Color3.create(0.55, 0.62, 0.78) : Color3.create(color.r * 0.9, color.g * 0.9, color.b * 0.9)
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
				emissiveIntensity: extra ? 0.55 : 0.5,
				roughness        : 1,
				metallic         : 0,
			})
			puffs.push(entity)
		}

		return { parent, puffs, shown: false, emergeAt: 0 }
	}


	// MARK: destroyCloud
	function destroyCloud(view: CloudView): void {
		for (const puff of view.puffs) engine.removeEntity(puff)
		engine.removeEntity(view.parent)
	}
}
