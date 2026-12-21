import { AvatarAnchorPointType, AvatarAttach, engine, Entity, GltfContainer, Material, MeshRenderer, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { RAIN_COLORS } from 'src/shared/bubbles'
import { sumCounts } from 'src/shared/tanks'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'


type VacuumView = {
	spine   : Entity
	pack    : Entity
	layers  : Map<number, Entity>
	heights : number[]
	timeLeft: number
	counts  : number[]
	capacity: number
}


// MARK: Vars
// Cylinder node in wearable_vacuum.gltf, relative to the player's feet.
const TANK_CENTER    = Vector3.create(0, 1.16985154, -0.19719793)
const TANK_HEIGHT    = 0.404
const TANK_DIAMETER  = 0.2516
const FILL_SECONDS   = 0.22
// Feet to upper spine in the standing pose.
const SPINE_HEIGHT   = 1.3

const GLOW_COLOR     = Color4.fromHexString('#7fd8ffff')

// Centre of the bottom rim in the backpack model's local coordinates.
const INTAKE         = Vector3.create(0, 0.72967, -0.22456)
const SUCK_RADIUS    = 1.1
const SUCK_HEIGHT    = INTAKE.y - 0.02
const SUCK_ANGLE     = Math.atan2(SUCK_RADIUS, SUCK_HEIGHT) * 180 / Math.PI
const SUCK_SPEED     = 3
const SUCK_RATE      = 70
const SUCK_HOLD_MS   = 350


/** Spine-mounted backpacks for everyone, with pickup particles for the local player. */
export namespace Vacuums {

	const views      = new Map<string, VacuumView>()
	let emitter      : Entity | null = null
	let lastCarried  = 0
	let suckUntil    = 0
	let sucking      = false
	let didInit      = false


	// MARK: init
	/**
	 * Starts the system that gives every player a vacuum. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(update, undefined, 'Vacuums.update')
	}


	// MARK: update
	function update(dt: number): void {
		syncPlayers(dt)
		updateSuction()
	}


	// MARK: syncPlayers
	/** Adds a vacuum for each new player and removes those of players who left. */
	function syncPlayers(dt: number): void {
		const present = new Set<string>()

		for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			const key = normalizeUserId(identity.address)
			if (!key) continue
			present.add(key)
			let view = views.get(key)
			if (!view) {
				view = createVacuum(identity.address)
				views.set(key, view)
			}
			updateTank(view, identity.address, dt)
		}

		for (const [key, view] of views) {
			if (present.has(key)) continue
			if (emitter !== null && Transform.get(emitter).parent === view.pack) {
				engine.removeEntity(emitter)
				emitter = null
				sucking = false
			}
			for (const layer of view.layers.values()) engine.removeEntity(layer)
			engine.removeEntity(view.pack)
			engine.removeEntity(view.spine)
			views.delete(key)
		}
	}


	// MARK: updateSuction
	/** Runs the local emitter while the backpack count is going up. */
	function updateSuction(): void {
		const carried = BubbleField.getLocalCarriedTotal()
		const now     = Date.now()
		if (carried > lastCarried) suckUntil = now + SUCK_HOLD_MS
		lastCarried = carried

		const wanted = now < suckUntil
		if (emitter === null || wanted === sucking) return
		sucking = wanted
		ParticleSystem.getMutable(emitter).active = wanted
	}


	// MARK: createVacuum
	function createVacuum(address: string): VacuumView {
		const spine = engine.addEntity()
		const pack  = engine.addEntity()
		Transform.create(spine, {})
		AvatarAttach.create(spine, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_SPINE2 })
		Transform.create(pack, { parent: spine, position: Vector3.create(0, -SPINE_HEIGHT, 0) })
		GltfContainer.create(pack, {
			src                         : 'assets/gltf/wearable_vacuum.gltf',
			visibleMeshesCollisionMask  : 0,
			invisibleMeshesCollisionMask: 0,
		})

		if (isSameUserId(address, getPlayer()?.userId) && emitter === null) {
			emitter = createEmitter(pack)
		}

		return { spine, pack, layers: new Map(), heights: [], timeLeft: 0, counts: [], capacity: 0 }
	}


	// MARK: localTankCenter
	/** World position for reward and spending particles. */
	export function localTankCenter(): Vector3 | null {
		const player = Transform.getOrNull(engine.PlayerEntity)
		return player ? Vector3.add(player.position, Vector3.rotate(TANK_CENTER, player.rotation)) : null
	}


	// MARK: updateTank
	function updateTank(
		view   : VacuumView,
		address: string,
		dt     : number
	): void {
		const counts   = BubbleField.getCarried(address)
		const capacity = BubbleField.getStatsFor(address).backpackCapacity
		if (capacity !== view.capacity || counts.some((count, i) => count !== view.counts[i])) {
			view.counts   = counts
			view.capacity = capacity
			view.timeLeft = FILL_SECONDS
		}
		if (view.timeLeft <= 0) return

		// Ease all heights together from their current values, even mid-pickup.
		const remaining = Math.max(0, view.timeLeft - dt)
		const blend     = 1 - (remaining / view.timeLeft) ** 2
		view.timeLeft   = remaining

		const unit = TANK_HEIGHT / Math.max(1, capacity, sumCounts(counts))
		let bottom = TANK_CENTER.y - TANK_HEIGHT / 2
		for (let i = 0; i < counts.length; i++) {
			const start  = view.heights[i] ?? 0
			const target = counts[i] * unit
			const height = remaining === 0 ? target : start + (target - start) * blend
			view.heights[i] = height

			let layer = view.layers.get(i)
			if (height <= 0) {
				if (layer !== undefined) {
					engine.removeEntity(layer)
					view.layers.delete(i)
				}
				continue
			}

			if (layer === undefined) {
				layer = engine.addEntity()
				view.layers.set(i, layer)
				MeshRenderer.setCylinder(layer, 0.5, 0.5)
				const color = Color4.fromHexString(RAIN_COLORS[i].hex + 'ff')
				Material.setPbrMaterial(layer, {
					albedoColor      : color,
					emissiveColor    : Color3.create(color.r, color.g, color.b),
					emissiveIntensity: 0.35,
					metallic         : 0,
					castShadows      : false,
				})
			}

			// Restack every frame so adjacent layers always touch.
			Transform.createOrReplace(layer, {
				parent  : view.pack,
				position: Vector3.create(TANK_CENTER.x, bottom + height / 2, TANK_CENTER.z),
				scale   : Vector3.create(TANK_DIAMETER, height, TANK_DIAMETER),
			})
			bottom += height
		}
	}


	// MARK: createEmitter
	/** Reverse the cone so particles travel from the floor into the intake. */
	function createEmitter(pack: Entity): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, {
			parent  : pack,
			position: Vector3.create(INTAKE.x, INTAKE.y - SUCK_HEIGHT, INTAKE.z),
			rotation: Quaternion.fromEulerDegrees(90, 0, 0),
		})

		const reach = Math.hypot(SUCK_RADIUS, SUCK_HEIGHT)
		ParticleSystem.create(entity, {
			active              : false,
			rate                : SUCK_RATE,
			maxParticles        : 60,
			lifetime            : reach / SUCK_SPEED,
			initialSize         : { start: 0.04, end: 0.11 },
			sizeOverTime        : { start: 1, end: 0.25 },
			initialVelocitySpeed: { start: -SUCK_SPEED, end: -SUCK_SPEED },
			initialColor        : { start: Color4.fromHexString('#ffffffff'), end: GLOW_COLOR },
			colorOverTime       : { start: Color4.create(1, 1, 1, 0.3), end: Color4.create(1, 1, 1, 1) },
			blendMode           : PBParticleSystem_BlendMode.PSB_ADD,
			billboard           : true,
			gravity             : 0,
			simulationSpace     : PBParticleSystem_SimulationSpace.PSS_LOCAL,
			shape               : ParticleSystem.Shape.Cone({ angle: SUCK_ANGLE, radius: SUCK_RADIUS }),
		})
		return entity
	}
}
