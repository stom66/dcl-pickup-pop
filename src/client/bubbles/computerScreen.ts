import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, GltfContainer, Material, MeshRenderer, TextShape, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { GameIconId, resolveGameIcon } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { ShopSpot } from 'src/shared/shop'


export type ComputerScreen = {
	/** The model; carries the pointer collider, so click handlers go on it. */
	model : Entity
	/** A glowing plate over the model's screen, recoloured by the owner. */
	screen: Entity
}


export type ShopComputer = ComputerScreen & {
	/** Billboard text above the computer: its name and price. */
	label: Entity
	icon?: Entity
}


// MARK: Vars
const MODEL_SRC      = 'assets/gltf/factory/computer-screen.gltf'
// The model's screen face, in model space with its front toward +z: centre, size and tilt
const SCREEN_CENTER  = Vector3.create(0, 1.2655, 0.1885)
const SCREEN_NORMAL  = Vector3.create(0, 0.436, 0.9)
const SCREEN_WIDTH   = 0.64
const SCREEN_HEIGHT  = 0.46
const SCREEN_LIFT    = 0.01
const SCREEN_TILT    = Quaternion.fromEulerDegrees(-25.85, 0, 0)
const LABEL_SIZE     = 3
const LABEL_LIFT     = 1.1
const ICON_SIZE      = 6
const ICON_LIFT      = 1


/** Scale of the computer model, which is 1.53 m tall at 1. */
export const COMPUTER_SCALE = 1.4


// MARK: createComputerScreen
/**
 * Places the small computer model (`computer-screen.gltf`) on the floor at
 * (x, z), its screen facing `yaw` degrees (0 faces north, +z), scaled by
 * `COMPUTER_SCALE`. It blocks walking and takes clicks. The screen plate
 * starts dark; colour it with `setComputerScreenColor`.
 */
export function createComputerScreen(
	x  : number,
	z  : number,
	yaw: number
): ComputerScreen {
	const model = engine.addEntity()
	Transform.create(model, {
		position: Vector3.create(x, BS.FLOOR_Y, z),
		rotation: Quaternion.fromEulerDegrees(0, yaw, 0),
		scale   : Vector3.create(COMPUTER_SCALE, COMPUTER_SCALE, COMPUTER_SCALE),
	})
	GltfContainer.create(model, {
		src                         : MODEL_SRC,
		visibleMeshesCollisionMask  : ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER,
		invisibleMeshesCollisionMask: ColliderLayer.CL_NONE,
	})

	const screen = engine.addEntity()
	Transform.create(screen, {
		parent  : model,
		position: Vector3.add(SCREEN_CENTER, Vector3.scale(SCREEN_NORMAL, SCREEN_LIFT)),
		rotation: SCREEN_TILT,
		scale   : Vector3.create(SCREEN_WIDTH, SCREEN_HEIGHT, 1),
	})
	MeshRenderer.setPlane(screen)
	setComputerScreenColor({ model, screen }, Color4.create(0.05, 0.06, 0.08, 1), 0)

	return { model, screen }
}


// MARK: setComputerScreenColor
/**
 * Lights a computer's screen plate in a colour, with `glow` emissive
 * intensity (0 for an unlit, dark screen).
 */
export function setComputerScreenColor(
	computer: ComputerScreen,
	color   : Color4,
	glow    : number
): void {
	Material.setPbrMaterial(computer.screen, {
		albedoColor      : color,
		emissiveColor    : Color3.create(color.r, color.g, color.b),
		emissiveIntensity: glow,
		roughness        : 0.4,
		metallic         : 0,
		castShadows      : false,
	})
}


// MARK: getComputerScreenPosition
/**
 * World position of the middle of a computer's screen, where spent pops
 * fly to.
 */
export function getComputerScreenPosition(computer: ComputerScreen): Vector3 {
	const transform = Transform.get(computer.model)
	return Vector3.add(transform.position, Vector3.rotate(Vector3.multiply(SCREEN_CENTER, transform.scale), transform.rotation))
}


// MARK: createShopComputer
/**
 * A computer at a shop spot with an empty billboard label above it, in
 * `labelColor` and an optional game icon above the label. Set the label's
 * text with `TextShape.getMutable`.
 */
export function createShopComputer(
	spot      : ShopSpot,
	labelColor: Color4,
	iconId?   : GameIconId
): ShopComputer {
	const computer = createComputerScreen(spot.x, spot.z, spot.yaw)

	const label = engine.addEntity()
	Transform.create(label, { position: Vector3.create(spot.x, BS.FLOOR_Y + COMPUTER_SCALE * 1.6 + LABEL_LIFT, spot.z) })
	TextShape.create(label, {
		text        : '',
		fontSize    : LABEL_SIZE,
		textColor   : labelColor,
		outlineWidth: TEXT_OUTLINE_WIDTH,
		outlineColor: Color3.Black(),
		font        : Font.F_SANS_SERIF,
		fontSrc     : DYNAPUFF_FONT,
	})
	Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

	const resolved = iconId && resolveGameIcon(iconId)
	if (!resolved) return { ...computer, label }

	const icon = engine.addEntity()
	Transform.create(icon, { parent: label, position: Vector3.create(0, ICON_LIFT, 0) })
	TextShape.create(icon, {
		text        : resolved.glyph,
		fontSize    : ICON_SIZE,
		textColor   : labelColor,
		outlineWidth: TEXT_OUTLINE_WIDTH,
		outlineColor: Color3.Black(),
		font        : Font.F_SANS_SERIF,
		fontSrc     : resolved.fontSrc,
	})
	return { ...computer, label, icon }
}


// MARK: setShopEntitiesVisible
/**
 * Shows or hides shop entities with `VisibilityComponent`.
 */
export function setShopEntitiesVisible(
	entities: Entity[],
	visible : boolean
): void {
	for (const entity of entities) VisibilityComponent.createOrReplace(entity, { visible })
}


// MARK: setShopComputerVisible
/**
 * Shows or hides a shop computer, its screen plate, label and icon, and
 * drops its colliders while hidden so it cannot be walked into or clicked.
 */
export function setShopComputerVisible(
	computer: ShopComputer,
	visible : boolean
): void {
	const entities = [computer.model, computer.screen, computer.label]
	if (computer.icon !== undefined) entities.push(computer.icon)
	setShopEntitiesVisible(entities, visible)
	const gltf = GltfContainer.getMutableOrNull(computer.model)
	if (gltf === null) return
	gltf.visibleMeshesCollisionMask = visible ? ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER : ColliderLayer.CL_NONE
}
