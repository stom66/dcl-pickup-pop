import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Layer, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { clockSync } from 'src/shared/utils/clockSync'
import { activeExtraUntil, getEffectiveSpawnRate, getWeatherKind, getWeatherLabel, WeatherKind } from 'src/shared/weather'

import { uiFont } from 'src/client/ui/font'


// MARK: Vars
const ICON = 52
const SUN  = Color4.fromHexString('#ffd257ff')
const WHITE = Color4.fromHexString('#f4f7fbff')
const GREY = Color4.fromHexString('#8b93a0ff')
const DARK = Color4.fromHexString('#3e4654ff')
const BOLT = Color4.fromHexString('#ffe56aff')


// MARK: puff
/** A round cloud blob inside the weather icon. */
function puff(
	key   : string,
	left  : number,
	top   : number,
	width : number,
	height: number,
	color : Color4
): ReactEcs.JSX.Element {
	return (
		<UiEntity
			key          = {key}
			uiTransform  = {{
				positionType: 'absolute',
				position    : { left, top },
				width,
				height,
				borderRadius: height / 2,
			}}
			uiBackground = {{ color }}
		/>
	)
}


// MARK: weatherIcon
/** The five skies: sun and cloud, one cloud, a dark cloud, several, or lightning. */
function weatherIcon(kind: WeatherKind): ReactEcs.JSX.Element {
	const storm = kind === 'storm'
	const dark  = kind === 'dark' || kind === 'darks' || storm
	const color = dark ? (storm ? DARK : GREY) : WHITE

	return (
		<UiEntity
			key         = {`weather-icon-${kind}`}
			uiTransform = {{ width: ICON, height: 40, margin: { right: 10 } }}
		>
			{kind === 'sun' && (
				<UiEntity
					key          = "weather-sun"
					uiTransform  = {{ positionType: 'absolute', position: { left: 0, top: 0 }, width: 22, height: 22, borderRadius: 11 }}
					uiBackground = {{ color: SUN }}
				/>
			)}
			{puff('weather-puff-a', kind === 'sun' ? 14 : 6, 14, 28, 18, color)}
			{puff('weather-puff-b', kind === 'sun' ? 26 : 18, 8, 22, 16, color)}
			{(kind === 'darks' || storm) && puff('weather-puff-c', 2, 18, 20, 14, DARK)}
			{storm && (
				<UiEntity
					key          = "weather-bolt-a"
					uiTransform  = {{ positionType: 'absolute', position: { left: 30, top: 6 }, width: 6, height: 12 }}
					uiBackground = {{ color: BOLT }}
				/>
			)}
			{storm && (
				<UiEntity
					key          = "weather-bolt-b"
					uiTransform  = {{ positionType: 'absolute', position: { left: 24, top: 16 }, width: 12, height: 5 }}
					uiBackground = {{ color: BOLT }}
				/>
			)}
			{storm && (
				<UiEntity
					key          = "weather-bolt-c"
					uiTransform  = {{ positionType: 'absolute', position: { left: 28, top: 20 }, width: 6, height: 14 }}
					uiBackground = {{ color: BOLT }}
				/>
			)}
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
		const theme   = getTheme()
		const now     = Date.now() - clockSync.getOffset()
		const field   = ComponentStore.getOrNull(SharedBubbleField)
		const sky     = ComponentStore.getOrNull(SharedWeather)
		const base    = field?.spawnRate ?? 0
		const extras  = activeExtraUntil(sky?.extraUntil, now)
		const boostLeft = Math.max(0, Number(sky?.boostUntil ?? 0) - now)
		const rate    = getEffectiveSpawnRate(base, extras.length, boostLeft > 0)
		const kind    = getWeatherKind(rate)

		const detail = [formatRate(rate)]
		if (boostLeft > 0) detail.push(`2x ${Math.ceil(boostLeft / 1000)}s`)
		if (extras.length === 1) detail.push('+1 cloud')
		else if (extras.length > 1) detail.push(`+${extras.length} clouds`)

		return [
			<UiEntity
				key          = "weather-root"
				uiTransform  = {{
					width          : 'auto',
					height         : 58,
					flexDirection  : 'row',
					alignItems     : 'center',
					padding        : { left: 14, right: 18, top: 6, bottom: 6 },
					margin         : { top: 10 },
					borderRadius   : 29,
					pointerFilter  : 'none',
				}}
				uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
			>
				{weatherIcon(kind)}
				<UiEntity
					key         = "weather-copy"
					uiTransform = {{ width: 168, height: 44, flexDirection: 'column', justifyContent: 'center' }}
				>
					<UiEntity
						key         = "weather-name"
						uiTransform = {{ width: '100%', height: 22 }}
						uiText      = {{ ...uiFont, value: getWeatherLabel(kind), fontSize: 16, color: theme.colors.light, textAlign: 'middle-left' }}
					/>
					<UiEntity
						key         = "weather-rate"
						uiTransform = {{ width: '100%', height: 18 }}
						uiText      = {{ ...uiFont, value: detail.join('   '), fontSize: 12, color: theme.colors.tertiary, textAlign: 'middle-left' }}
					/>
				</UiEntity>
			</UiEntity>,
		]
	}
}
