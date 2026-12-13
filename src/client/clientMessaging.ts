import { GameStatus } from 'src/shared/enums'
import { MessageType, net } from 'src/shared/net'
import { PlayerPreferencesState } from 'src/shared/playerPreferences'
import { RequestGameStateNextPayload, RequestGameStateSetPayload, RequestPlayerPreferencesUpdatePayload, RequestPlayerScoreChangePayload } from 'src/shared/types/shared-types'


export namespace ClientMessaging {

	// MARK: requestGameStateNext
	/**
	 * Asks the server to advance the match lifecycle to the next phase.
	 */
	export function requestGameStateNext(): void {
		console.log('ClientMessaging: requestGameStateNext')

		const payload: RequestGameStateNextPayload = {}
		net.send(MessageType.REQUEST_GAME_STATE_NEXT, payload)
	}


	// MARK: requestGameStateSet
	/**
	 * Asks the server to jump the match lifecycle to `status`.
	 */
	export function requestGameStateSet(status: GameStatus): void {
		console.log('ClientMessaging: requestGameStateSet: status', status)

		const payload: RequestGameStateSetPayload = {
			status,
		}
		net.send(MessageType.REQUEST_GAME_STATE_SET, payload)
	}


	// MARK: requestPlayerPreferencesUpdate
	/**
	 * Asks the server to save the local player's Settings menu choices.
	 */
	export function requestPlayerPreferencesUpdate(preferences: PlayerPreferencesState): void {
		console.log('ClientMessaging: requestPlayerPreferencesUpdate', preferences)

		const payload: RequestPlayerPreferencesUpdatePayload = { ...preferences }
		net.send(MessageType.REQUEST_PLAYER_PREFERENCES_UPDATE, payload)
	}


	// MARK: requestPlayerScoreChange
	/**
	 * Asks the server to apply a score delta for the local player.
	 * Defaults to +1 when no delta is provided.
	 */
	export function requestPlayerScoreChange(delta: number = 1): void {
		console.log('ClientMessaging: requestPlayerScoreChange: delta', delta)

		const payload: RequestPlayerScoreChangePayload = {
			delta,
		}
		net.send(MessageType.REQUEST_PLAYER_SCORE_CHANGE, payload)
	}
}
