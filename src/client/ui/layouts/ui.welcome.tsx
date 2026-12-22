import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Backdrop, ButtonText, Column, FontAwesome, H1, Layer, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerActivity } from 'src/shared/components/definitions/shared.playerActivity'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'

import { playFactoryTour } from 'src/client/bubbles/factoryTour'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


// MARK: Vars
const PANEL_WIDTH   = 760
const PANEL_PADDING = 32
const LINE_SIZE     = 22
const LINE_HEIGHT   = 40
const GOLD          = Color4.fromHexString('#ffd257ff')
const HEART         = Color4.fromHexString('#ff4d6dff')
const SIGN_OFF      = 'Have fun - stom'

const LINES = [
	'This is a silly game I made for Christmas.',
	'Collect the pops and fill the tanks.',
	'Later, there will be presents.',
]


// MARK: isFirstLogin
/**
 * True when this visit is the local player's first. The server counts a
 * visit as it starts, so a first login is `sessionsPlayed === 1`.
 */
function isFirstLogin(): boolean {
	const userId = getLocalUserId()
	if (!userId) return false
	return Number(ComponentStore.getOrNull(PlayerActivity, userId)?.sessionsPlayed) === 1
}


let welcomeLayer: WelcomeLayer | null = null


// MARK: showWelcomeLetter
/**
 * Opens the first-login letter on this client, even when this visit is not
 * the player's first. The debug panel calls this.
 */
export function showWelcomeLetter(): void {
	welcomeLayer?.show()
}


/**
 * The note shown after the loading screen, on a player's first login.
 * The debug panel can open it again. Rewards, the rest prompt, and notices
 * wait until it is closed.
 */
export class WelcomeLayer extends Layer {

	private loaded    = false
	private dismissed = false
	private forced    = false


	// MARK: constructor
	/**
	 * Waits for the loading screen to finish, then shows the letter when
	 * this visit is the player's first.
	 */
	constructor() {
		super({
			id         : 'welcome',
			zone       : ZoneType.FullScreen,
			zIndex     : 4200,
			uiTransform: { pointerFilter: 'none' },
		})

		welcomeLayer = this
		eventBus.on(ClientEvents.LOAD_COMPLETE, () => {
			this.loaded = true
		})
		ScreenStage.setWelcomeOccupier(() => this.isShowing())
	}


	// MARK: isShowing
	/** True while the first-login letter is on screen. */
	private isShowing(): boolean {
		return this.loaded && !this.dismissed && (this.forced || isFirstLogin())
	}


	// MARK: show
	/**
	 * Opens the letter. Ignores whether this visit is the player's first.
	 */
	show(): void {
		console.log('WelcomeLayer: show')
		this.loaded    = true
		this.forced    = true
		this.dismissed = false
	}


	// MARK: body
	protected body() {
		if (!this.isShowing()) return []

		const theme = getTheme()
		const lines = LINES.map((line, index) => (
			<Text
				key         = {`welcome-line-${index}`}
				value       = {line}
				fontSize    = {LINE_SIZE}
				fontColor   = {theme.colors.light}
				textAlign   = "middle-center"
				textWrap    = "nowrap"
				uiTransform = {{ width: '100%', height: LINE_HEIGHT }}
			/>
		))

		return [
			<Backdrop key="welcome-backdrop" opacity={0.72} />,
			<UiEntity
				key         = "welcome-screen"
				uiTransform = {{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}
			>
				<Column
					key             = "welcome-panel"
					uiTransform     = {{ pointerFilter: 'block', alignItems: 'center' }}
					width           = {PANEL_WIDTH}
					padding         = {PANEL_PADDING}
					spacing         = {8}
					backgroundColor = {theme.colors.body}
					borderColor     = {GOLD}
					borderWidth     = {3}
					borderRadius    = {16}
				>
					<H1
						key         = "welcome-title"
						value       = "Welcome to oPop!"
						fontSize    = {40}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						uiTransform = {{ width: '100%', height: 56 }}
					/>
					{lines}
					<Text
						key         = "welcome-name"
						value       = {SIGN_OFF}
						fontSize    = {LINE_SIZE}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						textWrap    = "nowrap"
						uiTransform = {{ width: '100%', height: LINE_HEIGHT }}
					/>
					<FontAwesome key="welcome-heart" icon="heart" fontSize={22} fontColor={HEART} />
					<ButtonText
						key       = "welcome-ok"
						id        = "welcome-ok"
						textLabel = "Take the tour"
						width     = {200}
						height    = {52}
						fontSize  = {theme.typography.size.default}
						callback  = {() => this.dismiss()}
					/>
				</Column>
			</UiEntity>,
		]
	}


	// MARK: dismiss
	/** Closes the letter for the rest of this visit. */
	private dismiss(): void {
		console.log('WelcomeLayer: dismiss')
		this.forced    = false
		this.dismissed = true
		playFactoryTour()
	}
}
