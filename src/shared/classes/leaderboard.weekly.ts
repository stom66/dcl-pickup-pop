import { Leaderboard, LeaderboardEntry } from "src/shared/classes/leaderboard"
import { ComponentStore } from "src/shared/components/componentStore"
import { LeaderboardWeekly as LeaderboardWeeklyComponent } from "src/shared/components/definitions/shared.leaderboard"


// MARK: LeaderboardWeekly
/**
 * Weekly leaderboard. Drops entries whose lastUpdated falls outside the current ISO week.
 */
export class LeaderboardWeekly extends Leaderboard {


	// MARK: constructor
	/**
	 * `storeName` is the scene storage key. Pass one to keep a separate board.
	 */
	constructor(storeName: string = 'weekly') {
		super(storeName)
	}


	// MARK: cleanup
	/**
	 * Drops entries not set in the current week, then sorts/caps via the base cleanup.
	 */
	protected cleanup(entries: LeaderboardEntry[]): LeaderboardEntry[] {
		const currentWeek  = this.weekKey(Date.now())
		const thisWeekOnly = entries.filter((entry) => this.weekKey(entry.lastUpdated) === currentWeek)

		return super.cleanup(thisWeekOnly)
	}


	// MARK: weekKey
	/**
	 * Returns a stable ISO 8601 week identifier ("<isoYear>-<week>") for a timestamp.
	 */
	private weekKey(timestamp: number): string {
		const target = new Date(Date.UTC(
			new Date(timestamp).getUTCFullYear(),
			new Date(timestamp).getUTCMonth(),
			new Date(timestamp).getUTCDate()
		))

		const dayOffset = (target.getUTCDay() + 6) % 7
		target.setUTCDate(target.getUTCDate() - dayOffset + 3)

		const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4))
		const firstOffset   = (firstThursday.getUTCDay() + 6) % 7
		firstThursday.setUTCDate(firstThursday.getUTCDate() - firstOffset + 3)

		const msPerWeek = 7 * 24 * 60 * 60 * 1000
		const week      = 1 + Math.round((target.getTime() - firstThursday.getTime()) / msPerWeek)

		return `${target.getUTCFullYear()}-${week}`
	}


	// MARK: callback
	protected callback(entries: LeaderboardEntry[]): void {
		console.log(`LeaderboardWeekly: callback: "${this.storeName}"`, entries)
		ComponentStore.createOrReplace(LeaderboardWeeklyComponent, {
			scores: entries.map(({ userId, displayName, score, rank }) => ({
				userId,
				displayName,
				score,
				rank,
			})),
		})
	}
}
