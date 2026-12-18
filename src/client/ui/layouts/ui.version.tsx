import ReactEcs from '@dcl/sdk/react-ecs'
import { Layer, Text, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { VERSION } from 'src/shared/data/version'


// MARK: VersionLayer
/**
 * Displays the current version number in the bottom-right corner of the screen.
 */
export class VersionLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'version', zone: ZoneType.BottomRight })
	}


	// MARK: body
	protected body() {
		const theme = getTheme()

		return [
			<Text
				key          = "version-label"
				uiTransform  = {{
					width       : 'auto',
					height      : 22,
					minHeight   : 0,
					// Text defaults to alignSelf flex-start, which pins this
					// label to the top of the BottomRight band (25% tall).
					alignSelf   : 'flex-end',
					borderRadius: 12,
					padding     : { right: 4, left: 4 },
				}}
				uiBackground = {{ color: alpha(theme.colors.body, 0.2) }}
				value        = {VERSION}
				fontSize     = {10}
				fontColor    = {alpha(theme.colors.light, 0.3)}
				textAlign    = "bottom-right"
			/>,
		]
	}
}
