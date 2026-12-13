import { GameStatus } from "src/shared/enums"
import { GameSettings } from "src/shared/settings"

import { GameState } from "src/server/gameStates/gameState"
import type { GameStateManager } from "src/server/gameStates/gameStateManager"
import { PlayerSessionManager } from "src/server/managers/playerSessionManager"


// MARK: EndingState
/**
 * Wrap-up phase after a round. Advances to Lobby after GAME_ENDING_DURATION.
 */
export class EndingState extends GameState {

	// MARK: constructor
	/**
	 * Registers this state as the ending phase.
	 */
	constructor(manager: GameStateManager) {
		super(manager, GameStatus.ENDING)
	}


	// MARK: getNextStatus
	/**
	 * Ending advances to Lobby.
	 */
	getNextStatus(): GameStatus {
		return GameStatus.LOBBY
	}


	// MARK: onEnter
	/**
	 * Saves every player's stored state now that the game is complete, then
	 * schedules Lobby after the wrap-up duration.
	 */
	onEnter(): void {
		super.onEnter()
		void PlayerSessionManager.checkpoint()
		this.scheduleNextState(GameSettings.GAME_ENDING_DURATION)
	}
}
