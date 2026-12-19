import { engine, Entity, Font, Material, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { SHOP_SIGNS, SHOP_SIGN_IDS, ShopSign } from 'src/shared/shop'

import { setShopEntitiesVisible } from 'src/client/bubbles/computerScreen'


// MARK: Vars
const BOARD_HEIGHT = 1.4
const BOARD_DEPTH  = 0.1
const TEXT_SIZE    = 8
const BOARD_COLOR  = Color4.create(0.04, 0.05, 0.07, 1)
const BOARD_GLOW   = Color3.create(0.02, 0.03, 0.05)
const TEXT_COLOR   = Color4.create(1, 1, 1, 1)


/**
 * The shop's signs (`SHOP_SIGNS`): "SHOP" over the door from the hall,
 * and a heading over each wall of computers. Each is outlined white text
 * on a dark board, flat against its wall.
 */
export namespace ShopSigns {

	const signs  = new Map<string, Entity[]>()
	const shown  = new Map<string, boolean>()
	let didInit  = false


	// MARK: init
	/**
	 * Builds every sign. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		SHOP_SIGNS.forEach((sign, index) => {
			const id = SHOP_SIGN_IDS[index] ?? sign.text
			signs.set(id, createSign(sign))
			shown.set(id, true)
		})
		setVisible('abilities', false)
		setVisible('tankRange', false)
		setVisible('roombas', false)
		setVisible('roombaUpgrades', false)
		setVisible('weather', false)
	}


	// MARK: setVisible
	/**
	 * Shows or hides one heading for the local player. The hall door sign
	 * stays visible.
	 */
	export function setVisible(
		id     : string,
		visible: boolean
	): void {
		const entities = signs.get(id)
		if (entities === undefined || shown.get(id) === visible) return
		shown.set(id, visible)
		setShopEntitiesVisible(entities, visible)
	}


	// MARK: createSign
	/**
	 * One sign: outlined white text on a dark board, flat against its wall.
	 * Returns the root, board and text so the heading can be hidden.
	 */
	export function createSign(sign: ShopSign): Entity[] {
		const root = engine.addEntity()
		Transform.create(root, {
			position: Vector3.create(sign.x, BS.FLOOR_Y + sign.y, sign.z),
			rotation: Quaternion.fromEulerDegrees(0, sign.yaw, 0),
		})

		// The text reads from local -z, so the board goes behind it, on +z
		const board = engine.addEntity()
		Transform.create(board, {
			parent  : root,
			position: Vector3.create(0, 0, BOARD_DEPTH / 2 + 0.01),
			scale   : Vector3.create(sign.width, BOARD_HEIGHT, BOARD_DEPTH),
		})
		MeshRenderer.setBox(board)
		Material.setPbrMaterial(board, {
			albedoColor      : BOARD_COLOR,
			emissiveColor    : BOARD_GLOW,
			emissiveIntensity: 1,
			roughness        : 0.8,
			metallic         : 0,
		})

		const text = engine.addEntity()
		Transform.create(text, { parent: root, position: Vector3.create(0, 0, -0.04) })
		TextShape.create(text, {
			text        : sign.text,
			fontSize    : TEXT_SIZE,
			textColor   : TEXT_COLOR,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})

		const entities = [root, board, text]
		if (sign.text === 'ASCENSION') {
			signs.set('ascension', entities)
			shown.set('ascension', true)
			setVisible('ascension', false)
		}
		return entities
	}
}
