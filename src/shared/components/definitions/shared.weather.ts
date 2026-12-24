import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Shared sky. `boostUntil`, `cooldownUntil` and `burstUntil` (the end of
 * the current or last rain burst) and `stormUntil` (the same for a rainbow
 * storm) and `lightningUntil` (the same for a lightning storm) are server
 * timestamps.
 * `extraUntil` is the expiry of each summoned cloud, and `extraBy` the user
 * id of whoever summoned it, in the same order. Clients compare the times
 * with the synced server clock, so a late joiner sees the same sky.
 */
export const SharedWeather = engine.defineComponent(
	'Weather',
	{
		boostUntil   : Schemas.Int64,
		cooldownUntil: Schemas.Int64,
		extraUntil   : Schemas.Array(Schemas.Int64),
		extraBy      : Schemas.Array(Schemas.String),
		burstUntil   : Schemas.Int64,
		stormUntil   : Schemas.Int64,
		lightningUntil: Schemas.Int64,
	}
)
