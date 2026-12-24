import { ColliderLayer, engine, Entity, Font, InputAction, Material, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { ExchangeSettings as ES } from 'src/shared/tanks'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


type Column = {
	swatch: Entity
	count : Entity
}


type TradeButton = {
	box  : Entity
	label: Entity
}


// MARK: Vars
// The screen hangs on the side room's west wall and faces east, into the room
const SCREEN_ROTATION = Quaternion.fromEulerDegrees(0, -90, 0)
const COLUMN_STEP     = 2.15
const PANEL_BOTTOM    = 0.4
const TITLE_Y         = 5.0
const SUBTITLE_Y      = 4.45
const SWATCH_Y        = 3.65
const SWATCH_SIZE     = 1.0
const COUNT_Y         = 2.55
const BUTTON_Y        = 1.3
const BUTTON_WIDTH    = 1.8
const BUTTON_HEIGHT   = 0.8
// Local -z is the screen's front
const FACE_Z          = -0.12
const TEXT_Z          = -0.4
const PANEL_COLOR     = Color4.create(0.06, 0.07, 0.09, 1)
const LOCKED_COLOR    = Color4.create(0.3, 0.32, 0.36, 1)
const TITLE_COLOR     = Color4.create(1, 1, 1, 1)
const HINT_COLOR      = Color4.fromHexString('#ff4d4dff')
const OK_COLOR        = Color4.fromHexString('#ffd257ff')


/**
 * The tank exchange screen in the shop, on the west wall by the door. It shows how many
 * full tanks of each colour the local player holds, and a button between
 * each pair of colours trades `TRADE_COST` tanks of one for one of the
 * next. The server checks the trade; the screen only redraws from the
 * synced stats.
 */
export namespace TankExchange {

	const columns: Column[] = []
	const buttons: TradeButton[] = []
	let shown     = ''
	let didInit   = false


	// MARK: init
	/**
	 * Builds the screen and starts its system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		// Switched off while converter pipes do its job
		if (!ES.ENABLED) return

		const root = engine.addEntity()
		Transform.create(root, {
			position: Vector3.create(ES.X, BS.FLOOR_Y, ES.Z),
			rotation: SCREEN_ROTATION,
		})

		createPanel(root)
		createText(root, 'TANK EXCHANGE', 0, TITLE_Y, 4, TITLE_COLOR)
		createText(root, `Trade ${formatNumber(ES.TRADE_COST)} full tanks for 1 tank of the next colour`, 0, SUBTITLE_Y, 1.5, TITLE_COLOR)

		POP_COLORS.forEach((_, index) => columns.push(createColumn(root, index)))
		for (let from = 0; from < POP_COLORS.length - 1; from++) buttons.push(createButton(root, from))

		engine.addSystem(update, undefined, 'TankExchange.update')
	}


	// MARK: update
	function update(): void {
		const held     = getHeld()
		const unlocked = BubbleField.getLocalUnlocked()
		const key      = `${unlocked}|${held.join(',')}`
		if (key === shown) return
		shown = key

		columns.forEach((column, index) => {
			const locked = index >= unlocked
			const color  = locked ? LOCKED_COLOR : popColor(index)
			applyColor(column.swatch, color, locked ? 0 : 0.6)
			const text   = TextShape.getMutable(column.count)
			text.text      = locked ? `${POP_COLORS[index].name.toUpperCase()}\nlocked` : `${POP_COLORS[index].name.toUpperCase()}\n${formatNumber(held[index])}`
			text.textColor = color
		})

		buttons.forEach((button, from) => {
			const ready = from + 1 < unlocked && held[from] >= ES.TRADE_COST
			applyColor(button.box, ready ? popColor(from + 1) : LOCKED_COLOR, ready ? 0.6 : 0)
		})
	}


	// MARK: tryTrade
	function tryTrade(from: number): void {
		const held     = getHeld()
		const unlocked = BubbleField.getLocalUnlocked()
		const name     = POP_COLORS[from].name.toLowerCase()
		const next     = POP_COLORS[from + 1].name.toLowerCase()

		if (from + 1 >= unlocked) {
			Tanks.showHint(`Unlock ${next} before trading for it`, HINT_COLOR)
			return
		}
		if (held[from] < ES.TRADE_COST) {
			Tanks.showHint(`You need ${formatNumber(ES.TRADE_COST)} full ${name} tanks - you have ${formatNumber(held[from])}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestTanksTrade(from)
		Tanks.showHint(`Traded ${formatNumber(ES.TRADE_COST)} ${name} tanks for 1 ${next} tank`, OK_COLOR)
	}


	// MARK: getHeld
	/** Full tanks the local player holds, per colour. */
	function getHeld(): number[] {
		const userId = getLocalUserId()
		const stats  = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		return POP_COLORS.map((_, index) => stats?.launchesByColor?.[index] ?? 0)
	}


	// MARK: createPanel
	function createPanel(root: Entity): void {
		const panel = engine.addEntity()
		Transform.create(panel, {
			parent  : root,
			position: Vector3.create(0, ES.HEIGHT / 2 + PANEL_BOTTOM, 0.1),
			scale   : Vector3.create(ES.WIDTH, ES.HEIGHT, 0.2),
		})
		MeshRenderer.setBox(panel)
		Material.setPbrMaterial(panel, { albedoColor: PANEL_COLOR, roughness: 0.9, metallic: 0 })
	}


	// MARK: createColumn
	function createColumn(
		root : Entity,
		index: number
	): Column {
		const x      = (index - (POP_COLORS.length - 1) / 2) * COLUMN_STEP
		const swatch = engine.addEntity()
		Transform.create(swatch, {
			parent  : root,
			position: Vector3.create(x, SWATCH_Y, FACE_Z),
			scale   : Vector3.create(SWATCH_SIZE, SWATCH_SIZE, 0.1),
		})
		MeshRenderer.setBox(swatch)

		const count = createText(root, '', x, COUNT_Y, 2, popColor(index))
		return { swatch, count }
	}


	// MARK: createButton
	function createButton(
		root: Entity,
		from: number
	): TradeButton {
		const x   = (from + 0.5 - (POP_COLORS.length - 1) / 2) * COLUMN_STEP
		const box = engine.addEntity()
		Transform.create(box, {
			parent  : root,
			position: Vector3.create(x, BUTTON_Y, FACE_Z - 0.05),
			scale   : Vector3.create(BUTTON_WIDTH, BUTTON_HEIGHT, 0.25),
		})
		MeshRenderer.setBox(box)
		MeshCollider.setBox(box, ColliderLayer.CL_POINTER)

		const name  = POP_COLORS[from].name.toLowerCase()
		const next  = POP_COLORS[from + 1].name.toLowerCase()
		const label = createText(root, `${formatNumber(ES.TRADE_COST)} > 1`, x, BUTTON_Y, 2, TITLE_COLOR)
		pointerEventsSystem.onPointerDown(
			{
				entity: box,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : `Trade ${formatNumber(ES.TRADE_COST)} ${name} tanks for 1 ${next} tank`,
					maxDistance : ES.RANGE,
					showFeedback: true,
				},
			},
			() => { if (!ScreenStage.isCinematic()) tryTrade(from) }
		)
		return { box, label }
	}


	// MARK: createText
	function createText(
		root    : Entity,
		text    : string,
		x       : number,
		y       : number,
		fontSize: number,
		color   : Color4
	): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, { parent: root, position: Vector3.create(x, y, TEXT_Z) })
		TextShape.create(entity, {
			text,
			fontSize,
			textColor   : color,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		return entity
	}


	// MARK: applyColor
	function applyColor(
		entity: Entity,
		color : Color4,
		glow  : number
	): void {
		Material.setPbrMaterial(entity, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: glow,
			roughness        : 0.5,
			metallic         : 0,
		})
	}


	// MARK: popColor
	function popColor(index: number): Color4 {
		return Color4.fromHexString(`${POP_COLORS[index].hex}ff`)
	}
}
