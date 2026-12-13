import { VERSION } from 'src/shared/data/version'
import { PlayerStatsEnum } from 'src/shared/metrics/playerStats'

import { isBlockedPlayer } from 'src/server/metrics/blocklist'
import { MetricHelpers } from 'src/server/metrics/helpers'
import { MetricEvents } from 'src/server/metrics/metricEvents'
import { PlayerStatsTracker } from 'src/server/metrics/playerStats'
import { Posthog } from 'src/server/metrics/posthog'


export type GameEntryType = 'created' | 'joined'


/**
 * PROJECT FILE — game-specific metric calls.
 * Add new game events here. Do not edit posthog.ts to add events.
 */
export namespace GameMetrics {

	// MARK: incrementPlayerStat
	/**
	 * Increments a player stat on the authoritative tracker.
	 */
	export function incrementPlayerStat(
		userId: string,
		stat  : PlayerStatsEnum,
		amount: number = 1
	): void {
		PlayerStatsTracker.increment(userId, stat, amount)
	}


	// MARK: trackPlayerEnteredGame
	/**
	 * Starts per-game tracking and captures a player-joined-game event.
	 */
	export function trackPlayerEnteredGame(
		userId       : string,
		gameStartTime: number,
		entryType    : GameEntryType
	) {
		if (isBlockedPlayer(userId)) return

		PlayerStatsTracker.gameStart(userId)
		incrementPlayerStat(userId, PlayerStatsEnum.GAMES_PLAYED)

		if (entryType === 'created') {
			incrementPlayerStat(userId, PlayerStatsEnum.GAMES_CREATED)
		}

		Posthog.capture(MetricHelpers.userDistinctId(userId), MetricEvents.PLAYER_GAME_JOINED, {
			version              : VERSION,
			gameId               : MetricHelpers.gameDistinctId(gameStartTime),
			gameStartTime        : gameStartTime,
			entry_type           : entryType,
			sessionStartTimestamp: MetricHelpers.getSessionStart(userId),
			...MetricHelpers.playerStatsPayload(userId),
		})

		console.log('GameMetrics: trackPlayerEnteredGame: userId', userId, 'gameStartTime', gameStartTime, 'entryType', entryType)
	}


	// MARK: trackGameWon
	/**
	 * Increments games-won and captures a player-won event.
	 */
	export function trackGameWon(
		userId       : string,
		gameStartTime: number
	) {
		if (isBlockedPlayer(userId)) return

		incrementPlayerStat(userId, PlayerStatsEnum.GAMES_WON)

		Posthog.capture(MetricHelpers.userDistinctId(userId), MetricEvents.PLAYER_GAME_WON, {
			version              : VERSION,
			gameId               : MetricHelpers.gameDistinctId(gameStartTime),
			sessionStartTimestamp: MetricHelpers.getSessionStart(userId),
			...MetricHelpers.playerStatsPayload(userId),
		})

		console.log('GameMetrics: trackGameWon: userId', userId, 'gameStartTime', gameStartTime)
	}


	// MARK: trackGameNotWon
	/**
	 * Captures a player-did-not-win event.
	 */
	export function trackGameNotWon(
		userId       : string,
		gameStartTime: number
	) {
		if (isBlockedPlayer(userId)) return

		Posthog.capture(MetricHelpers.userDistinctId(userId), MetricEvents.PLAYER_GAME_NOT_WON, {
			version              : VERSION,
			gameId               : MetricHelpers.gameDistinctId(gameStartTime),
			sessionStartTimestamp: MetricHelpers.getSessionStart(userId),
			...MetricHelpers.playerStatsPayload(userId),
		})

		console.log('GameMetrics: trackGameNotWon: userId', userId, 'gameStartTime', gameStartTime)
	}


	// MARK: trackGameAborted
	/**
	 * Captures a game-aborted event and clears per-game stats.
	 */
	export function trackGameAborted(
		gameStartTime: number,
		playerIds    : string[]
	) {
		const gameId = MetricHelpers.gameDistinctId(gameStartTime)
		Posthog.capture(gameId, MetricEvents.GAME_ABORTED, {
			version    : VERSION,
			playerCount: playerIds.length,
			playerIds  : playerIds
		})
		PlayerStatsTracker.gameEnd(playerIds)

		console.log('GameMetrics: trackGameAborted: gameId', gameId, 'gameStartTime', gameStartTime, 'playerCount', playerIds.length)
	}


	// MARK: trackGameCreated
	/**
	 * Captures a game-created event.
	 */
	export function trackGameCreated(
		userId       : string,
		gameStartTime: number,
	) {
		const gameId = MetricHelpers.gameDistinctId(gameStartTime)
		Posthog.capture(gameId, MetricEvents.GAME_CREATED, {
			version        : VERSION,
			gameStartTime  : gameStartTime,
			createdByUserId: isBlockedPlayer(userId) ? undefined : userId,
		})

		console.log('GameMetrics: trackGameCreated: gameId', gameId, 'gameStartTime', gameStartTime, 'userId', userId)
	}


	// MARK: trackGameStarted
	/**
	 * Captures a game-started event.
	 */
	export function trackGameStarted(
		gameStartTime: number,
		playerIds    : string[]
	) {
		const gameId = MetricHelpers.gameDistinctId(gameStartTime)
		Posthog.capture(gameId, MetricEvents.GAME_STARTED, {
			version    : VERSION,
			playerCount: playerIds.length,
			playerIds  : playerIds
		})

		console.log('GameMetrics: trackGameStarted: gameId', gameId, 'gameStartTime', gameStartTime, 'playerCount', playerIds.length)
	}


	// MARK: trackGameEnded
	/**
	 * Captures a game-ended event and clears per-game stats.
	 */
	export function trackGameEnded(
		gameStartTime: number,
		playerIds    : string[],
		winnerUserId : string | undefined
	) {
		const gameId = MetricHelpers.gameDistinctId(gameStartTime)
		Posthog.capture(gameId, MetricEvents.GAME_ENDED, {
			version     : VERSION,
			playerCount : playerIds.length,
			playerIds   : playerIds,
			winnerUserId: winnerUserId
		})
		PlayerStatsTracker.gameEnd(playerIds)

		console.log('GameMetrics: trackGameEnded: gameId', gameId, 'gameStartTime', gameStartTime, 'playerCount', playerIds.length, 'winnerUserId', winnerUserId)
	}
}
