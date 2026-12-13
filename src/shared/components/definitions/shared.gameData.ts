import { engine, Schemas } from "@dcl/sdk/ecs"

import { GameStatus } from "src/shared/enums"


export const SharedGameData = engine.defineComponent(
	'GameData',
	{
		status     : Schemas.EnumString<GameStatus>(GameStatus, GameStatus.LOBBY),
		startTime  : Schemas.Int64,
		phaseEndsAt: Schemas.Int64,
		players    : Schemas.Optional(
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
