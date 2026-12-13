import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { GameStatus } from "src/shared/enums"

import { GameState } from "src/server/gameStates/gameState"
import type { GameStateManager } from "src/server/gameStates/gameStateManager"


// MARK: LobbyState
/**
 * Waiting phase. Untimed; stays here until something calls nextState or setState.
 */
export class LobbyState extends GameState {

	// MARK: constructor
	/**
	 * Registers this state as the lobby phase.
	 */
	constructor(manager: GameStateManager) {
		super(manager, GameStatus.LOBBY)
	}


	// MARK: getNextStatus
	/**
	 * Lobby advances to Starting.
	 */
	getNextStatus(): GameStatus {
		return GameStatus.STARTING
	}


	// MARK: onEnter
	/**
	 * Clears startTime so a previous round cannot leak into the next countdown.
	 */
	onEnter(): void {
		super.onEnter()
		const gameData = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData !== null) {
			gameData.startTime = 0
		}
	}


	// MARK: onUpdate
	/**
	 * Per-tick hook while waiting to start.
	 */
	onUpdate(_dt: number): void {
		// PROJECT HOOK: start condition (player count, ready-up, interaction)
	}
}
