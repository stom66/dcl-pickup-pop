import { AvatarAnchorPointType, AvatarAttach, Billboard, BillboardMode, engine, Entity, Font, GltfContainer, Material, MeshRenderer, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, PlayerIdentityData, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { CARRY_SLOTS, POP_COLORS, RAIN_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { clampUnlocked } from 'src/shared/progression'
import { sumCounts } from 'src/shared/tanks'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { getLocalUserId } from 'src/client/localPlayer'


type VacuumView = {
	spine   : Entity
	pack    : Entity
	pivot   : Entity
	counter : Entity
	limit   : Entity
	total   : number
	pulseAt : number
	layers  : Map<number, Entity>
	heights : number[]
	timeLeft: number
	counts  : number[]
	capacity: number
	tier    : number
}


// MARK: Vars
// Cylinder node in wearable_vacuum.gltf, relative to the player's feet.
const TANK_CENTER    = Vector3.create(0, 1.16985154, -0.19719793)
const TANK_HEIGHT    = 0.404
const TANK_DIAMETER  = 0.2516
const FILL_SECONDS   = 0.22
const PULSE_GAP_MS   = 1000 / 3
const PULSE_MS       = 200
const PULSE_SCALE    = 0.1875
const COUNT_SIZE     = 6.5
const LIMIT_SIZE     = 3.9
const COUNT_RIGHT    = 1.65
const LIMIT_DROP     = 0.48
// Feet to upper spine in the standing pose.
const SPINE_HEIGHT   = 1.3

const GLOW_COLOR     = Color4.fromHexString('#7fd8ffff')

// Centre of the bottom rim in the backpack model's local coordinates.
const INTAKE         = Vector3.create(0, 0.72967, -0.22456)
const SUCK_MARGIN    = 0.1
const SUCK_HEIGHT    = INTAKE.y - 0.02
// Keep the original travel time (1.1 m radius at 3 m/s) as reach grows.
const SUCK_LIFETIME  = Math.hypot(1.1, SUCK_HEIGHT) / 3
const SUCK_RATE      = 70
const SUCK_HOLD_MS   = 350


/** Spine-mounted backpacks for everyone, with pickup particles for the local player. */
export namespace Vacuums {

	const views      = new Map<string, VacuumView>()
	let emitter      : Entity | null = null
	let suckRadius   = 0
	let lastCarried  = 0
	let suckUntil    = 0
	let sucking      = false
	let didInit      = false
	let previewCount : number | null = null


	// MARK: previewRedPops
	/** Display tutorial pickups on the local backpack. Null restores live counts. */
	export function previewRedPops(count: number | null): void {
		previewCount = count
		if (count === null) lastCarried = BubbleField.getLocalCarriedTotal()
	}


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
			engine.removeEntity(view.counter)
			engine.removeEntity(view.limit)
			engine.removeEntity(view.pivot)
			engine.removeEntity(view.pack)
			engine.removeEntity(view.spine)
			views.delete(key)
		}
	}


	// MARK: updateSuction
	/** Runs the local emitter while the backpack count is going up. */
	function updateSuction(): void {
		const carried = previewCount ?? BubbleField.getLocalCarriedTotal()
		const now     = Date.now()
		if (carried > lastCarried) suckUntil = now + SUCK_HOLD_MS
		lastCarried = carried

		const wanted = now < suckUntil
		if (emitter === null) return
		if (wanted) syncCone(emitter)
		if (wanted === sucking) return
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

		if (isSameUserId(address, getLocalUserId()) && emitter === null) {
			emitter = createEmitter(pack)
		}

		const pivot   = engine.addEntity()
		const counter = engine.addEntity()
		const limit   = engine.addEntity()
		Transform.create(pivot, {
			parent  : pack,
			position: Vector3.create(COUNT_RIGHT, TANK_CENTER.y + 0.632, TANK_CENTER.z - 0.09),
		})
		Billboard.create(pivot, { billboardMode: BillboardMode.BM_ALL })
		Transform.create(counter, { parent: pivot })
		Transform.create(limit, { parent: pivot, position: Vector3.create(0, -LIMIT_DROP, 0) })
		const style = {
			textColor   : Color4.White(),
			outlineWidth: TEXT_OUTLINE_WIDTH + 0.1,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		}
		TextShape.create(counter, { ...style, text: '0', fontSize: COUNT_SIZE })
		TextShape.create(limit, { ...style, text: '', fontSize: LIMIT_SIZE })

		return { spine, pack, pivot, counter, limit, total: -1, pulseAt: -Infinity, layers: new Map(), heights: [], timeLeft: 0, counts: [], capacity: -1, tier: -1 }
	}


	// MARK: updateCounter
	function updateCounter(
		view : VacuumView,
		total: number
	): void {
		const now = Date.now()
		if (total !== view.total) {
			TextShape.getMutable(view.counter).text = formatNumber(total)
			if (view.total >= 0 && now - view.pulseAt >= PULSE_GAP_MS) view.pulseAt = now
			view.total = total
		}

		const age = now - view.pulseAt
		if (age > PULSE_MS && Transform.get(view.counter).scale.x === 1) return
		const size = age >= PULSE_MS ? 1 : 1 + PULSE_SCALE * Math.sin(Math.PI * age / PULSE_MS)
		Transform.getMutable(view.counter).scale = Vector3.create(size, size, size)
	}


	// MARK: updateTierColor
	/** Tints the count and limit with the player's highest unlocked pop colour, so others can see how far along they are. */
	function updateTierColor(
		view   : VacuumView,
		address: string
	): void {
		const tier = clampUnlocked(ComponentStore.getOrNull(PlayerBubbleStats, address)?.unlockedColors) - 1
		if (tier === view.tier) return
		view.tier   = tier
		const color = Color4.fromHexString(`${POP_COLORS[tier].hex}ff`)
		TextShape.getMutable(view.counter).textColor = color
		TextShape.getMutable(view.limit).textColor   = color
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
		const counts   = previewCount !== null && isSameUserId(address, getLocalUserId())
			? [previewCount, ...Array(CARRY_SLOTS - 1).fill(0)]
			: BubbleField.getCarried(address)
		const capacity = BubbleField.getStatsFor(address).backpackCapacity
		updateCounter(view, sumCounts(counts))
		updateTierColor(view, address)
		if (capacity !== view.capacity) TextShape.getMutable(view.limit).text = `of ${formatNumber(capacity)}`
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

		const unit = TANK_HEIGHT / Math.max(1, capacity, view.total)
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

			// Restack every frame so adjacent layers always touch. Written in
			// place: replacing the whole Transform each frame allocated a new one.
			const position = Vector3.create(TANK_CENTER.x, bottom + height / 2, TANK_CENTER.z)
			const scale    = Vector3.create(TANK_DIAMETER, height, TANK_DIAMETER)
			const current  = Transform.getMutableOrNull(layer)
			if (current === null) {
				Transform.create(layer, { parent: view.pack, position, scale })
			} else {
				current.position = position
				current.scale    = scale
			}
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

		ParticleSystem.create(entity, {
			active              : false,
			rate                : SUCK_RATE,
			maxParticles        : 60,
			lifetime            : SUCK_LIFETIME,
			initialSize         : { start: 0.04, end: 0.11 },
			sizeOverTime        : { start: 1, end: 0.25 },
			initialColor        : { start: Color4.fromHexString('#ffffffff'), end: GLOW_COLOR },
			colorOverTime       : { start: Color4.create(1, 1, 1, 0.3), end: Color4.create(1, 1, 1, 1) },
			blendMode           : PBParticleSystem_BlendMode.PSB_ADD,
			billboard           : true,
			gravity             : 0,
			simulationSpace     : PBParticleSystem_SimulationSpace.PSS_LOCAL,
		})
		suckRadius = 0
		syncCone(entity)
		return entity
	}


	// MARK: syncCone
	/** Aim the outer edge at the fixed intake and cover the longer path in the same time. */
	function syncCone(entity: Entity): void {
		const radius = BubbleField.getLocalStats().pickupDiameter / 2 + SUCK_MARGIN
		if (radius === suckRadius) return

		const particles = ParticleSystem.getMutable(entity)
		const angle     = Math.atan2(radius, SUCK_HEIGHT) * 180 / Math.PI
		const speed     = -Math.hypot(radius, SUCK_HEIGHT) / SUCK_LIFETIME
		particles.shape                = ParticleSystem.Shape.Cone({ angle, radius })
		particles.initialVelocitySpeed = { start: speed, end: speed }
		suckRadius = radius
	}
}
