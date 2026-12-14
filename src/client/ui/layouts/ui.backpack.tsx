import { Color4 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Layer, ZoneType, alpha, getTheme } from '@stom66/dcl-ui-component-kit'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { uiFont } from 'src/client/ui/font'


const FULL_RED = Color4.fromHexString('#ff4d4dff')


/**
 * "BACKPACK FULL" in the same banner as a tank launch, sitting about a
 * third of the way up the screen while the local pack cannot take another pop.
 */
export class BackpackBannerLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'backpack-banner',
			zone       : ZoneType.FullScreen,
			zIndex     : 240,
			uiTransform: { width: '100%', height: '100%', pointerFilter: 'none' },
		})
	}


	// MARK: body
	protected body() {
		const capacity = Math.max(1, BubbleField.getLocalStats().backpackCapacity)
		const full     = BubbleField.getLocalCarriedTotal() >= capacity
		if (!getPlayer() || !full) return []

		const theme = getTheme()

		return [
			<UiEntity
				key         = "backpack-banner-slot"
				uiTransform = {{
					positionType : 'absolute',
					position     : { bottom: '33%', left: 0, right: 0 },
					height       : 52,
					justifyContent: 'center',
					alignItems   : 'center',
					pointerFilter: 'none',
				}}
			>
				<UiEntity
					key          = "backpack-banner"
					uiTransform  = {{
						width        : 'auto',
						height       : 52,
						padding      : { left: 28, right: 28 },
						borderRadius : 26,
						borderWidth  : 3,
						borderColor  : FULL_RED,
						pointerFilter: 'none',
					}}
					uiBackground = {{ color: alpha(theme.colors.dark, 0.9) }}
					uiText       = {{ ...uiFont, value: 'BACKPACK FULL', fontSize: 24, color: FULL_RED, textAlign: 'middle-center' }}
				/>
			</UiEntity>,
		]
	}
}
