import { engine } from "@dcl/sdk/ecs"

import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerStatsAllTime, PlayerStatsPerGame, PlayerStatsPerSession } from "src/shared/components/definitions/shared.playerStats"
import { PlayerStatsEnum, PlayerStatsRecord } from "src/shared/metrics/playerStats"
import { PlayerBackedState } from "src/shared/storage/player.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"

export { PlayerStatsEnum as PlayerStats, PlayerStatsRecord } from "src/shared/metrics/playerStats"


type StatsSession = {
	userId    : string
	game      : PlayerStatsRecord | undefined
	session   : PlayerStatsRecord
	stored    : PlayerStatsRecord | undefined
	earned    : PlayerStatsRecord
	hasUnsaved: boolean
	/** Changed since the components were last published. */
	needsSync : boolean
	backed    : PlayerBackedState<PlayerStatsRecord>
}


/**
 * Per-game, per-session, and all-time stats for players in the scene.
 * The synced components are the live values, published at most once per
 * `PUBLISH_INTERVAL` so a stream of pickups does not resend them every
 * tick. Storage holds all-time stats and is written at checkpoints by
 * `PlayerSessionManager`, not on every increment.
 * Does not create or remove the player entity.
 */
export namespace PlayerStatsTracker {

	// MARK: Vars
	const STORAGE_KEY      = "playerStats"
	/** Seconds between publishes of changed stats to the synced components. */
	const PUBLISH_INTERVAL = 1
	const sessions         = new Map<string, StatsSession>()
	let publishElapsed     = 0
	let onPublished        : ((userId: string) => void) | null = null


	// MARK: init
	/**
	 * Starts the system that publishes changed stats. Call once on the server.
	 */
	export function init(): void {
		engine.addSystem(publishTick, undefined, 'PlayerStatsTracker.publishTick')
	}


	// MARK: setOnPublished
	/**
	 * Called after a player's changed stats are published, so achievements
	 * can be checked against them without this module importing them.
	 */
	export function setOnPublished(listener: (userId: string) => void): void {
		onPublished = listener
	}


	// MARK: publishTick
	function publishTick(dt: number): void {
		publishElapsed += dt
		if (publishElapsed < PUBLISH_INTERVAL) return
		publishElapsed = 0

		for (const session of sessions.values()) {
			if (!session.needsSync) continue
			session.needsSync = false
			publishGameStats(session)
			publishSessionStats(session)
			publishAllTimeStats(session)
			onPublished?.(session.userId)
		}
	}


	// MARK: createEmptyStats
	function createEmptyStats(): PlayerStatsRecord {
		return Object.fromEntries(
			Object.values(PlayerStatsEnum).map((stat) => [stat, 0])
		) as PlayerStatsRecord
	}


	// MARK: normalizeStats
	function normalizeStats(raw: unknown): PlayerStatsRecord {
		const normalized = createEmptyStats()
		if (!raw || typeof raw !== "object") return normalized

		const record = raw as Record<string, unknown>
		for (const stat of Object.values(PlayerStatsEnum)) {
			const value      = record[stat]
			normalized[stat] = typeof value === "number" && Number.isFinite(value) ? value : 0
		}

		return normalized
	}


	// MARK: allTimeOf
	/**
	 * All-time stats are the stored record plus what this session earned.
	 * Until storage has been read, only this session's part is known.
	 */
	function allTimeOf(session: StatsSession): PlayerStatsRecord {
		const total = createEmptyStats()
		for (const stat of Object.values(PlayerStatsEnum)) {
			total[stat] = (session.stored?.[stat] ?? 0) + session.earned[stat]
		}
		return total
	}


	// MARK: publishGameStats
	function publishGameStats(session: StatsSession): void {
		ComponentStore.createOrReplace(PlayerStatsPerGame, session.game ? { ...session.game } : createEmptyStats(), session.userId)
	}


	// MARK: publishSessionStats
	function publishSessionStats(session: StatsSession): void {
		ComponentStore.createOrReplace(PlayerStatsPerSession, { ...session.session }, session.userId)
	}


	// MARK: publishAllTimeStats
	function publishAllTimeStats(session: StatsSession): void {
		ComponentStore.createOrReplace(PlayerStatsAllTime, allTimeOf(session), session.userId)
	}


	// MARK: createSession
	function createSession(userId: string): StatsSession {
		const session: StatsSession = {
			userId    : userId,
			game      : createEmptyStats(),
			session   : createEmptyStats(),
			stored    : undefined,
			earned    : createEmptyStats(),
			hasUnsaved: false,
			needsSync : false,
			backed    : new PlayerBackedState<PlayerStatsRecord>({
				userId       : userId,
				key          : STORAGE_KEY,
				createDefault: createEmptyStats,
				normalize    : normalizeStats,
				writeOnUpdate: false,
				onPublish    : () => {},
			}),
		}
		return session
	}


	// MARK: rememberStored
	/**
	 * Keeps the record as it was first read from storage, before this session's stats.
	 */
	function rememberStored(session: StatsSession): void {
		if (session.stored !== undefined || !session.backed.isLoaded()) return

		session.stored    = { ...session.backed.get() }
		session.needsSync = true
		publishAllTimeStats(session)
	}


	// MARK: sessionStart
	/**
	 * Starts tracking a player and loads their all-time stats. The player
	 * entity must already exist. Resolves once storage has been tried.
	 */
	export async function sessionStart(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key) return

		let session = sessions.get(key)
		if (!session) {
			session = createSession(userId)
			sessions.set(key, session)
		}

		publishGameStats(session)
		publishSessionStats(session)
		publishAllTimeStats(session)

		await session.backed.init()
		rememberStored(session)
	}


	// MARK: persist
	/**
	 * Writes the player's all-time stats to storage if they changed. If
	 * storage could not be read earlier it is read again first, and this
	 * session's stats are added to the stored record.
	 */
	export async function persist(userId: string): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) return

		if (session.hasUnsaved) {
			session.hasUnsaved = false

			await session.backed.updateAsync(async (state) => {
				if (session.stored === undefined) {
					session.stored = { ...state }
				}
				return allTimeOf(session)
			})

			if (session.stored === undefined) {
				session.hasUnsaved = true
				return
			}
			publishAllTimeStats(session)
		}

		await session.backed.persist()
	}


	// MARK: sessionEnd
	/**
	 * Writes the player's all-time stats and stops tracking them.
	 */
	export async function sessionEnd(userId: string): Promise<void> {
		const key     = normalizeUserId(userId)
		const session = sessions.get(key)
		if (!session) return

		await persist(userId)

		if (sessions.get(key) === session) {
			sessions.delete(key)
		}
	}


	// MARK: gameStart
	/**
	 * Starts per-game tracking for a player if they do not already have current game stats.
	 */
	export function gameStart(userId: string): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) return

		session.game ??= createEmptyStats()
		publishGameStats(session)
	}


	// MARK: gameEnd
	/**
	 * Clears per-game tracking for the provided players.
	 */
	export function gameEnd(playerIds: string[]): void {
		for (const playerId of playerIds) {
			const session = sessions.get(normalizeUserId(playerId))
			if (!session) continue

			session.game = undefined
			publishGameStats(session)
		}
	}


	// MARK: increment
	/**
	 * Increments per-game, per-session, and all-time stats for a player in
	 * the scene. The change is live at once and saved at the next checkpoint.
	 */
	export function increment(
		userId: string,
		stat  : PlayerStatsEnum,
		amount: number = 1
	): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) {
			console.log(`PlayerStatsTracker: increment: ignored "${stat}" for "${userId}", who has no session`)
			return
		}

		if (session.game) {
			session.game[stat] += amount
		}
		session.session[stat] += amount
		session.earned[stat]  += amount
		session.hasUnsaved     = true
		session.needsSync      = true
	}


	// MARK: raiseTo
	/**
	 * Raises a "highest" stat (eg `HIGHEST_LEVEL`) to `value` when it is
	 * higher than the all-time value. Does nothing until storage has been
	 * read, so a slow load cannot double count.
	 */
	export function raiseTo(
		userId: string,
		stat  : PlayerStatsEnum,
		value : number
	): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session || session.stored === undefined) return

		const current = allTimeOf(session)[stat]
		if (value > current) increment(userId, stat, value - current)
	}


	// MARK: isLoaded
	/**
	 * True once the player's stored all-time stats have been read.
	 */
	export function isLoaded(userId: string): boolean {
		return sessions.get(normalizeUserId(userId))?.stored !== undefined
	}


	// MARK: getSessionStats
	/**
	 * Returns the player's current session stats, or an empty record if none exist.
	 */
	export function getSessionStats(userId: string): PlayerStatsRecord {
		const session = sessions.get(normalizeUserId(userId))
		return session ? { ...session.session } : createEmptyStats()
	}


	// MARK: getGameStats
	/**
	 * Returns the player's current game stats, or an empty record if none exist.
	 */
	export function getGameStats(userId: string): PlayerStatsRecord {
		const session = sessions.get(normalizeUserId(userId))
		return session?.game ? { ...session.game } : createEmptyStats()
	}


	// MARK: debugReset
	/**
	 * Debug: zeroes this player's all-time, session and game stats and
	 * saves that. No-op until their stored stats have been read, so a wipe
	 * cannot replace a save that failed to load.
	 */
	export async function debugReset(userId: string): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session || session.stored === undefined) {
			console.log('PlayerStatsTracker: debugReset: skipped, stats not loaded', userId)
			return
		}

		const empty        = createEmptyStats()
		session.stored     = { ...empty }
		session.earned     = createEmptyStats()
		session.session    = createEmptyStats()
		session.game       = session.game ? createEmptyStats() : undefined
		session.hasUnsaved = true
		session.needsSync  = true
		await persist(userId)
		publishGameStats(session)
		publishSessionStats(session)
		publishAllTimeStats(session)
		console.log('PlayerStatsTracker: debugReset:', userId)
	}


	// MARK: getAllTimeStats
	/**
	 * Returns the player's all-time stats. While storage is still loading
	 * this holds only what the current session has earned.
	 */
	export function getAllTimeStats(userId: string): PlayerStatsRecord {
		const session = sessions.get(normalizeUserId(userId))
		return session ? allTimeOf(session) : createEmptyStats()
	}
}
