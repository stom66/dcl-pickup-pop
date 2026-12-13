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
