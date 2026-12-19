import { engine, Entity, Font, Material, MaterialTransparencyMode, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { AscensionSettings as AS } from 'src/shared/ascension'
import { BubbleSettings as BS } from 'src/shared/bubbles'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'

import { setShopEntitiesVisible } from 'src/client/bubbles/computerScreen'


type ShopZone = {
	id   : string
	text : string
	/** Centre and size on the floor, in scene metres. */
	x    : number
	z    : number
	sizeX: number
	sizeZ: number
	/** Degrees about Y: which way the label's top points (0 north, toward the wall the player faces). */
	yaw  : number
	/** Degrees about Y for the whole marking. Omitted keeps the rectangle aligned to the room. */
	spin?: number
	color: Color4
}


// MARK: Vars
const FLOOR_LIFT  = 0.03
const FILL_ALPHA  = 0.16
const FILL_GLOW   = 0.5
const EDGE_WIDTH  = 0.12
const EDGE_GLOW   = 1.6
const TEXT_SIZE   = 4
const TEXT_INSET  = 1
const FLAT        = Quaternion.fromEulerDegrees(90, 0, 0)

// The ascension marking sits in front of the corner terminal, turned with it
const ASCENSION_ZONE_FRONT = 2.4
const ASCENSION_ZONE_SIZE  = 4
const ascensionFacing      = AS.TERMINAL_YAW * Math.PI / 180
const ASCENSION_ZONE_X     = AS.TERMINAL_X + Math.sin(ascensionFacing) * ASCENSION_ZONE_FRONT
const ASCENSION_ZONE_Z     = AS.TERMINAL_Z + Math.cos(ascensionFacing) * ASCENSION_ZONE_FRONT

/**
 * The marked floor zones in the shop, one per wall. Abilities and the
 * tank-range upgrade share the north wall; Ascension is turned into the
 * northeast corner; Roombas (the counter and the upgrade computer) fill
 * the east end; weather is on the south wall.
 */
const ZONES: ShopZone[] = [
	{ id: 'abilities', text: 'ABILITIES  &  UPGRADES', x: 175,              z: 82.4,             sizeX: 15.6,                sizeZ: 4.6,                 yaw: 0,   color: Color4.fromHexString('#7fe7ffff') },
	{ id: 'ascension', text: 'ASCENSION',              x: ASCENSION_ZONE_X, z: ASCENSION_ZONE_Z, sizeX: ASCENSION_ZONE_SIZE, sizeZ: ASCENSION_ZONE_SIZE, yaw: 45,  spin: 45, color: Color4.fromHexString('#ffd257ff') },
	{ id: 'roombas',   text: 'ROOMBAS',                x: 181.6,            z: 62.2,             sizeX: 4.6,                 sizeZ: 21.2,                yaw: 90,  color: Color4.fromHexString('#7cf27cff') },
	{ id: 'weather',   text: 'WEATHER',                x: 171,              z: 45.6,             sizeX: 7.6,                 sizeZ: 4.6,                 yaw: 180, color: Color4.fromHexString('#9fa8ffff') },
]


/**
 * Floor markings in the shop: a softly lit, outlined area in front of
 * each wall of computers, with its name on the floor, so each zone reads
 * as a place to step into. Built once; nothing updates.
 */
export namespace ShopZones {

	const zones  = new Map<string, Entity[]>()
	const shown  = new Map<string, boolean>()
	let didInit  = false


	// MARK: init
	/**
	 * Builds every zone marking. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (const zone of ZONES) {
			zones.set(zone.id, createZone(zone))
			shown.set(zone.id, true)
			setVisible(zone.id, false)
		}
	}


	// MARK: setVisible
	/**
	 * Shows or hides one floor marking for the local player.
	 */
	export function setVisible(
		id     : string,
		visible: boolean
	): void {
		const entities = zones.get(id)
		if (entities === undefined || shown.get(id) === visible) return
		shown.set(id, visible)
		setShopEntitiesVisible(entities, visible)
	}


	// MARK: createZone
	function createZone(zone: ShopZone): Entity[] {
		const entities: Entity[] = []
		const y    = BS.FLOOR_Y + FLOOR_LIFT
		const glow = Color3.create(zone.color.r, zone.color.g, zone.color.b)
		const root = engine.addEntity()
		Transform.create(root, {
			position: Vector3.create(zone.x, y, zone.z),
			rotation: Quaternion.fromEulerDegrees(0, zone.spin ?? 0, 0),
		})
		entities.push(root)

		const fill = engine.addEntity()
		Transform.create(fill, {
			parent  : root,
			rotation: FLAT,
			scale   : Vector3.create(zone.sizeX, zone.sizeZ, 1),
		})
		MeshRenderer.setPlane(fill)
		Material.setPbrMaterial(fill, {
			albedoColor      : Color4.create(zone.color.r, zone.color.g, zone.color.b, FILL_ALPHA),
			emissiveColor    : glow,
			emissiveIntensity: FILL_GLOW,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			roughness        : 1,
			metallic         : 0,
			castShadows      : false,
		})
		entities.push(fill)

		// Four glowing strips around the edge
		const halfX = zone.sizeX / 2
		const halfZ = zone.sizeZ / 2
		const edges = [
			{ x: 0,      z: halfZ,  sx: zone.sizeX, sz: EDGE_WIDTH },
			{ x: 0,      z: -halfZ, sx: zone.sizeX, sz: EDGE_WIDTH },
			{ x: halfX,  z: 0,      sx: EDGE_WIDTH, sz: zone.sizeZ },
			{ x: -halfX, z: 0,      sx: EDGE_WIDTH, sz: zone.sizeZ },
		]
		for (const edge of edges) {
			const strip = engine.addEntity()
			Transform.create(strip, {
				parent  : root,
				position: Vector3.create(edge.x, 0.005, edge.z),
				scale   : Vector3.create(edge.sx, 0.02, edge.sz),
			})
			MeshRenderer.setBox(strip)
			Material.setPbrMaterial(strip, {
				albedoColor      : zone.color,
				emissiveColor    : glow,
				emissiveIntensity: EDGE_GLOW,
				roughness        : 0.6,
				metallic         : 0,
				castShadows      : false,
			})
			entities.push(strip)
		}

		// The name lies on the floor at the edge nearest the room's middle,
		// its top toward the computers, so it reads as the player walks up
		const yaw    = zone.yaw * Math.PI / 180
		const depth  = zone.yaw === 90 ? halfX : halfZ
		const back   = depth - TEXT_INSET
		const label  = engine.addEntity()
		Transform.create(label, {
			position: Vector3.create(zone.x - Math.sin(yaw) * back, y + 0.01, zone.z - Math.cos(yaw) * back),
			rotation: Quaternion.multiply(Quaternion.fromEulerDegrees(0, zone.yaw, 0), FLAT),
		})
		TextShape.create(label, {
			text        : zone.text,
			fontSize    : TEXT_SIZE,
			textColor   : zone.color,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		entities.push(label)
		return entities
	}
}
