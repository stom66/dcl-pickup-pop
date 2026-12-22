import { executeTask } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Backdrop, ButtonText, Column, FontAwesome, H1, Layer, ProgressBar, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'
import { teleportTo } from '~system/RestrictedActions'

import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerRewards } from 'src/shared/components/definitions/shared.playerRewards'
import { RewardSettings } from 'src/shared/rewards'
import { clockSync } from 'src/shared/utils/clockSync'

import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


// MARK: Vars
const PANEL_WIDTH   = 720
const PANEL_PADDING = 28
const ICON_SIZE     = 92
const BAR_WIDTH     = 520
const GOLD          = Color4.fromHexString('#ffd257ff')
/** Genesis Plaza, the usual landing parcel in Genesis City. */
const PLAZA         = { x: 0, y: 0 }


// MARK: formatClock
/** "4:05" for a remaining rest window. */
function formatClock(ms: number): string {
	const total = Math.max(0, Math.ceil(ms / 1000))
	const m     = Math.floor(total / 60)
	const s     = total % 60
	return `${m}:${s < 10 ? '0' : ''}${s}`
}


// MARK: restLeaveBy
/** Server time the local player's rest window ends, or 0. */
export function localRestLeaveBy(): number {
	const userId = getLocalUserId()
	return userId ? Number(ComponentStore.getOrNull(PlayerRewards, userId)?.restLeaveBy ?? 0) : 0
}


// MARK: restRemainingMs
/** Milliseconds left in the local rest window, using server time. */
export function restRemainingMs(): number {
	const leaveBy = localRestLeaveBy()
	if (leaveBy <= 0) return 0
	return Math.max(0, leaveBy - (Date.now() - clockSync.getOffset()))
}


let restLayer: RestLayer | null = null


// MARK: previewRest
/** Shows the rest prompt without a real rest window. Debug > UI tests calls this. */
export function previewRest(): void {
	restLayer?.preview()
}


/**
 * Full-screen prompt after the 60-minute gift: leave within five minutes
 * and stay away at least an hour, and returning rewards are doubled next
 * visit. The player can close the game or teleport to Genesis Plaza.
 * Keep playing hides the prompt; the five-minute window still runs.
 */
export class RestLayer extends Layer {

	/** `restLeaveBy` the player chose to keep playing through. */
	private dismissedLeaveBy = 0
	/** Local time a debug preview runs out, or 0. */
	private previewUntil = 0


	// MARK: constructor
	constructor() {
		super({
			id         : 'rest',
			zone       : ZoneType.FullScreen,
			zIndex     : 1550,
			uiTransform: { pointerFilter: 'none' },
		})
		restLayer = this
		ScreenStage.setRestOccupier(() => this.isShowing())
	}


	// MARK: preview
	/** Shows the prompt with a full countdown. Either button only closes it. */
	preview(): void {
		this.previewUntil = Date.now() + RewardSettings.REST_LEAVE_MINUTES * 60 * 1000
	}


	// MARK: isPreviewing
	private isPreviewing(): boolean {
		return Date.now() < this.previewUntil
	}


	// MARK: isShowing
	/** True while the rest prompt is on screen. */
	private isShowing(): boolean {
		if (!ScreenStage.allowsRest()) return false
		if (this.isPreviewing()) return true
		const leaveBy = localRestLeaveBy()
		if (leaveBy <= 0 || leaveBy === this.dismissedLeaveBy) return false
		return restRemainingMs() > 0
	}


	// MARK: body
	protected body() {
		if (!this.isShowing()) return []

		const theme     = getTheme()
		const remaining = this.isPreviewing() ? this.previewUntil - Date.now() : restRemainingMs()
		const windowMs  = RewardSettings.REST_LEAVE_MINUTES * 60 * 1000
		const progress  = Math.max(0, Math.min(100, (remaining / windowMs) * 100))

		return [
			<Backdrop key="rest-backdrop" opacity={0.72} />,
			<UiEntity
				key         = "rest-screen"
				uiTransform = {{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}
			>
				<Column
					key             = "rest-panel"
					uiTransform     = {{ pointerFilter: 'block', alignItems: 'center' }}
					width           = {PANEL_WIDTH}
					padding         = {PANEL_PADDING}
					spacing         = {12}
					backgroundColor = {theme.colors.body}
					borderColor     = {GOLD}
					borderWidth     = {3}
					borderRadius    = {16}
				>
					<UiEntity
						key          = "rest-icon"
						uiTransform  = {{ width: ICON_SIZE, height: ICON_SIZE, borderRadius: ICON_SIZE / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: GOLD }}
						uiBackground = {{ color: theme.colors.dark }}
					>
						<FontAwesome icon="moon" fontSize={48} fontColor={GOLD} />
					</UiEntity>
					<H1
						key         = "rest-title"
						value       = "Time for a break"
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						uiTransform = {{ width: '100%', height: 52 }}
					/>
					<Text
						key         = "rest-lead"
						value       = {`Log off for at least ${RewardSettings.REST_MIN_HOURS} hour${RewardSettings.REST_MIN_HOURS === 1 ? '' : 's'}. Leave in the next ${RewardSettings.REST_LEAVE_MINUTES} minutes and your returning rewards are doubled the next time you log on.`}
						fontSize    = {18}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						textWrap    = "wrap"
						uiTransform = {{ width: '100%', height: 72 }}
					/>
					<Text
						key         = "rest-timer"
						value       = {`${formatClock(remaining)} left to leave`}
						fontSize    = {32}
						fontColor   = {GOLD}
						textAlign   = "middle-center"
						textWrap    = "nowrap"
						uiTransform = {{ width: '100%', height: 44 }}
					/>
					<ProgressBar
						key       = "rest-bar"
						id        = "rest-bar"
						value     = {progress}
						width     = {BAR_WIDTH}
						height    = {18}
						fillColor = {GOLD}
					/>
					<Text
						key         = "rest-how"
						value       = "Close the game, or teleport back to Genesis Plaza."
						fontSize    = {18}
						fontColor   = {theme.colors.tertiary}
						textAlign   = "middle-center"
						textWrap    = "wrap"
						uiTransform = {{ width: '100%', height: 36 }}
					/>
					<ButtonText
						key       = "rest-plaza"
						id        = "rest-plaza"
						textLabel = "TELEPORT TO GENESIS PLAZA"
						width     = {420}
						height    = {56}
						fontSize  = {theme.typography.size.default}
						callback  = {() => this.teleportToPlaza()}
					/>
					<ButtonText
						key       = "rest-stay"
						id        = "rest-stay"
						textLabel = "KEEP PLAYING"
						width     = {240}
						height    = {44}
						fontSize  = {theme.typography.size.default}
						callback  = {() => this.keepPlaying()}
					/>
				</Column>
			</UiEntity>,
		]
	}


	// MARK: keepPlaying
	/**
	 * Hides the prompt. The rest window stays open, so leaving before it
	 * ends still earns the bonus.
	 */
	private keepPlaying(): void {
		if (this.isPreviewing()) {
			this.previewUntil = 0
			return
		}
		this.dismissedLeaveBy = localRestLeaveBy()
	}


	// MARK: teleportToPlaza
	/**
	 * Sends the player to Genesis Plaza. Leaving the scene in the rest
	 * window is what arms the doubled returning rewards.
	 */
	private teleportToPlaza(): void {
		if (this.isPreviewing()) {
			this.previewUntil = 0
			return
		}
		console.log('RestLayer: teleportToPlaza: leaving for Genesis Plaza')
		executeTask(async () => {
			try {
				await teleportTo({ worldCoordinates: PLAZA })
			} catch (error) {
				console.error('RestLayer: teleportToPlaza: teleport failed', error)
			}
		})
	}
}
