import { engine, Schemas } from "@dcl/sdk/ecs"


const leaderboardSchema = {
	scores: Schemas.Array(Schemas.Map({
		userId     : Schemas.String,
		displayName: Schemas.String,
		score      : Schemas.Int,
		rank       : Schemas.Int,
	}))
}


export const LeaderboardAllTime = engine.defineComponent(
	'LeaderboardAllTime',
	leaderboardSchema
)

export const LeaderboardWeekly = engine.defineComponent(
	'LeaderboardWeekly',
	leaderboardSchema
)


/**
 * Rows of a player leaderboard: who, their level now, ascensions and
 * all-time pops. Sorted by the board's own stat, rank 1 first.
 */
const playerBoardSchema = {
	rows: Schemas.Array(Schemas.Map({
		userId     : Schemas.String,
		displayName: Schemas.String,
		level      : Schemas.Int,
		ascensions : Schemas.Int,
		pops       : Schemas.Number,
		rank       : Schemas.Int,
	}))
}


/** Players ranked by all-time pops collected. */
export const LeaderboardPops = engine.defineComponent(
	'LeaderboardPops',
	playerBoardSchema
)

/** Players ranked by ascensions, then pops. */
export const LeaderboardAscensions = engine.defineComponent(
	'LeaderboardAscensions',
	playerBoardSchema
)
