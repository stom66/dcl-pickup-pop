import { ServerBackedState } from "src/shared/storage/server.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"
import { userProfileCache } from "src/shared/utils/userProfileCache"


/** One player's row on a `PlayerBoard`. */
export type PlayerBoardRow = {
	userId     : string
	displayName: string
	level      : number
	ascensions : number
	pops       : number
	lastUpdated: number
	rank       : number
}

/** What a player submits; the board looks up their display name. */
export type PlayerBoardSubmission = Omit<PlayerBoardRow, 'displayName' | 'lastUpdated' | 'rank'>

/** Orders two rows: negative when `a` ranks above `b`. */
export type PlayerBoardOrder = (a: PlayerBoardRow, b: PlayerBoardRow) => number


// MARK: PlayerBoard
/**
 * A top-N board of players, kept in one scene storage key, one row per
 * player, holding each player's latest values (not their best). Updates
 * only change memory and publish; the owner calls `persist()` on a timer,
 * so storage is not written on every submission.
 */
export class PlayerBoard {

	private readonly backed: ServerBackedState<PlayerBoardRow[]>
	private readonly order : PlayerBoardOrder
	private readonly limit : number
	/** Bumped by `clear`, so a submit already in flight does not write the row back. */
	private generation = 0


	// MARK: constructor
	constructor(
		key      : string,
		order    : PlayerBoardOrder,
		limit    : number,
		onPublish: (rows: PlayerBoardRow[]) => void
	) {
		this.order  = order
		this.limit  = limit
		this.backed = new ServerBackedState<PlayerBoardRow[]>({
			key,
			createDefault: () => [],
			normalize    : (raw) => this.cleanup(Array.isArray(raw) ? raw as PlayerBoardRow[] : []),
			onPublish,
			writeOnUpdate: false,
		})

		void this.backed.init()
	}


	// MARK: submit
	/**
	 * Puts a player's current values on the board when they make the cut
	 * or are already on it. Skips the update when nothing would change.
	 */
	public async submit(entry: PlayerBoardSubmission): Promise<void> {
		const key  = normalizeUserId(entry.userId)
		const seen = this.generation
		if (!key || !this.backed.isLoaded() || entry.pops <= 0) return

		const rows     = this.backed.get()
		const existing = rows.find((row) => normalizeUserId(row.userId) === key)
		if (existing
			&& existing.level === entry.level
			&& existing.ascensions === entry.ascensions
			&& existing.pops === entry.pops) return

		const candidate: PlayerBoardRow = { ...entry, displayName: existing?.displayName ?? '', lastUpdated: Date.now(), rank: 0 }
		if (!existing && rows.length >= this.limit && this.order(candidate, rows[rows.length - 1]) >= 0) return

		const displayName = await userProfileCache.getUserDisplayName(entry.userId)
		if (seen !== this.generation) return

		await this.backed.updateAsync(async (current) => {
			if (seen !== this.generation) return current
			const next = current.filter((row) => normalizeUserId(row.userId) !== key)
			next.push({ ...candidate, displayName: displayName || candidate.displayName })
			return next
		})
	}


	// MARK: clear
	/**
	 * Drops every row and writes the empty board.
	 */
	public async clear(): Promise<void> {
		this.generation += 1
		await this.backed.updateAsync(async () => [])
		await this.persist()
	}


	// MARK: persist
	/**
	 * Writes the board to storage if it changed since the last write.
	 */
	public persist(): Promise<void> {
		return this.backed.persist()
	}


	// MARK: cleanup
	/**
	 * Drops bad rows, keeps one per player, sorts, caps and numbers them.
	 */
	private cleanup(rows: PlayerBoardRow[]): PlayerBoardRow[] {
		const byUser = new Map<string, PlayerBoardRow>()
		for (const row of rows) {
			const key = normalizeUserId(row?.userId)
			if (!key || !Number.isFinite(row.pops) || row.pops <= 0) continue

			const clean: PlayerBoardRow = {
				userId     : row.userId,
				displayName: typeof row.displayName === 'string' ? row.displayName : '',
				level      : Number.isFinite(row.level) ? Math.max(1, Math.floor(row.level)) : 1,
				ascensions : Number.isFinite(row.ascensions) ? Math.max(0, Math.floor(row.ascensions)) : 0,
				pops       : Math.floor(row.pops),
				lastUpdated: Number.isFinite(row.lastUpdated) ? row.lastUpdated : 0,
				rank       : 0,
			}
			const current = byUser.get(key)
			if (!current || clean.lastUpdated >= current.lastUpdated) byUser.set(key, clean)
		}

		return Array.from(byUser.values())
			.sort(this.order)
			.slice(0, this.limit)
			.map((row, index) => ({ ...row, rank: index + 1 }))
	}
}
