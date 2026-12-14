import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Layer, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { VERSION } from 'src/shared/data/version'

import { uiFont } from 'src/client/ui/font'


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
			<UiEntity
				key="version-label"
				uiTransform={{
					width       : 'auto',
					height      : '22',
					borderRadius: 12,
					padding     : { right: 4, left: 4 },
				}}
				uiText={{
					...uiFont,
					value    : VERSION,
					fontSize : 10,
					color    : alpha(theme.colors.light, 0.3),
					textAlign: 'bottom-right',
				}}
				uiBackground={{
					color: alpha(theme.colors.body, 0.2),
				}}
			/>,
		]
	}
}
