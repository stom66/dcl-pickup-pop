import { GameStatus } from "src/shared/enums"


export enum ServerEvents {
	GAME_STATE_CHANGED = "gameStateChanged",
	PLAYER_SCENE_ENTER = "playerSceneEnter",
	PLAYER_SCENE_LEAVE = "playerSceneLeave",
}


// MARK: GameStateChangedPayload
/**
 * Payload for ServerEvents.GAME_STATE_CHANGED. `from` is undefined on first enter.
 */
export type GameStateChangedPayload = {
	from: GameStatus | undefined
	to  : GameStatus
}
