import { GameStatus } from "src/shared/enums"
import { PlayerPreferencesState } from "src/shared/playerPreferences"


// MARK: NotifyServerTimePayload
export type NotifyServerTimePayload = {
	sentAt : number
}


// MARK: RequestGameStateNextPayload
export type RequestGameStateNextPayload = {
}


// MARK: RequestGameStateSetPayload
export type RequestGameStateSetPayload = {
	status: GameStatus
}


// MARK: RequestPlayerPreferencesUpdatePayload
/** The whole settings record. The server normalizes it before saving. */
export type RequestPlayerPreferencesUpdatePayload = PlayerPreferencesState


// MARK: RequestPlayerScoreChangePayload
export type RequestPlayerScoreChangePayload = {
	delta: number
}


// MARK: GameDataSnapshot
export type GameDataSnapshot = {
	players    : string[]
	startTime  : number
	phaseEndsAt: number
	status     : GameStatus
}
