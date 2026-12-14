import { AvatarAnchorPointType, AvatarAttach, engine, Entity, Material, MeshRenderer, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'


type VacuumView = {
	root : Entity
	parts: Entity[]
}


// MARK: Vars
// Offsets from the hip anchor. Assumes +x right, +y up, +z forward; tune in-world.
const HIP_HEIGHT     = 0.95
const CANISTER_POS   = Vector3.create(0.24, -0.08, -0.02)
const CANISTER_SIZE  = Vector3.create(0.2, 0.16, 0.3)
const NOZZLE_POS     = Vector3.create(0.34, -0.74, 0.36)
const NOZZLE_SIZE    = 0.12
const BODY_COLOR     = Color4.fromHexString('#2b2f38ff')
const STRIPE_COLOR   = Color4.fromHexString('#ffd257ff')
const HOSE_COLOR     = Color4.fromHexString('#59616eff')
const GLOW_COLOR     = Color4.fromHexString('#7fd8ffff')

// Suction: a cone emitter on the floor under the nozzle, pointing down, with
// negative speed so every particle runs back toward the cone's apex
const SUCK_RADIUS    = 1.1
const SUCK_ANGLE     = 70
const SUCK_SPEED     = 3
const SUCK_RATE      = 70
const SUCK_HOLD_MS   = 350


/**
 * The vacuum every player carries: a small trap-style canister on the hip
 * with a hose down to a glowing nozzle by the feet. Every client builds one
 * for each player in the scene with `AvatarAttach`. Only the local player's
 * vacuum has a particle emitter (the scene particle budget is small): while
 * their backpack count is rising, particles rise off the floor and stream
 * into the nozzle.
 */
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
	function update(): void {
		syncPlayers()
		updateSuction()
	}


	// MARK: syncPlayers
	/** Adds a vacuum for each new player and removes those of players who left. */
	function syncPlayers(): void {
		const present = new Set<string>()

		for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			const key = normalizeUserId(identity.address)
			if (!key) continue
			present.add(key)
			if (!views.has(key)) views.set(key, createVacuum(identity.address))
		}

		for (const [key, view] of views) {
			if (present.has(key)) continue
			if (emitter !== null && view.parts.includes(emitter)) {
				emitter = null
				sucking = false
			}
			for (const part of view.parts) engine.removeEntity(part)
			engine.removeEntity(view.root)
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
		const root = engine.addEntity()
		Transform.create(root, {})
		AvatarAttach.create(root, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_HIP })

		const parts: Entity[] = []

		// Canister with a yellow stripe and a glowing window
		parts.push(addBox(root, CANISTER_POS, CANISTER_SIZE, BODY_COLOR, 0))
		parts.push(addBox(root, CANISTER_POS, Vector3.create(CANISTER_SIZE.x + 0.01, 0.03, CANISTER_SIZE.z + 0.01), STRIPE_COLOR, 0.4))
		parts.push(addBox(root, Vector3.add(CANISTER_POS, Vector3.create(CANISTER_SIZE.x / 2 + 0.005, 0.04, 0)), Vector3.create(0.01, 0.04, 0.12), GLOW_COLOR, 2))

		// Hose from the canister's underside to the nozzle
		const hoseStart = Vector3.add(CANISTER_POS, Vector3.create(0.02, -CANISTER_SIZE.y / 2, 0.08))
		const hoseDir   = Vector3.subtract(NOZZLE_POS, hoseStart)
		const hoseLen   = Vector3.length(hoseDir)
		const hose      = engine.addEntity()
		Transform.create(hose, {
			parent  : root,
			position: Vector3.lerp(hoseStart, NOZZLE_POS, 0.5),
			rotation: Quaternion.fromToRotation(Vector3.Up(), hoseDir),
			scale   : Vector3.create(0.05, hoseLen, 0.05),
		})
		MeshRenderer.setCylinder(hose)
		Material.setPbrMaterial(hose, { albedoColor: HOSE_COLOR, roughness: 0.8, metallic: 0, castShadows: false })
		parts.push(hose)

		// Nozzle: a flared cylinder with a glowing intake ring
		const nozzle = engine.addEntity()
		Transform.create(nozzle, {
			parent  : root,
			position: NOZZLE_POS,
			scale   : Vector3.create(NOZZLE_SIZE, NOZZLE_SIZE * 0.8, NOZZLE_SIZE),
		})
		MeshRenderer.setCylinder(nozzle, 0.5, 0.25)
		Material.setPbrMaterial(nozzle, { albedoColor: BODY_COLOR, roughness: 0.5, metallic: 0.3, castShadows: false })
		parts.push(nozzle)

		const intake = addBox(root, Vector3.add(NOZZLE_POS, Vector3.create(0, -NOZZLE_SIZE * 0.42, 0)), Vector3.create(NOZZLE_SIZE * 0.9, 0.015, NOZZLE_SIZE * 0.9), GLOW_COLOR, 3)
		parts.push(intake)

		if (isSameUserId(address, getPlayer()?.userId) && emitter === null) {
			emitter = createEmitter(root)
			parts.push(emitter)
		}

		return { root, parts }
	}


	// MARK: createEmitter
	/**
	 * Floor-level cone under the nozzle, pointing down. Cone particles travel
	 * away from the cone's apex; a negative speed sends them back toward it,
	 * so they rise off a ring on the floor and converge just under the nozzle.
	 */
	function createEmitter(root: Entity): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, {
			parent  : root,
			position: Vector3.create(NOZZLE_POS.x, -HIP_HEIGHT + 0.02, NOZZLE_POS.z),
			rotation: Quaternion.fromEulerDegrees(90, 0, 0),
		})

		const reach = SUCK_RADIUS / Math.sin((SUCK_ANGLE * Math.PI) / 180)
		ParticleSystem.create(entity, {
			active              : false,
			rate                : SUCK_RATE,
			maxParticles        : 60,
			lifetime            : reach / SUCK_SPEED,
			initialSize         : { start: 0.04, end: 0.11 },
			sizeOverTime        : { start: 1, end: 0.25 },
			initialVelocitySpeed: { start: -SUCK_SPEED * 0.95, end: -SUCK_SPEED * 1.05 },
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


	// MARK: addBox
	function addBox(
		parent  : Entity,
		position: Vector3,
		scale   : Vector3,
		color   : Color4,
		glow    : number
	): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, { parent, position, scale })
		MeshRenderer.setBox(entity)
		Material.setPbrMaterial(entity, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: glow,
			roughness        : 0.6,
			metallic         : 0.2,
			castShadows      : false,
		})
		return entity
	}
}
