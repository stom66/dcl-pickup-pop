import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, canCollectColor, RAIN_COLORS } from 'src/shared/bubbles'
import { LightningSettings as LS } from 'src/shared/lightning'
import { ReindeerSettings } from 'src/shared/reindeer'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import type { NotifyBubblesZapPayload } from 'src/shared/types/shared-types'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { DustSprites } from 'src/client/bubbles/dustSprites'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { getLocalPlayerPreferences } from 'src/client/playerPreferences'


// MARK: Vars
const BOLT_TOP          = CHRISTMAS_REINDEER ? ReindeerSettings.HEIGHT : BS.FLOOR_Y + BS.CLOUD_HEIGHT
const TRUNK_SEGMENTS    = 9
const BRANCHES          = 3
const BRANCH_SEGMENTS   = 2
const TRUNK_WIDTH       = 0.2
const BRANCH_WIDTH      = 0.09
/** Sideways kink at each joint of the trunk, in metres. */
const KINK              = 0.9
/** How far a branch reaches per segment, in metres. */
const BRANCH_REACH      = 1.3
/** Share of white in the bolt, so it reads as hot but keeps its cloud's colour. */
const BOLT_WHITE        = 0.35
const BOLT_GLOW         = 5
const GROUND_GLOW_ALPHA = 0.35
const GROUND_GLOW_LIFT  = 0.03
// Flicker, from the strike: first shape, second shape, dark, third shape
const SECOND_SHAPE_MS   = 90
const DARK_FROM_MS      = 180
const THIRD_SHAPE_MS    = 220


type Strike = {
	from     : Vector3
	to       : Vector3
	startedAt: number
	/** Flicker step on show, so each is laid out once. */
	step     : number
}


/**
 * Draws lightning zaps: a jagged glowing bolt from the cloud to the floor, a
 * flash of light over the circle it converts, a dust ring and a zap sound,
 * while `BubbleField` turns the pops. One set of entities is reused, since
 * zaps are seconds apart. No point lights. With "Reduce flashing" on, the
 * bolt holds one steady shape instead of flickering.
 */
export namespace Lightning {

	const trunk    : Entity[] = []
	const branches : Entity[] = []
	let ground     : Entity | null = null
	let strike     : Strike | null = null


	// MARK: handleZap
	/**
	 * Plays one zap from the server. A zap from a cloud the local player has
	 * not unlocked changes nothing for them, so it is not shown.
	 */
	export function handleZap(data: NotifyBubblesZapPayload): void {
		if (!canCollectColor(data.color, BubbleField.getLocalUnlocked())) return
		if (!BubbleField.handleZap(data)) return

		build()
		paint(data.color)
		strike = {
			from     : Vector3.create(data.fromX, BOLT_TOP, data.fromZ),
			to       : Vector3.create(data.x, BS.FLOOR_Y, data.z),
			startedAt: Date.now(),
			step     : 0,
		}
		layOut(strike)
		if (ground !== null) {
			Transform.getMutable(ground).position = Vector3.create(data.x, BS.FLOOR_Y + GROUND_GLOW_LIFT, data.z)
		}
		setShown(true)

		DustSprites.playRing(data.x, data.z, LS.DIAMETER)
		PopAudio.playZap(data.x, BS.FLOOR_Y + 1, data.z)
	}


	// MARK: update
	function update(): void {
		if (strike === null) return

		const age = Date.now() - strike.startedAt
		if (age >= LS.BOLT_MS) {
			strike = null
			setShown(false)
			return
		}
		if (getLocalPlayerPreferences().reducedFlashingEnabled) return

		const step = age < SECOND_SHAPE_MS ? 0 : age < DARK_FROM_MS ? 1 : age < THIRD_SHAPE_MS ? 2 : 3
		if (step === strike.step) return
		strike.step = step
		if (step === 2) {
			setShown(false)
			return
		}
		layOut(strike)
		setShown(true)
	}


	// MARK: build
	/** Creates the bolt and ground flash on the first zap. */
	function build(): void {
		if (ground !== null) return

		for (let i = 0; i < TRUNK_SEGMENTS; i++) trunk.push(createSegment())
		for (let i = 0; i < BRANCHES * BRANCH_SEGMENTS; i++) branches.push(createSegment())

		ground = engine.addEntity()
		Transform.create(ground, { scale: Vector3.create(LS.DIAMETER, 0.02, LS.DIAMETER) })
		MeshRenderer.setCylinder(ground, 0.5, 0.5)
		VisibilityComponent.create(ground, { visible: false })

		engine.addSystem(update, undefined, 'Lightning.update')
	}


	// MARK: createSegment
	function createSegment(): Entity {
		const entity = engine.addEntity()
		Transform.create(entity)
		MeshRenderer.setBox(entity)
		VisibilityComponent.create(entity, { visible: false })
		return entity
	}


	// MARK: paint
	/** Colours the bolt and the ground flash like the cloud it came from. */
	function paint(color: number): void {
		const pop  = Color3.fromHexString(RAIN_COLORS[color].hex)
		const bolt = Color3.lerp(pop, Color3.White(), BOLT_WHITE)
		for (const entity of [...trunk, ...branches]) {
			Material.setPbrMaterial(entity, {
				albedoColor      : Color4.create(bolt.r, bolt.g, bolt.b, 1),
				emissiveColor    : bolt,
				emissiveIntensity: BOLT_GLOW,
				metallic         : 0,
				roughness        : 1,
				castShadows      : false,
			})
		}
		if (ground === null) return
		Material.setPbrMaterial(ground, {
			albedoColor      : Color4.create(pop.r, pop.g, pop.b, GROUND_GLOW_ALPHA),
			emissiveColor    : pop,
			emissiveIntensity: 1.5,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			metallic         : 0,
			roughness        : 1,
			castShadows      : false,
		})
	}


	// MARK: layOut
	/** Rolls a new jagged shape between the cloud and the ground. */
	function layOut(current: Strike): void {
		const joints: Vector3[] = []
		for (let i = 0; i <= TRUNK_SEGMENTS; i++) {
			const point = Vector3.lerp(current.from, current.to, i / TRUNK_SEGMENTS)
			// Both ends stay put: out of the cloud, and on the struck spot
			if (i > 0 && i < TRUNK_SEGMENTS) {
				point.x += (Math.random() * 2 - 1) * KINK
				point.z += (Math.random() * 2 - 1) * KINK
			}
			joints.push(point)
		}
		for (let i = 0; i < TRUNK_SEGMENTS; i++) placeSegment(trunk[i], joints[i], joints[i + 1], TRUNK_WIDTH)

		for (let b = 0; b < BRANCHES; b++) {
			let start   = joints[2 + Math.floor(Math.random() * (TRUNK_SEGMENTS - 4))]
			const angle = Math.random() * Math.PI * 2
			for (let s = 0; s < BRANCH_SEGMENTS; s++) {
				const turn = angle + (Math.random() - 0.5)
				const end  = Vector3.create(
					start.x + Math.cos(turn) * BRANCH_REACH,
					start.y - BRANCH_REACH * (0.5 + Math.random() * 0.5),
					start.z + Math.sin(turn) * BRANCH_REACH
				)
				placeSegment(branches[b * BRANCH_SEGMENTS + s], start, end, BRANCH_WIDTH)
				start = end
			}
		}
	}


	// MARK: placeSegment
	/** Stretches a box from `top` down to `bottom`. */
	function placeSegment(
		entity: Entity,
		top   : Vector3,
		bottom: Vector3,
		width : number
	): void {
		const up        = Vector3.subtract(top, bottom)
		const transform = Transform.getMutable(entity)
		transform.position = Vector3.lerp(top, bottom, 0.5)
		transform.rotation = Quaternion.fromToRotation(Vector3.Up(), up)
		// Slightly long, so the joints have no gaps
		transform.scale    = Vector3.create(width, Vector3.length(up) + width * 0.5, width)
	}


	// MARK: setShown
	/** Shows or hides the bolt with the ground flash. */
	function setShown(visible: boolean): void {
		for (const entity of trunk)    VisibilityComponent.createOrReplace(entity, { visible })
		for (const entity of branches) VisibilityComponent.createOrReplace(entity, { visible })
		if (ground !== null) VisibilityComponent.createOrReplace(ground, { visible })
	}
}
