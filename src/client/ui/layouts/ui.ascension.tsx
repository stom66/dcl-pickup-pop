import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { ButtonText, Column, GameIcon, Layer, Row, Text, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { hasPerk, isPerkOpen, PerkBranch, PerkDefinition, PERKS } from 'src/shared/ascension'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { AscensionTerminal, AscensionView } from 'src/client/bubbles/ascensionTerminal'
import { menuPanelHeader } from 'src/client/ui/menus'


// MARK: Vars
const PANEL_WIDTH   = 820
const PANEL_PADDING = 18
const NODE_WIDTH    = 180
const NODE_HEIGHT   = 40
const LINK_HEIGHT   = 10
const LINK_WIDTH    = 4
const CONFIRM_MS    = 4000
const GOLD          = Color4.fromHexString('#ffd257ff')
const OPEN_COLOR    = Color4.fromHexString('#7cf27cff')
const LOCKED_COLOR  = Color4.fromHexString('#59616eff')
const BRANCHES      : { id: PerkBranch, title: string }[] = [
	{ id: 'collector', title: 'COLLECTOR' },
	{ id: 'weather',   title: 'WEATHER' },
	{ id: 'robotics',  title: 'ROBOTICS' },
	{ id: 'abilities', title: 'ABILITIES' },
]

// The first click on Ascend arms it; a second click within `CONFIRM_MS` ascends
let confirmUntil = 0


// MARK: nodeColor
/** Gold when owned, green when it can be taken now, grey otherwise. */
function nodeColor(
	view      : AscensionView,
	definition: PerkDefinition
): Color4 {
	if (hasPerk(view.perks, definition.id)) return GOLD
	if (view.points > 0 && isPerkOpen(view.perks, definition.id)) return OPEN_COLOR
	return LOCKED_COLOR
}


// MARK: perkNode
/** One perk: its icon and name, clickable while it can be taken. */
function perkNode(
	view      : AscensionView,
	definition: PerkDefinition
): ReactEcs.JSX.Element {
	const theme = getTheme()
	const color = nodeColor(view, definition)
	const open  = view.points > 0 && isPerkOpen(view.perks, definition.id)
	const owned = hasPerk(view.perks, definition.id)

	return (
		<UiEntity
			key          = {`ascension-node-${definition.id}`}
			uiTransform  = {{
				width         : NODE_WIDTH,
				height        : NODE_HEIGHT,
				flexDirection : 'row',
				alignItems    : 'center',
				padding       : { left: 8, right: 6 },
				borderRadius  : 8,
				borderWidth   : 2,
				borderColor   : color,
				pointerFilter : 'block',
			}}
			uiBackground = {{ color: alpha(owned ? color : theme.colors.dark, owned ? 0.3 : 0.9) }}
			onMouseDown  = {() => { if (open) AscensionTerminal.choosePerk(definition.id) }}
		>
			<GameIcon key={`ascension-node-${definition.id}-icon`} icon={definition.icon} fontSize={20} fontColor={color} />
			<Text
				key         = {`ascension-node-${definition.id}-label`}
				value       = {definition.label}
				fontSize    = {11}
				fontColor   = {owned || open ? theme.colors.light : theme.colors.tertiary}
				textAlign   = "middle-left"
				textWrap    = "wrap"
				uiTransform = {{ width: NODE_WIDTH - 40, height: '100%', margin: { left: 6 } }}
			/>
		</UiEntity>
	)
}


// MARK: link
/** A short bar joining a node to the one before it, lit once that one is owned. */
function link(
	key  : string,
	color: Color4
): ReactEcs.JSX.Element {
	return (
		<UiEntity
			key          = {key}
			uiTransform  = {{ width: LINK_WIDTH, height: LINK_HEIGHT, alignSelf: 'center' }}
			uiBackground = {{ color }}
		/>
	)
}


// MARK: chain
/** A column of perks, each linked to the one above it. */
function chain(
	key        : string,
	view       : AscensionView,
	definitions: PerkDefinition[]
): ReactEcs.JSX.Element[] {
	const items: ReactEcs.JSX.Element[] = []
	definitions.forEach((definition, index) => {
		const above = definition.needs[0]
		items.push(link(`${key}-link-${index}`, above !== undefined && hasPerk(view.perks, above) ? GOLD : LOCKED_COLOR))
		items.push(perkNode(view, definition))
	})
	return items
}


// MARK: ascendButton
/** Ascend, with a second click to confirm; hidden until the terminal is unlocked. */
function ascendButton(view: AscensionView): ReactEcs.JSX.Element[] {
	if (!view.unlocked) return []
	const theme  = getTheme()
	const armed  = Date.now() < confirmUntil
	const label  = armed ? 'Click again: reset this run and ascend' : 'ASCEND'

	return [
		<ButtonText
			key       = "ascension-ascend"
			id        = "ascension-ascend"
			textLabel = {label}
			width     = {420}
			height    = {44}
			fontSize  = {theme.typography.size.default}
			callback  = {() => {
				if (Date.now() < confirmUntil) {
					confirmUntil = 0
					AscensionTerminal.ascend()
					return
				}
				confirmUntil = Date.now() + CONFIRM_MS
			}}
		/>,
	]
}


// MARK: AscensionLayer
/**
 * The ascension panel, opened at the Ascension terminal: the ascension
 * count and perk points, the Ascend button once unlocked, and the perk
 * tree (root, four branches, capstone). Perks that can be taken now are
 * green and clickable; owned perks are gold.
 */
export class AscensionLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'ascension', zone: ZoneType.Top, zIndex: 480 })
	}


	// MARK: body
	protected body() {
		if (!AscensionTerminal.isPanelOpen()) return []

		const theme    = getTheme()
		const view     = AscensionTerminal.getView()
		const root     = PERKS.filter((definition) => definition.branch === 'root')
		const capstone = PERKS.filter((definition) => definition.branch === 'capstone')
		const summary  = view.unlocked
			? `Ascending resets everything except your perks and all-time stats, and gives one perk point.`
			: view.points > 0
				? 'Spend your perk point on a green perk.'
				: 'Send three purple tanks to ascend again.'

		return [
			<Column
				key             = "ascension-panel"
				uiTransform     = {{ margin: { top: 90 }, pointerFilter: 'block', alignItems: 'center' }}
				width           = {PANEL_WIDTH}
				padding         = {PANEL_PADDING}
				spacing         = {6}
				backgroundColor = {alpha(theme.colors.body, 0.96)}
				borderColor     = {GOLD}
				borderWidth     = {2}
				borderRadius    = {14}
			>
				{...menuPanelHeader('ascension', 'ASCENSION', PANEL_PADDING, () => AscensionTerminal.closePanel())}
				<Text
					key         = "ascension-count"
					value       = {`Ascended ${formatNumber(view.ascensions)} time${view.ascensions === 1 ? '' : 's'}   ·   ${formatNumber(view.points)} perk point${view.points === 1 ? '' : 's'} to spend`}
					fontSize    = {15}
					fontColor   = {GOLD}
					textAlign   = "middle-center"
					uiTransform = {{ width: '100%', height: 22 }}
				/>
				<Text
					key         = "ascension-summary"
					value       = {summary}
					fontSize    = {12}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-center"
					textWrap    = "wrap"
					uiTransform = {{ width: '100%', height: 20 }}
				/>
				{...ascendButton(view)}
				{...root.map((definition) => perkNode(view, definition))}
				<Row key="ascension-branches" uiTransform={{ width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
					{BRANCHES.map((branch) => (
						<Column key={`ascension-branch-${branch.id}`} uiTransform={{ width: NODE_WIDTH, alignItems: 'center' }}>
							<Text
								key         = {`ascension-branch-${branch.id}-title`}
								value       = {branch.title}
								fontSize    = {11}
								fontColor   = {theme.colors.tertiary}
								textAlign   = "middle-center"
								uiTransform = {{ width: '100%', height: 16 }}
							/>
							{...chain(`ascension-branch-${branch.id}`, view, PERKS.filter((definition) => definition.branch === branch.id))}
						</Column>
					))}
				</Row>
				{link('ascension-capstone-link', capstone.length > 0 && isPerkOpen(view.perks, capstone[0].id) || capstone.some((definition) => hasPerk(view.perks, definition.id)) ? GOLD : LOCKED_COLOR)}
				{...capstone.map((definition) => perkNode(view, definition))}
			</Column>,
		]
	}
}
