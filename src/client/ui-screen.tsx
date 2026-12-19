import { Layer, SetupUiComponentKit, particleHostLayer, toastHostLayer } from '@stom66/dcl-ui-component-kit'

import { DYNAPUFF_FONT } from 'src/shared/fonts'

import { upgradeConfettiHost } from 'src/client/bubbles/playerAbilities'
import { AscensionLayer } from 'src/client/ui/layouts/ui.ascension'
import { BoostsLayer } from 'src/client/ui/layouts/ui.boosts'
import { DebugComponentsLayer, DebugMenuLayer, DebugMenuPanelLayer, StressStatsLayer } from 'src/client/ui/layouts/ui.debug'
import { HudLayer, UpgradePickLayer, UpgradePromptLayer } from 'src/client/ui/layouts/ui.hud'
import { loadingLayer } from 'src/client/ui/layouts/ui.loading'
import { ObjectivesLayer } from 'src/client/ui/layouts/ui.objectives'
import { ParticlesLayer } from 'src/client/ui/layouts/ui.particles'
import { PlayerSettingsLayer, PlayerSettingsPanelLayer } from 'src/client/ui/layouts/ui.playerSettings'
import { PlayerStatsLayer, PlayerStatsPanelLayer } from 'src/client/ui/layouts/ui.playerStats'
import { RestLayer } from 'src/client/ui/layouts/ui.rest'
import { RewardsLayer } from 'src/client/ui/layouts/ui.rewards'
import { VersionLayer } from 'src/client/ui/layouts/ui.version'
import { WeatherLayer } from 'src/client/ui/layouts/ui.weather'
import { WelcomeLayer } from 'src/client/ui/layouts/ui.welcome'


// MARK: SetupUI
/**
 * Registers scene UI layers. The loading overlay covers the scene. The particle
 * host is stacked above it so the welcome snowfall stays visible.
 * The debug layers render nothing unless the scene runs in development or the
 * local wallet is an admin.
 */
export function SetupUI() {
	const layers: Layer[] = [
		new WeatherLayer(),
		new BoostsLayer(),
		new VersionLayer(),
		new HudLayer(),
		new UpgradePromptLayer(),
		new UpgradePickLayer(),
		upgradeConfettiHost,
		toastHostLayer,
		new ParticlesLayer(),
		new ObjectivesLayer(),
		new PlayerSettingsLayer(),
		new PlayerSettingsPanelLayer(),
		new PlayerStatsLayer(),
		new PlayerStatsPanelLayer(),
		new AscensionLayer(),
		new RewardsLayer(),
		new RestLayer(),
		new DebugMenuLayer(),
		new DebugMenuPanelLayer(),
		new DebugComponentsLayer(),
		new StressStatsLayer(),
	]

	layers.push(particleHostLayer)
	layers.push(new WelcomeLayer())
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
