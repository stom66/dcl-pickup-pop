import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * A player's unlocked achievements (`src/shared/achievements.ts`): ids, and
 * the server time each was unlocked, in the same order. Only the server
 * writes it. Saved per player and restored on the next visit.
 */
export const PlayerAchievements = engine.defineComponent(
	'PlayerAchievements',
	{
		ids       : Schemas.Array(Schemas.String),
		unlockedAt: Schemas.Array(Schemas.Int64),
	}
)
