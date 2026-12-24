import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Column, FontAwesome, Layer, Row, Text, ZoneType, alpha, getTheme, resolveTypographySize, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { clockSync } from 'src/shared/utils/clockSync'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { activeExtraUntil, getEffectiveSpawnRate, getRateWander, getStormSpawnRate, getWeatherKind, getWeatherLabel, WeatherKind } from 'src/shared/weather'

import { roombaHud, roombaHudSize } from 'src/client/ui/layouts/ui.roombas'


// MARK: Vars
const ICON_W    = 56
const ICON_H    = 44
const NAME_PX   = 16
const RATE_PX   = 12
const COPY_MIN  = 188
const PAD_Y     = 8
const MARGIN    = 10
const CLEARANCE = 12
/** Share of the drawn font size one character takes. DynaPuff runs wide. */
const GLYPH_EM  = 0.74
const SUN       = Color4.fromHexString('#ffd257ff')
const WHITE     = Color4.fromHexString('#f4f7fbff')
const GREY      = Color4.fromHexString('#9aa2aeff')
const DARK      = Color4.fromHexString('#59616eff')
const BOLT      = Color4.fromHexString('#ffe56aff')
const ARC       = [Color4.fromHexString('#ff4d6dff'), Color4.fromHexString('#ffd257ff'), Color4.fromHexString('#5ec8ffff')]


// MARK: glyph
/** One Font Awesome glyph, placed inside the weather icon box. */
function glyph(
	key  : string,
	icon : string,
	size : number,
	left : number,
	top  : number,
	color: Color4,
	scale: number,
): ReactEcs.JSX.Element {
	return (
		<UiEntity
			key         = {key}
			uiTransform = {{ positionType: 'absolute', position: { left: left * scale, top: top * scale } }}
		>
			<FontAwesome icon={icon} fontSize={size} fontColor={color} />
		</UiEntity>
	)
}


// MARK: weatherIcon
/** The six skies: sun and cloud, one cloud, a dark cloud, several, lightning, or a rainbow storm. */
function weatherIcon(kind: WeatherKind): ReactEcs.JSX.Element {
	const scale = drawnScale()
	let parts: ReactEcs.JSX.Element[]
	if (kind === 'sun') {
		parts = [
			glyph('weather-sun', 'sun', 26, 22, 0, SUN, scale),
			glyph('weather-sun-cloud', 'cloud', 30, 4, 12, WHITE, scale),
		]
	} else if (kind === 'cloud') {
		parts = [glyph('weather-cloud', 'cloud', 36, 10, 4, WHITE, scale)]
	} else if (kind === 'dark') {
		parts = [glyph('weather-dark', 'cloud', 36, 10, 4, GREY, scale)]
	} else if (kind === 'darks') {
		parts = [
			glyph('weather-darks-back', 'cloud', 28, 22, 0, DARK, scale),
			glyph('weather-darks-front', 'cloud', 32, 4, 12, GREY, scale),
		]
	} else if (kind === 'storm') {
		parts = [glyph('weather-storm', 'cloud-bolt', 38, 9, 3, BOLT, scale)]
	} else {
		parts = ARC.map((color, index) => glyph(`weather-rainbow-${index}`, 'rainbow', 34, 8 + index * 2, 2 + index * 3, color, scale))
	}

	return (
		<UiEntity
			key         = {`weather-icon-${kind}`}
			uiTransform = {{ width: ICON_W * scale, height: ICON_H * scale }}
		>
			{parts}
		</UiEntity>
	)
}


// MARK: formatRate
function formatRate(rate: number): string {
	const rounded = Math.round(rate * 10) / 10
	const text    = Number.isInteger(rounded) ? formatNumber(rounded) : formatNumber(rounded, 1)
	return CHRISTMAS_REINDEER ? `${text} droppings/s` : `${text}/s`
}


// MARK: drawnScale
/** How much bigger kit text draws than the design size, from the screen-width bonus. */
function drawnScale(): number {
	const base = resolveTypographySize(36)
	if (base <= 0) return 1
	return scaleThemeFontSize(36) / base
}


// MARK: lineBox
/** Height of one line of kit text, tall enough that the next line does not overlap it. */
function lineBox(fontPx: number): number {
	return Math.ceil(scaleThemeFontSize(fontPx) * 1.3)
}


// MARK: textWidth
/** Width a nowrap line needs, from its character count and the drawn font size. */
function textWidth(
	text  : string,
	fontPx: number,
): number {
	return Math.ceil(Math.max(1, text.length) * scaleThemeFontSize(fontPx) * GLYPH_EM)
}


// MARK: weatherClearance
/**
 * Pixels from the top of the zone down to just under the weather pill and
 * the Roomba tally beside it, so the boost chips clear both.
 */
export function weatherClearance(): number {
	const lines = lineBox(NAME_PX) + lineBox(RATE_PX)
	const pill  = Math.max(ICON_H * drawnScale(), lines) + PAD_Y * 2
	return MARGIN + Math.max(pill, roombaHudSize().height) + CLEARANCE
}


/**
 * Top-centre sky. The icon follows how fast pops are falling: fair, cloud,
 * dark cloud, dark clouds, then lightning. The Roomba tally sits beside it.
 */
export class WeatherLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'weather', zone: ZoneType.TopCenter, zIndex: 180 })
	}


	// MARK: body
	protected body() {
		const theme     = getTheme()
		const now       = Date.now() - clockSync.getOffset()
		const field     = ComponentStore.getOrNull(SharedBubbleField)
		const sky       = ComponentStore.getOrNull(SharedWeather)
		const base      = field?.spawnRate ?? 0
		const extras    = activeExtraUntil(sky?.extraUntil, now)
		const boostLeft = Math.max(0, Number(sky?.boostUntil ?? 0) - now)
		const burstLeft = Math.max(0, Number(sky?.burstUntil ?? 0) - now)
		const stormLeft = Math.max(0, Number(sky?.stormUntil ?? 0) - now)
		const rate      = (stormLeft > 0
			? getStormSpawnRate(boostLeft > 0, burstLeft > 0)
			: getEffectiveSpawnRate(base, extras.length, boostLeft > 0, getRateWander(now), burstLeft > 0)) * (field?.rateScale || 1)
		const kind      = stormLeft > 0 ? 'rainbow' : getWeatherKind(rate, Number(sky?.lightningUntil ?? 0) > now)

		const detail = [formatRate(rate)]
		if (stormLeft > 0) detail.push(`white ${Math.ceil(stormLeft / 1000)}s`)
		if (burstLeft > 0) detail.push(`burst ${Math.ceil(burstLeft / 1000)}s`)
		if (boostLeft > 0) detail.push(CHRISTMAS_REINDEER ? `2x ${Math.ceil(boostLeft / 1000)}s` : `2x ${Math.ceil(boostLeft / 1000)}s`)
		const source = CHRISTMAS_REINDEER ? 'reindeer' : 'cloud'
		if (extras.length === 1) detail.push(`+1 ${source}`)
		else if (extras.length > 1) detail.push(`+${extras.length} ${CHRISTMAS_REINDEER ? 'reindeer' : 'clouds'}`)

		const name     = getWeatherLabel(kind)
		const rateText = detail.join('   ')
		const nameH    = lineBox(NAME_PX)
		const rateH    = lineBox(RATE_PX)
		const copyW    = Math.max(COPY_MIN, textWidth(name, NAME_PX), textWidth(rateText, RATE_PX))
		const copyH    = nameH + rateH
		const scale    = drawnScale()
		const pillH    = Math.max(ICON_H * scale, copyH) + PAD_Y * 2
		const pillW    = 14 + ICON_W * scale + 10 + copyW + 18
		const roomba   = roombaHudSize()
		const rowH     = Math.max(pillH, roomba.height)
		const rowW     = pillW + 10 + roomba.width

		return [
			<Row
				key         = "weather-root"
				spacing     = {10}
				uiTransform = {{
					width        : rowW,
					height       : rowH,
					margin       : { top: MARGIN },
					alignItems   : 'center',
					pointerFilter: 'none',
				}}
			>
				<Row
					key          = "weather-pill"
					spacing      = {10}
					uiTransform  = {{
						width        : pillW,
						height       : pillH,
						padding      : { left: 14, right: 18, top: PAD_Y, bottom: PAD_Y },
						borderRadius : pillH / 2,
						pointerFilter: 'none',
					}}
					uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
				>
					{weatherIcon(kind)}
					<Column
						key         = "weather-copy"
						spacing     = {0}
						uiTransform = {{ width: copyW, height: copyH, justifyContent: 'center' }}
					>
						<Text
							key         = "weather-name"
							uiTransform = {{ width: copyW, height: nameH, minHeight: nameH }}
							value       = {name}
							fontSize    = {NAME_PX}
							fontColor   = {theme.colors.light}
							textAlign   = "middle-left"
							textWrap    = "nowrap"
						/>
						<Text
							key         = "weather-rate"
							uiTransform = {{ width: copyW, height: rateH, minHeight: rateH }}
							value       = {rateText}
							fontSize    = {RATE_PX}
							fontColor   = {theme.colors.tertiary}
							textAlign   = "middle-left"
							textWrap    = "nowrap"
						/>
					</Column>
				</Row>
				{roombaHud()}
			</Row>,
		]
	}
}
