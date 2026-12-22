import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Column, Layer, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { getLevelInfo, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { getTankCapacity } from 'src/shared/tanks'
import { UPGRADES } from 'src/shared/upgrades'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Roombas } from 'src/client/bubbles/roombas'
import { MENU_PANEL_TOP, closeMenuPanel, menuButton, menuButtonRight, menuPanelHeader, menuSectionHeader, registerMenuPanel, toggleMenuPanel } from 'src/client/ui/menus'
import { getLocalUserId } from 'src/client/localPlayer'


type StatRow = {
	label: string
	value: string
}


// MARK: Vars
const STATS_PANEL_ID = 'stats'
const STATS_SLOT     = 1      // left of Settings
const PANEL_WIDTH    = 380
const PANEL_PADDING  = 16
const ROW_HEIGHT     = 30
const SWATCH_SIZE    = 16
const SWATCHES       = POP_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))


// MARK: toggleStatsPanel
function toggleStatsPanel(): void {
	toggleMenuPanel(STATS_PANEL_ID)
}


// MARK: closeStatsPanel
function closeStatsPanel(): void {
	closeMenuPanel(STATS_PANEL_ID)
}


// MARK: statRow
/** Label on the left, value on the right. */
function statRow(
	key : string,
	row : StatRow,
	even: boolean
): ReactEcs.JSX.Element {
	const theme = getTheme()

	return (
		<UiEntity
			key          = {key}
			uiTransform  = {{ width: '100%', height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', padding: { left: 10, right: 10 }, borderRadius: 4 }}
			uiBackground = {{ color: even ? theme.colors.dark : theme.colors.body }}
		>
			<Text
				value       = {row.label}
				fontSize    = {14}
				fontColor   = {theme.colors.tertiary}
				textAlign   = "middle-left"
				textWrap    = "nowrap"
				uiTransform = {{ width: '55%', height: '100%' }}
			/>
			<Text
				value       = {row.value}
				fontSize    = {14}
				fontColor   = {theme.colors.light}
				textAlign   = "middle-right"
				textWrap    = "nowrap"
				uiTransform = {{ width: '45%', height: '100%' }}
			/>
		</UiEntity>
	)
}


// MARK: colorRow
/** A colour swatch and name on the left, a value on the right. */
function colorRow(
	key  : string,
	color: Color4,
	name : string,
	value: string,
	even : boolean
): ReactEcs.JSX.Element {
	const theme = getTheme()

	return (
		<UiEntity
			key          = {key}
			uiTransform  = {{ width: '100%', height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', padding: { left: 10, right: 10 }, borderRadius: 4 }}
			uiBackground = {{ color: even ? theme.colors.dark : theme.colors.body }}
		>
			<UiEntity
				key          = {`${key}-swatch`}
				uiTransform  = {{ width: SWATCH_SIZE, height: SWATCH_SIZE, borderRadius: SWATCH_SIZE / 2, margin: { right: 10 } }}
				uiBackground = {{ color }}
			/>
			<Text
				value       = {name}
				fontSize    = {14}
				fontColor   = {theme.colors.tertiary}
				textAlign   = "middle-left"
				textWrap    = "nowrap"
				uiTransform = {{ width: '50%', height: '100%' }}
			/>
			<Text
				value       = {value}
				fontSize    = {14}
				fontColor   = {theme.colors.light}
				textAlign   = "middle-right"
				textWrap    = "nowrap"
				uiTransform = {{ width: '40%', height: '100%', flexGrow: 1 }}
			/>
		</UiEntity>
	)
}


// MARK: PlayerStatsLayer
/**
 * Chart button in the top-right menu that opens the Stats panel.
 */
export class PlayerStatsLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'player-stats', zone: ZoneType.TopRight, zIndex: 450 })
	}


	// MARK: body
	protected body() {
		return [
			menuButton('player-stats-button', STATS_SLOT, 'chart-bar', 'STATS', toggleStatsPanel),
		]
	}
}


// MARK: PlayerStatsPanelLayer
/**
 * The local player's stats: progress, current properties (reach, speed,
 * pulse), and upgrade ranks. Values update live while the panel is open.
 */
export class PlayerStatsPanelLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'player-stats-panel',
			zone       : ZoneType.TopRight,
			canBeHidden: true,
			startHidden: true,
			showFrom   : 'top',
			hideTo     : 'top',
			zIndex     : 460,
		})
		registerMenuPanel(STATS_PANEL_ID, this)
	}


	// MARK: body
	protected body() {
		const userId   = getLocalUserId()
		const byColor  = BubbleField.getPopsByColor(userId)
		const tankFill = BubbleField.getTankFill(userId)
		const launched = (userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.tanksLaunched : 0) ?? 0
		const theme = getTheme()
		const total = BubbleField.getLocalTotal()
		const info  = getLevelInfo(total)
		const stats = BubbleField.getLocalStats()
		const reach = stats.reachBonus > 0
			? `${formatNumber(stats.pickupDiameter, 1)} m (+${formatNumber(stats.reachBonus)} debug)`
			: `${formatNumber(stats.pickupDiameter, 1)} m`

		const progress: StatRow[] = [
			{ label: 'Level',          value: formatNumber(info.level) },
			{ label: 'XP',             value: formatNumber(total) },
			{ label: 'Tanks launched', value: formatNumber(launched) },
			{ label: 'Roombas',        value: `${formatNumber(Roombas.getOwnedCount())} / ${formatNumber(Roombas.getLocalCap())}` },
			{ label: 'Next level',     value: `${formatNumber(info.intoLevel)} / ${formatNumber(info.levelTarget)}` },
		]
		const properties: StatRow[] = [
			{ label: 'Pickup reach',   value: reach },
			{ label: 'Jog speed',      value: formatNumber(stats.jogSpeed, 1) },
			{ label: 'Run speed',      value: formatNumber(stats.runSpeed, 1) },
			{ label: 'Pulse radius',   value: `${formatNumber(stats.pulseRadius, 1)} m` },
			{ label: 'Pulse cooldown', value: `${formatNumber(stats.pulseCooldownMs / 1000)} s` },
			{ label: 'Backpack',       value: `${formatNumber(BubbleField.getLocalCarriedTotal())} / ${formatNumber(stats.backpackCapacity)}` },
		]
		const ranks    = BubbleField.getRanks(userId)
		const points   = BubbleField.getLocalUnspentPoints()
		const upgrades: StatRow[] = [
			...UPGRADES.map((upgrade) => ({ label: upgrade.label, value: `${formatNumber(ranks[upgrade.id])} / ${formatNumber(upgrade.maxRank)}` })),
			{ label: 'Points to spend', value: formatNumber(points) },
		]

		return [
			<Column
				key             = "stats-panel"
				uiTransform     = {{ positionType: 'absolute', position: { right: menuButtonRight(STATS_SLOT), top: MENU_PANEL_TOP }, pointerFilter: 'block' }}
				width           = {PANEL_WIDTH}
				padding         = {PANEL_PADDING}
				spacing         = {2}
				backgroundColor = {theme.colors.body}
				borderColor     = {theme.colors.primary}
				borderWidth     = {2}
				borderRadius    = {12}
			>
				{...menuPanelHeader('stats', 'STATS', PANEL_PADDING, closeStatsPanel)}
				{menuSectionHeader('stats-header-progress', 'PROGRESS')}
				{progress.map((row, index) => statRow(`stats-progress-${index}`, row, index % 2 === 0))}
				{menuSectionHeader('stats-header-colors', 'POPS COLLECTED  /  TANK FILL')}
				{POP_COLORS.map((color, index) => colorRow(`stats-color-${index}`, SWATCHES[index], color.name, `${formatNumber(byColor[index])}   /   ${formatNumber(tankFill[index])} of ${formatNumber(getTankCapacity(index))}`, index % 2 === 0))}
				{menuSectionHeader('stats-header-properties', 'PROPERTIES')}
				{properties.map((row, index) => statRow(`stats-properties-${index}`, row, index % 2 === 0))}
				{menuSectionHeader('stats-header-upgrades', 'UPGRADES')}
				{upgrades.map((row, index) => statRow(`stats-upgrades-${index}`, row, index % 2 === 0))}
			</Column>,
		]
	}
}
