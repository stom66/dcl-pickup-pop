import { Color4 } from '@dcl/sdk/math'
import ReactEcs from '@dcl/sdk/react-ecs'
import { Column, FontAwesome, Layer, ProgressBar, Row, Text, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { AscensionSettings } from 'src/shared/ascension'
import { POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { getObjective, Objective } from 'src/shared/progression'
import { getTankCapacity } from 'src/shared/tanks'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { WeatherReminder } from 'src/client/bubbles/weatherReminder'
import { weatherReminderCard } from 'src/client/ui/layouts/ui.weatherReminder'
import { getLocalUserId } from 'src/client/localPlayer'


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
					value       = {`${formatNumber(Math.min(value, maxValue))} / ${formatNumber(maxValue)}`}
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
/**
 * Title, how-to line and progress bars for the current objective. With
 * every colour unlocked, the objective is ascension: send `UNLOCK_LAUNCHES`
 * tanks of the last colour (`lastLaunches` so far), then use the terminal.
 */
function objectiveBody(
	objective   : Objective,
	tankFill    : number,
	lastLaunches: number,
	lastFill    : number
): { title: string, hint: string, color: Color4, bars: ReactEcs.JSX.Element[] } {
	if (objective.kind === 'launch') {
		const name  = POP_COLORS[objective.color].name
		const next  = POP_COLORS[objective.color + 1]?.name ?? ''
		const color = popColor(objective.color)
		return {
			title: `Fill ${formatNumber(objective.needed)} ${name} tanks`,
			hint : `Collect ${name.toLowerCase()} pops, then run onto the ${name.toLowerCase()} tank. ${formatNumber(objective.needed)} full tanks unlock ${next.toLowerCase()}`,
			color,
			bars : [
				barRow('objectives-tanks', 'Tanks sent', objective.launched, objective.needed, color),
				barRow('objectives-fill', 'This tank', tankFill, getTankCapacity(objective.color), alpha(color, 0.7)),
			],
		}
	}

	const last   = POP_COLORS.length - 1
	const color  = popColor(last)
	const needed = AscensionSettings.UNLOCK_LAUNCHES
	if (lastLaunches >= needed) {
		return {
			title: 'Ascend',
			hint : `The Ascension terminal beside the ${POP_COLORS[last].name.toLowerCase()} tank is open. Ascend to start again with a permanent perk`,
			color,
			bars : [],
		}
	}

	return {
		title: `Send ${formatNumber(needed)} ${POP_COLORS[last].name} tanks`,
		hint : `${formatNumber(needed)} full ${POP_COLORS[last].name.toLowerCase()} tanks open the Ascension terminal`,
		color,
		bars : [
			barRow('objectives-tanks', 'Tanks sent', lastLaunches, needed, color),
			barRow('objectives-fill', 'This tank', lastFill, getTankCapacity(last), alpha(color, 0.7)),
		],
	}
}


/**
 * Right-hand objective list: the colours unlocked so far, the current
 * objective (fill tanks of the newest colour, which unlocks the next), and
 * its progress. The weather reminder sits under it when it is due.
 */
export class ObjectivesLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'objectives', zone: ZoneType.Right, zIndex: 170 })
	}


	// MARK: body
	protected body() {
		const theme     = getTheme()
		const userId    = getLocalUserId()
		const stats     = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		const unlocked  = BubbleField.getLocalUnlocked()
		const objective = getObjective({
			unlockedColors : unlocked,
			launchesByColor: stats?.launchesByColor ?? [],
		})
		const fills = BubbleField.getTankFill(userId)
		const last  = POP_COLORS.length - 1
		const fill  = objective.kind === 'launch' ? fills[objective.color] ?? 0 : 0
		const body  = objectiveBody(objective, fill, stats?.launchesByColor?.[last] ?? 0, fills[last] ?? 0)

		return [
			<Column
				key         = "objectives-stack"
				spacing     = {12}
				uiTransform = {{ width: 'auto', height: 'auto', alignItems: 'flex-end', pointerFilter: 'none' }}
			>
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
				</Column>
				{WeatherReminder.isShowing() && weatherReminderCard(WIDTH)}
			</Column>,
		]
	}
}
