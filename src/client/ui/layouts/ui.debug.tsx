import { MapComponentDefinition } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs from '@dcl/sdk/react-ecs'
import { ButtonText, Column, H5, Header, Layer, PropsController, Row, Text, ZoneType, getTheme, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { ComponentManager } from 'src/shared/components/componentManager'
import { ComponentStore } from 'src/shared/components/componentStore'
import { ClientData } from 'src/shared/components/definitions/client.data'
import { SharedGameData, SharedScoreBoard } from 'src/shared/components/definitions/shared.gameData'
import { PlayerActivity } from 'src/shared/components/definitions/shared.playerActivity'
import { PlayerPreferences } from 'src/shared/components/definitions/shared.playerPreferences'
import { EntityKey } from 'src/shared/components/registry'
import { isAdmin } from 'src/shared/data/admins'
import { GameStatus } from 'src/shared/enums'
import { IS_DEV } from 'src/shared/settings'
import { clockSync } from 'src/shared/utils/clockSync'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { isSameUserId } from 'src/shared/utils/userId'

import { ClientMessaging } from 'src/client/clientMessaging'
import { ClientPlayerSceneEventPayload } from 'src/client/playerLifecycle'
import { MENU_PANEL_TOP, closeMenuPanel, menuButton, menuButtonRight, menuPanelHeader, menuSectionHeader, menuToggleRow, registerMenuPanel, toggleMenuPanel } from 'src/client/ui/menus'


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
const DEBUG_SLOT                = 1      // just left of Settings
const DEBUG_PANEL_WIDTH         = 420
const DEBUG_PANEL_PADDING       = 16
const DEBUG_COMPONENTS_WIDTH_VW = 20
const DEBUG_BUTTON_HEIGHT       = 28
const DEBUG_STACK_GAP           = 4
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
	 * Score buttons for the local player. The server applies these through
	 * the gameplay score hook in `serverHandler`, not the admin check.
	 */
	private scoreRow(): ReactEcs.JSX.Element {
		const theme   = getTheme()
		const buttons = [
			{ id: 'minus-5', label: '-5', cols: 2, onPress: () => requestScoreChange(-5) },
			{ id: 'minus-1', label: '-1', cols: 2, onPress: () => requestScoreChange(-1) },
			{ id: 'plus-1',  label: '+1', cols: 2, onPress: () => requestScoreChange(1) },
			{ id: 'plus-5',  label: '+5', cols: 2, onPress: () => requestScoreChange(5) },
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


	// MARK: body
	protected body() {
		if (!canUseDebug()) return []

		const theme        = getTheme()
		const componentsOn = componentsLayer ? !componentsLayer.visibility.isHidden : false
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
				{...menuPanelHeader('debug', 'DEBUG', DEBUG_PANEL_PADDING, closeDebugPanel)}
				{menuSectionHeader('debug-header-admin', 'ADMIN: GAME STATE')}
				{...this.gameStateRows()}
				{menuSectionHeader('debug-header-score', `SCORE: ${score}`)}
				{this.scoreRow()}
				{menuSectionHeader('debug-header-local', 'LOCAL')}
				{menuToggleRow('debug-components', 'Show component data', componentsOn, setComponentsOpen)}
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
						String(clockOffset),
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
