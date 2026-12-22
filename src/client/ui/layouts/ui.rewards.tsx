import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { ButtonText, Column, FontAwesome, Layer, Row, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerRewards } from 'src/shared/components/definitions/shared.playerRewards'
import { getRewardXp, RewardKind, RewardOffer, RewardSettings } from 'src/shared/rewards'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


// MARK: Vars
const PANEL_WIDTH   = 520
const PANEL_PADDING = 22
const ICON_SIZE     = 84
/** Wait after one reward is claimed before the next shows. */
const BETWEEN_MS    = 900
const GOLD          = Color4.fromHexString('#ffd257ff')
const SWATCHES      = POP_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))

const ICONS: Record<string, string> = {
	[RewardKind.DAILY]  : 'calendar-check',
	[RewardKind.STREAK] : 'fire',
	[RewardKind.UPDATE] : 'star',
	[RewardKind.OFFLINE]: 'robot',
	[RewardKind.GIFT]   : 'gift',
	[RewardKind.ADMIN]  : 'gift',
}

/** Stand-in reward for Debug > UI tests. Claiming it sends nothing to the server. */
const PREVIEW_OFFER: RewardOffer = {
	id     : 'preview',
	kind   : RewardKind.DAILY,
	title  : 'Daily reward',
	message: 'Preview only: claiming this gives nothing.',
	xpShare: RewardSettings.XP_SHARE,
	xp     : 0,
	pops   : POP_COLORS.map((_, index) => index === 0 ? 100 : 0),
}

let rewardsLayer: RewardsLayer | null = null


// MARK: previewReward
/** Shows the reward popup with a stand-in reward. Debug > UI tests calls this. */
export function previewReward(): void {
	rewardsLayer?.preview()
}


/**
 * The reward popup: one pending reward at a time from the local player's
 * `PlayerRewards` queue (daily login, streak, update, offline Roombas,
 * playtime gifts, admin gifts), with what it gives and a Claim button. Claiming bursts
 * confetti and plays the fanfare; the server grants it. Waits a few
 * seconds after joining so it does not cover the loading view, and stays
 * hidden during a cinematic. While any reward is still unclaimed, upgrade
 * choices and milestone toasts wait.
 */
export class RewardsLayer extends Layer {

	private readonly joinedAt = Date.now()
	private claimedId : string | null = null
	private claimedAt = 0
	private showAfter = 0
	private previewing = false


	// MARK: constructor
	constructor() {
		super({ id: 'rewards', zone: ZoneType.None, zIndex: 1500 })
		rewardsLayer = this
		ScreenStage.setRewardOccupier(() => this.hasPending())
	}


	// MARK: preview
	/** Shows the stand-in reward until it is claimed. */
	preview(): void {
		this.previewing = true
	}


	// MARK: hasPending
	/** True while the local player still has a reward waiting to be claimed. */
	private hasPending(): boolean {
		if (this.previewing) return true
		const userId  = getLocalUserId()
		const pending = userId ? ComponentStore.getOrNull(PlayerRewards, userId)?.pending : undefined
		return (pending?.length ?? 0) > 0
	}


	// MARK: body
	protected body() {
		if (!ScreenStage.allowsReward()) return []

		const now = Date.now()
		if (now - this.joinedAt < RewardSettings.FIRST_POPUP_DELAY_MS || now < this.showAfter) return []

		const userId = getLocalUserId()
		const offer  = this.previewing
			? PREVIEW_OFFER
			: userId ? ComponentStore.getOrNull(PlayerRewards, userId)?.pending[0] : undefined
		if (!offer) return []
		// Shown again if the server has not taken it off the queue after a while (a lost message)
		if (!this.previewing && offer.id === this.claimedId && now - this.claimedAt < 5000) return []

		const theme  = getTheme()
		const xp     = getRewardXp(offer, BubbleField.getLocalTotal())
		const isGift = offer.kind === RewardKind.GIFT
		const lines  : ReactEcs.JSX.Element[] = []

		if (xp > 0) {
			lines.push(
				<Text
					key         = "reward-xp"
					value       = {`+${formatNumber(xp)} XP`}
					fontSize    = {40}
					fontColor   = {GOLD}
					textAlign   = "middle-center"
					textWrap    = "nowrap"
					uiTransform = {{ width: '100%', height: 60 }}
				/>
			)
		}
		const ascensions = offer.ascensions ?? 0
		if (ascensions > 0) lines.push(this.grantLine('reward-ascensions', 'star', GOLD, `+${formatNumber(ascensions)} ${ascensions === 1 ? 'ascension' : 'ascensions'}`))
		offer.pops.forEach((count, color) => {
			if (count > 0) lines.push(this.grantLine(`reward-pops-${color}`, 'circle', SWATCHES[color], `+${formatNumber(count)} ${POP_COLORS[color].name.toLowerCase()} pops`))
		})

		return [
			<UiEntity
				key         = "rewards-screen"
				uiTransform = {{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}
			>
				<Column
					key             = "rewards-panel"
					uiTransform     = {{ pointerFilter: 'block', alignItems: 'center' }}
					width           = {PANEL_WIDTH}
					padding         = {PANEL_PADDING}
					spacing         = {10}
					backgroundColor = {theme.colors.body}
					borderColor     = {GOLD}
					borderWidth     = {3}
					borderRadius    = {16}
				>
					<UiEntity
						key          = "rewards-icon"
						uiTransform  = {{ width: ICON_SIZE, height: ICON_SIZE, borderRadius: ICON_SIZE / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: GOLD }}
						uiBackground = {{ color: theme.colors.dark }}
					>
						<FontAwesome icon={ICONS[offer.kind] ?? 'gift'} fontSize={44} fontColor={GOLD} />
					</UiEntity>
					<Text key="rewards-title" value={offer.title} fontSize={26} fontColor={theme.colors.light} textAlign="middle-center" uiTransform={{ width: '100%', height: 36 }} />
					{!isGift && <Text key="rewards-message" value={offer.message} fontSize={15} fontColor={theme.colors.tertiary} textAlign="middle-center" uiTransform={{ width: '100%', height: 48 }} />}
					{...lines}
					<ButtonText
						key       = "rewards-claim"
						id        = "rewards-claim"
						textLabel = "CLAIM"
						width     = {240}
						height    = {52}
						fontSize  = {theme.typography.size.default}
						callback  = {() => this.claim(offer.id)}
					/>
				</Column>
			</UiEntity>,
		]
	}


	// MARK: grantLine
	private grantLine(
		key  : string,
		icon : string,
		color: Color4,
		text : string
	): ReactEcs.JSX.Element {
		const theme = getTheme()
		return (
			<Row key={key} spacing={10} uiTransform={{ height: 30, alignItems: 'center', justifyContent: 'center' }}>
				<FontAwesome icon={icon} fontSize={22} fontColor={color} />
				<Text value={text} fontSize={20} fontColor={theme.colors.light} textAlign="middle-left" textWrap="nowrap" uiTransform={{ height: 30 }} />
			</Row>
		)
	}


	// MARK: claim
	/**
	 * Sends the claim and celebrates at once; the popup stays away until the
	 * server has taken the reward off the queue, then the next one can show.
	 */
	private claim(id: string): void {
		if (this.previewing) {
			this.previewing = false
		} else {
			if (this.claimedId === id && Date.now() - this.claimedAt < 5000) return
			this.claimedId = id
			this.claimedAt = Date.now()
			ClientMessaging.requestRewardClaim(id)
		}
		this.showAfter = Date.now() + BETWEEN_MS
		PopAudio.playUnlock()
		ScreenParticles.confetti({ x: 0.5, y: 0.45 }, 64)
	}
}
