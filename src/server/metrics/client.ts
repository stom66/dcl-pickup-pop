import { VERSION } from 'src/shared/data/version'

import { PlayerActivityManager } from 'src/server/managers/playerActivityManager'
import { isBlockedPlayer } from 'src/server/metrics/blocklist'
import { MetricHelpers } from 'src/server/metrics/helpers'
import { MetricEvents } from 'src/server/metrics/metricEvents'
import { PlayerStatsTracker } from 'src/server/metrics/playerStats'
import { Posthog } from 'src/server/metrics/posthog'


export namespace Metrics {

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
}
