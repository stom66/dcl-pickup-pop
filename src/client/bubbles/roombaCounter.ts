import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, TextShape, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { DYNAPUFF_FONT, FONT_AWESOME_SOLID, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { RoombaSettings as RS } from 'src/shared/gadgets'
import { getRoombaSpot, RoombaCounterSettings as CS } from 'src/shared/shop'

import { applyRingMaterial } from 'src/client/bubbles/pickupRings'


/** One colour's display behind the counter, as the Roomba shop uses it. */
export type CounterDisplay = {
	/** Invisible pointer box around the hovering Roomba: click handlers go on it. */
	click : Entity
	/** Billboard text above the Roomba: how many of that colour they own, then its name and price. */
	label : Entity
	/** World position of the middle of the display Roomba, where spent pops fly to. */
	anchor: Vector3
}


type DisplayView = CounterDisplay & {
	color   : Color4
	podium  : Entity
	pivot   : Entity
	body    : Entity
	lid     : Entity
	ring    : Entity
	band    : Entity
	padlock : Entity
	emitter : Entity
	phase   : number
	locked  : boolean | null
	shown   : boolean | null
}


// MARK: Vars
const BODY_HEIGHT     = 0.22
const LID_HEIGHT      = 0.06
const SPIN_DEG_S      = 35
const BOB_HZ          = 0.45
const LOCKED_ALPHA    = 0.3
const LABEL_SIZE      = 3
const LABEL_LIFT      = 1.8
const PADLOCK_GLYPH   = '\uf023'
const PADLOCK_SIZE    = 6
// The padlock floats between the Roomba and the counter, so it reads in front of it
const PADLOCK_FORWARD = 0.75
const RING_SIZE       = 1.5
const BODY_COLOR      = Color4.fromHexString('#2b2f38ff')
const COUNTER_COLOR   = Color4.fromHexString('#1c2029ff')
const TOP_COLOR       = Color4.fromHexString('#cfd6e0ff')
const TRIM_COLOR      = Color4.fromHexString('#7cf27cff')
const PODIUM_COLOR    = Color4.fromHexString('#262a33ff')
const PADLOCK_COLOR   = Color4.fromHexString('#ffd257ff')
// Cones emit along local +z; this turns one to point up
const POINT_UP        = Quaternion.fromEulerDegrees(-90, 0, 0)
const FLAT            = Quaternion.fromEulerDegrees(90, 0, 0)


/**
 * The Roomba counter across the east end of the shop (`RoombaCounterSettings`).
 * A long counter with glowing trim, its ends turned back to the wall, and
 * behind it a podium per colour. Above each podium a display Roomba hovers,
 * bobbing and slowly turning, over a glowing ring, with a few sparks rising
 * from the podium in a shallow cone. A colour the player has not unlocked
 * shows its Roomba see-through, unlit, with a padlock floating in front.
 * `Roombas` owns the labels and click handlers; this module only builds
 * and animates the displays.
 */
export namespace RoombaCounter {

	const displays: DisplayView[] = []
	const counter : Entity[] = []
	const solids  : Entity[] = []
	let elapsed   = 0
	let visible   = true
	let didInit   = false


	// MARK: init
	/**
	 * Builds the counter and a display per colour, and starts the animation.
	 * Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		buildCounter()
		for (let color = 0; color < POP_COLORS.length; color++) {
			displays.push(buildDisplay(color))
			setLocked(color, true)
			setDisplayVisible(color, false)
		}
		setVisible(false)
		engine.addSystem(update, undefined, 'RoombaCounter.update')
	}


	// MARK: getDisplay
	/** The display for a colour. Builds the counter first if needed. */
	export function getDisplay(color: number): CounterDisplay {
		init()
		return displays[color] ?? displays[0]
	}


	// MARK: setVisible
	/**
	 * Shows or hides the whole counter for the local player. Hidden
	 * counters drop their physics colliders so they cannot be walked into.
	 */
	export function setVisible(shown: boolean): void {
		if (visible === shown) return
		visible = shown
		for (const entity of counter) VisibilityComponent.createOrReplace(entity, { visible: shown })
		for (const entity of solids) MeshCollider.setBox(entity, shown ? ColliderLayer.CL_PHYSICS : ColliderLayer.CL_NONE)
		if (!shown) {
			for (let color = 0; color < displays.length; color++) setDisplayVisible(color, false)
		}
	}


	// MARK: isVisible
	/** True while the counter is shown for the local player. */
	export function isVisible(): boolean {
		return visible
	}


	// MARK: setDisplayVisible
	/**
	 * Shows or hides one colour's podium, Roomba and label. A hidden
	 * display cannot be clicked.
	 */
	export function setDisplayVisible(
		color: number,
		shown: boolean
	): void {
		const view = displays[color]
		if (view === undefined || view.shown === shown) return
		view.shown = shown
		const visibleNow = shown && visible
		for (const entity of displayEntities(view)) VisibilityComponent.createOrReplace(entity, { visible: visibleNow })
		MeshCollider.setBox(view.click, visibleNow ? ColliderLayer.CL_POINTER : ColliderLayer.CL_NONE)
		if (!visibleNow && ParticleSystem.has(view.emitter)) ParticleSystem.deleteFrom(view.emitter)
	}


	// MARK: setLocked
	/**
	 * Shows a colour's display as for sale (solid, lit, sparkling) or locked
	 * (see-through, dim, padlocked). Writes only on change.
	 */
	export function setLocked(
		color : number,
		locked: boolean
	): void {
		const view = displays[color]
		if (view === undefined || view.locked === locked) return
		view.locked = locked

		applyBodyMaterial(view.body, BODY_COLOR, locked, 0)
		applyBodyMaterial(view.lid, view.color, locked, locked ? 0.2 : 1.6)
		applyBodyMaterial(view.band, view.color, false, locked ? 0.15 : 1.4)
		applyRingMaterial(view.ring, locked ? Color4.create(0.5, 0.52, 0.55, 1) : view.color, locked ? 0.25 : 2.2)
		TextShape.getMutable(view.padlock).text = locked ? PADLOCK_GLYPH : ''
		if (locked && ParticleSystem.has(view.emitter)) ParticleSystem.deleteFrom(view.emitter)
	}


	// MARK: getShot
	/**
	 * Where a camera stands to frame the whole counter from the shop floor,
	 * and the point it looks at.
	 */
	export function getShot(): { from: Vector3, at: Vector3 } {
		return {
			from: Vector3.create(CS.COUNTER_X - 7.5, BS.FLOOR_Y + 3, CS.CENTER_Z),
			at  : Vector3.create(CS.PODIUM_X, BS.FLOOR_Y + CS.PODIUM_HEIGHT + CS.HOVER * 0.5, CS.CENTER_Z),
		}
	}


	// MARK: update
	/** Bobs and turns each display Roomba, and bobs the padlocks. */
	function update(dt: number): void {
		if (!visible) return
		updateSparks()
		elapsed += dt
		for (const view of displays) {
			if (view.shown !== true) continue
			const bob   = Math.sin((elapsed * BOB_HZ + view.phase) * Math.PI * 2) * CS.BOB
			const pivot = Transform.getMutable(view.pivot)
			pivot.position = Vector3.create(view.anchor.x, view.anchor.y + bob, view.anchor.z)
			pivot.rotation = Quaternion.fromEulerDegrees(0, (elapsed * SPIN_DEG_S + view.phase * 360) % 360, 0)

			if (view.locked) {
				const lock = Transform.getMutable(view.padlock)
				lock.position = Vector3.create(view.anchor.x - PADLOCK_FORWARD, view.anchor.y + bob * 1.5, view.anchor.z)
			}
		}
	}


	// MARK: updateSparks
	/** Leave room for three reindeer trails, the vacuum and Zoop. */
	function updateSparks(): void {
		const player = Transform.getOrNull(engine.PlayerEntity)?.position
		const z      = player?.z ?? CS.CENTER_Z
		const nearby = displays.filter((view) => view.shown && !view.locked)
			.sort((a, b) => Math.abs(a.anchor.z - z) - Math.abs(b.anchor.z - z))
			.slice(0, 3)

		for (const view of displays) {
			if (ParticleSystem.has(view.emitter) && !nearby.includes(view)) ParticleSystem.deleteFrom(view.emitter)
		}
		for (const view of nearby) {
			if (!ParticleSystem.has(view.emitter)) startSparks(view)
		}
	}


	// MARK: startSparks
	function startSparks(view: DisplayView): void {
		ParticleSystem.create(view.emitter, {
			active              : true,
			rate                : 7,
			maxParticles        : 30,
			lifetime            : 2.4,
			initialSize         : { start: 0.03, end: 0.07 },
			sizeOverTime        : { start: 1, end: 0.2 },
			initialVelocitySpeed: { start: 0.45, end: 0.75 },
			initialColor        : { start: Color4.White(), end: view.color },
			colorOverTime       : { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
			blendMode           : PBParticleSystem_BlendMode.PSB_ADD,
			billboard           : true,
			gravity             : 0,
			simulationSpace     : PBParticleSystem_SimulationSpace.PSS_WORLD,
			shape               : ParticleSystem.Shape.Cone({ angle: 14, radius: CS.PODIUM_RADIUS * 0.8 }),
		})
	}


	// MARK: buildCounter
	/**
	 * The counter: a dark body with a pale top and a glowing trim strip
	 * along its front, plus a short return at each end back to the east
	 * wall. Solid to walk into, but it never takes clicks, so the Roombas
	 * behind it stay clickable over it.
	 */
	function buildCounter(): void {
		const half   = CS.COUNTER_LENGTH / 2
		const front  = CS.COUNTER_X - CS.COUNTER_DEPTH / 2
		const back   = CS.COUNTER_X + CS.COUNTER_DEPTH / 2
		const center = CS.CENTER_Z

		// Along the front
		addSlab(CS.COUNTER_X, center, CS.COUNTER_DEPTH, CS.COUNTER_LENGTH + CS.COUNTER_DEPTH)
		addTrim(front - 0.01, center, 0.02, CS.COUNTER_LENGTH + CS.COUNTER_DEPTH)

		// The two ends, back to the wall
		const returnLength = CS.WALL_X - back
		const returnX      = back + returnLength / 2
		for (const side of [-1, 1]) {
			const z = center + side * half
			addSlab(returnX, z, returnLength, CS.COUNTER_DEPTH)
			addTrim(returnX, z - side * (CS.COUNTER_DEPTH / 2 + 0.01), returnLength, 0.02)
		}
	}


	// MARK: addSlab
	/** One counter section: body plus top, sizes in x and z, solid but not clickable. */
	function addSlab(
		x    : number,
		z    : number,
		sizeX: number,
		sizeZ: number
	): void {
		const topHeight = 0.08
		const body      = engine.addEntity()
		Transform.create(body, {
			position: Vector3.create(x, BS.FLOOR_Y + (CS.COUNTER_HEIGHT - topHeight) / 2, z),
			scale   : Vector3.create(sizeX - 0.1, CS.COUNTER_HEIGHT - topHeight, sizeZ - 0.1),
		})
		MeshRenderer.setBox(body)
		MeshCollider.setBox(body, ColliderLayer.CL_PHYSICS)
		Material.setPbrMaterial(body, { albedoColor: COUNTER_COLOR, metallic: 0.3, roughness: 0.5, castShadows: false })
		counter.push(body)
		solids.push(body)

		const top = engine.addEntity()
		Transform.create(top, {
			position: Vector3.create(x, BS.FLOOR_Y + CS.COUNTER_HEIGHT - topHeight / 2, z),
			scale   : Vector3.create(sizeX, topHeight, sizeZ),
		})
		MeshRenderer.setBox(top)
		Material.setPbrMaterial(top, { albedoColor: TOP_COLOR, metallic: 0.6, roughness: 0.25, castShadows: false })
		counter.push(top)
	}


	// MARK: addTrim
	/** A glowing strip along a counter face, just under the top. */
	function addTrim(
		x    : number,
		z    : number,
		sizeX: number,
		sizeZ: number
	): void {
		const trim = engine.addEntity()
		Transform.create(trim, {
			position: Vector3.create(x, BS.FLOOR_Y + CS.COUNTER_HEIGHT - 0.2, z),
			scale   : Vector3.create(sizeX, 0.06, sizeZ),
		})
		MeshRenderer.setBox(trim)
		Material.setPbrMaterial(trim, {
			albedoColor      : TRIM_COLOR,
			emissiveColor    : Color3.create(TRIM_COLOR.r, TRIM_COLOR.g, TRIM_COLOR.b),
			emissiveIntensity: 2,
			castShadows      : false,
		})
		counter.push(trim)
	}


	// MARK: buildDisplay
	/**
	 * A colour's podium, glowing band, ring, sparks, display Roomba,
	 * padlock, pointer box and label. `init` then shows it locked.
	 */
	function buildDisplay(color: number): DisplayView {
		const spot   = getRoombaSpot(color)
		const accent = Color4.fromHexString(`${POP_COLORS[color].hex}ff`)
		const topY   = BS.FLOOR_Y + CS.PODIUM_HEIGHT
		const anchor = Vector3.create(spot.x, topY + CS.HOVER, spot.z)

		// Podium, with a band of the colour round its top
		const podium = engine.addEntity()
		Transform.create(podium, {
			position: Vector3.create(spot.x, BS.FLOOR_Y + CS.PODIUM_HEIGHT / 2, spot.z),
			scale   : Vector3.create(CS.PODIUM_RADIUS * 2, CS.PODIUM_HEIGHT, CS.PODIUM_RADIUS * 2),
		})
		MeshRenderer.setCylinder(podium, 0.42, 0.5)
		Material.setPbrMaterial(podium, { albedoColor: PODIUM_COLOR, metallic: 0.5, roughness: 0.35, castShadows: false })

		const band = engine.addEntity()
		Transform.create(band, {
			position: Vector3.create(spot.x, topY - 0.06, spot.z),
			scale   : Vector3.create(CS.PODIUM_RADIUS * 1.72, 0.05, CS.PODIUM_RADIUS * 1.72),
		})
		MeshRenderer.setCylinder(band, 0.5, 0.5)

		// Glowing ring on the podium's top, under the Roomba
		const ring = engine.addEntity()
		Transform.create(ring, {
			position: Vector3.create(spot.x, topY + 0.01, spot.z),
			rotation: FLAT,
			scale   : Vector3.create(RING_SIZE, RING_SIZE, 1),
		})
		MeshRenderer.setPlane(ring)

		// Sparks rising off the podium top in a shallow cone
		const emitter = engine.addEntity()
		Transform.create(emitter, { position: Vector3.create(spot.x, topY + 0.02, spot.z), rotation: POINT_UP })

		// The display Roomba: a body and a lid under a pivot that bobs and turns
		const pivot = engine.addEntity()
		Transform.create(pivot, { position: anchor })

		const body = engine.addEntity()
		Transform.create(body, { parent: pivot, scale: Vector3.create(RS.SIZE, BODY_HEIGHT, RS.SIZE) })
		MeshRenderer.setBox(body)

		const lid = engine.addEntity()
		Transform.create(lid, {
			parent  : pivot,
			position: Vector3.create(0, BODY_HEIGHT / 2 + LID_HEIGHT / 2, 0),
			scale   : Vector3.create(RS.SIZE * 0.6, LID_HEIGHT, RS.SIZE * 0.6),
		})
		MeshRenderer.setCylinder(lid, 0.5, 0.5)

		// The padlock floats in front, toward the counter, while the colour is locked
		const padlock = engine.addEntity()
		Transform.create(padlock, { position: Vector3.create(anchor.x - PADLOCK_FORWARD, anchor.y, anchor.z) })
		TextShape.create(padlock, {
			text        : PADLOCK_GLYPH,
			fontSize    : PADLOCK_SIZE,
			font        : Font.F_SANS_SERIF,
			fontSrc     : FONT_AWESOME_SOLID,
			textColor   : PADLOCK_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})
		Billboard.create(padlock, { billboardMode: BillboardMode.BM_Y })

		// A roomy pointer box, easier to hit than the thin Roomba
		const click = engine.addEntity()
		Transform.create(click, { position: anchor, scale: Vector3.create(1.2, 1, 1.2) })
		MeshCollider.setBox(click, ColliderLayer.CL_POINTER)

		const label = engine.addEntity()
		Transform.create(label, { position: Vector3.create(spot.x, anchor.y + LABEL_LIFT, spot.z) })
		TextShape.create(label, {
			text        : '',
			fontSize    : LABEL_SIZE,
			textColor   : accent,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

		const view: DisplayView = {
			click, label, anchor,
			color  : accent,
			podium, pivot, body, lid, ring, band, padlock, emitter,
			phase  : color / POP_COLORS.length,
			locked : null,
			shown  : null,
		}
		return view
	}


	// MARK: displayEntities
	/** Every entity that belongs to one colour's display. */
	function displayEntities(view: DisplayView): Entity[] {
		return [view.podium, view.band, view.ring, view.emitter, view.pivot, view.body, view.lid, view.padlock, view.click, view.label]
	}


	// MARK: applyBodyMaterial
	/**
	 * A display part's material: solid, or see-through while locked, with
	 * `glow` emissive intensity in its colour.
	 */
	function applyBodyMaterial(
		entity: Entity,
		color : Color4,
		locked: boolean,
		glow  : number
	): void {
		Material.setPbrMaterial(entity, {
			albedoColor      : Color4.create(color.r, color.g, color.b, locked ? LOCKED_ALPHA : 1),
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: glow,
			transparencyMode : locked ? MaterialTransparencyMode.MTM_ALPHA_BLEND : MaterialTransparencyMode.MTM_OPAQUE,
			metallic         : 0.4,
			roughness        : 0.4,
			castShadows      : false,
		})
	}
}
