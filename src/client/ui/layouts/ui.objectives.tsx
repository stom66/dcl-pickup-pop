import { Color4 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs from '@dcl/sdk/react-ecs'
import { Column, FontAwesome, Layer, ProgressBar, Row, Text, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { getObjective, Objective } from 'src/shared/progression'
import { TankSettings } from 'src/shared/tanks'

import { BubbleField } from 'src/client/bubbles/bubbleField'


// MARK: Vars
const WIDTH      = 290
const BAR_HEIGHT = 14
const LOCKED     = Color4.fromHexString('#59616eff')


// MARK: popColor
function popColor(index: number): Color4 {
	return Color4.fromHexString(`${POP_COLORS[index].hex}ff`)
}


// MARK: colourDots
/** One dot per colour: filled when unlocked, a lock when not. */
function colourDots(unlocked: number): ReactEcs.JSX.Element {
	return (
		<Row
			key         = "objectives-dots"
			spacing     = {8}
			uiTransform = {{ width: '100%', height: 22, justifyContent: 'center' }}
		>
			{POP_COLORS.map((_, index) => (
				<FontAwesome
					key       = {`objectives-dot-${index}`}
					icon      = {index < unlocked ? 'circle' : 'lock'}
					fontSize  = {index < unlocked ? 18 : 14}
					fontColor = {index < unlocked ? popColor(index) : LOCKED}
				/>
			))}
		</Row>
	)
}


// MARK: barRow
/** A caption with its count on the right, and a bar under it. */
function barRow(
	key     : string,
	caption : string,
	value   : number,
	maxValue: number,
	color   : Color4
): ReactEcs.JSX.Element {
	const theme = getTheme()
	return (
		<Column
			key         = {key}
			spacing     = {4}
			uiTransform = {{ width: '100%', height: 'auto' }}
		>
			<Row
				key         = {`${key}-text`}
				uiTransform = {{ width: '100%', height: 18 }}
			>
				<Text
					key         = {`${key}-caption`}
					uiTransform = {{ width: '65%', height: '100%', minHeight: 0 }}
					value       = {caption}
					fontSize    = {12}
					fontColor   = {theme.colors.tertiary}
					textAlign   = "middle-left"
				/>
				<Text
					key         = {`${key}-count`}
					uiTransform = {{ width: '35%', height: '100%', minHeight: 0 }}
					value       = {`${Math.min(value, maxValue)} / ${maxValue}`}
					fontSize    = {12}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-right"
				/>
			</Row>
			<ProgressBar
				id              = {`${key}-bar`}
				value           = {Math.min(value, maxValue)}
				maxValue        = {maxValue}
				width           = "100%"
				height          = {BAR_HEIGHT}
				fillColor       = {color}
				backgroundColor = {alpha(theme.colors.light, 0.12)}
				borderWidth     = {0}
				lerpDuration    = {0.25}
			/>
		</Column>
	)
}


// MARK: objectiveBody
/** Title, how-to line and progress bars for the current objective. */
function objectiveBody(
	objective: Objective,
	tankFill : number
): { title: string, hint: string, color: Color4, bars: ReactEcs.JSX.Element[] } {
	if (objective.kind === 'launch') {
		const name  = POP_COLORS[objective.color].name
		const color = popColor(objective.color)
		return {
			title: `Fill ${objective.needed} ${name} tanks`,
			hint : `Collect ${name.toLowerCase()} pops, then run onto the ${name.toLowerCase()} tank`,
			color,
			bars : [
				barRow('objectives-tanks', 'Tanks sent', objective.launched, objective.needed, color),
				barRow('objectives-fill', 'This tank', tankFill, TankSettings.CAPACITY, alpha(color, 0.7)),
			],
		}
	}

	if (objective.kind === 'unlock') {
		const name  = POP_COLORS[objective.color].name
		const color = popColor(objective.color)
		return {
			title: `Unlock ${name}`,
			hint : `Run onto the ${name.toLowerCase()} tank to pay pops from your backpack`,
			color,
			bars : [barRow('objectives-pay', 'Paid', objective.paid, objective.cost, color)],
		}
	}

	return {
		title: 'Every colour unlocked',
		hint : 'Keep filling tanks for bonus XP',
		color: getTheme().colors.light,
		bars : [],
	}
}


/**
 * Right-hand objective list: the colours unlocked so far, the current
 * objective (fill tanks of the newest colour, or pay to unlock the next),
 * and its progress.
 */
export class ObjectivesLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'objectives', zone: ZoneType.Right, zIndex: 170 })
	}


	// MARK: body
	protected body() {
		const theme     = getTheme()
		const userId    = getPlayer()?.userId
		const stats     = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		const unlocked  = BubbleField.getLocalUnlocked()
		const objective = getObjective({
			unlockedColors : unlocked,
			unlockPaid     : stats?.unlockPaid ?? 0,
			launchesByColor: stats?.launchesByColor ?? [],
		})
		const fill = objective.kind === 'launch' ? BubbleField.getTankFill(userId)[objective.color] ?? 0 : 0
		const body = objectiveBody(objective, fill)

		return [
			<Column
				key          = "objectives-root"
				spacing      = {8}
				uiTransform  = {{
					width        : WIDTH,
					height       : 'auto',
					padding      : { left: 16, right: 16, top: 12, bottom: 14 },
					margin       : { right: 12 },
					borderRadius : 18,
					pointerFilter: 'none',
				}}
				uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
			>
				<Text
					key         = "objectives-header"
					uiTransform = {{ width: '100%', height: 18, minHeight: 0 }}
					value       = "OBJECTIVE"
					fontSize    = {12}
					fontColor   = {theme.colors.tertiary}
					textAlign   = "middle-center"
				/>
				{colourDots(unlocked)}
				<Text
					key         = "objectives-title"
					uiTransform = {{ width: '100%', height: 26, minHeight: 0 }}
					value       = {body.title}
					fontSize    = {18}
					fontColor   = {body.color}
					textAlign   = "middle-center"
				/>
				<Text
					key         = "objectives-hint"
					uiTransform = {{ width: '100%', height: 'auto', minHeight: 0 }}
					value       = {body.hint}
					fontSize    = {12}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-center"
					textWrap    = "wrap"
				/>
				{body.bars}
			</Column>,
		]
	}
}
