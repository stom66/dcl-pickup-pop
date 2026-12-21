import { engine, Entity, Font, Material, MeshRenderer, TextAlignMode, TextShape, Transform, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { resolveFontAwesomeIcon } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { DYNAPUFF_FONT, FONT_AWESOME_SOLID, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { SHOP_DOOR } from 'src/shared/shop'

import { ShopDoor } from 'src/client/bubbles/shopDoor'


/**
 * Shared pieces for the boards on the shop's west wall (milestones wall
 * and leaderboards): a dark backing panel, text and icon glyphs, and
 * hiding everything while the local player is outside the shop.
 *
 * A board's root sits on the wall at floor height, facing east; local +x
 * is to the right as you face it and local -z comes out of the wall.
 */


// MARK: Vars
/** Faces east, into the shop (local -z is the board's front). */
export const BOARD_ROTATION = Quaternion.fromEulerDegrees(0, -90, 0)
/** Height of a board's bottom edge above the floor. */
export const BOARD_BOTTOM   = 0.4
/** Local z of things drawn on the board's face, and of text in front of them. */
export const FACE_Z         = -0.12
export const TEXT_Z         = -0.16
const PANEL_COLOR           = Color4.create(0.06, 0.07, 0.09, 1)
const BORDER_COLOR          = Color4.fromHexString('#ffd257ff')


// MARK: createBoardRoot
/**
 * An empty entity on the west wall at (x, z) on the floor, facing east.
 * `lift` raises it above the floor, in metres.
 */
export function createBoardRoot(
	x   : number,
	z   : number,
	lift: number = 0
): Entity {
	const root = engine.addEntity()
	Transform.create(root, {
		position: Vector3.create(x, BS.FLOOR_Y + lift, z),
		rotation: BOARD_ROTATION,
	})
	return root
}


// MARK: createBoardPanel
/**
 * The board's dark backing with a thin gold frame, `width` by `height`
 * metres, its bottom `BOARD_BOTTOM` above the floor. Returns its entities.
 */
export function createBoardPanel(
	root  : Entity,
	width : number,
	height: number
): Entity[] {
	const frame = engine.addEntity()
	Transform.create(frame, {
		parent  : root,
		position: Vector3.create(0, BOARD_BOTTOM + height / 2, 0.12),
		scale   : Vector3.create(width + 0.16, height + 0.16, 0.18),
	})
	MeshRenderer.setBox(frame)
	Material.setPbrMaterial(frame, {
		albedoColor      : BORDER_COLOR,
		emissiveColor    : Color3.create(BORDER_COLOR.r, BORDER_COLOR.g, BORDER_COLOR.b),
		emissiveIntensity: 0.4,
		roughness        : 0.6,
		metallic         : 0,
	})

	const panel = engine.addEntity()
	Transform.create(panel, {
		parent  : root,
		position: Vector3.create(0, BOARD_BOTTOM + height / 2, 0.1),
		scale   : Vector3.create(width, height, 0.2),
	})
	MeshRenderer.setBox(panel)
	Material.setPbrMaterial(panel, { albedoColor: PANEL_COLOR, roughness: 0.9, metallic: 0 })

	return [frame, panel]
}


// MARK: createBoardText
/**
 * Dynapuff text on a board at local (x, y), outlined like the shop's
 * other labels.
 */
export function createBoardText(
	root    : Entity,
	text    : string,
	x       : number,
	y       : number,
	fontSize: number,
	color   : Color4,
	align   : TextAlignMode = TextAlignMode.TAM_MIDDLE_CENTER
): Entity {
	const entity = engine.addEntity()
	Transform.create(entity, { parent: root, position: Vector3.create(x, y, TEXT_Z) })
	TextShape.create(entity, {
		text,
		fontSize,
		textAlign   : align,
		textColor   : color,
		outlineWidth: TEXT_OUTLINE_WIDTH,
		outlineColor: Color3.Black(),
		font        : Font.F_SANS_SERIF,
		fontSrc     : DYNAPUFF_FONT,
	})
	return entity
}


// MARK: createBoardGlyph
/**
 * A Font Awesome icon (by name) on a board at local (x, y). The mobile
 * app ignores custom fonts, so it shows nothing there.
 */
export function createBoardGlyph(
	root    : Entity,
	icon    : string,
	x       : number,
	y       : number,
	fontSize: number,
	color   : Color4
): Entity {
	const resolved = resolveFontAwesomeIcon(icon, 'solid')
	if (!resolved) console.error('shopBoardKit: createBoardGlyph: unknown icon', icon)

	const entity = engine.addEntity()
	Transform.create(entity, { parent: root, position: Vector3.create(x, y, TEXT_Z) })
	TextShape.create(entity, {
		text        : resolved?.glyph ?? '?',
		fontSize,
		textAlign   : TextAlignMode.TAM_MIDDLE_CENTER,
		textColor   : color,
		outlineWidth: TEXT_OUTLINE_WIDTH,
		outlineColor: Color3.Black(),
		font        : Font.F_SANS_SERIF,
		fontSrc     : FONT_AWESOME_SOLID,
	})
	return entity
}


// MARK: setTextIfChanged
/**
 * Sets a TextShape's text and colour, writing only when either changed.
 */
export function setTextIfChanged(
	entity: Entity,
	text  : string,
	color?: Color4
): void {
	const current = TextShape.getOrNull(entity)
	if (current === null) return
	const now       = current.textColor
	const sameColor = !color || (now !== undefined && now.r === color.r && now.g === color.g && now.b === color.b && now.a === color.a)
	if (current.text === text && sameColor) return

	const shape = TextShape.getMutable(entity)
	shape.text = text
	if (color) shape.textColor = color
}


// MARK: isLocalPlayerInShop
/**
 * True during the opening tour or while the player stands inside the shop, with a little slack
 * at the door so the boards are ready as they walk in.
 */
export function isLocalPlayerInShop(): boolean {
	if (ShopDoor.isTouring()) return true
	const position = Transform.getOrNull(engine.PlayerEntity)?.position
	return position !== undefined && position.x > SHOP_DOOR.x - 3
}


// MARK: setBoardVisible
/**
 * Shows or hides a board's entities with `VisibilityComponent`.
 */
export function setBoardVisible(
	entities: Entity[],
	visible : boolean
): void {
	for (const entity of entities) VisibilityComponent.createOrReplace(entity, { visible })
}
