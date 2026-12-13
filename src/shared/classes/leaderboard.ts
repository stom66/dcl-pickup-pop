import { ServerBackedState } from "src/shared/storage/server.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"
import { userProfileCache } from "src/shared/utils/userProfileCache"


export type LeaderboardEntry = {
	userId     : string
	displayName: string
	score      : number
	lastUpdated: number
	rank       : number
}

export type LeaderboardScore = {
	userId         : string
	score          : number
	isNewHighscore?: boolean
}


// MARK: Leaderboard
/**
 * Ranked score list backed by one scene storage key, with one row per player.
 * Subclasses publish results to synced components.
 */
export class Leaderboard {
	protected storeName  : string
	protected recordLimit: number = 10

	private readonly backed: ServerBackedState<LeaderboardEntry[]>


	// MARK: constructor
	constructor(storeName: string) {
		this.storeName = storeName

		this.backed = new ServerBackedState<LeaderboardEntry[]>({
			key          : storeName,
			createDefault: () => [],
			normalize    : (raw) => this.cleanup(Array.isArray(raw) ? raw as LeaderboardEntry[] : []),
			onPublish    : (entries) => this.callback(entries),
		})

		void this.backed.init()
	}


	// MARK: read
	/**
	 * Returns a copy of the current entries, sorted high to low. Loads
	 * storage first when it has not been read yet.
	 */
	public async read(): Promise<LeaderboardEntry[]> {
		await this.backed.init()
		return this.backed.get().map((entry) => ({ ...entry }))
	}


	// MARK: submitScores
	/**
	 * Applies each score, then writes the cleaned result in one queued storage update.
	 * Nothing is written while the stored board cannot be read.
	 */
	public async submitScores(scores: LeaderboardScore[]): Promise<void> {
		if (scores.length === 0) return

		await this.backed.updateAsync(async (entries) => {
			const next = entries.map((entry) => ({ ...entry }))

			for (const score of scores) {
				await this.applyScore(next, score)
			}

			return next
		})
	}


	// MARK: applyScore
	/**
	 * Applies one incoming score to a working copy of the entries.
	 */
	private async applyScore(
		entries: LeaderboardEntry[],
		score  : LeaderboardScore
	): Promise<void> {
		const userKey = normalizeUserId(score.userId)
		if (!userKey || !this.isValidScore(score.score)) return

		const existing = this.cleanup(entries.filter((entry) => normalizeUserId(entry.userId) === userKey))[0]
		if (existing && !this.shouldReplace(existing, score.score)) return

		const displayName = await userProfileCache.getUserDisplayName(score.userId)

		for (let index = entries.length - 1; index >= 0; index--) {
			if (normalizeUserId(entries[index].userId) === userKey) {
				entries.splice(index, 1)
			}
		}

		entries.push({
			userId     : existing?.userId ?? score.userId,
			displayName: displayName,
			score      : score.score,
			lastUpdated: Date.now(),
			rank       : 0,
		})
	}


	// MARK: callback
	/**
	 * Override in subclasses to push results into synced components.
	 */
	protected callback(entries: LeaderboardEntry[]): void {
		console.log(`Leaderboard: callback: "${this.storeName}"`, entries)
	}


	// MARK: cleanup
	/**
	 * Drops invalid scores, keeps one row per player, sorts high to low, and
	 * caps to recordLimit. Runs on every read and write. Call it from an
	 * override that adds a filter (eg weekly).
	 */
	protected cleanup(entries: LeaderboardEntry[]): LeaderboardEntry[] {
		const byUser = new Map<string, LeaderboardEntry>()

		for (const entry of entries) {
			const userKey = normalizeUserId(entry?.userId)
			if (!userKey || !this.isValidScore(entry.score)) continue

			const current = byUser.get(userKey)
			if (
				!current
				|| this.shouldReplace(current, entry.score)
				|| (entry.score === current.score && (entry.lastUpdated ?? 0) > (current.lastUpdated ?? 0))
			) {
				byUser.set(userKey, entry)
			}
		}

		return Array.from(byUser.values())
			.sort((a, b) => b.score - a.score)
			.slice(0, this.recordLimit)
			.map((entry, index) => ({ ...entry, rank: index + 1 }))
	}


	// MARK: isValidScore
	/**
	 * Whether a score may appear on the board. Defaults to any finite number.
	 * Override to set a floor, eg `score >= 1`.
	 */
	protected isValidScore(score: number): boolean {
		return Number.isFinite(score)
	}


	// MARK: shouldReplace
	/**
	 * Whether an incoming score should replace the player's stored entry.
	 * Defaults to the player's best score wins.
	 */
	protected shouldReplace(
		existing: LeaderboardEntry,
		score   : number
	): boolean {
		return score > existing.score
	}
}
