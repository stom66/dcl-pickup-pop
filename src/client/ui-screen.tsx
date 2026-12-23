import { engine } from '@dcl/sdk/ecs'
import { Layer, SetupUiComponentKit, ZoneType, hideTooltip, particleHostLayer, toastHostLayer } from '@stom66/dcl-ui-component-kit'

import { DYNAPUFF_FONT } from 'src/shared/fonts'

import { upgradeConfettiHost } from 'src/client/bubbles/playerAbilities'
import { AdminMenuLayer, AdminMenuPanelLayer } from 'src/client/ui/layouts/ui.admin'
import { AscensionLayer } from 'src/client/ui/layouts/ui.ascension'
import { BoostsLayer } from 'src/client/ui/layouts/ui.boosts'
import { CinematicBarsLayer, UnlockHintLayer } from 'src/client/ui/layouts/ui.cinematic'
import { DebugComponentsLayer, DebugMenuLayer, DebugMenuPanelLayer, StressStatsLayer } from 'src/client/ui/layouts/ui.debug'
import { FeedbackLayer } from 'src/client/ui/layouts/ui.feedback'
import { HudLayer, UpgradePickLayer, UpgradePromptLayer } from 'src/client/ui/layouts/ui.hud'
import { loadingLayer } from 'src/client/ui/layouts/ui.loading'
import { ObjectivesLayer } from 'src/client/ui/layouts/ui.objectives'
import { OnlinePlayersLayer } from 'src/client/ui/layouts/ui.onlinePlayers'
import { OutdatedLayer } from 'src/client/ui/layouts/ui.outdated'
import { ParticlesLayer } from 'src/client/ui/layouts/ui.particles'
import { PlayerSettingsLayer, PlayerSettingsPanelLayer } from 'src/client/ui/layouts/ui.playerSettings'
import { PlayerStatsLayer, PlayerStatsPanelLayer } from 'src/client/ui/layouts/ui.playerStats'
import { RestLayer } from 'src/client/ui/layouts/ui.rest'
import { RewardsLayer } from 'src/client/ui/layouts/ui.rewards'
import { VersionLayer } from 'src/client/ui/layouts/ui.version'
import { WeatherLayer } from 'src/client/ui/layouts/ui.weather'
import { WelcomeLayer } from 'src/client/ui/layouts/ui.welcome'
import { ScreenStage } from 'src/client/ui/screenStage'


/** Gameplay zones keep their own positions and menu state across camera shots. */
class GameplayLayer extends Layer {

	// MARK: constructor
	/** Group the HUD without adding a layout container. */
	constructor(private readonly layers: Layer[]) {
		super({ id: 'gameplay', zone: ZoneType.None })
	}


	// MARK: body
	protected body() {
		if (ScreenStage.isCinematic()) {
			// The kit's tooltip host lives outside the gameplay stack.
			hideTooltip()
			return null
		}
		return this.layers.flatMap((layer) => layer.render() ?? [])
	}
}


// MARK: SetupUI
/**
 * Registers scene UI layers. The loading overlay covers the scene. The particle
 * host is stacked above it so the welcome snowfall stays visible.
 * The debug layers render nothing unless the scene runs in development or the
 * local wallet is an admin.
 */
export function SetupUI() {
	const gameplay: Layer[] = [
		new WeatherLayer(),
		new BoostsLayer(),
		new VersionLayer(),
		new HudLayer(),
		upgradeConfettiHost,
		toastHostLayer,
		new ParticlesLayer(),
		new ObjectivesLayer(),
		new OnlinePlayersLayer(),
		new PlayerSettingsLayer(),
		new PlayerSettingsPanelLayer(),
		new PlayerStatsLayer(),
		new PlayerStatsPanelLayer(),
		new FeedbackLayer(),
		new AscensionLayer(),
		new AdminMenuLayer(),
		new AdminMenuPanelLayer(),
		new DebugMenuLayer(),
		new DebugMenuPanelLayer(),
		new DebugComponentsLayer(),
		new StressStatsLayer(),
		particleHostLayer,
	]

	engine.addSystem(ScreenStage.updateCinematic, undefined, 'ScreenStage.updateCinematic')
	SetupUiComponentKit({
		layers: [
			new GameplayLayer(gameplay),
			new UpgradePromptLayer(),
			new UpgradePickLayer(),
			new RewardsLayer(),
			new RestLayer(),
			new CinematicBarsLayer(),
			new UnlockHintLayer(),
			new WelcomeLayer(),
			loadingLayer,
			new OutdatedLayer(),
		],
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
