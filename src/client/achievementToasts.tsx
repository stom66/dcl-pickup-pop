import { engine } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { FontAwesome, hideToast, Text, getTheme, resolveTypographySize, scaleThemeFontSize, showToast } from '@stom66/dcl-ui-component-kit'

import { AchievementDef, ACHIEVEMENTS_BY_ID, AchievementSettings, getAchievementPops } from 'src/shared/achievements'
import { RAIN_COLORS } from 'src/shared/bubbles'
import { NotifyAchievementUnlockedPayload } from 'src/shared/types/shared-types'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { timers, TimerId } from 'src/shared/utils/timers'
import { isSameUserId } from 'src/shared/utils/userId'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { ScreenStage } from 'src/client/ui/screenStage'


// MARK: Vars
const TOAST_WIDTH   = 520
const TOAST_HEIGHT  = 128
const TOAST_PADDING = 16
const ICON_SIZE     = 72
/** Where the kit docks a `top` toast: this share of the screen down from the top. */
const DOCK_TOP      = 0.23
/** Kit virtual canvas heights, as the HUD uses. */
const CANVAS_HEIGHT = { desktop: 1080, mobile: 720 }
/** Matches the theme's show animation, so the burst lands as the toast settles. */
const ENTER_MS      = 380
const EXIT_MS       = 400
const GOLD          = Color4.fromHexString('#ffd257ff')
const FULL_RED      = Color4.fromHexString('#ff4d4dff')


type QueuedToast = {
	achievement  : AchievementDef
	/** Pops that went into the backpack. 0 when it was full. */
	pops         : number
	/** `RAIN_COLORS` index the pops were paid in. */
	color        : number
	/** True once confetti and the fanfare have played, so a replay stays quiet. */
	effectsPlayed: boolean
}


type ActiveToast = {
	toast      : QueuedToast
	toastId    : string
	effectTimer: TimerId | null
	endTimer   : TimerId | null
}


// MARK: fitFontSize
/** Kit text size without the screen-width bonus, so text fits the fixed box (as the HUD does). */
function fitFontSize(px: number): number {
	const platform = resolveTypographySize(1)
	const bonus    = scaleThemeFontSize(px) - resolveTypographySize(px)
	return Math.max(px * 0.5, px - bonus / platform)
}


/**
 * The achievement toast: a DUCK kit toast that slides down from the top
 * with the achievement's icon on the left and its name, description and
 * pop reward to the right. As it settles, confetti bursts from the icon,
 * a stream of pops flies from the icon into the backpack, and the
 * celebration sound plays. Several unlocks at once queue and show one after
 * another. A cinematic or a reward popup hides the current toast and puts
 * it back on the queue until the screen is free. Only the player who
 * unlocked it sees it.
 */
export namespace AchievementToasts {

	const queue: QueuedToast[] = []
	let active    : ActiveToast | null = null
	let watching  = false
	/** Earliest time to show the next toast, so a hidden one can finish sliding out. */
	let resumeAt  = 0


	// MARK: handleUnlocked
	export function handleUnlocked(data: NotifyAchievementUnlockedPayload): void {
		if (!isSameUserId(data.userId, getPlayer()?.userId)) return

		const achievement = ACHIEVEMENTS_BY_ID.get(data.id)
		if (!achievement) {
			console.error('AchievementToasts: handleUnlocked: unknown achievement', data.id)
			return
		}
		show(achievement, data.pops, data.color)
	}


	// MARK: show
	/**
	 * Queues an achievement's toast. It waits while a cinematic or a reward
	 * popup has the screen. `pops` and `color` are what the server paid into
	 * the backpack. Omit them to preview the full reward in the player's
	 * newest colour, which is what the debug menu does.
	 */
	export function show(
		achievement: AchievementDef,
		pops       : number | null = null,
		color      : number | null = null
	): void {
		queue.push({
			achievement,
			pops         : pops ?? getAchievementPops(achievement.target),
			color        : color ?? Math.max(0, BubbleField.getLocalUnlocked() - 1),
			effectsPlayed: false,
		})
		watch()
		pump()
	}


	// MARK: watch
	/** Polls so a toast held for a cinematic or a reward can start when the screen frees. */
	function watch(): void {
		if (watching) return
		watching = true
		engine.addSystem(pump, undefined, 'AchievementToasts.pump')
	}


	// MARK: pump
	/**
	 * Starts the next toast when the screen allows it. Hides the one on
	 * screen when a cinematic or a reward popup takes over, and queues it
	 * to show again afterwards.
	 */
	function pump(): void {
		if (active !== null && !ScreenStage.allowsNotices()) {
			suspend()
			return
		}
		if (Date.now() < resumeAt) return
		if (active === null && queue.length > 0 && ScreenStage.allowsNotices()) startNext()
	}


	// MARK: startNext
	function startNext(): void {
		const next = queue.shift()
		if (!next) return

		const toastId = showToast({
			position  : 'top',
			duration  : AchievementSettings.TOAST_SECONDS,
			width     : TOAST_WIDTH,
			height    : TOAST_HEIGHT,
			scalePulse: true,
			content   : () => toastContent(next),
		})

		const effectTimer = next.effectsPlayed ? null : timers.setTimeout(() => {
			if (active === null || active.toast !== next) return
			next.effectsPlayed = true
			const at = toastScreenPoint()
			ScreenParticles.confetti(at, AchievementSettings.CONFETTI_COUNT)
			if (next.pops > 0) ScreenParticles.streamToPack(at, popTint(next.color), next.pops)
			PopAudio.playAchievement()
		}, ENTER_MS)

		const endTimer    = timers.setTimeout(() => {
			if (active === null || active.toast !== next) return
			active = null
			pump()
		}, ENTER_MS + AchievementSettings.TOAST_SECONDS * 1000 + EXIT_MS + AchievementSettings.TOAST_GAP_MS)

		active = { toast: next, toastId, effectTimer, endTimer }
	}


	// MARK: suspend
	/** Hides the toast on screen and puts it back at the front of the queue. */
	function suspend(): void {
		if (active === null) return
		const current = active
		active = null
		if (current.effectTimer !== null) timers.clearTimeout(current.effectTimer)
		if (current.endTimer !== null) timers.clearTimeout(current.endTimer)
		hideToast(current.toastId)
		queue.unshift(current.toast)
		resumeAt = Date.now() + EXIT_MS
		console.log('AchievementToasts: suspend: holding', current.toast.achievement.id)
	}


	// MARK: toastScreenPoint
	/**
	 * The middle of the achievement toast, as fractions of the screen. The
	 * toast is centred across the screen at the top dock.
	 */
	function toastScreenPoint(): { x: number, y: number } {
		const canvas = isMobile() ? CANVAS_HEIGHT.mobile : CANVAS_HEIGHT.desktop
		return {
			x: 0.5,
			y: DOCK_TOP + (TOAST_HEIGHT / 2) / canvas,
		}
	}


	// MARK: toastContent
	function toastContent(toast: QueuedToast): ReactEcs.JSX.Element {
		const theme  = getTheme()
		const tint   = Color4.fromHexString(`${toast.achievement.tint}ff`)
		const reward = rewardLine(toast)

		return (
			<UiEntity
				key          = "achievement-toast"
				uiTransform  = {{
					width        : TOAST_WIDTH,
					height       : TOAST_HEIGHT,
					flexDirection: 'row',
					alignItems   : 'center',
					padding      : TOAST_PADDING,
					borderRadius : 14,
					borderWidth  : 3,
					borderColor  : GOLD,
				}}
				uiBackground = {{ color: theme.colors.body }}
			>
				<UiEntity
					key          = "achievement-toast-icon"
					uiTransform  = {{ width: ICON_SIZE, height: ICON_SIZE, borderRadius: ICON_SIZE / 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderWidth: 2, borderColor: tint }}
					uiBackground = {{ color: theme.colors.dark }}
				>
					<FontAwesome icon={toast.achievement.icon} fontSize={40} fontColor={tint} />
				</UiEntity>
				<UiEntity
					key         = "achievement-toast-text"
					uiTransform = {{ flexGrow: 1, height: '100%', flexDirection: 'column', justifyContent: 'center', margin: { left: 16 } }}
				>
					<Text value="ACHIEVEMENT UNLOCKED" fontSize={fitFontSize(13)} fontColor={GOLD} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 18 }} />
					<Text value={toast.achievement.title} fontSize={fitFontSize(24)} fontColor={theme.colors.light} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 32 }} />
					<Text value={toast.achievement.description} fontSize={fitFontSize(14)} fontColor={theme.colors.tertiary} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 20 }} />
					<Text value={reward.text} fontSize={fitFontSize(15)} fontColor={reward.color} textAlign="middle-left" textWrap="nowrap" uiTransform={{ width: '100%', height: 22 }} />
				</UiEntity>
			</UiEntity>
		)
	}
}


// MARK: rewardLine
/** The toast's reward line: how many pops landed, or that the backpack was full. */
function rewardLine(toast: QueuedToast): { text: string, color: Color4 } {
	if (toast.pops <= 0) return { text: 'Backpack full', color: FULL_RED }

	const offered = getAchievementPops(toast.achievement.target)
	const text    = toast.pops < offered
		? `+${formatNumber(toast.pops)} pops - backpack full`
		: `+${formatNumber(toast.pops)} pops`
	return { text, color: popTint(toast.color) }
}


// MARK: popTint
/** Colour of the pops paid for an achievement. */
function popTint(color: number): Color4 {
	const pop = RAIN_COLORS[Math.min(Math.max(0, color), RAIN_COLORS.length - 1)]
	return Color4.fromHexString(`${pop.hex}ff`)
}
