export type PlayerStatsRecord = Record<PlayerStatsEnum, number>

/**
 * PROJECT FILE — player stats. Each one is a number kept per game, per
 * session and all time (`PlayerStatsTracker`). All-time values are the
 * stored record plus what this session added, so every stat is a running
 * total. "Highest" stats only ever go up (`PlayerStatsTracker.raiseTo`).
 * Per-colour stats follow `POP_COLORS` order; see `POPS_BY_COLOR_STATS`.
 */
export enum PlayerStatsEnum {
	GAMES_CREATED    = "gamesCreated",
	GAMES_PLAYED     = "gamesPlayed",
	GAMES_WON        = "gamesWon",
	GAMES_LEFT_EARLY = "gamesLeftEarly",

	/** Visits to the scene. */
	PLAY_SESSIONS    = "playSessions",
	/** Seconds spent in the scene. */
	PLAY_SECONDS     = "playSeconds",

	/** Every pop collected, by hand, pulse, Zoop or Roomba, rainbow ones included. */
	POPS_COLLECTED   = "popsCollected",
	POPS_RED         = "popsRed",
	POPS_ORANGE      = "popsOrange",
	POPS_YELLOW      = "popsYellow",
	POPS_GREEN       = "popsGreen",
	POPS_BLUE        = "popsBlue",
	POPS_PURPLE      = "popsPurple",
	/** White pops from rainbow storms. */
	POPS_RAINBOW     = "popsRainbow",
	/** Golden special pops collected. */
	POPS_GOLDEN      = "popsGolden",
	/** Lucky special pops collected. */
	POPS_LUCKY       = "popsLucky",

	/** Full tanks banked (launched), all colours. */
	TANKS_BANKED     = "tanksBanked",
	TANKS_RED        = "tanksRed",
	TANKS_ORANGE     = "tanksOrange",
	TANKS_YELLOW     = "tanksYellow",
	TANKS_GREEN      = "tanksGreen",
	TANKS_BLUE       = "tanksBlue",
	TANKS_PURPLE     = "tanksPurple",

	ROOMBAS_BOUGHT   = "roombasBought",
	ROOMBAS_SOLD     = "roombasSold",

	ASCENSIONS       = "ascensions",
	/** Highest player level reached in any run. */
	HIGHEST_LEVEL    = "highestLevel",
}


/** Pops collected per colour, in `POP_COLORS` order. */
export const POPS_BY_COLOR_STATS: PlayerStatsEnum[] = [
	PlayerStatsEnum.POPS_RED,
	PlayerStatsEnum.POPS_ORANGE,
	PlayerStatsEnum.POPS_YELLOW,
	PlayerStatsEnum.POPS_GREEN,
	PlayerStatsEnum.POPS_BLUE,
	PlayerStatsEnum.POPS_PURPLE,
]


/** Tanks banked per colour, in `POP_COLORS` order. */
export const TANKS_BY_COLOR_STATS: PlayerStatsEnum[] = [
	PlayerStatsEnum.TANKS_RED,
	PlayerStatsEnum.TANKS_ORANGE,
	PlayerStatsEnum.TANKS_YELLOW,
	PlayerStatsEnum.TANKS_GREEN,
	PlayerStatsEnum.TANKS_BLUE,
	PlayerStatsEnum.TANKS_PURPLE,
]
