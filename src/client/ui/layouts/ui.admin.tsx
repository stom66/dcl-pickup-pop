import { engine, PlayerIdentityData } from '@dcl/sdk/ecs'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs from '@dcl/sdk/react-ecs'
import { ButtonText, Column, Layer, Row, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { ADMIN_TARGET_EVERYONE, AdminAction, AdminSettings } from 'src/shared/admin'
import { getLevelInfo } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedScoreBoard } from 'src/shared/components/definitions/shared.gameData'
import { isAdmin } from 'src/shared/data/admins'
import { IS_DEV } from 'src/shared/settings'
import { SpecialPopKind } from 'src/shared/specialPops'
import { isSameUserId } from 'src/shared/utils/userId'

import { ClientMessaging } from 'src/client/clientMessaging'
import { MENU_PANEL_TOP, closeMenuPanel, menuButton, menuButtonRight, menuPanelHeader, menuSectionHeader, registerMenuPanel, toggleMenuPanel } from 'src/client/ui/menus'
import { getLocalUserId } from 'src/client/localPlayer'


type AdminTarget = {
	userId: string
	label : string
}


// MARK: Vars
const ADMIN_PANEL_ID      = 'admin'
const ADMIN_SLOT          = 4      // left of Debug
const ADMIN_PANEL_WIDTH   = 420
const ADMIN_PANEL_PADDING = 16
const ADMIN_BUTTON_HEIGHT = 32
const ADMIN_STACK_GAP     = 4
/** How long the "Sent ..." line stays under the buttons. */
const SENT_NOTE_MS        = 4000
const RUSH_MINUTES        = Math.round(AdminSettings.RUSH_MS / 60000)

/** Special pops the scene buttons can drop, with short labels for four to a row. */
const SPECIAL_POPS: { kind: SpecialPopKind, label: string }[] = [
	{ kind: SpecialPopKind.GOLDEN, label: 'Golden' },
	{ kind: SpecialPopKind.LUCKY,  label: 'Lucky' },
	{ kind: SpecialPopKind.SPEED,  label: 'Speed' },
	{ kind: SpecialPopKind.RANGE,  label: 'Range' },
	{ kind: SpecialPopKind.ICE,    label: 'Ice' },
	{ kind: SpecialPopKind.INK,    label: 'Ink' },
	{ kind: SpecialPopKind.CLOUD,  label: 'Seed' },
]

/** Chosen gift target: a user id, `ADMIN_TARGET_EVERYONE`, or null for none. */
let target  : string | null = null
let sentNote = ''
let sentAt   = 0


// MARK: canUseAdmin
/**
 * True when the admin menu should show: for an admin wallet, or anyone in
 * development. This only hides the controls; the server checks every
 * admin request against the admin list itself.
 */
function canUseAdmin(): boolean {
	return IS_DEV || isAdmin(getLocalUserId())
}


// MARK: toggleAdminPanel
function toggleAdminPanel(): void {
	toggleMenuPanel(ADMIN_PANEL_ID)
}


// MARK: closeAdminPanel
function closeAdminPanel(): void {
	closeMenuPanel(ADMIN_PANEL_ID)
}


// MARK: listPlayers
/** Players in the scene now, by name, with their level. */
function listPlayers(): AdminTarget[] {
	const scores  = ComponentStore.getOrNull(SharedScoreBoard)?.scores ?? []
	const players : AdminTarget[] = []
	for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
		const userId = identity.address
		if (!userId || players.some((player) => isSameUserId(player.userId, userId))) continue
		const score = scores.find((entry) => isSameUserId(entry.userId, userId))?.score ?? 0
		const name  = getPlayer({ userId })?.name || `${userId.slice(0, 6)}...`
		players.push({ userId, label: `${name} (Lv ${getLevelInfo(score).level})` })
	}
	return players.sort((a, b) => a.label.localeCompare(b.label))
}


// MARK: send
/** Sends one admin request and shows what was sent under the buttons. */
function send(
	action: AdminAction,
	note  : string,
	to    : string = '',
	amount: number = 0
): void {
	ClientMessaging.requestAdminAction(action, to, amount)
	sentNote = note
	sentAt   = Date.now()
}


// MARK: AdminMenuLayer
/**
 * Crown button left of Debug that opens the admin panel. Shown only to an
 * admin wallet (and in development).
 */
export class AdminMenuLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'admin-menu', zone: ZoneType.TopRight, zIndex: 450 })
	}


	// MARK: body
	protected body() {
		if (!canUseAdmin()) return []

		return [
			menuButton('admin-menu-button', ADMIN_SLOT, 'crown', 'ADMIN', toggleAdminPanel),
		]
	}
}


// MARK: AdminMenuPanelLayer
/**
 * Dropdown under the crown button, for the live game. Pick a player (or
 * everyone here), then send XP packs or an ascension as an admin gift
 * popup they claim. The scene buttons change the sky for everyone.
 */
export class AdminMenuPanelLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'admin-menu-panel',
			zone       : ZoneType.TopRight,
			canBeHidden: true,
			startHidden: true,
			showFrom   : 'top',
			hideTo     : 'top',
			zIndex     : 470,
		})
		registerMenuPanel(ADMIN_PANEL_ID, this)
	}


	// MARK: buttonRows
	/** Buttons laid out `perRow` to a row. */
	private buttonRows(
		id     : string,
		buttons: { id: string, label: string, onPress: () => void }[],
		perRow : number
	): ReactEcs.JSX.Element[] {
		const theme = getTheme()
		const rows  : ReactEcs.JSX.Element[] = []
		const cols  = Math.floor(12 / perRow)

		for (let start = 0; start < buttons.length; start += perRow) {
			rows.push(
				<Row key={`admin-${id}-row-${start}`} spacing={ADMIN_STACK_GAP} width="100%" height={ADMIN_BUTTON_HEIGHT}>
					{buttons.slice(start, start + perRow).map((button) => (
						<ButtonText
							key       = {`admin-${id}-${button.id}`}
							id        = {`admin-${id}-${button.id}`}
							textLabel = {button.label}
							cols      = {cols}
							height    = {ADMIN_BUTTON_HEIGHT}
							fontSize  = {theme.typography.size.small}
							callback  = {button.onPress}
						/>
					))}
				</Row>
			)
		}
		return rows
	}


	// MARK: playerRows
	/** Everyone here, then each player in the scene. The chosen one is in brackets. */
	private playerRows(players: AdminTarget[]): ReactEcs.JSX.Element[] {
		const options = [{ userId: ADMIN_TARGET_EVERYONE, label: `Everyone here (${players.length})` }, ...players]
		return this.buttonRows('player', options.map((option) => {
			const chosen = target !== null && isSameUserId(target, option.userId)
			return {
				id     : option.userId,
				label  : chosen ? `[${option.label}]` : option.label,
				onPress: () => { target = chosen ? null : option.userId },
			}
		}), 2)
	}


	// MARK: giftRows
	/** XP packs and an ascension for the chosen target. Nothing is sent without one. */
	private giftRows(
		to    : string | null,
		toName: string
	): ReactEcs.JSX.Element[] {
		const gift = (action: AdminAction, amount: number, what: string) => () => {
			if (to === null) {
				sentNote = 'Pick a player first'
				sentAt   = Date.now()
				return
			}
			send(action, `Sent ${what} to ${toName}`, to, amount)
		}

		return [
			menuSectionHeader('admin-header-xp', 'GIFT XP'),
			...this.buttonRows('xp', AdminSettings.XP_LEVELS.map((levels) => {
				const what = `+${levels} ${levels === 1 ? 'level' : 'levels'}`
				return { id: `${levels}`, label: what, onPress: gift(AdminAction.GIFT_XP_LEVELS, levels, what) }
			}), 4),
			menuSectionHeader('admin-header-ascension', 'GIFT ASCENSION'),
			...this.buttonRows('ascension', [
				{ id: 'one', label: `+${AdminSettings.ASCENSIONS} ascension`, onPress: gift(AdminAction.GIFT_ASCENSIONS, AdminSettings.ASCENSIONS, `+${AdminSettings.ASCENSIONS} ascension`) },
			], 1),
		]
	}


	// MARK: sceneRows
	/** Shared sky for everyone: a free cloud, a lightning storm, rushes and single drops. */
	private sceneRows(): ReactEcs.JSX.Element[] {
		return [
			menuSectionHeader('admin-header-scene', 'SCENE (EVERYONE)'),
			...this.buttonRows('scene', [
				{ id: 'cloud',        label: 'Spawn cloud',                       onPress: () => send(AdminAction.CLOUD, 'Spawned a cloud (if the sky has room)') },
				{ id: 'lightning',    label: 'Lightning storm now',               onPress: () => send(AdminAction.LIGHTNING, 'Started a lightning storm') },
			], 2),
			menuSectionHeader('admin-header-drop', 'DROP A SPECIAL POP NOW'),
			...this.buttonRows('drop', SPECIAL_POPS.map(({ kind, label }) => (
				{ id: kind, label, onPress: () => send(AdminAction.SPECIAL_DROP, `Dropped: ${label}`, kind) }
			)), 4),
			menuSectionHeader('admin-header-rush', `SPECIAL POP RUSH (${RUSH_MINUTES} MIN)`),
			...this.buttonRows('rush', SPECIAL_POPS.map(({ kind, label }) => (
				{ id: kind, label, onPress: () => send(AdminAction.SPECIAL_RUSH, `Rush for ${RUSH_MINUTES} minutes: ${label}`, kind) }
			)), 4),
		]
	}


	// MARK: body
	protected body() {
		if (!canUseAdmin()) return []

		const theme   = getTheme()
		const players = listPlayers()
		if (target !== null && target !== ADMIN_TARGET_EVERYONE && !players.some((player) => isSameUserId(player.userId, target!))) {
			target = null
		}
		const toName = target === null
			? 'nobody'
			: target === ADMIN_TARGET_EVERYONE
				? 'everyone here'
				: players.find((player) => isSameUserId(player.userId, target!))?.label ?? 'nobody'
		const note = Date.now() - sentAt < SENT_NOTE_MS ? sentNote : ''

		return [
			<Column
				key             = "admin-panel"
				uiTransform     = {{ positionType: 'absolute', position: { right: menuButtonRight(ADMIN_SLOT), top: MENU_PANEL_TOP }, pointerFilter: 'block' }}
				width           = {ADMIN_PANEL_WIDTH}
				padding         = {ADMIN_PANEL_PADDING}
				spacing         = {8}
				backgroundColor = {theme.colors.body}
				borderColor     = {theme.colors.primary}
				borderWidth     = {2}
				borderRadius    = {12}
			>
				{...menuPanelHeader('admin', 'ADMIN', ADMIN_PANEL_PADDING, closeAdminPanel)}
				{menuSectionHeader('admin-header-player', `GIFT TO: ${toName.toUpperCase()}`)}
				{...this.playerRows(players)}
				{...this.giftRows(target, toName)}
				{...this.sceneRows()}
				<Text
					key         = "admin-sent"
					value       = {note}
					fontSize    = {14}
					fontColor   = {theme.colors.tertiary}
					textAlign   = "middle-left"
					textWrap    = "nowrap"
					width       = "100%"
					height      = {20}
				/>
			</Column>,
		]
	}
}
