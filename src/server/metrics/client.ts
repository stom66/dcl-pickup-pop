import { VERSION } from 'src/shared/data/version'
import { PlayerStatsEnum } from 'src/shared/metrics/playerStats'

import { PlayerActivityManager } from 'src/server/managers/playerActivityManager'
import { isBlockedPlayer } from 'src/server/metrics/blocklist'
import { GameEntryType as GameEntryKind, GameMetrics } from 'src/server/metrics/gameMetrics'
import { MetricHelpers } from 'src/server/metrics/helpers'
import { MetricEvents } from 'src/server/metrics/metricEvents'
import { PlayerStatsTracker } from 'src/server/metrics/playerStats'
import { Posthog } from 'src/server/metrics/posthog'


export namespace Metrics {

	export type GameEntryType = GameEntryKind


	// MARK: init
	/**
	 * Loads PostHog. Await before registering player lifecycle callbacks.
	 */
	export async function init(): Promise<void> {
		console.log('Metrics: init()')
		await Posthog.init()
	}


	// MARK: identifyPlayer
	/**
	 * Writes person properties from activity + all-time stats.
	 */
	export function identifyPlayer(
		userId     : string,
		displayName?: string
	): void {
		if (isBlockedPlayer(userId)) return

		const activity = PlayerActivityManager.get(userId)

		Posthog.identify(MetricHelpers.userDistinctId(userId), {
			$set_once: {
				walletAddress : userId,
				firstPlayedAt : activity.firstPlayedAt,
			},
			$set: {
				...(displayName ? { displayName } : {}),
				dataVersion      : activity.dataVersion || VERSION,
				lastPlayedAt     : activity.lastPlayedAt,
				daysPlayed       : activity.daysPlayed,
				currentPlayStreak: activity.currentPlayStreak,
				longestPlayStreak: activity.longestPlayStreak,
				sessionsPlayed   : activity.sessionsPlayed,
				...MetricHelpers.prefixedStats('allTime', PlayerStatsTracker.getAllTimeStats(userId)),
			}
		})
	}


	// MARK: incrementPlayerStat
	/**
	 * Increments a player stat across game, session, and all-time trackers.
	 */
	export function incrementPlayerStat(
		userId: string,
		stat  : PlayerStatsEnum,
		amount: number = 1
	): void {
		GameMetrics.incrementPlayerStat(userId, stat, amount)
	}


	// MARK: sessionStart
	/**
	 * Starts a metrics session and identifies the player. Call it after
	 * `PlayerSessionManager.sessionStart` so activity and stats are loaded.
	 */
	export function sessionStart(
		userId     : string,
		displayName: string
	) {
		if (MetricHelpers.hasSession(userId)) return
		if (isBlockedPlayer(userId)) return

		MetricHelpers.setSessionStart(userId, Date.now())

		trackSceneJoined(userId, displayName)
	}


	// MARK: sessionEnd
	/**
	 * Ends a metrics session and writes leave + all-time identify events.
	 * Call it before `PlayerSessionManager.sessionEnd` clears the player's stats.
	 */
	export function sessionEnd(userId: string): void {
		if (isBlockedPlayer(userId)) return

		const startTimestamp = MetricHelpers.getSessionStart(userId)
		if (!startTimestamp) {
			return
		}

		const durationMs = Date.now() - startTimestamp
		const stats      = MetricHelpers.playerStatsPayload(userId)
		trackSceneLeft(userId, durationMs, stats)
		updateAllTimePlayerStats(userId)

		MetricHelpers.clearSession(userId)
	}


	// MARK: trackSceneJoined
	/**
	 * Captures a scene-join event and identifies the player.
	 */
	export function trackSceneJoined(
		userId     : string,
		displayName: string
	) {
		if (isBlockedPlayer(userId)) return

		identifyPlayer(userId, displayName)

		Posthog.capture(MetricHelpers.userDistinctId(userId), MetricEvents.PLAYER_SCENE_JOINED, {
			version              : VERSION,
			sessionStartTimestamp: MetricHelpers.getSessionStart(userId)
		})

		console.log('Metrics: trackSceneJoined: userId', userId, 'displayName', displayName)
	}


	// MARK: trackSceneLeft
	/**
	 * Captures a scene-leave event with session duration and stats.
	 */
	export function trackSceneLeft(
		userId      : string,
		durationMs  : number,
		playerStats?: Record<string, number>
	) {
		if (isBlockedPlayer(userId)) return

		identifyPlayer(userId)

		Posthog.capture(MetricHelpers.userDistinctId(userId), MetricEvents.PLAYER_SCENE_LEFT, {
			version              : VERSION,
			durationMs           : durationMs,
			sessionStartTimestamp: MetricHelpers.getSessionStart(userId),
			...playerStats,
		})

		console.log('Metrics: trackSceneLeft: userId', userId, 'durationMs', durationMs, 'playerStats', playerStats)
	}


	// MARK: updateAllTimePlayerStats
	/**
	 * Re-identifies the player so all-time person properties stay current.
	 */
	export function updateAllTimePlayerStats(userId: string): void {
		if (isBlockedPlayer(userId)) return

		identifyPlayer(userId)

		console.log('Metrics: updateAllTimePlayerStats: userId', userId)
	}


	// MARK: trackPlayerEnteredGame
	/**
	 * Forwards a player-entered-game event to GameMetrics.
	 */
	export function trackPlayerEnteredGame(
		userId       : string,
		gameStartTime: number,
		entryType    : GameEntryType
	) {
		GameMetrics.trackPlayerEnteredGame(userId, gameStartTime, entryType)
	}


	// MARK: trackGameWon
	/**
	 * Forwards a player-won event to GameMetrics.
	 */
	export function trackGameWon(
		userId       : string,
		gameStartTime: number
	) {
		GameMetrics.trackGameWon(userId, gameStartTime)
	}


	// MARK: trackGameNotWon
	/**
	 * Forwards a player-did-not-win event to GameMetrics.
	 */
	export function trackGameNotWon(
		userId       : string,
		gameStartTime: number
	) {
		GameMetrics.trackGameNotWon(userId, gameStartTime)
	}


	// MARK: trackGameAborted
	/**
	 * Forwards a game-aborted event to GameMetrics.
	 */
	export function trackGameAborted(
		gameStartTime: number,
		playerIds    : string[]
	) {
		GameMetrics.trackGameAborted(gameStartTime, playerIds)
	}


	// MARK: trackGameCreated
	/**
	 * Forwards a game-created event to GameMetrics.
	 */
	export function trackGameCreated(
		userId       : string,
		gameStartTime: number,
	) {
		GameMetrics.trackGameCreated(userId, gameStartTime)
	}


	// MARK: trackGameStarted
	/**
	 * Forwards a game-started event to GameMetrics.
	 */
	export function trackGameStarted(
		gameStartTime: number,
		playerIds    : string[]
	) {
		GameMetrics.trackGameStarted(gameStartTime, playerIds)
	}


	// MARK: trackGameEnded
	/**
	 * Forwards a game-ended event to GameMetrics.
	 */
	export function trackGameEnded(
		gameStartTime: number,
		playerIds    : string[],
		winnerUserId : string | undefined
	) {
		GameMetrics.trackGameEnded(gameStartTime, playerIds, winnerUserId)
	}
}
