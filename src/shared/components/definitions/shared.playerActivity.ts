import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * Storage-backed play-activity record. Lives on the keyed `players` entity.
 */
export const PlayerActivity = engine.defineComponent(
	'PlayerActivity',
	{
		dataVersion       : Schemas.String,
		firstPlayedAt     : Schemas.Int64,
		lastPlayedAt      : Schemas.Int64,
		daysPlayed        : Schemas.Int,
		currentPlayStreak : Schemas.Int,
		longestPlayStreak : Schemas.Int,
		sessionsPlayed    : Schemas.Int,
	}
)
