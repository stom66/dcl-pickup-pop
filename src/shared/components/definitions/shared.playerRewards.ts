import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * A player's rewards waiting to be claimed (`src/shared/rewards.ts`), first
 * in line first, and when their next playtime gift is due. Only the server
 * writes it. Pending offers are saved, so a reward is not lost by leaving
 * before claiming it.
 */
export const PlayerRewards = engine.defineComponent(
	'PlayerRewards',
	{
		pending    : Schemas.Array(Schemas.Map({
			id     : Schemas.String,
			kind   : Schemas.String,
			title  : Schemas.String,
			message: Schemas.String,
			xpShare: Schemas.Number,
			xp     : Schemas.Int,
			pops   : Schemas.Array(Schemas.Int),
			/** Ascensions given back on claim (admin gifts). */
			ascensions: Schemas.Int,
		})),
		/** Server time the next playtime gift arrives if the player keeps playing; 0 when none is left today. */
		nextGiftAt : Schemas.Int64,
		/** Server time the rest window ends; 0 when no rest prompt is open. */
		restLeaveBy: Schemas.Int64,
	}
)


/**
 * A player's temporary boosts from special pops (`src/shared/boosts.ts`),
 * as server times they end.
 * Not saved.
 */
export const PlayerBoosts = engine.defineComponent(
	'PlayerBoosts',
	{
		xpUntil   : Schemas.Int64,
		popsUntil : Schemas.Int64,
		speedUntil: Schemas.Int64,
		rangeUntil: Schemas.Int64,
		iceUntil  : Schemas.Int64,
		inkUntil  : Schemas.Int64,
		cloudUntil: Schemas.Int64,
	}
)
