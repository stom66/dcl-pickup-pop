import { Layer, SetupUiComponentKit } from '@stom66/dcl-ui-component-kit'

import { DYNAPUFF_FONT } from 'src/shared/fonts'

import { DebugComponentsLayer, DebugMenuLayer, DebugMenuPanelLayer, StressStatsLayer } from 'src/client/ui/layouts/ui.debug'
import { HudLayer } from 'src/client/ui/layouts/ui.hud'
import { loadingLayer } from 'src/client/ui/layouts/ui.loading'
import { ObjectivesLayer } from 'src/client/ui/layouts/ui.objectives'
import { ParticlesLayer } from 'src/client/ui/layouts/ui.particles'
import { PlayerSettingsLayer, PlayerSettingsPanelLayer } from 'src/client/ui/layouts/ui.playerSettings'
import { PlayerStatsLayer, PlayerStatsPanelLayer } from 'src/client/ui/layouts/ui.playerStats'
import { VersionLayer } from 'src/client/ui/layouts/ui.version'
import { WeatherLayer } from 'src/client/ui/layouts/ui.weather'


// MARK: SetupUI
/**
 * Registers scene UI layers. The loading overlay is always last so it covers the rest.
 * The debug layers render nothing unless the scene runs in development or the
 * local wallet is an admin.
 */
export function SetupUI() {
	const layers: Layer[] = [
		new WeatherLayer(),
		new VersionLayer(),
		new HudLayer(),
		new ParticlesLayer(),
		new ObjectivesLayer(),
		new PlayerSettingsLayer(),
		new PlayerSettingsPanelLayer(),
		new PlayerStatsLayer(),
		new PlayerStatsPanelLayer(),
		new DebugMenuLayer(),
		new DebugMenuPanelLayer(),
		new DebugComponentsLayer(),
		new StressStatsLayer(),
	]

	layers.push(loadingLayer)

	SetupUiComponentKit({
		layers,
		theme: {
			typography: {
				// Monospace stays built-in, so debug code readouts keep fixed widths
				fontSrc: {
					sansSerif: DYNAPUFF_FONT,
					serif    : DYNAPUFF_FONT,
				},
			},
		},
	})
}
