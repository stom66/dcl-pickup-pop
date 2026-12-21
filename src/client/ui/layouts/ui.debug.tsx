import { MapComponentDefinition } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { ButtonText, Code, Column, H5, Header, Layer, PropsController, Row, Text, ZoneType, getTheme, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings, POP_COLORS } from 'src/shared/bubbles'
import { ComponentManager } from 'src/shared/components/componentManager'
import { ComponentStore } from 'src/shared/components/componentStore'
import { ClientData } from 'src/shared/components/definitions/client.data'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { SharedGameData, SharedScoreBoard } from 'src/shared/components/definitions/shared.gameData'
import { PlayerActivity } from 'src/shared/components/definitions/shared.playerActivity'
import { PlayerPreferences } from 'src/shared/components/definitions/shared.playerPreferences'
import { EntityKey } from 'src/shared/components/registry'
import { isAdmin } from 'src/shared/data/admins'
import { GameStatus } from 'src/shared/enums'
import { MILESTONES } from 'src/shared/milestones'
import { IS_DEV } from 'src/shared/settings'
import { UpgradeSettings } from 'src/shared/upgrades'
import { clockSync } from 'src/shared/utils/clockSync'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { isSameUserId } from 'src/shared/utils/userId'

import { AscensionTerminal } from 'src/client/bubbles/ascensionTerminal'
import { BubbleField, DRAW_DISTANCE_PRESETS, POP_MESHES, PopMesh } from 'src/client/bubbles/bubbleField'
import { playFactoryTour } from 'src/client/bubbles/factoryTour'
import { FrameRate } from 'src/client/bubbles/frameRate'
import { GuideArrows } from 'src/client/bubbles/guideArrows'
import { Pipes } from 'src/client/bubbles/pipes'
import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { ShopStations } from 'src/client/bubbles/shopStations'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { ClientMessaging } from 'src/client/clientMessaging'
import { MilestoneToasts } from 'src/client/milestoneToasts'
import { ClientPlayerSceneEventPayload } from 'src/client/playerLifecycle'
import { showWelcomeLetter } from 'src/client/ui/layouts/ui.welcome'
import { MENU_PANEL_TOP, closeMenuPanel, menuButton, menuButtonRight, menuPanelHeader, menuSectionHeader, menuToggleRow, registerMenuPanel, toggleMenuPanel } from 'src/client/ui/menus'
import { ScreenStage } from 'src/client/ui/screenStage'


type DebugField = {
	label: string
	value: string
}

type DebugSection = {
	name  : string
	fields: DebugField[]
}


// MARK: Vars
const DEBUG_PANEL_ID            = 'debug'
const DEBUG_SLOT                = 2      // left of Stats
const DEBUG_PANEL_WIDTH         = 420
const DEBUG_PANEL_PADDING       = 16
const DEBUG_COMPONENTS_WIDTH_VW = 20
const DEBUG_BUTTON_HEIGHT       = 28
const DEBUG_STACK_GAP           = 4
const UNLOCK_PREVIEWS: { label: string, play: () => void }[] = [
	...POP_COLORS.map(({ name }, color) => ({
		label: name,
		play : () => UnlockCamera.preview(color, () => Tanks.playColourUnlock(color)),
	})),
	{ label: 'First pipe',      play: () => UnlockCamera.preview('pipe', Pipes.playUnlock) },
	{ label: 'Shop opening',    play: () => ShopDoor.previewOpening() },
	{ label: 'Roombas',         play: () => ShopStations.preview('roombas') },
	{ label: 'Abilities',       play: () => ShopStations.preview('abilities') },
	{ label: 'Auto Pulse',      play: () => ShopStations.preview('abilities', () => GuideArrows.showAbilityHint('pulse', true)) },
	{ label: 'Zoop',            play: () => ShopStations.preview('abilities', () => GuideArrows.showAbilityHint('mortar', true)) },
	{ label: 'Weather',         play: () => ShopStations.preview('weather') },
	{ label: 'Roomba upgrades', play: () => ShopStations.preview('roombaUpgrades') },
	{ label: 'Tank range',      play: () => ShopStations.preview('tankRange') },
	{ label: 'Ascension',       play: () => UnlockCamera.preview('ascension', AscensionTerminal.playUnlock) },
]
const ACTIVITY_TIMESTAMP_FIELDS = new Set([
	'firstPlayedAt',
	'lastPlayedAt',
])

const GAME_STATE_BUTTONS: { id: string, label: string, status: GameStatus }[] = [
	{ id: 'lobby',    label: 'Lobby',    status: GameStatus.LOBBY },
	{ id: 'starting', label: 'Starting', status: GameStatus.STARTING },
	{ id: 'running',  label: 'Running',  status: GameStatus.RUNNING },
	{ id: 'ending',   label: 'Ending',   status: GameStatus.ENDING },
]

let componentsLayer: DebugComponentsLayer | null = null
let stressLayer    : StressStatsLayer | null = null

const STRESS_WIDTH    = 344
const STRESS_FPS_GOOD = 50
const STRESS_FPS_OK   = 30
const STRESS_ACCENT   = Color4.fromHexString('#7fd8ff')

// Second click within this resets progress
const RESET_CONFIRM_MS = 4000

// When a reset button was armed by a first click; a second click before this resets
let resetArmedUntil    = 0
let resetAllArmedUntil = 0


// MARK: abbreviateUserId
/** Shortens a user id to the first 4 and last 4 characters. */
function abbreviateUserId(userId: string): string {
	if (userId.length <= 8) return userId
	return `${userId.slice(0, 4)}...${userId.slice(-4)}`
}


// MARK: isUserIdString
/** True for 0x hex addresses long enough to overflow the debug value column. */
function isUserIdString(value: string): boolean {
	return value.length > 8 && /^0x[0-9a-fA-F]+$/.test(value)
}


// MARK: sanitizeDebugValue
/** Abbreviates user ids in scalars, arrays, and nested objects. */
function sanitizeDebugValue(
	value: unknown,
	label?: string,
): unknown {
	if (typeof value === 'string') {
		if (label?.toLowerCase() === 'userid' || isUserIdString(value)) {
			return abbreviateUserId(value)
		}
		return value
	}
	if (Array.isArray(value)) {
		return value.map((item) => sanitizeDebugValue(item))
	}
	if (value !== null && typeof value === 'object') {
		const out: Record<string, unknown> = {}
		for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
			out[key] = sanitizeDebugValue(nested, key)
		}
		return out
	}
	return value
}


// MARK: stringifyDebugValue
/** Formats a component field for the debug panel. */
function stringifyDebugValue(
	value: unknown,
	label?: string,
): string {
	const sanitized = sanitizeDebugValue(value, label)
	if (sanitized === undefined || sanitized === null) return '—'
	if (typeof sanitized === 'string') return sanitized === '' ? '—' : sanitized
	if (typeof sanitized === 'number' || typeof sanitized === 'boolean') return String(sanitized)
	try {
		return JSON.stringify(sanitized)
	} catch {
		return String(sanitized)
	}
}


// MARK: formatStartTimeDiff
/**
 * Appends the signed seconds from now to a millisecond stamp (`startTime`, `phaseEndsAt`).
 * Uses `clockSync` so the offset matches server time. `0` is left unchanged.
 */
function formatStartTimeDiff(raw: string): string {
	const startTime = Number(raw)
	if (!Number.isFinite(startTime) || startTime === 0) return raw

	const seconds = Math.round((clockSync.toLocalTime(startTime) - Date.now()) / 1000)
	const signed  = seconds > 0 ? `+${seconds}` : `${seconds}`
	return `${raw} (${signed})`
}


// MARK: pad2
function pad2(value: number): string {
	return value < 10 ? `0${value}` : `${value}`
}


// MARK: formatActivityTimestamp
/**
 * Formats a player-activity millisecond stamp as `yyyy-mm-dd hh:mm:ss` in local time.
 * `0` is left unchanged so an unset date is not shown as 1970.
 */
function formatActivityTimestamp(raw: string): string {
	const ms = Number(raw)
	if (!Number.isFinite(ms) || ms === 0) return raw

	const date = new Date(clockSync.toLocalTime(ms))
	if (Number.isNaN(date.getTime())) {
		console.error('formatActivityTimestamp: invalid date', raw)
		return raw
	}

	const yyyy = date.getFullYear()
	const mm   = pad2(date.getMonth() + 1)
	const dd   = pad2(date.getDate())
	const hh   = pad2(date.getHours())
	const min  = pad2(date.getMinutes())
	const ss   = pad2(date.getSeconds())
	return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`
}


// MARK: formatDebugFieldValue
/** Applies debug-only display formatting for known field labels. */
function formatDebugFieldValue(
	label: string,
	value: string,
): string {
	if (label === 'startTime' || label === 'phaseEndsAt') return formatStartTimeDiff(value)
	if (ACTIVITY_TIMESTAMP_FIELDS.has(label)) return formatActivityTimestamp(value)
	if (/^-?\d+(\.\d+)?$/.test(value)) return formatNumber(Number(value))
	return value
}


// MARK: debugFieldRow
/**
 * One debug row: label left / value right, each 50% of the row, no wrap.
 */
function debugFieldRow(
	key       : string,
	label     : string,
	value     : string,
	labelColor: Color4,
) {
	const theme     = getTheme()
	const fontSize  = theme.typography.size.code
	const rowHeight = Math.ceil(scaleThemeFontSize(fontSize) * 1.05)

	return (
		<Row key={key} spacing={0} height={rowHeight}>
			<Column
				key        = {`${key}-label`}
				cols       = {6}
				spacing    = {0}
				alignItems = "flex-start"
			>
				<Text
					value     = {label}
					fontSize  = {fontSize}
					font      = {theme.typography.family.code}
					fontColor = {labelColor}
					textAlign = "middle-left"
					textWrap  = "nowrap"
					uiTransform={{
						height   : rowHeight,
						minHeight: rowHeight,
					}}
				/>
			</Column>
			<Column
				key        = {`${key}-value`}
				cols       = {6}
				spacing    = {0}
				alignItems = "flex-end"
			>
				<Text
					value     = {value}
					fontSize  = {fontSize}
					font      = {theme.typography.family.code}
					textAlign = "middle-right"
					textWrap  = "nowrap"
					uiTransform={{
						width    : 'auto',
						alignSelf: 'flex-end',
						height   : rowHeight,
						minHeight: rowHeight,
					}}
				/>
			</Column>
		</Row>
	)
}


// MARK: readLocalScore
function readLocalScore(userId: string | undefined): number {
	if (!userId) return 0

	const board = ComponentStore.getOrNull(SharedScoreBoard)
	return board?.scores?.find((entry) => isSameUserId(entry.userId, userId))?.score ?? 0
}


// MARK: touchClientData
function touchClientData(): void {
	const clientData = ComponentStore.getMutableOrNull(ClientData)
	if (clientData !== null) {
		clientData.lastInteractionAt = Date.now()
	}
}


// MARK: canUseDebug
/**
 * True when the debug menu should show: in development, or for an admin
 * wallet. This only hides the controls; the server checks every debug
 * request against the admin list itself.
 */
function canUseDebug(): boolean {
	return IS_DEV || isAdmin(getPlayer()?.userId)
}


// MARK: toggleDebugPanel
function toggleDebugPanel(): void {
	toggleMenuPanel(DEBUG_PANEL_ID)
}


// MARK: closeDebugPanel
function closeDebugPanel(): void {
	closeMenuPanel(DEBUG_PANEL_ID)
}


// MARK: setComponentsOpen
/** Shows or hides the component data readout. Local to this client. */
function setComponentsOpen(open: boolean): void {
	if (open) componentsLayer?.show(0)
	else componentsLayer?.hide(0)
}


// MARK: setStressStatsOpen
/** Shows or hides the stress-test readout. Local to this client. */
function setStressStatsOpen(open: boolean): void {
	if (open) stressLayer?.show(0)
	else stressLayer?.hide(0)
}


// MARK: readBubbleSettings
function readBubbleSettings(): { spawnRate: number, maxBubbles: number, liveCount: number } {
	const field = ComponentStore.getOrNull(SharedBubbleField)
	return {
		spawnRate : field?.spawnRate  ?? 0,
		maxBubbles: field?.maxBubbles ?? 0,
		liveCount : field?.liveCount  ?? 0,
	}
}


// MARK: requestBubbleRate
function requestBubbleRate(spawnRate: number): void {
	touchClientData()
	ClientMessaging.requestBubblesSettings(spawnRate, readBubbleSettings().maxBubbles)
}


// MARK: requestBubbleMax
function requestBubbleMax(maxBubbles: number): void {
	touchClientData()
	ClientMessaging.requestBubblesSettings(readBubbleSettings().spawnRate, maxBubbles)
}


// MARK: requestReachChange
/** Adds `delta` metres to the local player's reach bonus; 0 resets it. */
function requestReachChange(delta: number): void {
	touchClientData()
	const current = BubbleField.getReachBonus(getPlayer()?.userId)
	const next    = delta === 0 ? 0 : Math.max(0, Math.min(UpgradeSettings.MAX_REACH_BONUS, current + delta))
	ClientMessaging.requestBubblesReach(next)
}


// MARK: requestProgressReset
/**
 * The first click arms the reset; a second click within `RESET_CONFIRM_MS`
 * resets all of the local player's progress.
 */
function requestProgressReset(): void {
	touchClientData()
	if (Date.now() >= resetArmedUntil) {
		resetArmedUntil = Date.now() + RESET_CONFIRM_MS
		return
	}
	resetArmedUntil = 0
	ClientMessaging.requestPlayerProgressReset()
}


// MARK: requestProgressResetAll
/**
 * The first click arms the wipe; a second click within `RESET_CONFIRM_MS`
 * resets saved progress for every player.
 */
function requestProgressResetAll(): void {
	touchClientData()
	if (Date.now() >= resetAllArmedUntil) {
		resetAllArmedUntil = Date.now() + RESET_CONFIRM_MS
		return
	}
	resetAllArmedUntil = 0
	ClientMessaging.requestPlayerProgressResetAll()
}


// MARK: requestAscensionUnlock
function requestAscensionUnlock(): void {
	touchClientData()
	ClientMessaging.requestAscensionUnlock()
}


// MARK: requestBubblesClear
function requestBubblesClear(): void {
	touchClientData()
	ClientMessaging.requestBubblesClear()
}


// MARK: requestGameStateNext
function requestGameStateNext(): void {
	touchClientData()
	ClientMessaging.requestGameStateNext()
}


// MARK: requestGameStateSet
function requestGameStateSet(status: GameStatus): void {
	touchClientData()
	ClientMessaging.requestGameStateSet(status)
}


// MARK: requestScoreChange
function requestScoreChange(delta: number): void {
	touchClientData()
	ClientMessaging.requestPlayerScoreChange(delta)
}


// MARK: requestScoreReset
function requestScoreReset(): void {
	touchClientData()
	const current = readLocalScore(getPlayer()?.userId)
	if (current === 0) return
	ClientMessaging.requestPlayerScoreChange(-current)
}


// MARK: DebugMenuLayer
/**
 * Bug button beside Settings that opens the debug panel. Shown only in
 * development or to an admin wallet.
 */
export class DebugMenuLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'debug-menu', zone: ZoneType.TopRight, zIndex: 450 })
	}


	// MARK: body
	protected body() {
		if (!canUseDebug()) return []

		return [
			menuButton('debug-menu-button', DEBUG_SLOT, 'bug', 'DEBUG', toggleDebugPanel),
		]
	}
}


// MARK: DebugMenuPanelLayer
/**
 * Dropdown under the bug button. ADMIN holds server requests that the server
 * accepts only in development or from an admin wallet. LOCAL holds this
 * client's debug views.
 */
export class DebugMenuPanelLayer extends Layer {
	private previews = false


	// MARK: constructor
	constructor() {
		super({
			id         : 'debug-menu-panel',
			zone       : ZoneType.TopRight,
			canBeHidden: true,
			startHidden: true,
			showFrom   : 'top',
			hideTo     : 'top',
			zIndex     : 470,
		})
		registerMenuPanel(DEBUG_PANEL_ID, this)
	}


	// MARK: gameStateRows
	/** One button per match phase, and a skip to the next phase. */
	private gameStateRows(): ReactEcs.JSX.Element[] {
		const theme = getTheme()

		return [
			<Row key="debug-state-set" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				{GAME_STATE_BUTTONS.map((state) => (
					<ButtonText
						key       = {`debug-state-${state.id}`}
						id        = {`debug-state-${state.id}`}
						textLabel = {state.label}
						cols      = {3}
						height    = {DEBUG_BUTTON_HEIGHT}
						fontSize  = {theme.typography.size.small}
						callback  = {() => requestGameStateSet(state.status)}
					/>
				))}
			</Row>,
			<Row key="debug-state-next" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-state-next"
					textLabel = "Next phase"
					cols      = {12}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => requestGameStateNext()}
				/>
			</Row>,
		]
	}


	// MARK: scoreRow
	/**
	 * Score buttons for the local player. The server accepts these only in
	 * development or from an admin wallet.
	 */
	private scoreRow(): ReactEcs.JSX.Element {
		const theme   = getTheme()
		const buttons = [
			{ id: 'minus-100', label: '-100', cols: 2, onPress: () => requestScoreChange(-100) },
			{ id: 'minus-10',  label: '-10',  cols: 2, onPress: () => requestScoreChange(-10) },
			{ id: 'plus-10',   label: '+10',  cols: 2, onPress: () => requestScoreChange(10) },
			{ id: 'plus-100',  label: '+100', cols: 2, onPress: () => requestScoreChange(100) },
			{ id: 'reset',   label: 'Reset', cols: 4, onPress: () => requestScoreReset() },
		]

		return (
			<Row key="debug-score-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				{buttons.map((button) => (
					<ButtonText
						key       = {`debug-score-${button.id}`}
						id        = {`debug-score-${button.id}`}
						textLabel = {button.label}
						cols      = {button.cols}
						height    = {DEBUG_BUTTON_HEIGHT}
						fontSize  = {theme.typography.size.small}
						callback  = {button.onPress}
					/>
				))}
			</Row>
		)
	}


	// MARK: presetRows
	/**
	 * Buttons for a list of presets, four or three to a row. The active
	 * value is marked with brackets.
	 */
	private presetRows(
		id      : string,
		values  : readonly number[],
		perRow  : number,
		current : number,
		suffix  : string,
		onPress : (value: number) => void
	): ReactEcs.JSX.Element[] {
		const theme = getTheme()
		const rows  : ReactEcs.JSX.Element[] = []
		const cols  = Math.floor(12 / perRow)

		for (let start = 0; start < values.length; start += perRow) {
			const slice = values.slice(start, start + perRow)
			rows.push(
				<Row key={`debug-${id}-row-${start}`} spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
					{slice.map((value) => {
						const label = `${formatNumber(value)}${suffix}`
						return (
							<ButtonText
								key       = {`debug-${id}-${value}`}
								id        = {`debug-${id}-${value}`}
								textLabel = {value === current ? `[${label}]` : label}
								cols      = {cols}
								height    = {DEBUG_BUTTON_HEIGHT}
								fontSize  = {theme.typography.size.small}
								callback  = {() => onPress(value)}
							/>
						)
					})}
				</Row>
			)
		}
		return rows
	}


	// MARK: bubbleRows
	/** Spawn rate, bubble cap, and clear. The server accepts these from admins only. */
	private bubbleRows(): ReactEcs.JSX.Element[] {
		const theme    = getTheme()
		const settings = readBubbleSettings()

		return [
			menuSectionHeader('debug-header-rate', `SPAWN RATE: ${formatNumber(settings.spawnRate)}/s`),
			...this.presetRows('rate', BubbleSettings.SPAWN_RATE_PRESETS, 4, settings.spawnRate, '/s', requestBubbleRate),
			menuSectionHeader('debug-header-max', `MAX POPS: ${formatNumber(settings.liveCount)} / ${formatNumber(settings.maxBubbles)}`),
			...this.presetRows('max', BubbleSettings.MAX_BUBBLE_PRESETS, 3, settings.maxBubbles, '', requestBubbleMax),
			<Row key="debug-bubbles-clear" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-bubbles-clear"
					textLabel = "Clear all pops"
					cols      = {12}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => requestBubblesClear()}
				/>
			</Row>,
		]
	}


	// MARK: renderRows
	/** Pop mesh and draw distance. Local to this client, for A/B testing frame rate. */
	private renderRows(): ReactEcs.JSX.Element[] {
		const theme    = getTheme()
		const settings = BubbleField.getRenderSettings()
		const meshName = (mesh: PopMesh) => mesh === 'billboard' ? 'Billboard' : mesh === 'lowpoly' ? 'Low-poly' : 'Sphere'
		const distName = (metres: number) => metres <= 0 ? 'All' : `${metres}m`

		return [
			menuSectionHeader('debug-header-mesh', `POP MESH: ${meshName(settings.mesh)}`),
			<Row key="debug-mesh-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				{POP_MESHES.map((mesh) => (
					<ButtonText
						key       = {`debug-mesh-${mesh}`}
						id        = {`debug-mesh-${mesh}`}
						textLabel = {meshName(mesh)}
						cols      = {4}
						height    = {DEBUG_BUTTON_HEIGHT}
						fontSize  = {theme.typography.size.small}
						callback  = {() => BubbleField.setPopMesh(mesh)}
					/>
				))}
			</Row>,
			menuSectionHeader('debug-header-draw', `DRAW DISTANCE: ${distName(settings.drawDistance)}`),
			<Row key="debug-draw-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				{DRAW_DISTANCE_PRESETS.map((metres) => (
					<ButtonText
						key       = {`debug-draw-${metres}`}
						id        = {`debug-draw-${metres}`}
						textLabel = {distName(metres)}
						cols      = {3}
						height    = {DEBUG_BUTTON_HEIGHT}
						fontSize  = {theme.typography.size.small}
						callback  = {() => BubbleField.setDrawDistance(metres)}
					/>
				))}
			</Row>,
		]
	}


	// MARK: reachRows
	/** Pickup reach bonus for the local player. Server accepts it from admins only. */
	private reachRows(): ReactEcs.JSX.Element[] {
		const theme   = getTheme()
		const stats   = BubbleField.getLocalStats()
		const buttons = [
			...UpgradeSettings.REACH_BONUS_PRESETS.map((delta) => ({
				id   : `reach-${delta}`,
				label: delta > 0 ? `+${delta}m` : `${delta}m`,
				delta,
			})),
			{ id: 'reach-reset', label: 'Reset', delta: 0 },
		]

		return [
			menuSectionHeader('debug-header-reach', `PICKUP REACH: ${formatNumber(stats.pickupDiameter, 1)}m (bonus +${formatNumber(stats.reachBonus)}m)`),
			<Row key="debug-reach-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				{buttons.map((button) => (
					<ButtonText
						key       = {`debug-${button.id}`}
						id        = {`debug-${button.id}`}
						textLabel = {button.label}
						cols      = {button.delta === 0 ? 4 : 2}
						height    = {DEBUG_BUTTON_HEIGHT}
						fontSize  = {theme.typography.size.small}
						callback  = {() => requestReachChange(button.delta)}
					/>
				))}
			</Row>,
		]
	}


	// MARK: ascensionRows
	/**
	 * Progress tools: unlock ascension (every colour and three purple
	 * launches), reset this player's progress (two clicks), and reset
	 * every player's saved progress (two clicks). Admins only, outside development.
	 */
	private ascensionRows(): ReactEcs.JSX.Element[] {
		const theme    = getTheme()
		const armed    = Date.now() < resetArmedUntil
		const allArmed = Date.now() < resetAllArmedUntil

		return [
			menuSectionHeader('debug-header-ascension', 'PROGRESS AND ASCENSION'),
			<Row key="debug-reset-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-progress-reset"
					textLabel = {armed ? 'Click again to reset ALL progress' : 'Reset progress (new player)'}
					cols      = {12}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => requestProgressReset()}
				/>
			</Row>,
			<Row key="debug-reset-all-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-progress-reset-all"
					textLabel = {allArmed ? 'Click again to reset EVERY player' : 'Reset every player\'s progress'}
					cols      = {12}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => requestProgressResetAll()}
				/>
			</Row>,
			<Row key="debug-ascension-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-ascension-unlock"
					textLabel = "Unlock ascension (3 purple launches)"
					cols      = {12}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => requestAscensionUnlock()}
				/>
			</Row>,
			<Row key="debug-milestone-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-milestone-toast"
					textLabel = "Milestone toast"
					cols      = {6}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => MilestoneToasts.show(MILESTONES[Math.floor(Math.random() * MILESTONES.length)])}
				/>
				<ButtonText
					id        = "debug-factory-tour"
					textLabel = "Replay tutorial"
					cols      = {6}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => {
						if (!canUseDebug() || ScreenStage.isCinematic()) return
						closeDebugPanel()
						playFactoryTour()
					}}
				/>
			</Row>,
			<Row key="debug-welcome-buttons" spacing={DEBUG_STACK_GAP} width="100%" height={DEBUG_BUTTON_HEIGHT}>
				<ButtonText
					id        = "debug-welcome-letter"
					textLabel = "Welcome letter"
					cols      = {6}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => {
						if (!canUseDebug() || ScreenStage.isCinematic()) return
						closeDebugPanel()
						showWelcomeLetter()
					}}
				/>
				<ButtonText
					id        = "debug-preview-unlocks"
					textLabel = "Unlock previews"
					cols      = {6}
					height    = {DEBUG_BUTTON_HEIGHT}
					fontSize  = {theme.typography.size.small}
					callback  = {() => { this.previews = true }}
				/>
			</Row>,
		]
	}


	// MARK: previewRows
	/** Keep the picker open between replays for quick iteration. */
	private previewRows(): ReactEcs.JSX.Element[] {
		const theme = getTheme()
		const rows  : ReactEcs.JSX.Element[] = []
		for (let i = 0; i < UNLOCK_PREVIEWS.length; i += 2) {
			rows.push(
				<Row key={`preview-row-${i}`} spacing={DEBUG_STACK_GAP} height={DEBUG_BUTTON_HEIGHT}>
					{UNLOCK_PREVIEWS.slice(i, i + 2).map(({ label, play }, index) => (
						<ButtonText
							key       = {label}
							id        = {`preview-unlock-${i + index}`}
							textLabel = {label}
							cols      = {6}
							height    = {DEBUG_BUTTON_HEIGHT}
							fontSize  = {theme.typography.size.small}
							callback  = {() => { if (canUseDebug() && !ScreenStage.isCinematic()) play() }}
						/>
					))}
				</Row>,
			)
		}
		rows.push(<ButtonText key="preview-back" id="preview-back" textLabel="Back to debug" height={DEBUG_BUTTON_HEIGHT} callback={() => { this.previews = false }} />)
		return rows
	}


	// MARK: body
	protected body() {
		if (!canUseDebug()) return []

		const theme        = getTheme()
		const componentsOn = componentsLayer ? !componentsLayer.visibility.isHidden : false
		const stressOn     = stressLayer ? !stressLayer.visibility.isHidden : false
		const score        = readLocalScore(getPlayer()?.userId)

		return [
			<Column
				key             = "debug-panel"
				uiTransform     = {{ positionType: 'absolute', position: { right: menuButtonRight(DEBUG_SLOT), top: MENU_PANEL_TOP }, pointerFilter: 'block' }}
				width           = {DEBUG_PANEL_WIDTH}
				padding         = {DEBUG_PANEL_PADDING}
				spacing         = {8}
				backgroundColor = {theme.colors.body}
				borderColor     = {theme.colors.primary}
				borderWidth     = {2}
				borderRadius    = {12}
			>
				{...menuPanelHeader('debug', this.previews ? 'UNLOCK PREVIEWS' : 'DEBUG', DEBUG_PANEL_PADDING, closeDebugPanel)}
				{...(this.previews ? this.previewRows() : [
					...this.bubbleRows(),
					...this.renderRows(),
					...this.reachRows(),
					...this.ascensionRows(),
					menuSectionHeader('debug-header-admin', 'ADMIN: GAME STATE'),
					...this.gameStateRows(),
					menuSectionHeader('debug-header-score', `POPS (SCORE): ${formatNumber(score)}`),
					this.scoreRow(),
					menuSectionHeader('debug-header-local', 'LOCAL'),
					menuToggleRow('debug-stress', 'Show stress stats', stressOn, setStressStatsOpen),
					menuToggleRow('debug-components', 'Show component data', componentsOn, setComponentsOpen),
				])}
			</Column>,
		]
	}
}


// MARK: DebugComponentsLayer
/**
 * Read-only view of watched ComponentStore components, hidden until the
 * debug panel's "Show component data" toggle opens it. Section titles use the
 * definition filename (`client.data`, `shared.gameData`, `shared.playerActivity`)
 * so client, server, and shared components stay distinguishable.
 */
export class DebugComponentsLayer extends Layer {

	private userId         : string | undefined
	private didBindMain    : boolean = false
	private didBindPlayer  : boolean = false


	// MARK: constructor
	constructor() {
		super({
			id         : 'debug-components',
			zone       : ZoneType.LeftTop,
			canBeHidden: true,
			startHidden: true,
			zIndex     : 310,
			uiTransform: {
				width : `${DEBUG_COMPONENTS_WIDTH_VW}vw`,
				height: 'auto',
			},
		})
		componentsLayer = this

		this.props = new PropsController<Record<string, unknown>>({
			sections   : [] as DebugSection[],
			clockOffset: Math.round(clockSync.getOffset()),
		})

		clockSync.onChange((offset) => {
			if (!this.props) return
			this.props.set('clockOffset', Math.round(offset))
		})

		void ComponentManager.onClientReady().then(() => this.bindWatched())
		eventBus.on(ClientEvents.PLAYER_SCENE_ENTER, (data: ClientPlayerSceneEventPayload) => {
			if (data.isLocalPlayer) this.bindWatched()
		})
	}


	// MARK: bindWatched
	/**
	 * Binds debug sources once the main entity exists and the local player id is known.
	 */
	private bindWatched(): void {
		if (!this.didBindMain) {
			this.didBindMain = true
			this.bindComponent('client.data', ClientData)
			this.bindComponent('shared.gameData', SharedGameData)
		}

		if (this.didBindPlayer) return

		this.userId = getPlayer()?.userId
		if (!this.userId) return

		this.didBindPlayer = true
		this.bindComponent('shared.playerActivity', PlayerActivity, this.userId)
		this.bindComponent('shared.playerPreferences', PlayerPreferences, this.userId)
	}


	// MARK: bindComponent
	/**
	 * Copies a component's current fields into the debug section list and
	 * keeps them in sync via ComponentStore.onChange.
	 * `name` must be the definition filename without extension.
	 */
	private bindComponent<T>(
		name     : string,
		component: MapComponentDefinition<T>,
		key?     : EntityKey,
	): void {
		const apply = (data: T | undefined) => {
			if (!this.props) {
				console.error('DebugComponentsLayer: bindComponent: props controller missing')
				return
			}

			const fields: DebugField[] = data == null
				? [{ label: '(empty)', value: '—' }]
				: Object.entries(data as Record<string, unknown>).map(([label, value]) => ({
					label,
					value: stringifyDebugValue(value, label),
				}))

			const sections = [ ...(this.props.get('sections') as DebugSection[]) ]
			const next     = { name, fields }
			const index    = sections.findIndex((section) => section.name === name)
			if (index === -1) {
				sections.push(next)
			} else {
				sections[index] = next
			}

			this.props.set('sections', sections)
		}

		apply(ComponentStore.getOrNull(component, key) as T | undefined)
		ComponentStore.onChange(component, apply, key)
	}


	// MARK: body
	protected body() {
		if (!this.props) {
			console.error('DebugComponentsLayer: body: props controller missing')
			return []
		}

		const theme       = getTheme()
		const sections    = this.props.get('sections') as DebugSection[]
		const clockOffset = this.props.get('clockOffset') as number
		const rows        : ReactEcs.JSX.Element[] = []

		for (const section of sections) {
			const fieldRows: ReactEcs.JSX.Element[] = []
			for (const field of section.fields) {
				fieldRows.push(debugFieldRow(
					`debug-${section.name}-${field.label}`,
					field.label,
					formatDebugFieldValue(field.label, field.value),
					theme.colors.info,
				))
				if (section.name === 'shared.gameData' && field.label === 'startTime') {
					fieldRows.push(debugFieldRow(
						'debug-clock-offset',
						'clockOffset',
						formatNumber(clockOffset),
						theme.colors.info,
					))
				}
			}

			rows.push(
				<H5 key={`debug-section-${section.name}`} value={section.name} />,
				<Column
					key        = {`debug-fields-${section.name}`}
					width      = "100%"
					spacing    = {0}
					alignItems = "flex-start"
				>
					{fieldRows}
				</Column>,
			)
		}

		return [
			<Column
				key             = "debug-components"
				width           = "100%"
				padding         = {10}
				spacing         = {DEBUG_STACK_GAP}
				alignItems      = "flex-start"
				backgroundColor = {theme.colors.body}
				borderRadius    = {theme.border.radiusSmall}
				borderWidth     = {theme.border.width}
			>
				<Header
					key         = "debug-components-title"
					value       = "Component data"
					uiTransform = {{ padding: { top: 4, bottom: 2 } }}
				/>
				{rows}
			</Column>,
		]
	}
}


// MARK: StressStatsLayer
/**
 * Bottom-right readout for the stress test: client frame rate (green, amber,
 * red), slowest frame, the server's pop count against its cap, and the pops
 * and entities on this client. Shown by default in
 * development or to an admin wallet; toggled from the Debug panel.
 */
export class StressStatsLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'debug-stress',
			zone       : ZoneType.BottomRight,
			canBeHidden: true,
			startHidden: false,
			zIndex     : 300,
		})
		stressLayer = this
	}


	// MARK: statCell
	/** Centre both lines in the same grid column. */
	private statCell(
		key    : string,
		caption: string,
		value  : number,
		cols   : number,
		color  : Color4 = getTheme().colors.light
	): ReactEcs.JSX.Element {
		return (
			<Column key={key} cols={cols} spacing={0} height={48}>
				<Code
					uiTransform = {{ width: '100%', height: 23, minHeight: 0 }}
					value       = {caption}
					fontSize    = {12}
					fontColor   = {STRESS_ACCENT}
					textAlign   = "middle-center"
					textWrap    = "nowrap"
				/>
				<Code
					uiTransform = {{ width: '100%', height: 25, minHeight: 0 }}
					value       = {formatNumber(value)}
					fontSize    = {13}
					fontColor   = {color}
					textAlign   = "middle-center"
					textWrap    = "nowrap"
				/>
			</Column>
		)
	}


	// MARK: body
	protected body() {
		if (!canUseDebug()) return []

		const theme    = getTheme()
		const frame    = FrameRate.get()
		const local    = BubbleField.getStats()
		const settings = readBubbleSettings()
		const fpsColor = frame.fps >= STRESS_FPS_GOOD ? theme.colors.success : frame.fps >= STRESS_FPS_OK ? theme.colors.warning : theme.colors.danger
		const fill     = settings.maxBubbles > 0 ? Math.min(1, settings.liveCount / settings.maxBubbles) : 0

		return [
			<UiEntity
				key          = "debug-stress"
				uiTransform  = {{
					width        : STRESS_WIDTH,
					height       : 'auto',
					flexDirection: 'column',
					padding      : 12,
					margin       : { right: 16, bottom: 36 },
					borderRadius : 12,
					borderWidth  : 1,
					borderColor  : Color4.create(1, 1, 1, 0.12),
					pointerFilter: 'none',
				}}
				uiBackground = {{ color: Color4.create(0.04, 0.06, 0.1, 0.82) }}
			>
				<Row key="debug-stress-frame" width="100%" height={48} spacing={0}>
					{this.statCell('fps', 'FPS', frame.fps, 4, fpsColor)}
					{this.statCell('worst', 'Worst ms', frame.worstMs, 4)}
					{this.statCell('pool', 'Pooled', local.entities - local.drawn, 4)}
				</Row>
				<Row key="debug-stress-server" width="100%" height={48} spacing={0}>
					{this.statCell('rate', 'Rate/s', settings.spawnRate, 4)}
					{this.statCell('live', 'Server', settings.liveCount, 4)}
					{this.statCell('cap', 'Cap', settings.maxBubbles, 4)}
				</Row>
				<UiEntity
					key          = "debug-stress-cap-track"
					uiTransform  = {{ width: '100%', height: 5, margin: { top: 4, bottom: 6 }, borderRadius: 3, overflow: 'hidden' }}
					uiBackground = {{ color: Color4.create(1, 1, 1, 0.1) }}
				>
					<UiEntity
						key          = "debug-stress-cap-fill"
						uiTransform  = {{ width: `${Math.round(fill * 100)}%`, height: '100%', borderRadius: 3 }}
						uiBackground = {{ color: STRESS_ACCENT }}
					/>
				</UiEntity>
				<Row key="debug-stress-client" width="100%" height={48} spacing={0}>
					{this.statCell('views', 'Client', local.views, 3)}
					{this.statCell('drawn', 'Drawn', local.drawn, 3)}
					{this.statCell('falling', 'Falling', local.falling, 3)}
					{this.statCell('flying', 'Flying', local.zooming + local.pending, 3)}
				</Row>
			</UiEntity>,
		]
	}
}
