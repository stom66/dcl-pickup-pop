import { engine } from "@dcl/sdk/ecs"

import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { GameStatus } from "src/shared/enums"
import { eventBus, ServerEvents } from "src/shared/utils/eventBus"

import { GameState } from "src/server/gameStates/gameState"
import { EndingState } from "src/server/gameStates/state.ending"
import { LobbyState } from "src/server/gameStates/state.lobby"
import { RunningState } from "src/server/gameStates/state.running"
import { StartingState } from "src/server/gameStates/state.starting"
import { GameStateChangedPayload } from "src/server/serverEvents"


// MARK: GameStateManager
/**
 * Server-only match lifecycle. Publishes the current phase to SharedGameData.status.
 */
export class GameStateManager {
	private static instance: GameStateManager | null = null

	private current        : GameState | null = null
	private isTransitioning: boolean          = false
	private readonly states: Map<GameStatus, GameState>


	// MARK: constructor
	private constructor() {
		this.states = new Map<GameStatus, GameState>([
			[GameStatus.LOBBY,    new LobbyState(this)],
			[GameStatus.STARTING, new StartingState(this)],
			[GameStatus.RUNNING,  new RunningState(this)],
			[GameStatus.ENDING,   new EndingState(this)],
		])
	}


	// MARK: init
	/**
	 * Constructs the machine, registers the tick system, and enters Lobby.
	 * Subsequent calls log and return so only one machine is live.
	 */
	static init(): void {
		if (GameStateManager.instance !== null) {
			console.log("GameStateManager: init: already initialised")
			return
		}
		GameStateManager.instance = new GameStateManager()
		engine.addSystem(gameStateManagerTick)
		GameStateManager.instance.setState(GameStatus.LOBBY)
	}


	// MARK: get
	/**
	 * Returns the singleton manager. Throws if init() has not run.
	 */
	static get(): GameStateManager {
		if (GameStateManager.instance === null) {
			throw new Error("GameStateManager: get: init() has not been called")
		}
		return GameStateManager.instance
	}


	// MARK: nextState
	/**
	 * Advances to the current state's getNextStatus(). No-ops if there is no current state.
	 */
	nextState(): void {
		if (this.current === null) {
			console.error("GameStateManager: nextState: no current state")
			return
		}
		this.setState(this.current.getNextStatus())
	}


	// MARK: setState
	/**
	 * Leaves the current state and enters `status`. Same-state calls are a no-op.
	 * Nested calls from onEnter / onExit are rejected; use scheduleNextState(0) instead.
	 */
	setState(status: GameStatus): void {
		const next = this.states.get(status)
		if (next === undefined) {
			console.error("GameStateManager: setState: unknown status", status)
			return
		}
		if (this.current === next) return
		if (this.isTransitioning) {
			console.error("GameStateManager: setState: nested transition to", status)
			return
		}

		this.isTransitioning = true
		const from = this.current?.status
		try {
			this.current?.onExit()
			this.current = next
			this.publishStatus(status)
			next.onEnter()
		} finally {
			this.isTransitioning = false
		}

		// A listener may call setState; later listeners then see the newer event before this one.
		eventBus.emit<GameStateChangedPayload>(ServerEvents.GAME_STATE_CHANGED, { from, to: status })
	}


	// MARK: getStatus
	/**
	 * Returns the current phase, or Lobby before the first transition.
	 */
	getStatus(): GameStatus {
		return this.current?.status ?? GameStatus.LOBBY
	}


	// MARK: getCurrent
	/**
	 * Returns the active state instance, or null before the first transition.
	 */
	getCurrent(): GameState | null {
		return this.current
	}


	// MARK: publishStatus
	private publishStatus(status: GameStatus): void {
		const gameData = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData === null) {
			console.error("GameStateManager: publishStatus: SharedGameData missing")
			return
		}
		gameData.status = status
	}
}


// MARK: gameStateManagerTick
/** Per-tick: onUpdate, then at most one deadline-driven nextState. */
function gameStateManagerTick(dt: number): void {
	const manager = GameStateManager.get()
	manager.getCurrent()?.onUpdate(dt)

	const current = manager.getCurrent()
	if (current !== null && current.isDue(Date.now())) {
		manager.nextState()
	}
}
