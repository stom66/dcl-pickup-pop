import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Column, FontAwesome, Layer, Row, Text, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { clockSync } from 'src/shared/utils/clockSync'
import { activeExtraUntil, getEffectiveSpawnRate, getRateWander, getWeatherKind, getWeatherLabel, WeatherKind } from 'src/shared/weather'


// MARK: Vars
const ICON_W = 56
const ICON_H = 44
const SUN    = Color4.fromHexString('#ffd257ff')
const WHITE  = Color4.fromHexString('#f4f7fbff')
const GREY   = Color4.fromHexString('#9aa2aeff')
const DARK   = Color4.fromHexString('#59616eff')
const BOLT   = Color4.fromHexString('#ffe56aff')


// MARK: glyph
/** One Font Awesome glyph, placed inside the weather icon box. */
function glyph(
	key  : string,
	icon : string,
	size : number,
	left : number,
	top  : number,
	color: Color4
): ReactEcs.JSX.Element {
	return (
		<UiEntity
			key         = {key}
			uiTransform = {{ positionType: 'absolute', position: { left, top } }}
		>
			<FontAwesome icon={icon} fontSize={size} fontColor={color} />
		</UiEntity>
	)
}


// MARK: weatherIcon
/** The five skies: sun and cloud, one cloud, a dark cloud, several, or lightning. */
function weatherIcon(kind: WeatherKind): ReactEcs.JSX.Element {
	let parts: ReactEcs.JSX.Element[]
	if (kind === 'sun') {
		parts = [
			glyph('weather-sun', 'sun', 26, 22, 0, SUN),
			glyph('weather-sun-cloud', 'cloud', 30, 4, 12, WHITE),
		]
	} else if (kind === 'cloud') {
		parts = [glyph('weather-cloud', 'cloud', 36, 10, 4, WHITE)]
	} else if (kind === 'dark') {
		parts = [glyph('weather-dark', 'cloud', 36, 10, 4, GREY)]
	} else if (kind === 'darks') {
		parts = [
			glyph('weather-darks-back', 'cloud', 28, 22, 0, DARK),
			glyph('weather-darks-front', 'cloud', 32, 4, 12, GREY),
		]
	} else {
		parts = [glyph('weather-storm', 'cloud-bolt', 38, 9, 3, BOLT)]
	}

	return (
		<UiEntity
			key         = {`weather-icon-${kind}`}
			uiTransform = {{ width: ICON_W, height: ICON_H }}
		>
			{parts}
		</UiEntity>
	)
}


// MARK: formatRate
function formatRate(rate: number): string {
	const rounded = Math.round(rate * 10) / 10
	const text    = Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1)
	return `${text}/s`
}


/**
 * Top-centre sky. The icon follows how fast pops are falling: fair, cloud,
 * dark cloud, dark clouds, then lightning.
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
		const rate      = getEffectiveSpawnRate(base, extras.length, boostLeft > 0, getRateWander(now), burstLeft > 0)
		const kind      = getWeatherKind(rate)

		const detail = [formatRate(rate)]
		if (burstLeft > 0) detail.push(`burst ${Math.ceil(burstLeft / 1000)}s`)
		if (boostLeft > 0) detail.push(`2x ${Math.ceil(boostLeft / 1000)}s`)
		if (extras.length === 1) detail.push('+1 cloud')
		else if (extras.length > 1) detail.push(`+${extras.length} clouds`)

		return [
			<Row
				key          = "weather-root"
				spacing      = {10}
				uiTransform  = {{
					width        : 'auto',
					height       : 58,
					padding      : { left: 14, right: 18, top: 6, bottom: 6 },
					margin       : { top: 10 },
					borderRadius : 29,
					pointerFilter: 'none',
				}}
				uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
			>
				{weatherIcon(kind)}
				<Column
					key         = "weather-copy"
					spacing     = {0}
					uiTransform = {{ width: 168, height: 44, justifyContent: 'center' }}
				>
					<Text
						key         = "weather-name"
						uiTransform = {{ height: 22, minHeight: 0 }}
						value       = {getWeatherLabel(kind)}
						fontSize    = {16}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-left"
					/>
					<Text
						key         = "weather-rate"
						uiTransform = {{ height: 18, minHeight: 0 }}
						value       = {detail.join('   ')}
						fontSize    = {12}
						fontColor   = {theme.colors.tertiary}
						textAlign   = "middle-left"
					/>
				</Column>
			</Row>,
		]
	}
}
