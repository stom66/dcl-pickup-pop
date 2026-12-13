export type PlayerStatsRecord = Record<PlayerStatsEnum, number>

export enum PlayerStatsEnum {
	GAMES_CREATED    = "gamesCreated",
	GAMES_PLAYED     = "gamesPlayed",
	GAMES_WON        = "gamesWon",
	GAMES_LEFT_EARLY = "gamesLeftEarly",
}
