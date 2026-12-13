import { Leaderboard, LeaderboardEntry, LeaderboardScore } from "src/shared/classes/leaderboard"
import { LeaderboardAllTime } from "src/shared/classes/leaderboard.allTime"
import { LeaderboardWeekly } from "src/shared/classes/leaderboard.weekly"


export namespace LeaderboardManager {

	const leaderboards: { [key: string]: Leaderboard } = {}


	// MARK: init
	/**
	 * Creates scene Storage-backed leaderboard instances and seeds synced components.
	 */
	export function init(): void {
		leaderboards.alltime = new LeaderboardAllTime()
		leaderboards.weekly  = new LeaderboardWeekly()
	}


	// MARK: submitScores
	/**
	 * Submits scores to a named leaderboard (`alltime` or `weekly`).
	 */
	export async function submitScores(
		boardName: string,
		scores   : LeaderboardScore[]
	): Promise<void> {
		const board = leaderboards[boardName]
		if (!board) {
			console.error(`LeaderboardManager: submitScores: unknown board "${boardName}"`)
			return
		}
		await board.submitScores(scores)
	}


	// MARK: getLeaderboardAllTime
	/**
	 * Returns the all-time leaderboard entries held in memory.
	 */
	export async function getLeaderboardAllTime(): Promise<LeaderboardEntry[]> {
		return await leaderboards.alltime.read()
	}


	// MARK: getLeaderboardWeekly
	/**
	 * Returns the weekly leaderboard entries held in memory.
	 */
	export async function getLeaderboardWeekly(): Promise<LeaderboardEntry[]> {
		return await leaderboards.weekly.read()
	}
}
