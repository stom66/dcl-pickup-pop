import { Color4 } from '@dcl/sdk/math'
import ReactEcs from '@dcl/sdk/react-ecs'
import { ButtonText, Column, GameIcon, Text, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { CHRISTMAS_REINDEER } from 'src/shared/settings'

import { WeatherReminder } from 'src/client/bubbles/weatherReminder'


// MARK: Vars
const ACCENT = Color4.fromHexString('#9fa8ffff')


// MARK: weatherReminderCard
/** The weather reminder, as a card `width` wide. `WeatherReminder` decides when it shows. */
export function weatherReminderCard(width: number): ReactEcs.JSX.Element {
	const theme = getTheme()
	return (
		<Column
			key          = "weather-reminder"
			spacing      = {8}
			uiTransform  = {{
				width       : width,
				height      : 'auto',
				padding     : { left: 16, right: 16, top: 12, bottom: 14 },
				margin      : { right: 12 },
				borderRadius: 18,
				borderWidth : 3,
				borderColor : ACCENT,
				alignItems  : 'center',
			}}
			uiBackground = {{ color: alpha(theme.colors.dark, 0.9) }}
		>
			<GameIcon icon="raining" fontSize={40} fontColor={ACCENT} />
			<Text
				key         = "weather-reminder-title"
				uiTransform = {{ width: '100%', height: 26, minHeight: 0 }}
				value       = "Weather is available!"
				fontSize    = {18}
				fontColor   = {ACCENT}
				textAlign   = "middle-center"
			/>
			<Text
				key         = "weather-reminder-text"
				uiTransform = {{ width: '100%', height: 'auto', minHeight: 0 }}
				value       = {CHRISTMAS_REINDEER
					? 'Visit the weather station in the shop to double the droppings or call in extra reindeer'
					: 'Visit the weather station in the shop to double the rain or summon an extra cloud'}
				fontSize    = {12}
				fontColor   = {theme.colors.light}
				textAlign   = "middle-center"
				textWrap    = "wrap"
			/>
			<ButtonText
				key       = "weather-reminder-dismiss"
				id        = "weather-reminder-dismiss"
				textLabel = "GOT IT"
				width     = {140}
				height    = {36}
				fontSize  = {14}
				callback  = {() => WeatherReminder.dismiss()}
			/>
		</Column>
	)
}
