import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Backdrop, Background, ButtonText, Column, GameIcon, Layer, Row, Tabs, ZoneType, alpha, getTheme, resolveThemeFontSrc, setActiveTab } from '@stom66/dcl-ui-component-kit'

import { AscensionSettings, hasPerk, isPerkOpen, PerkBranch, PerkDefinition, PERKS } from 'src/shared/ascension'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { AscensionTerminal, AscensionView } from 'src/client/bubbles/ascensionTerminal'
import { cardStripeUVs, FLASH_DELAY_MS, getCardFlash, STRIPE_TEXTURE } from 'src/client/ui/cardFlash'
import { fitFontSize } from 'src/client/ui/fitFontSize'
import { menuCloseButton } from 'src/client/ui/menus'


type PanelSizes = {
	spacing: number
	node   : number
	link   : number
	title  : number
	line   : number
	close  : number
}

type TabId = 'ascend' | 'tree'


// MARK: Vars
const TABS_ID       = 'ascension-tabs'
/** The first perk and the capstone, which stand on their own above and below the branches. */
const SOLO_WIDTH    = 200
const COLUMN_GAP    = 16
const NODE_PADDING  = 10
const NODE_ICON     = 26
const NODE_GAP      = 8
/** What a perk's box needs around its name: the 2px border, padding, icon and gap. */
const NODE_CHROME   = 4 + NODE_PADDING * 2 + NODE_ICON + NODE_GAP
/** Drawn size of a perk's name. Each column's width fits its longest name at this size. */
const LABEL_PX      = 16
const STATUS_PX     = 20
const CHOOSE_PX     = 30
const GAIN_PX       = 26
const ASCEND_PX     = 18
const TITLE_PX      = 14
const LINK_WIDTH    = 4
const CONFIRM_MS    = 4000
/** How far a perk grows under the pointer. Kept inside the gap between columns. */
const HOVER_GROW    = 6
/** How much a perk's icon and name grow at the top of its pulse. More would push the longest name out. */
const PULSE_ZOOM    = 0.06
/** Perks that can be taken pulse in turn, first this long after the tree shows, then on repeat. */
const PULSE_WAIT_MS  = 300
const PULSE_EVERY_MS = 5000
/** Presses this soon after a tab change are leftovers from the last tab. */
const TAB_SETTLE_MS  = 500
/** How long to wait for the server to ascend the player before Ascend can be pressed again. */
const ASCEND_WAIT_MS = 8000
const GOLD          = Color4.fromHexString('#ffd257ff')
const GREEN         = Color4.fromHexString('#7cf27cff')
const HOLLOW        = Color4.create(0, 0, 0, 0)
const LOCKED_COLOR  = Color4.fromHexString('#59616eff')
const BRANCHES      : { id: PerkBranch, title: string, width: number }[] = [
	{ id: 'collector', title: 'COLLECTOR', width: 255 },
	{ id: 'weather',   title: 'WEATHER',   width: 150 },
	{ id: 'robotics',  title: 'ROOMBAS',   width: 240 },
	{ id: 'abilities', title: 'ABILITIES', width: 270 },
]
const TREE_WIDTH    = BRANCHES.reduce((sum, branch) => sum + branch.width, 0) + COLUMN_GAP * (BRANCHES.length - 1)
/** The kit's tab row height, and the side padding and corner radius of its tab body. */
const TABS_BAR      = 44
const TABS_PADDING  = 18
const TABS_RADIUS   = 16
/** Where each branch's line runs, from the left of the tree. */
const BRANCH_LINES  = BRANCHES.map((branch, index) => BRANCHES.slice(0, index).reduce((sum, left) => sum + left.width + COLUMN_GAP, 0) + branch.width / 2)
const KEEPS         = ['Ascension perks', 'All-time stats']
const LOSES         = ['Your level', 'Your upgrades', 'Your Roombas']
const LIST_WIDTH    = 240
// With the joystick hidden, the close button is a phone player's only way out, so it is bigger there.
// The tree is eight perks deep plus the capstone, so the shorter mobile canvas needs tighter rows
const DESKTOP_SIZES: PanelSizes = { spacing: 8, node: 46, link: 10, title: 20, line: 38, close: 36 }
const MOBILE_SIZES : PanelSizes = { spacing: 4, node: 34, link: 6,  title: 18, line: 36, close: 60 }

let wasOpen      = false
let tabSince     = 0
/** The first click on Ascend arms it; a second click before this ascends. */
let confirmUntil = 0
/** The perk under the pointer, or null. */
let hoveredPerk  : number | null = null
/** Set while the server works on an ascension: when it was asked, and the count before it. */
let ascending    : { since: number, from: number } | null = null


// MARK: panelSizes
function panelSizes(): PanelSizes {
	return isMobile() ? MOBILE_SIZES : DESKTOP_SIZES
}


// MARK: resetPresses
/** Drops half-finished presses. Runs when the panel opens, on every tab change and when a perk is taken, and restarts the pulse. */
function resetPresses(): void {
	tabSince     = Date.now()
	confirmUntil = 0
	hoveredPerk  = null
}


// MARK: showTab
function showTab(tab: TabId): void {
	resetPresses()
	setActiveTab(TABS_ID, tab)
}


// MARK: canPress
/** False just after a tab change, so a double click cannot also press what appears under it. */
function canPress(): boolean {
	return Date.now() - tabSince >= TAB_SETTLE_MS
}


// MARK: panelWidth
/** The skill tree's width plus the tab body's padding. */
function panelWidth(): number {
	return TREE_WIDTH + TABS_PADDING * 2
}


// MARK: nodeWidth
/** A perk is as wide as its branch's column. */
function nodeWidth(definition: PerkDefinition): number {
	return BRANCHES.find((branch) => branch.id === definition.branch)?.width ?? SOLO_WIDTH
}


// MARK: branchPerks
function branchPerks(branch: PerkBranch): PerkDefinition[] {
	return PERKS.filter((definition) => definition.branch === branch)
}


// MARK: deepestBranch
/** How many perks the longest branch has. */
function deepestBranch(): number {
	return Math.max(...BRANCHES.map((branch) => branchPerks(branch.id).length))
}


// MARK: contentHeight
/** Height of the skill tree, which both tabs use so the panel does not jump between them. */
function contentHeight(): number {
	const sizes = panelSizes()
	const row   = sizes.node + sizes.link
	return sizes.line + sizes.spacing + row + LINK_WIDTH + sizes.link + sizes.title + deepestBranch() * row + sizes.link + LINK_WIDTH + row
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


// MARK: canTake
/** True when the player can spend a point on this perk now. */
function canTake(
	view      : AscensionView,
	definition: PerkDefinition
): boolean {
	return view.points > 0 && isPerkOpen(view.perks, definition.id)
}


// MARK: perkContent
/** A perk's icon and name. */
function perkContent(
	definition: PerkDefinition,
	iconColor : Color4,
	textColor : Color4,
	zoom      : number = 1
): ReactEcs.JSX.Element[] {
	const key = `ascension-node-${definition.id}`
	return [
		<GameIcon key={`${key}-icon`} icon={definition.icon} fontSize={NODE_ICON * zoom} fontColor={iconColor} />,
		<UiEntity key={`${key}-gap`} uiTransform={{ width: NODE_GAP, height: 1, flexShrink: 0, pointerFilter: 'none' }} />,
		textLine(`${key}-label`, definition.label, LABEL_PX * zoom, textColor, panelSizes().node - 4, (nodeWidth(definition) - NODE_CHROME) * zoom, 'middle-left'),
	]
}


// MARK: pulseElapsed
/**
 * How long ago this perk's pulse began. The perks that can be taken pulse
 * one after another, and the round repeats every `PULSE_EVERY_MS`.
 */
function pulseElapsed(
	view      : AscensionView,
	definition: PerkDefinition
): number {
	const since = Date.now() - tabSince - PULSE_WAIT_MS
	if (since < 0) return since
	const order = PERKS.filter((other) => canTake(view, other)).indexOf(definition)
	return since % PULSE_EVERY_MS - order * FLASH_DELAY_MS
}


// MARK: openPerk
/**
 * A perk the player can take now: a hollow kit button with a green outline
 * that pulses like the level-up cards, and fills and grows under the pointer.
 */
function openPerk(
	view      : AscensionView,
	definition: PerkDefinition
): ReactEcs.JSX.Element {
	const theme   = getTheme()
	const hovered = hoveredPerk === definition.id
	const flash   = getCardFlash(hovered ? 0 : pulseElapsed(view, definition))
	const grow    = hovered ? HOVER_GROW : HOVER_GROW * flash.beat
	const width   = nodeWidth(definition) + grow * 2
	const height  = panelSizes().node + grow
	const border  = hovered ? 3 : 2
	const color   = hovered ? theme.colors.light : GREEN
	// The kit keeps a button's colour per id, so the hovered look has its own
	const id      = `ascension-perk-${definition.id}${hovered ? '-hover' : ''}`

	return (
		<ButtonText
			key             = {`ascension-node-${definition.id}-button`}
			id              = {id}
			textLabel       = ""
			width           = {width}
			height          = {height}
			backgroundColor = {hovered ? alpha(GREEN, 0.4) : HOLLOW}
			borderColor     = {hovered ? theme.colors.light : GREEN}
			borderWidth     = {border}
			uiTransform     = {{
				flexDirection : 'row',
				alignItems    : 'center',
				justifyContent: 'flex-start',
				padding       : { left: NODE_PADDING, right: NODE_PADDING },
				borderRadius  : 8,
			}}
			onMouseEnter    = {() => { hoveredPerk = definition.id }}
			onMouseLeave    = {() => { if (hoveredPerk === definition.id) hoveredPerk = null }}
			callback        = {() => {
				if (!canPress()) return
				resetPresses()
				AscensionTerminal.choosePerk(definition.id)
			}}
		>
			{flash.opacity > 0 ? (
				<Background
					key             = {`ascension-node-${definition.id}-stripes`}
					borderWidth     = {0}
					borderRadius    = {8 - border}
					backgroundColor = {alpha(Color4.White(), flash.opacity)}
					uiTransform     = {{ pointerFilter: 'none' }}
					uiBackground    = {{
						texture    : { src: STRIPE_TEXTURE, wrapMode: 'repeat' },
						textureMode: 'stretch',
						uvs        : cardStripeUVs(width - border * 2, height - border * 2, flash.sweep),
					}}
				/>
			) : null}
			{...perkContent(definition, color, theme.colors.light, 1 + PULSE_ZOOM * flash.beat)}
		</ButtonText>
	)
}


// MARK: perkNode
/**
 * One perk. Owned perks are solid green; perks that can be
 * taken now are live buttons (`openPerk`); the rest are hollow and grey.
 */
function perkNode(
	view      : AscensionView,
	definition: PerkDefinition
): ReactEcs.JSX.Element {
	const theme = getTheme()
	const owned = hasPerk(view.perks, definition.id)

	return (
		<UiEntity
			key         = {`ascension-node-${definition.id}`}
			uiTransform = {{ width: nodeWidth(definition), height: panelSizes().node, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}
		>
			{canTake(view, definition) ? openPerk(view, definition) : (
				<UiEntity
					key          = {`ascension-node-${definition.id}-box`}
					uiTransform  = {{
						width         : '100%',
						height        : '100%',
						flexDirection : 'row',
						alignItems    : 'center',
						justifyContent: 'flex-start',
						padding       : { left: NODE_PADDING, right: NODE_PADDING },
						borderRadius  : 8,
						borderWidth   : 2,
						borderColor   : owned ? GREEN : LOCKED_COLOR,
					}}
					uiBackground = {{ color: owned ? GREEN : HOLLOW }}
				>
					{perkContent(definition, owned ? theme.colors.dark : LOCKED_COLOR, owned ? theme.colors.dark : theme.colors.tertiary)}
				</UiEntity>
			)}
		</UiEntity>
	)
}


// MARK: link
/** A short bar joining a node to the one before it, lit once that one is owned. */
function link(
	key   : string,
	color : Color4,
	height: number = panelSizes().link
): ReactEcs.JSX.Element {
	return (
		<UiEntity
			key          = {key}
			uiTransform  = {{ width: LINK_WIDTH, height, flexShrink: 0, alignSelf: 'center' }}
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
		items.push(link(`${key}-link-${index}`, above !== undefined && hasPerk(view.perks, above) ? GREEN : LOCKED_COLOR))
		items.push(perkNode(view, definition))
	})
	return items
}


// MARK: branchTail
/** The line from a branch's last perk down to the rail into the capstone, lit once that perk is owned. */
function branchTail(
	view  : AscensionView,
	branch: PerkBranch
): ReactEcs.JSX.Element {
	const sizes  = panelSizes()
	const perks  = branchPerks(branch)
	const height = (deepestBranch() - perks.length) * (sizes.node + sizes.link) + sizes.link
	return link(`ascension-branch-${branch}-tail`, hasPerk(view.perks, perks[perks.length - 1].id) ? GREEN : LOCKED_COLOR, height)
}


// MARK: rail
/** The bar that joins all four branches, under the first perk and above the capstone. */
function rail(
	key  : string,
	color: Color4
): ReactEcs.JSX.Element {
	const first = BRANCH_LINES[0]
	const last  = BRANCH_LINES[BRANCH_LINES.length - 1]
	return (
		<UiEntity key={key} uiTransform={{ width: '100%', height: LINK_WIDTH, flexShrink: 0 }}>
			<UiEntity
				key          = {`${key}-bar`}
				uiTransform  = {{ width: last - first + LINK_WIDTH, height: LINK_WIDTH, margin: { left: first - LINK_WIDTH / 2 } }}
				uiBackground = {{ color }}
			/>
		</UiEntity>
	)
}


// MARK: treeTab
/** Every perk: the first one, the four branches and the capstone, under a call to choose while one can be taken. */
function treeTab(view: AscensionView): ReactEcs.JSX.Element {
	const theme        = getTheme()
	const sizes        = panelSizes()
	const root         = branchPerks('root')
	const rootLine     = root.every((definition) => hasPerk(view.perks, definition.id)) ? GREEN : LOCKED_COLOR
	const capstone     = branchPerks('capstone')
	const capstoneOpen = capstone.some((definition) => hasPerk(view.perks, definition.id) || isPerkOpen(view.perks, definition.id))
	const capstoneLine = capstoneOpen ? GREEN : LOCKED_COLOR
	const choosing     = PERKS.some((definition) => canTake(view, definition))
	const status       = choosing
		? view.points === 1 ? 'CHOOSE YOUR PERK' : `CHOOSE ${formatNumber(view.points)} PERKS`
		: `Ascended ${formatNumber(view.ascensions)} time${view.ascensions === 1 ? '' : 's'}`

	return (
		<Column key="ascension-tree" spacing={sizes.spacing} uiTransform={{ width: '100%', height: contentHeight(), alignItems: 'center' }}>
			{textLine('ascension-status', status, choosing ? CHOOSE_PX : STATUS_PX, choosing ? GREEN : GOLD, sizes.line)}
			<Column key="ascension-body" spacing={0} uiTransform={{ width: '100%', alignItems: 'center' }}>
				{...root.map((definition) => perkNode(view, definition))}
				{link('ascension-root-link', rootLine)}
				{rail('ascension-root-rail', rootLine)}
				<Row key="ascension-branches" spacing={0} uiTransform={{ width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
					{BRANCHES.map((branch) => (
						<Column key={`ascension-branch-${branch.id}`} spacing={0} uiTransform={{ width: branch.width, alignItems: 'center' }}>
							{link(`ascension-branch-${branch.id}-drop`, rootLine)}
							{textLine(`ascension-branch-${branch.id}-title`, branch.title, TITLE_PX, theme.colors.tertiary, sizes.title)}
							{...chain(`ascension-branch-${branch.id}`, view, branchPerks(branch.id))}
							{branchTail(view, branch.id)}
						</Column>
					))}
				</Row>
				{rail('ascension-capstone-rail', capstoneLine)}
				{link('ascension-capstone-link', capstoneLine)}
				{...capstone.map((definition) => perkNode(view, definition))}
			</Column>
		</Column>
	)
}


// MARK: pressAscend
/** The first press arms Ascend; a second within `CONFIRM_MS` asks the server to ascend. */
function pressAscend(view: AscensionView): void {
	if (!canPress() || ascending !== null) return
	if (Date.now() >= confirmUntil) {
		confirmUntil = Date.now() + CONFIRM_MS
		return
	}
	confirmUntil = 0
	ascending    = { since: Date.now(), from: view.ascensions }
	AscensionTerminal.ascend()
}


// MARK: bulletList
/** A heading with a bullet point per line under it. */
function bulletList(
	key    : string,
	heading: string,
	color  : Color4,
	items  : string[]
): ReactEcs.JSX.Element {
	return (
		<Column key={key} spacing={4} uiTransform={{ width: LIST_WIDTH, alignItems: 'flex-start' }}>
			{textLine(`${key}-heading`, heading, ASCEND_PX, color, 30, '100%', 'middle-left')}
			{...items.map((item, index) => textLine(`${key}-${index}`, `•  ${item}`, ASCEND_PX, getTheme().colors.light, 26, '100%', 'middle-left'))}
		</Column>
	)
}


// MARK: ascendTab
/** Ready: what ascending gives, keeps and resets, with the Ascend button. Not ready: how far the run has to go. */
function ascendTab(view: AscensionView): ReactEcs.JSX.Element {
	const theme  = getTheme()
	const needed = AscensionSettings.UNLOCK_LAUNCHES
	const ready  = view.unlocked || ascending !== null
	const armed  = Date.now() < confirmUntil
	const lines  = ready ? [
		textLine('ascension-gain', '+1 perk', GAIN_PX, GREEN, 38),
		<Row key="ascension-terms" spacing={32} uiTransform={{ width: LIST_WIDTH * 2 + 32, alignItems: 'flex-start' }}>
			{bulletList('ascension-keep', 'YOU KEEP', GREEN, KEEPS)}
			{bulletList('ascension-lose', 'YOU LOSE', theme.colors.danger, LOSES)}
		</Row>,
		<ButtonText
			key         = "ascension-ascend"
			id          = "ascension-ascend"
			textLabel   = {ascending !== null ? 'ASCENDING...' : armed ? 'Click again to reset this run and ascend' : 'ASCEND'}
			width       = {560}
			height      = {64}
			fontSize    = {fitFontSize(22)}
			uiTransform = {{ margin: { top: 16 } }}
			callback    = {() => pressAscend(view)}
		/>,
	] : [
		textLine('ascension-need', `Launch ${formatNumber(needed)} full purple tanks to ascend again and earn a perk.`, ASCEND_PX, theme.colors.light, 32),
		textLine('ascension-progress', `${formatNumber(Math.min(view.launched, needed))} / ${formatNumber(needed)}`, CHOOSE_PX, GOLD, 44),
	]

	return (
		<Column key="ascension-ascend-tab" spacing={panelSizes().spacing} uiTransform={{ width: '100%', height: contentHeight(), alignItems: 'center', justifyContent: 'center' }}>
			<GameIcon key="ascension-ascend-icon" icon="stairs-goal" fontSize={96} fontColor={ready ? GOLD : LOCKED_COLOR} />
			{textLine('ascension-ascend-title', ready ? 'ASCENSION AVAILABLE' : 'NOT READY TO ASCEND YET', CHOOSE_PX, ready ? GOLD : theme.colors.tertiary, 48)}
			{...lines}
		</Column>
	)
}


// MARK: updateAscending
/** Moves to the skill tree once an ascension has gone through, so the player lands on the choice of perk. */
function updateAscending(view: AscensionView): void {
	if (ascending === null) return
	if (view.ascensions > ascending.from) {
		ascending = null
		showTab('tree')
		return
	}
	if (Date.now() - ascending.since < ASCEND_WAIT_MS) return
	console.log('ui.ascension: updateAscending: no answer to the ascension request')
	ascending = null
}


// MARK: AscensionLayer
/**
 * The ascension panel, opened at the Ascension terminal, in the middle of
 * the screen over a dimmed scene. It has two tabs: Ascend, and the skill
 * tree. It opens on Ascend when the player can ascend, else on the skill
 * tree. Ascending moves on to the skill tree to choose the new perk. The
 * tabs are the whole panel, with the close button at the end of their row.
 */
export class AscensionLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'ascension', zone: ZoneType.FullScreen, zIndex: 480, uiTransform: { pointerFilter: 'none' } })
	}


	// MARK: body
	protected body() {
		if (!AscensionTerminal.isPanelOpen()) {
			wasOpen = false
			return []
		}

		const closeSize = panelSizes().close
		const view      = AscensionTerminal.getPanelView()
		if (!wasOpen) {
			wasOpen   = true
			ascending = null
			showTab(view.unlocked ? 'ascend' : 'tree')
		}
		updateAscending(view)

		return [
			<Backdrop key="ascension-backdrop" opacity={0.5} />,
			<UiEntity key="ascension-panel" uiTransform={{ width: panelWidth(), flexDirection: 'column', flexShrink: 0, pointerFilter: 'block' }}>
				<Tabs
					key      = "ascension-tabs"
					id       = {TABS_ID}
					onChange = {resetPresses}
					tabs     = {[
						{ id: 'ascend', label: 'ASCEND', icon: 'star', content: () => ascendTab(view) },
						{ id: 'tree', label: view.points > 0 ? `SKILL TREE (${formatNumber(view.points)})` : 'SKILL TREE', icon: 'sitemap', content: () => treeTab(view) },
					]}
				/>
				{menuCloseButton('ascension', { top: TABS_BAR - closeSize - 4, right: TABS_RADIUS }, () => AscensionTerminal.closePanel(), closeSize)}
			</UiEntity>,
		]
	}
}
