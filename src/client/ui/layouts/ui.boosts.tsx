import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Column, FontAwesome, Layer, Row, Text, ZoneType, alpha, getTheme, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { getAscensionBonuses, PerkStat } from 'src/shared/ascension'
import { BOOST_DURATION_MS, BoostKind, getBoostUntil } from 'src/shared/boosts'
import { POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { PlayerBoosts, PlayerRewards } from 'src/shared/components/definitions/shared.playerRewards'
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

/** A running boost, drawn big and flashing above the plain chips. */
type BoostChip = Chip & { leftMs: number }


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

const BOOST_FONT_PX  = 20
const BOOST_ICON_PX  = 24
/** Share of the screen width a row of boosts may fill: the width of the top-centre zone. */
const BOOST_ROW_SHARE = 0.5
const BOOST_GAP      = 14
/** One flash and border pulse, and the quicker one for a boost's last seconds. */
const FLASH_MS       = 900
const FLASH_LAST_MS  = 450
const LAST_MS        = 5000
/** Border width at rest, and what a pulse adds as it pushes outward. */
const BORDER_PX      = 3
const BORDER_PULSE   = 6
/** Time the border takes to run through every pop colour. */
const HUE_MS         = 2400
const HUES           = POP_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))

const BOOST_CHIPS: { kind: BoostKind, icon: string, color: Color4, label: string }[] = [
	{ kind: BoostKind.XP,    icon: 'arrow-up',   color: XP_COLOR,                             label: 'XP ×2' },
	{ kind: BoostKind.POPS,  icon: 'circle',     color: POPS_COLOR,                           label: 'Pops ×2' },
	{ kind: BoostKind.SPEED, icon: 'bolt',       color: Color4.fromHexString('#2f8dffff'),    label: 'Speed ×2' },
	{ kind: BoostKind.RANGE, icon: 'magnet',     color: Color4.fromHexString('#ff5a3cff'),    label: 'Range ×2' },
	{ kind: BoostKind.ICE,   icon: 'snowflake',  color: Color4.fromHexString('#a6f3ffff'),    label: 'Cooldowns -50%' },
	{ kind: BoostKind.INK,   icon: 'droplet',    color: Color4.fromHexString('#ff3dd8ff'),    label: 'Ink' },
	{ kind: BoostKind.CLOUD, icon: 'cloud-rain', color: Color4.fromHexString('#dfe6ffff'),    label: 'Rain cloud' },
]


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
function chipBox(
	text  : string,
	fontPx: number = FONT_PX,
	iconPx: number = ICON_PX
): { width: number, height: number, textW: number, icon: number } {
	const textSize = scaleThemeFontSize(fontPx)
	const iconSize = scaleThemeFontSize(iconPx)
	const textW    = Math.ceil(text.length * textSize * GLYPH_EM)
	const icon     = Math.ceil(iconSize * 1.25)
	const height   = Math.max(34, Math.ceil(textSize * 1.35), icon + 8)
	const width    = 12 + icon + 6 + textW + 16
	return { width, height, textW, icon }
}


// MARK: boostBox
function boostBox(chip: BoostChip): ReturnType<typeof chipBox> {
	return chipBox(chip.text, BOOST_FONT_PX, BOOST_ICON_PX)
}


// MARK: packRows
/** Splits running boosts into rows no wider than the top-centre zone. */
function packRows(boosts: BoostChip[]): BoostChip[][] {
	const canvas = UiCanvasInformation.getOrNull(engine.RootEntity)?.width ?? 1920
	const limit  = canvas * BOOST_ROW_SHARE
	const rows   : BoostChip[][] = []
	let width    = 0
	for (const chip of boosts) {
		const needed = boostBox(chip).width + BOOST_GAP
		if (rows.length === 0 || width + needed > limit) {
			rows.push([])
			width = 0
		}
		rows[rows.length - 1].push(chip)
		width += needed
	}
	return rows
}


// MARK: hueAt
/** The border colour at a time, running smoothly through the pop colours. */
function hueAt(now: number): Color4 {
	const at    = (now % HUE_MS) / HUE_MS * HUES.length
	const index = Math.floor(at)
	return Color4.lerp(HUES[index % HUES.length], HUES[(index + 1) % HUES.length], at - index)
}


/**
 * Under the weather pill and Roomba tally, at the top of the screen. First
 * the boosts from special pops, big, flashing in their own colour with a
 * border that pulses outward and changes colour, and quicker in their last
 * seconds. Below them the lasting multipliers from ascension perks (XP and
 * pops), rain (players present and the best rain perk), the time to the
 * next playtime gift, and the rest window after the 60-minute gift. A
 * multiplier shows only when it is not ×1.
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

		const running: BoostChip[] = []
		for (const { kind, icon, color, label } of BOOST_CHIPS) {
			// The clocks may differ by a moment, so never show more than a full boost
			const leftMs = Math.min(BOOST_DURATION_MS[kind], getBoostUntil(boosts, kind) - now)
			if (leftMs > 0) running.push({ key: kind, icon, color, text: `${label}  ${formatClock(leftMs)}`, leftMs })
		}

		const xp    = 1 + perks[PerkStat.XP]
		const bonus = perks.bonusEvery > 0 ? perks.bonusAmount / perks.bonusEvery : 0
		const pops  = 1 + bonus
		const rain  = ComponentStore.getOrNull(SharedBubbleField)?.rateScale || 1
		const gift  = Number(ComponentStore.getOrNull(PlayerRewards, userId)?.nextGiftAt ?? 0)
		const rest  = restRemainingMs()

		const chips: Chip[] = []
		if (xp !== 1)   chips.push({ key: 'xp',   icon: 'arrow-up', color: XP_COLOR,   text: `XP ${formatMultiplier(xp)}` })
		if (pops !== 1) chips.push({ key: 'pops', icon: 'circle',   color: POPS_COLOR, text: `Pops ${formatMultiplier(pops)}` })
		if (rain !== 1) chips.push({ key: 'rain', icon: 'cloud-showers-heavy', color: RAIN_COLOR, text: `Rain ${formatMultiplier(rain)}` })
		if (gift > 0)   chips.push({ key: 'gift', icon: 'gift',     color: GIFT_COLOR, text: gift > now ? `Gift in ${formatClock(gift - now)}` : 'Gift ready!' })
		if (rest > 0)   chips.push({ key: 'rest', icon: 'moon',     color: REST_COLOR, text: `Leave in ${formatClock(rest)} for ×2` })
		if (chips.length === 0 && running.length === 0) return []

		const rows: ReactEcs.JSX.Element[] = []
		for (const row of packRows(running)) rows.push(this.boostRow(row, now))
		if (chips.length > 0) rows.push(this.chipRow(chips))
		return [
			<Column
				key         = "boosts-root"
				spacing     = {BOOST_GAP}
				uiTransform = {{ width: '100%', alignItems: 'center', margin: { top: weatherClearance() }, pointerFilter: 'none' }}
			>
				{rows}
			</Column>,
		]
	}


	// MARK: boostRow
	/** One row of running boosts, each flashing with a pulsing border. */
	private boostRow(
		boosts: BoostChip[],
		now   : number
	): ReactEcs.JSX.Element {
		const theme  = getTheme()
		const boxes  = boosts.map(boostBox)
		const height = Math.max(...boxes.map((box) => box.height)) + 6
		const width  = boxes.reduce((sum, box) => sum + box.width, 0) + BOOST_GAP * (boosts.length - 1)
		const hue    = hueAt(now)
		return (
			<Row key={`boosts-running-${boosts[0].key}`} spacing={BOOST_GAP} uiTransform={{ width, height, pointerFilter: 'none' }}>
				{boosts.map((chip, index) => {
					const box    = boxes[index]
					const period = chip.leftMs <= LAST_MS ? FLASH_LAST_MS : FLASH_MS
					const wave   = (1 - Math.cos((chip.leftMs / period) * Math.PI * 2)) / 2
					const grow   = BORDER_PX + BORDER_PULSE * wave
					// Dark enough at the top of a flash for the light text to stay readable
					const fill   = Color4.lerp(theme.colors.dark, chip.color, 0.1 + 0.45 * wave)
					return (
						<UiEntity
							key          = {`boost-${chip.key}`}
							uiTransform  = {{ width: box.width, height, flexDirection: 'row', alignItems: 'center', padding: { left: 12, right: 16 }, borderRadius: height / 2, pointerFilter: 'none' }}
							uiBackground = {{ color: alpha(fill, 0.95) }}
						>
							<UiEntity uiTransform={{ positionType: 'absolute', position: { top: -grow, left: -grow }, width: box.width + grow * 2, height: height + grow * 2, borderRadius: height / 2 + grow, borderWidth: grow, borderColor: hue, pointerFilter: 'none' }} />
							<UiEntity uiTransform={{ width: box.icon, height, justifyContent: 'center', alignItems: 'center' }}>
								<FontAwesome icon={chip.icon} fontSize={BOOST_ICON_PX} fontColor={Color4.lerp(chip.color, Color4.White(), wave)} />
							</UiEntity>
							<Text
								value       = {chip.text}
								fontSize    = {BOOST_FONT_PX}
								fontColor   = {theme.colors.light}
								textAlign   = "middle-left"
								textWrap    = "nowrap"
								uiTransform = {{ width: box.textW, height, minHeight: height, margin: { left: 6 } }}
							/>
						</UiEntity>
					)
				})}
			</Row>
		)
	}


	// MARK: chipRow
	/** The plain chips: lasting multipliers and timers. */
	private chipRow(chips: Chip[]): ReactEcs.JSX.Element {
		const theme  = getTheme()
		const boxes  = chips.map((chip) => chipBox(chip.text))
		const chipH  = Math.max(...boxes.map((box) => box.height))
		const rootW  = boxes.reduce((sum, box) => sum + box.width, 0) + 8 * (chips.length - 1)
		return (
			<Row
				key         = "boosts-chips"
				spacing     = {8}
				uiTransform = {{ width: rootW, height: chipH, pointerFilter: 'none' }}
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
			</Row>
		)
	}
}
