import { engine, Schemas } from "@dcl/sdk/ecs"


/** Players in the scene. Clients also find the main entity by this component. */
export const SharedGameData = engine.defineComponent(
	'GameData',
	{
		players: Schemas.Optional(
			Schemas.Array(Schemas.String)
		)
	}
)

export const SharedScoreBoard = engine.defineComponent(
	'ScoreBoard',
	{
		scores: Schemas.Optional(
			Schemas.Array(Schemas.Map({
				userId: Schemas.String,
				score : Schemas.Int,
			}))
		)
	}
)
