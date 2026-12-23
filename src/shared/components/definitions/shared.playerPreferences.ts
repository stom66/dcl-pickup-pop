import { engine, Schemas } from '@dcl/sdk/ecs'

import { ParticleLevel } from 'src/shared/playerPreferences'


/**
 * The player's Settings menu choices, one per player entity. Written only by
 * the server's `PlayerPreferencesManager`.
 */
export const PlayerPreferences = engine.defineComponent(
	'PlayerPreferences',
	{
		tooltipsEnabled       : Schemas.Boolean,
		sfxEnabled            : Schemas.Boolean,
		sfxVolume             : Schemas.Number,
		musicEnabled          : Schemas.Boolean,
		musicVolume           : Schemas.Number,
		particles             : Schemas.EnumString<ParticleLevel>(ParticleLevel, ParticleLevel.FULL),
		screenShakeEnabled    : Schemas.Boolean,
		reducedFlashingEnabled: Schemas.Boolean,
		feedbackPromptEnabled : Schemas.Boolean,
	}
)
