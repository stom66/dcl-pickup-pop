import { ComponentStore } from 'src/shared/components/componentStore'
import { ServerData } from 'src/shared/components/definitions/server.data'
import { isAdmin } from 'src/shared/data/admins'
import { GameStatus } from 'src/shared/enums'
import { MessageType, net } from 'src/shared/net'
import { IS_DEV } from 'src/shared/settings'
import { RequestGameStateSetPayload, RequestPlayerPreferencesUpdatePayload, RequestPlayerScoreChangePayload } from 'src/shared/types/shared-types'

import { GameStateManager } from 'src/server/gameStates/gameStateManager'
import { PlayerPreferencesManager } from 'src/server/managers/playerPreferencesManager'
import { ScoreBoard } from 'src/server/managers/scoreBoard'


export namespace serverHandler {


	// MARK: getUserId
	function getUserId(context: any): string {
		return typeof context?.from === 'string' ? context.from : ''
	}


	// MARK: init
	/**
	 * Binds authoritative net-message handlers.
	 */
	export function init() {
		net.onMessage(MessageType.REQUEST_GAME_STATE_NEXT, (_data, context) => {
			handleRequestGameStateNext(context)
		})
		net.onMessage(MessageType.REQUEST_GAME_STATE_SET, (data, context) => {
			handleRequestGameStateSet(data, context)
		})
		net.onMessage(MessageType.REQUEST_PLAYER_PREFERENCES_UPDATE, (data, context) => {
			handleRequestPlayerPreferencesUpdate(data, context)
		})
		net.onMessage(MessageType.REQUEST_PLAYER_SCORE_CHANGE, (data, context) => {
			handleRequestPlayerScoreChange(data, context)
		})
	}


	// MARK: assertDebugRequest
	/**
	 * Debug-only game-state requests. Rejects missing senders. Outside
	 * development, only wallets in `src/shared/data/admins.ts` are allowed.
	 */
	function assertDebugRequest(
		context     : any,
		functionName: string
	): boolean {
		const userId = getUserId(context)
		if (!userId) {
			console.error(`serverHandler: ${functionName}: missing sender`)
			return false
		}
		if (!IS_DEV && !isAdmin(userId)) {
			console.log(`serverHandler: ${functionName}: ignored, sender is not an admin`, userId)
			return false
		}
		return true
	}


	// MARK: handleRequestGameStateNext
	/**
	 * Advances the match lifecycle. Debug-only.
	 */
	export function handleRequestGameStateNext(context: any) {
		if (!assertDebugRequest(context, 'handleRequestGameStateNext')) return

		const manager = GameStateManager.get()
		manager.nextState()
		console.log('serverHandler: handleRequestGameStateNext: status', manager.getStatus())
	}


	// MARK: handleRequestGameStateSet
	/**
	 * Jumps the match lifecycle to `data.status`. Debug-only.
	 */
	export function handleRequestGameStateSet(
		data   : RequestGameStateSetPayload,
		context: any
	) {
		if (!assertDebugRequest(context, 'handleRequestGameStateSet')) return

		const status = data?.status
		if (!Object.values(GameStatus).includes(status)) {
			console.error('serverHandler: handleRequestGameStateSet: invalid status', status)
			return
		}

		const manager = GameStateManager.get()
		manager.setState(status)
		console.log('serverHandler: handleRequestGameStateSet: status', manager.getStatus())
	}


	// MARK: handleRequestPlayerPreferencesUpdate
	/**
	 * Saves the sender's Settings menu choices. Trust only `context.from`:
	 * a player can change only their own preferences.
	 */
	export function handleRequestPlayerPreferencesUpdate(
		data   : RequestPlayerPreferencesUpdatePayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestPlayerPreferencesUpdate: missing sender')
			return
		}

		PlayerPreferencesManager.update(userId, data)
	}


	// MARK: handleRequestPlayerScoreChange
	/**
	 * Applies a client-requested score delta. Trust only `context.from`.
	 *
	 * PROJECT HOOK: replace this structural check with gameplay validation
	 * (earned points, anti-cheat, rate limits) before accepting the change.
	 */
	export function handleRequestPlayerScoreChange(
		data   : RequestPlayerScoreChangePayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestPlayerScoreChange: missing sender')
			return
		}

		const delta = data?.delta
		if (typeof delta !== 'number' || !Number.isInteger(delta)) {
			console.error('serverHandler: handleRequestPlayerScoreChange: invalid delta', delta)
			return
		}

		// PROJECT HOOK: authenticate that this score change is valid for the current game.
		const next = ScoreBoard.applyDelta(userId, delta)
		if (next === null) return

		const serverData = ComponentStore.getMutableOrNull(ServerData)
		if (serverData !== null) {
			serverData.internalCounter += 1
		}

		console.log('serverHandler: handleRequestPlayerScoreChange: userId', userId, 'delta', delta, 'score', next)
	}
}
