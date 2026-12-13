import { Leaderboard, LeaderboardEntry } from "src/shared/classes/leaderboard"
import { ComponentStore } from "src/shared/components/componentStore"
import { LeaderboardAllTime as LeaderboardAllTimeComponent } from "src/shared/components/definitions/shared.leaderboard"


// MARK: LeaderboardAllTime
/**
 * All-time leaderboard. A score is only replaced when it beats the player's stored best.
 */
export class LeaderboardAllTime extends Leaderboard {


	// MARK: constructor
	/**
	 * `storeName` is the scene storage key. Pass one to keep a separate board.
	 */
	constructor(storeName: string = 'alltime') {
		super(storeName)
	}


	// MARK: callback
	protected callback(entries: LeaderboardEntry[]): void {
		console.log(`LeaderboardAllTime: callback: "${this.storeName}"`, entries)
		ComponentStore.createOrReplace(LeaderboardAllTimeComponent, {
			scores: entries.map(({ userId, displayName, score, rank }) => ({
				userId,
				displayName,
				score,
				rank,
			})),
		})
	}
}
