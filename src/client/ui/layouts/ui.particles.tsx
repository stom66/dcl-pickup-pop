import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { FontAwesome, Layer, ZoneType } from '@stom66/dcl-ui-component-kit'

import { ScreenParticles } from 'src/client/ui/screenParticles'


/**
 * Draws `ScreenParticles` over the rest of the screen UI. Each particle is
 * a kit `FontAwesome` glyph placed by screen fraction; none of them take
 * pointer input.
 */
export class ParticlesLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'particles', zone: ZoneType.None, zIndex: 4000 })
	}


	// MARK: body
	protected body() {
		return ScreenParticles.sample().map((particle) => (
			<UiEntity
				key         = {particle.key}
				uiTransform = {{
					positionType  : 'absolute',
					position      : { left: `${particle.x * 100}%`, top: `${particle.y * 100}%` },
					width         : particle.size,
					height        : particle.size,
					margin        : { left: -particle.size / 2, top: -particle.size / 2 },
					alignItems    : 'center',
					justifyContent: 'center',
				}}
			>
				<FontAwesome key={`${particle.key}-glyph`} icon={particle.icon} fontSize={particle.size} fontColor={particle.color} />
			</UiEntity>
		))
	}
}
