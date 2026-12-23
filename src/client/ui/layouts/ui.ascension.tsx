import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Backdrop, ButtonText, Column, FontAwesome, GameIcon, Layer, Row, ZoneType, alpha, getTheme, resolveThemeFontSrc } from '@stom66/dcl-ui-component-kit'

import { AscensionSettings, countPerks, hasPerk, isPerkOpen, PerkBranch, PerkDefinition, PERKS } from 'src/shared/ascension'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { AscensionTerminal, AscensionView } from 'src/client/bubbles/ascensionTerminal'
import { fitFontSize } from 'src/client/ui/fitFontSize'
import { menuPanelHeader } from 'src/client/ui/menus'


type PanelSizes = {
	padding: number
	spacing: number
	node   : number
	link   : number
	title  : number
	line   : number
	button : number
	close  : number
}


// MARK: Vars
const PANEL_WIDTH   = 1300
const NODE_WIDTH    = 300
const NODE_PADDING  = 10
const NODE_ICON     = 26
const NODE_MARK     = 20
const NODE_GAP      = 8
/** What is left for a perk's name between its icon and its mark, inside the 2px border. */
const LABEL_WIDTH   = NODE_WIDTH - 4 - NODE_PADDING * 2 - NODE_ICON - NODE_MARK - NODE_GAP * 2
/** Drawn size of a perk's name. The longest, "-20% Auto pulse cooldown", is 13 times this wide. */
const LABEL_PX      = 16
const COUNT_PX      = 20
const PROMPT_PX     = 16
const TITLE_PX      = 14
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
// With the joystick hidden, the close button is a phone player's only way out, so it is bigger there.
// The tree is eight perks deep plus the capstone, so the shorter mobile canvas needs tighter rows
const DESKTOP_SIZES: PanelSizes = { padding: 24, spacing: 8, node: 46, link: 10, title: 20, line: 26, button: 48, close: 36 }
const MOBILE_SIZES : PanelSizes = { padding: 16, spacing: 4, node: 34, link: 6,  title: 18, line: 22, button: 40, close: 60 }

// The first click on Ascend arms it; a second click within `CONFIRM_MS` ascends
let confirmUntil = 0


// MARK: panelSizes
function panelSizes(): PanelSizes {
	return isMobile() ? MOBILE_SIZES : DESKTOP_SIZES
}


// MARK: textLine
/**
 * One line of text drawn at exactly `px`. Kit text adds a share of the
 * screen width to its size, which pushed perk names out of their boxes on
 * wide screens, so this sets the size directly.
 */
function textLine(
	key   : string,
	value : string,
	px    : number,
	color : Color4,
	height: number,
	width : number | '100%' = '100%',
	align : 'middle-center' | 'middle-left' = 'middle-center'
): ReactEcs.JSX.Element {
	return (
		<UiEntity
			key         = {key}
			uiTransform = {{ width, height, flexShrink: 0, pointerFilter: 'none' }}
			uiText      = {{ value, fontSize: px, color, textAlign: align, textWrap: 'nowrap', font: 'sans-serif', fontSrc: resolveThemeFontSrc('sans-serif') }}
		/>
	)
}


// MARK: perkNode
/**
 * One perk: its icon and name. Owned perks are outlined in gold with a
 * tick. A perk that can be taken now is solid green with a plus, and
 * clickable. The rest are grey.
 */
function perkNode(
	view      : AscensionView,
	definition: PerkDefinition
): ReactEcs.JSX.Element {
	const theme     = getTheme()
	const sizes     = panelSizes()
	const owned     = hasPerk(view.perks, definition.id)
	const open      = view.points > 0 && isPerkOpen(view.perks, definition.id)
	const border    = owned ? GOLD : open ? OPEN_COLOR : LOCKED_COLOR
	const fill      = owned ? alpha(GOLD, 0.3) : open ? OPEN_COLOR : theme.colors.dark
	const iconColor = open ? theme.colors.dark : border
	const textColor = owned ? theme.colors.light : open ? theme.colors.dark : theme.colors.tertiary

	return (
		<UiEntity
			key          = {`ascension-node-${definition.id}`}
			uiTransform  = {{
				width         : NODE_WIDTH,
				height        : sizes.node,
				flexShrink    : 0,
				flexDirection : 'row',
				alignItems    : 'center',
				justifyContent: 'space-between',
				padding       : { left: NODE_PADDING, right: NODE_PADDING },
				borderRadius  : 8,
				borderWidth   : 2,
				borderColor   : border,
				pointerFilter : 'block',
			}}
			uiBackground = {{ color: fill }}
			onMouseDown  = {() => { if (open) AscensionTerminal.choosePerk(definition.id) }}
		>
			<GameIcon key={`ascension-node-${definition.id}-icon`} icon={definition.icon} fontSize={NODE_ICON} fontColor={iconColor} />
			{textLine(`ascension-node-${definition.id}-label`, definition.label, LABEL_PX, textColor, sizes.node - 4, LABEL_WIDTH, 'middle-left')}
			<UiEntity key={`ascension-node-${definition.id}-mark`} uiTransform={{ width: NODE_MARK, height: NODE_MARK, flexShrink: 0, pointerFilter: 'none' }}>
				{owned || open ? <FontAwesome icon={owned ? 'check' : 'circle-plus'} fontSize={NODE_MARK} fontColor={iconColor} /> : null}
			</UiEntity>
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
			uiTransform  = {{ width: LINK_WIDTH, height: panelSizes().link, flexShrink: 0, alignSelf: 'center' }}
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
	const armed  = Date.now() < confirmUntil
	const label  = armed ? 'Click again to reset this run and ascend' : 'ASCEND'

	return [
		<ButtonText
			key       = "ascension-ascend"
			id        = "ascension-ascend"
			textLabel = {label}
			width     = {560}
			height    = {panelSizes().button}
			fontSize  = {fitFontSize(18)}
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


// MARK: promptText
/** What the player can do next. Says that perks are picked, never given. */
function promptText(view: AscensionView): string {
	if (countPerks(view.perks) === PERKS.length) return 'You own every perk.'
	if (view.points > 0) {
		return view.perks === 0
			? 'Pick your first perk below. +5% XP opens the four branches.'
			: 'Pick any green perk below to spend a point.'
	}
	if (view.unlocked) return 'Ascending gives you 1 perk point to spend. It resets this run, but keeps your perks and all-time stats.'
	return `Send ${formatNumber(AscensionSettings.UNLOCK_LAUNCHES)} purple tanks to ascend again and earn a perk point.`
}


// MARK: AscensionLayer
/**
 * The ascension panel, opened at the Ascension terminal, in the middle of
 * the screen over a dimmed scene: the ascension count and perk points, what
 * to do next, the Ascend button once unlocked, and the perk tree (first
 * perk, four branches, capstone).
 */
export class AscensionLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'ascension', zone: ZoneType.FullScreen, zIndex: 480, uiTransform: { pointerFilter: 'none' } })
	}


	// MARK: body
	protected body() {
		if (!AscensionTerminal.isPanelOpen()) return []

		const theme        = getTheme()
		const sizes        = panelSizes()
		const view         = AscensionTerminal.getPanelView()
		const root         = PERKS.filter((definition) => definition.branch === 'root')
		const capstone     = PERKS.filter((definition) => definition.branch === 'capstone')
		const capstoneOpen = capstone.some((definition) => hasPerk(view.perks, definition.id) || isPerkOpen(view.perks, definition.id))
		const count        = `Ascended ${formatNumber(view.ascensions)} time${view.ascensions === 1 ? '' : 's'}   ·   ${formatNumber(view.points)} perk point${view.points === 1 ? '' : 's'} to spend`

		return [
			<Backdrop key="ascension-backdrop" opacity={0.5} />,
			<Column
				key             = "ascension-panel"
				uiTransform     = {{ pointerFilter: 'block', alignItems: 'center', flexShrink: 0 }}
				width           = {PANEL_WIDTH}
				padding         = {sizes.padding}
				spacing         = {sizes.spacing}
				backgroundColor = {theme.colors.body}
				borderColor     = {GOLD}
				borderWidth     = {2}
				borderRadius    = {14}
			>
				{...menuPanelHeader('ascension', 'ASCENSION', sizes.padding, () => AscensionTerminal.closePanel(), 20, sizes.close)}
				{textLine('ascension-count', count, COUNT_PX, view.points > 0 ? OPEN_COLOR : GOLD, sizes.line)}
				{textLine('ascension-prompt', promptText(view), PROMPT_PX, theme.colors.light, sizes.line)}
				{...ascendButton(view)}
				<Column key="ascension-root" spacing={0} uiTransform={{ width: NODE_WIDTH, alignItems: 'center' }}>
					{textLine('ascension-root-title', 'FIRST PERK', TITLE_PX, theme.colors.tertiary, sizes.title)}
					{...root.map((definition) => perkNode(view, definition))}
				</Column>
				<Row key="ascension-branches" spacing={0} uiTransform={{ width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
					{BRANCHES.map((branch) => (
						<Column key={`ascension-branch-${branch.id}`} spacing={0} uiTransform={{ width: NODE_WIDTH, alignItems: 'center' }}>
							{textLine(`ascension-branch-${branch.id}-title`, branch.title, TITLE_PX, theme.colors.tertiary, sizes.title)}
							{...chain(`ascension-branch-${branch.id}`, view, PERKS.filter((definition) => definition.branch === branch.id))}
						</Column>
					))}
				</Row>
				<Column key="ascension-capstone" spacing={0} uiTransform={{ width: NODE_WIDTH, alignItems: 'center' }}>
					{link('ascension-capstone-link', capstoneOpen ? GOLD : LOCKED_COLOR)}
					{...capstone.map((definition) => perkNode(view, definition))}
				</Column>
			</Column>,
		]
	}
}
