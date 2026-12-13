import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { GameStatus } from "src/shared/enums"
import { GameSettings } from "src/shared/settings"

import { GameState } from "src/server/gameStates/gameState"
import type { GameStateManager } from "src/server/gameStates/gameStateManager"


// MARK: RunningState
/**
 * Live gameplay phase. Advances to Ending after GAME_RUNNING_DURATION.
 */
export class RunningState extends GameState {

	// MARK: constructor
	/**
	 * Registers this state as the running phase.
	 */
	constructor(manager: GameStateManager) {
		super(manager, GameStatus.RUNNING)
	}


	// MARK: getNextStatus
	/**
	 * Running advances to Ending.
	 */
	getNextStatus(): GameStatus {
		return GameStatus.ENDING
	}


	// MARK: onEnter
	/**
	 * Schedules Ending after the match duration. If startTime is still 0
	 * (debug jump from Lobby), stamps Date.now(); otherwise keeps Starting's value.
	 */
	onEnter(): void {
		super.onEnter()
		const gameData = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData !== null && gameData.startTime === 0) {
			gameData.startTime = Date.now()
		}
		this.scheduleNextState(GameSettings.GAME_RUNNING_DURATION)
	}


	// MARK: onUpdate
	/**
	 * Per-tick hook while the round is live.
	 */
	onUpdate(_dt: number): void {
		// PROJECT HOOK: win / abort checks
	}
}
