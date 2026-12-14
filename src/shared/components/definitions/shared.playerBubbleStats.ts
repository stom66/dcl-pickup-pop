import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * A player's upgrade ranks (see `src/shared/upgrades.ts`) and the debug
 * `reachBonus`, in metres added to the pickup circle's diameter. Only the
 * server writes it. Stats are computed from it on both sides: the server for
 * pickup and pulse checks, clients for rings, abilities and the UI.
 * Score, ranks, backpack, tank fill and these tallies are saved per player
 * and restored on the next visit. `reachBonus` is not saved.
 */
export const PlayerBubbleStats = engine.defineComponent(
	'PlayerBubbleStats',
	{
		reachBonus        : Schemas.Number,
		reachRank         : Schemas.Int,
		speedRank         : Schemas.Int,
		pulseRadiusRank   : Schemas.Int,
		pulseCooldownRank : Schemas.Int,
		backpackRank      : Schemas.Int,
		depositRangeRank  : Schemas.Int,
		/** Ranks bought at the Zoop stand. Each one shortens the Zoop (mortar) cooldown. */
		mortarCooldownRank: Schemas.Int,
		/** Pops in the backpack now, per `POP_COLORS` index. */
		carried           : Schemas.Array(Schemas.Int),
		/** Pops banked in each colour's tank toward its next launch. */
		tankFill          : Schemas.Array(Schemas.Int),
		/** Tanks launched. Saved with the player's progress. */
		tanksLaunched     : Schemas.Int,
		/** Pops collected, per `POP_COLORS` index. Saved with the player's progress. */
		popsByColor       : Schemas.Array(Schemas.Int),
	}
)
