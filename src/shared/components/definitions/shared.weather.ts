import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Shared sky. `boostUntil`, `cooldownUntil` and `burstUntil` (the end of
 * the current or last rain burst) and `stormUntil` (the same for a rainbow
 * storm) are server timestamps.
 * `extraUntil` is the expiry of each summoned cloud. Clients compare them
 * with the synced server clock, so a late joiner sees the same sky.
 */
export const SharedWeather = engine.defineComponent(
	'Weather',
	{
		boostUntil   : Schemas.Int64,
		cooldownUntil: Schemas.Int64,
		extraUntil   : Schemas.Array(Schemas.Int64),
		burstUntil   : Schemas.Int64,
		stormUntil   : Schemas.Int64,
	}
)
