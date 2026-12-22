import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { FontAwesome, Layer, Row, Text, ZoneType, alpha, getTheme, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { getAscensionBonuses, PerkStat } from 'src/shared/ascension'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { PlayerBoosts, PlayerRewards } from 'src/shared/components/definitions/shared.playerRewards'
import { SpecialPopSettings } from 'src/shared/specialPops'
import { clockSync } from 'src/shared/utils/clockSync'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { restRemainingMs } from 'src/client/ui/layouts/ui.rest'
import { weatherClearance } from 'src/client/ui/layouts/ui.weather'
import { getLocalUserId } from 'src/client/localPlayer'


type Chip = {
	key  : string
	icon : string
	color: Color4
	text : string
}


// MARK: Vars
const FONT_PX    = 14
const ICON_PX    = 16
/** Share of the drawn font size one character takes. DynaPuff runs wide. */
const GLYPH_EM   = 0.74
const XP_COLOR   = Color4.fromHexString('#ffd257ff')
const POPS_COLOR = Color4.fromHexString('#7fe7ffff')
const RAIN_COLOR = Color4.fromHexString('#9fa8ffff')
const GIFT_COLOR = Color4.fromHexString('#ff8ad8ff')
const REST_COLOR = Color4.fromHexString('#c9b6ffff')


// MARK: formatMultiplier
function formatMultiplier(value: number): string {
	return `×${(Math.round(value * 100) / 100).toString()}`
}


// MARK: formatClock
function formatClock(ms: number): string {
	const total = Math.max(0, Math.ceil(ms / 1000))
	const m     = Math.floor(total / 60)
	const s     = total % 60
	return `${m}:${s < 10 ? '0' : ''}${s}`
}


// MARK: chipBox
/** Width and height of one chip, sized to the text the kit actually draws. */
function chipBox(text: string): { width: number, height: number, textW: number, icon: number } {
	const textSize = scaleThemeFontSize(FONT_PX)
	const iconSize = scaleThemeFontSize(ICON_PX)
	const textW    = Math.ceil(text.length * textSize * GLYPH_EM)
	const icon     = Math.ceil(iconSize * 1.25)
	const height   = Math.max(34, Math.ceil(textSize * 1.35), icon + 8)
	const width    = 12 + icon + 6 + textW + 16
	return { width, height, textW, icon }
}


/**
 * Multipliers under the weather pill and Roomba tally, at the top of the screen: XP and
 * pops (ascension perks times any lucky boost, with its time left), rain
 * (players present and the best rain perk), the time to the next playtime
 * gift, and the rest window after the 60-minute gift. A chip shows only
 * when it is not ×1.
 */
export class BoostsLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'boosts', zone: ZoneType.TopCenter, zIndex: 175 })
	}


	// MARK: body
	protected body() {
		const userId = getLocalUserId()
		if (!userId) return []

		const now    = Date.now() - clockSync.getOffset()
		const perks  = getAscensionBonuses(BubbleField.getPerks(userId))
		const boosts = ComponentStore.getOrNull(PlayerBoosts, userId)
		const xpLeft = Math.max(0, Number(boosts?.xpUntil ?? 0) - now)
		const popLeft = Math.max(0, Number(boosts?.popsUntil ?? 0) - now)
		const boost  = SpecialPopSettings.BOOST_MULTIPLIER

		const xp    = (1 + perks[PerkStat.XP]) * (xpLeft > 0 ? boost : 1)
		const bonus = perks.bonusEvery > 0 ? perks.bonusAmount / perks.bonusEvery : 0
		const pops  = (1 + bonus) * (popLeft > 0 ? boost : 1)
		const rain  = ComponentStore.getOrNull(SharedBubbleField)?.rateScale || 1
		const gift  = Number(ComponentStore.getOrNull(PlayerRewards, userId)?.nextGiftAt ?? 0)
		const rest  = restRemainingMs()

		const chips: Chip[] = []
		if (xp !== 1)   chips.push({ key: 'xp',   icon: 'arrow-up', color: XP_COLOR,   text: `XP ${formatMultiplier(xp)}${xpLeft > 0 ? `  ${formatClock(xpLeft)}` : ''}` })
		if (pops !== 1) chips.push({ key: 'pops', icon: 'circle',   color: POPS_COLOR, text: `Pops ${formatMultiplier(pops)}${popLeft > 0 ? `  ${formatClock(popLeft)}` : ''}` })
		if (rain !== 1) chips.push({ key: 'rain', icon: 'cloud-showers-heavy', color: RAIN_COLOR, text: `Rain ${formatMultiplier(rain)}` })
		if (gift > 0)   chips.push({ key: 'gift', icon: 'gift',     color: GIFT_COLOR, text: gift > now ? `Gift in ${formatClock(gift - now)}` : 'Gift ready!' })
		if (rest > 0)   chips.push({ key: 'rest', icon: 'moon',     color: REST_COLOR, text: `Leave in ${formatClock(rest)} for ×2` })
		if (chips.length === 0) return []

		const theme  = getTheme()
		const boxes  = chips.map((chip) => chipBox(chip.text))
		const chipH  = Math.max(...boxes.map((box) => box.height))
		const rootW  = boxes.reduce((sum, box) => sum + box.width, 0) + 8 * (chips.length - 1)
		return [
			<Row
				key         = "boosts-root"
				spacing     = {8}
				uiTransform = {{ width: rootW, height: chipH, margin: { top: weatherClearance() }, pointerFilter: 'none' }}
			>
				{chips.map((chip, index) => {
					const box = boxes[index]
					return (
						<Row
							key          = {`boost-${chip.key}`}
							spacing      = {6}
							uiTransform  = {{ width: box.width, height: chipH, padding: { left: 12, right: 16 }, borderRadius: chipH / 2, alignItems: 'center' }}
							uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
						>
							<UiEntity uiTransform={{ width: box.icon, height: chipH, justifyContent: 'center', alignItems: 'center' }}>
								<FontAwesome icon={chip.icon} fontSize={ICON_PX} fontColor={chip.color} />
							</UiEntity>
							<Text
								value       = {chip.text}
								fontSize    = {FONT_PX}
								fontColor   = {theme.colors.light}
								textAlign   = "middle-left"
								textWrap    = "nowrap"
								uiTransform = {{ width: box.textW, height: chipH, minHeight: chipH }}
							/>
						</Row>
					)
				})}
			</Row>,
		]
	}
}
