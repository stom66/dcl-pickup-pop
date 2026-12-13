import { PlayerStatsEnum, PlayerStatsRecord } from 'src/shared/metrics/playerStats'
import { normalizeUserId } from 'src/shared/utils/userId'

import { PlayerStatsTracker } from 'src/server/metrics/playerStats'


/**
 * Shared metric payload helpers. Stable — do not add game-specific events here.
 */
export namespace MetricHelpers {

	const sessions = new Map<string, number>()


	// MARK: userDistinctId
	/**
	 * PostHog distinct id for a player wallet. The wallet is case-folded so
	 * one player is always one PostHog person.
	 */
	export function userDistinctId(userId: string): string {
		return `user_${normalizeUserId(userId)}`
	}


	// MARK: gameDistinctId
	/**
	 * PostHog distinct id for a game instance.
	 */
	export function gameDistinctId(gameStartTime: number): string {
		return `game_${gameStartTime}`
	}


	// MARK: setSessionStart
	/**
	 * Records when the player's current scene session began.
	 */
	export function setSessionStart(
		userId   : string,
		startedAt: number
	): void {
		sessions.set(normalizeUserId(userId), startedAt)
	}


	// MARK: getSessionStart
	/**
	 * Returns the player's current session start timestamp, if any.
	 */
	export function getSessionStart(userId: string): number | undefined {
		return sessions.get(normalizeUserId(userId))
	}


	// MARK: clearSession
	/**
	 * Drops the in-memory session start timestamp for a player.
	 */
	export function clearSession(userId: string): void {
		sessions.delete(normalizeUserId(userId))
	}


	// MARK: hasSession
	/**
	 * True when the player already has an active metrics session.
	 */
	export function hasSession(userId: string): boolean {
		return sessions.has(normalizeUserId(userId))
	}


	// MARK: capitalizeStatName
	function capitalizeStatName(stat: PlayerStatsEnum): string {
		return `${stat.charAt(0).toUpperCase()}${stat.slice(1)}`
	}


	// MARK: prefixedStats
	/**
	 * Flattens a stats record into `{ prefixStatName: value }` properties.
	 */
	export function prefixedStats(
		prefix: string,
		stats : PlayerStatsRecord
	): Record<string, number> {
		return Object.fromEntries(
			Object.values(PlayerStatsEnum).map((stat) => [`${prefix}${capitalizeStatName(stat)}`, stats[stat]])
		)
	}


	// MARK: playerStatsPayload
	/**
	 * Combined game, session, and all-time stats for a capture payload.
	 */
	export function playerStatsPayload(userId: string): Record<string, number> {
		return {
			...prefixedStats('game', PlayerStatsTracker.getGameStats(userId)),
			...prefixedStats('session', PlayerStatsTracker.getSessionStats(userId)),
			...prefixedStats('allTime', PlayerStatsTracker.getAllTimeStats(userId)),
		}
	}
}
