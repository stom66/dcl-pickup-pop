import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { GameStatus } from "src/shared/enums"

import type { GameStateManager } from "src/server/gameStates/gameStateManager"


// MARK: GameState
/**
 * Base match-lifecycle state. Override onEnter / onExit / onUpdate as needed.
 * Timed phases set a wall-clock deadline; the manager advances when isDue.
 * Do not call setState / nextState from onEnter or onExit; use scheduleNextState(0).
 */
export abstract class GameState {

	private endsAt: number = 0


	// MARK: constructor
	/**
	 * Binds this state to its manager and GameStatus value.
	 */
	constructor(
		protected readonly manager: GameStateManager,
		public    readonly status : GameStatus,
	) {}


	// MARK: isActive
	/**
	 * True while this instance is the manager's current state.
	 */
	isActive(): boolean {
		return this.manager.getCurrent() === this
	}


	// MARK: setEndsAt
	private setEndsAt(timestampMs: number): void {
		if (!this.isActive()) {
			console.error("GameState: setEndsAt: not active", this.status)
			return
		}
		this.endsAt = timestampMs
		const gameData = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData === null) {
			console.error("GameState: setEndsAt: SharedGameData missing")
			return
		}
		gameData.phaseEndsAt = timestampMs
	}


	// MARK: scheduleNextState
	/**
	 * Sets the phase deadline to `Date.now() + delayMs`. A delay of 0 advances on the next tick.
	 */
	protected scheduleNextState(delayMs: number): void {
		this.setEndsAt(Date.now() + delayMs)
	}


	// MARK: scheduleNextStateAt
	/**
	 * Sets the phase deadline to an absolute server timestamp.
	 */
	protected scheduleNextStateAt(timestampMs: number): void {
		this.setEndsAt(timestampMs)
	}


	// MARK: isDue
	/**
	 * True when a deadline is set and `now` has reached it. `0` is untimed.
	 */
	isDue(now: number): boolean {
		return this.endsAt !== 0 && now >= this.endsAt
	}


	// MARK: getNextStatus
	/**
	 * Status this state wants to go to next. Override to branch (abort, extra phases).
	 */
	abstract getNextStatus(): GameStatus


	// MARK: onUpdate
	/**
	 * Called every server tick while this state is current.
	 */
	onUpdate(_dt: number): void {}


	// MARK: onEnter
	/**
	 * Called after the manager has made this the current state.
	 */
	onEnter(): void {
		console.log("GameState: onEnter:", this.status)
	}


	// MARK: onExit
	/**
	 * Called before the manager leaves this state. Clears the deadline (publishes 0).
	 * Subclasses that override must call super.onExit().
	 */
	onExit(): void {
		console.log("GameState: onExit:", this.status)
		this.setEndsAt(0)
	}
}
