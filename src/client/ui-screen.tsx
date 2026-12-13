import { Layer, SetupUiComponentKit } from '@stom66/dcl-ui-component-kit'

import { DebugComponentsLayer, DebugMenuLayer, DebugMenuPanelLayer } from 'src/client/ui/layouts/ui.debug'
import { loadingLayer } from 'src/client/ui/layouts/ui.loading'
import { PlayerSettingsLayer, PlayerSettingsPanelLayer } from 'src/client/ui/layouts/ui.playerSettings'
import { VersionLayer } from 'src/client/ui/layouts/ui.version'


// MARK: SetupUI
/**
 * Registers scene UI layers. The loading overlay is always last so it covers the rest.
 * The debug layers render nothing unless the scene runs in development or the
 * local wallet is an admin.
 */
export function SetupUI() {
	const layers: Layer[] = [
		new VersionLayer(),
		new PlayerSettingsLayer(),
		new PlayerSettingsPanelLayer(),
		new DebugMenuLayer(),
		new DebugMenuPanelLayer(),
		new DebugComponentsLayer(),
	]

	layers.push(loadingLayer)

	SetupUiComponentKit({ layers })
}
