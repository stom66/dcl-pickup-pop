import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { GameStatus } from "src/shared/enums"
import { GameSettings } from "src/shared/settings"

import { GameState } from "src/server/gameStates/gameState"
import type { GameStateManager } from "src/server/gameStates/gameStateManager"


// MARK: StartingState
/**
 * Countdown / setup phase before a round is live.
 */
export class StartingState extends GameState {

	// MARK: constructor
	/**
	 * Registers this state as the starting phase.
	 */
	constructor(manager: GameStateManager) {
		super(manager, GameStatus.STARTING)
	}


	// MARK: getNextStatus
	/**
	 * Starting advances to Running.
	 */
	getNextStatus(): GameStatus {
		return GameStatus.RUNNING
	}


	// MARK: onEnter
	/**
	 * Stamps SharedGameData.startTime in the future and uses it as the phase deadline.
	 */
	onEnter(): void {
		super.onEnter()
		const startTime = Date.now() + GameSettings.GAME_STARTING_DURATION
		const gameData  = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData !== null) {
			gameData.startTime = startTime
		}
		this.scheduleNextStateAt(startTime)
	}
}
