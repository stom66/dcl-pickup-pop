import { engine, Schemas } from "@dcl/sdk/ecs"


/**
 * A player's upgrade ranks (see `src/shared/upgrades.ts`) and the debug
 * `reachBonus`, in metres added to the pickup circle's diameter. Only the
 * server writes it. Stats are computed from it on both sides: the server for
 * pickup and pulse checks, clients for rings, abilities and the UI.
 * Score, ranks, backpack, tank fill, unlocked colours, pipes, ascension and these tallies are saved per player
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
		zoopCooldownRank  : Schemas.Int,
		backpackRank      : Schemas.Int,
		depositRangeRank  : Schemas.Int,
		/** Abilities bought at the ability shop; see `AbilitySettings`. */
		ownsPulse         : Schemas.Boolean,
		ownsMortar        : Schemas.Boolean,
		/** Zoop duration rank. Keep the original key for existing saves. */
		mortarCooldownRank: Schemas.Int,
		/** Speed ranks bought in the shop, for all of this player's Roombas; see `RoombaSettings`. */
		roombaSpeedRank   : Schemas.Int,
		/** Roomba lights, bought once in the shop: every one of this player's Roombas glows and lights its surroundings. */
		roombaLights      : Schemas.Boolean,
		/** Pops in the backpack now, per `POP_COLORS` index. */
		carried           : Schemas.Array(Schemas.Int),
		/** Pops banked in each colour's tank toward its next launch. */
		tankFill          : Schemas.Array(Schemas.Int),
		/** Tanks launched. Saved with the player's progress. */
		tanksLaunched     : Schemas.Int,
		/** Pops collected, per `POP_COLORS` index. Saved with the player's progress. */
		popsByColor       : Schemas.Array(Schemas.Int),
		/** Colours this player has unlocked, from the first; see `src/shared/progression.ts`. */
		unlockedColors    : Schemas.Int,
		/** Full tanks held, per `POP_COLORS` index: launches, changed by trades at the tank exchange. */
		launchesByColor   : Schemas.Array(Schemas.Int),
		/** Converter pipes that run, one bit per source colour. Follows unlocked colours; see `pipesOnForUnlocks`. */
		pipesOn           : Schemas.Int,
		/** Pops waiting in each pipe's holding tank, by source colour (0 to `RATIO` - 1). */
		pipeHeld          : Schemas.Array(Schemas.Int),
		/** Times this player has ascended; one perk point each. Kept through ascension. */
		ascensions        : Schemas.Int,
		/** Ascension perks owned, one bit per `PERKS` id. Kept through ascension. */
		perks             : Schemas.Int,
		/** True once they have bought from either weather computer. Kept through ascension. */
		weatherUsed       : Schemas.Boolean,
		/** Unlocks they were topped up for, one bit each; see `getUnlockBit`. Kept through ascension. */
		unlockGifts       : Schemas.Int,
	}
)
