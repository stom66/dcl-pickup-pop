import { engine } from "@dcl/sdk/ecs"

import { getLevelInfo } from "src/shared/bubbles"
import { ComponentManager } from "src/shared/components/componentManager"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { PlayerStatsEnum, POPS_BY_COLOR_STATS, TANKS_BY_COLOR_STATS } from "src/shared/metrics/playerStats"
import { normalizeUserId } from "src/shared/utils/userId"

import { AchievementManager } from "src/server/managers/achievementManager"
import { BubbleManager } from "src/server/managers/bubbleManager"
import { LeaderboardManager } from "src/server/managers/leaderboardManager"
import { PlayerActivityManager } from "src/server/managers/playerActivityManager"
import { PlayerPreferencesManager } from "src/server/managers/playerPreferencesManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { RewardsManager } from "src/server/managers/rewardsManager"
import { RoombaManager } from "src/server/managers/roombaManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"


/**
 * How often player storage is written. Storage writes share the server's
 * cap of 40 host calls in flight (authoritative-server skill, Server
 * Resource Limits): over it, a write silently resolves to false. A save
 * writes up to five keys per player (only the ones that changed), so
 * saves are spread out: each player at most once per `AUTOSAVE_INTERVAL`,
 * at most `MAX_SAVES_PER_TICK` players a second (20 writes in flight at
 * most), and an achievement brings a save forward to no sooner than
 * `MIN_SAVE_GAP` after the last one.
 */
export const PersistSettings = {
	/** Seconds between a player's routine saves. */
	AUTOSAVE_INTERVAL : 60,
	/** Fewest seconds between two saves of one player. */
	MIN_SAVE_GAP      : 15,
	/** Players saved per one-second tick at most. */
	MAX_SAVES_PER_TICK: 4,
} as const


type SaveTiming = {
	/** Server time of the next save. */
	nextSaveAt   : number
	/** Server time of the last save, or of joining. */
	lastSaveAt   : number
	/** Server time play time was last counted up to. */
	playCountedAt: number
}


/**
 * The one owner of the per-player entity and its stored state.
 *
 * - enter: creates the entity, then loads each store into its components
 * - checkpoint: writes each store (call when a game completes)
 * - leave: writes each store, then removes the entity
 *
 * The synced components are the live state. Storage is only a checkpoint, so
 * add new per-player stores here rather than writing storage on every change.
 */
export namespace PlayerSessionManager {

	// MARK: Vars
	const activePlayers = new Map<string, string>()
	const queues        = new Map<string, Promise<void>>()
	const timings       = new Map<string, SaveTiming>()
	/** Server time the once-a-second pass last ran. */
	let lastTickAt      = 0


	// MARK: init
	/**
	 * Starts the autosave and stats system. Call once on the server.
	 */
	export function init(): void {
		AchievementManager.init()
		AchievementManager.setOnUnlocked((userId) => saveSoon(userId))
		RewardsManager.setOnClaimed((userId) => saveSoon(userId))
		engine.addSystem(tick, undefined, 'PlayerSessionManager.tick')
	}


	// MARK: tick
	/**
	 * Once a second of wall time: raises each player's highest level, counts
	 * their play time, and saves the players whose save is due, a few at a
	 * time. The frame gap can be the whole time the server has been idle, so
	 * this pass follows the wall clock. Playtime gifts use each player's own
	 * time in the scene.
	 */
	function tick(_dt: number): void {
		const now = Date.now()
		if (now - lastTickAt < 1000) return
		lastTickAt = now

		const due: string[] = []
		for (const [key, userId] of activePlayers) {
			if (PlayerProgressManager.isReady(userId)) raiseFromProgress(userId)
			RewardsManager.accruePlay(userId)
			const timing = timings.get(key)
			if (timing && timing.nextSaveAt <= now) due.push(key)
		}

		due.sort((a, b) => (timings.get(a)?.nextSaveAt ?? 0) - (timings.get(b)?.nextSaveAt ?? 0))
		for (const key of due.slice(0, PersistSettings.MAX_SAVES_PER_TICK)) {
			const timing = timings.get(key)
			if (timing) {
				timing.lastSaveAt = now
				timing.nextSaveAt = now + PersistSettings.AUTOSAVE_INTERVAL * 1000
			}
			const userId = activePlayers.get(key)
			if (userId !== undefined) void checkpoint([userId])
		}
	}


	// MARK: raiseFromProgress
	/**
	 * Keeps stats at least as high as the saved progress shows: the level
	 * now, and, for players from before these stats existed, the all-time
	 * pops, tanks and ascensions their progress already holds.
	 */
	function raiseFromProgress(userId: string): void {
		PlayerStatsTracker.raiseTo(userId, PlayerStatsEnum.HIGHEST_LEVEL, getLevelInfo(ScoreBoard.getScore(userId)).level)

		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		let pops = 0
		POPS_BY_COLOR_STATS.forEach((stat, color) => {
			const count = stats.popsByColor?.[color] ?? 0
			pops += count
			PlayerStatsTracker.raiseTo(userId, stat, count)
		})
		TANKS_BY_COLOR_STATS.forEach((stat, color) => PlayerStatsTracker.raiseTo(userId, stat, stats.launchesByColor?.[color] ?? 0))
		PlayerStatsTracker.raiseTo(userId, PlayerStatsEnum.TANKS_BANKED, stats.tanksLaunched ?? 0)
		PlayerStatsTracker.raiseTo(userId, PlayerStatsEnum.ASCENSIONS, stats.ascensions ?? 0)
		// Rainbow pops are not in the colour tallies, so the total is only seeded from them
		const stored = PlayerStatsTracker.getAllTimeStats(userId)
		PlayerStatsTracker.raiseTo(userId, PlayerStatsEnum.POPS_COLLECTED, pops + stored[PlayerStatsEnum.POPS_RAINBOW])
	}


	// MARK: saveSoon
	/**
	 * Brings a player's next save forward, to no sooner than `MIN_SAVE_GAP`
	 * after their last one.
	 */
	function saveSoon(userId: string): void {
		const timing = timings.get(normalizeUserId(userId))
		if (!timing) return
		const soonest     = timing.lastSaveAt + PersistSettings.MIN_SAVE_GAP * 1000
		timing.nextSaveAt = Math.min(timing.nextSaveAt, Math.max(Date.now(), soonest))
	}


	// MARK: countPlayTime
	/**
	 * Adds the whole seconds played since play time was last counted.
	 */
	function countPlayTime(userId: string): void {
		const timing = timings.get(normalizeUserId(userId))
		if (!timing) return
		const seconds = Math.floor((Date.now() - timing.playCountedAt) / 1000)
		if (seconds <= 0) return
		timing.playCountedAt += seconds * 1000
		PlayerStatsTracker.increment(userId, PlayerStatsEnum.PLAY_SECONDS, seconds)
	}


	// MARK: submitToBoards
	/**
	 * Puts the player's level, ascensions and all-time pops on the
	 * leaderboards, once their stats and progress are loaded.
	 */
	function submitToBoards(userId: string): void {
		if (!PlayerStatsTracker.isLoaded(userId) || !PlayerProgressManager.isReady(userId)) return
		void LeaderboardManager.submitPlayer({
			userId,
			level     : getLevelInfo(ScoreBoard.getScore(userId)).level,
			ascensions: ComponentStore.getOrNull(PlayerBubbleStats, userId)?.ascensions ?? 0,
			pops      : PlayerStatsTracker.getAllTimeStats(userId)[PlayerStatsEnum.POPS_COLLECTED],
		})
	}


	// MARK: enqueue
	/**
	 * Runs one player's lifecycle steps in order, so a quick leave and
	 * re-enter cannot load storage before the leave has written it.
	 */
	function enqueue(
		key : string,
		work: () => Promise<void>
	): Promise<void> {
		const run = (queues.get(key) ?? Promise.resolve()).then(work).catch((error) => {
			console.error(`PlayerSessionManager: enqueue: failed for "${key}"`, error)
		})

		queues.set(key, run)
		void run.then(() => {
			if (queues.get(key) === run) queues.delete(key)
		})

		return run
	}


	// MARK: ownedRoombas
	/** Roombas per colour, read when progress is copied, so a buy during the save is kept. */
	function ownedRoombas(userId: string): () => number[] {
		return () => RoombaManager.ownedByColor(userId)
	}


	// MARK: persistStores
	async function persistStores(userId: string): Promise<void> {
		countPlayTime(userId)
		submitToBoards(userId)
		await Promise.all([
			AchievementManager.persist(userId),
			RewardsManager.persist(userId),
			PlayerActivityManager.persist(userId),
			PlayerPreferencesManager.persist(userId),
			PlayerStatsTracker.persist(userId),
			PlayerProgressManager.persist(userId, ownedRoombas(userId)),
		])
	}


	// MARK: sessionStart
	/**
	 * Creates the player entity and loads the player's stored state into it.
	 * Resolves when the stores have loaded, or have failed to.
	 */
	export function sessionStart(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key) return Promise.resolve()

		return enqueue(key, async () => {
			// A reconnect can be queued behind this player's leave. Clear the
			// departed flag only once that leave has finished saving.
			BubbleManager.noteJoined(userId)
			if (activePlayers.has(key)) return

			activePlayers.set(key, userId)
			ComponentManager.createPlayerEntity(userId)
			const now = Date.now()
			timings.set(key, { nextSaveAt: now + PersistSettings.AUTOSAVE_INTERVAL * 1000, lastSaveAt: now, playCountedAt: now })

			await Promise.all([
				PlayerActivityManager.sessionStart(userId),
				PlayerPreferencesManager.sessionStart(userId),
				PlayerStatsTracker.sessionStart(userId),
				PlayerProgressManager.sessionStart(userId),
			])
			// A wipe replaces progress during the load above. Clear the totals
			// before this visit is counted, or the boards fill back up.
			if (PlayerProgressManager.takeWiped(userId)) {
				await PlayerStatsTracker.debugReset(userId)
			}
			// Achievements wait for stats, so a first check sees the stored totals
			PlayerStatsTracker.increment(userId, PlayerStatsEnum.PLAY_SESSIONS)
			await AchievementManager.sessionStart(userId)
			await RewardsManager.sessionStart(userId)
		})
	}


	// MARK: checkpoint
	/**
	 * Writes stored state for the given players, or for everyone in the
	 * scene. Call it when a game completes.
	 */
	export async function checkpoint(userIds?: string[]): Promise<void> {
		const keys = userIds
			? userIds.map((userId) => normalizeUserId(userId))
			: Array.from(activePlayers.keys())

		await Promise.all(keys.map((key) => enqueue(key, async () => {
			const userId = activePlayers.get(key)
			if (userId === undefined) return

			await persistStores(userId)
		})))
	}


	// MARK: sessionEnd
	/**
	 * Writes the player's stored state, then removes the player entity.
	 */
	export function sessionEnd(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key) return Promise.resolve()

		return enqueue(key, async () => {
			const activeUserId = activePlayers.get(key)
			if (activeUserId === undefined) return

			countPlayTime(activeUserId)
			submitToBoards(activeUserId)
			try {
				await Promise.all([
					AchievementManager.sessionEnd(activeUserId),
					RewardsManager.sessionEnd(activeUserId),
					PlayerActivityManager.sessionEnd(activeUserId),
					PlayerPreferencesManager.sessionEnd(activeUserId),
					PlayerStatsTracker.sessionEnd(activeUserId),
					PlayerProgressManager.sessionEnd(activeUserId, ownedRoombas(activeUserId)),
				])
			} finally {
				activePlayers.delete(key)
				timings.delete(key)
				ComponentManager.removePlayerEntity(activeUserId)
			}
		})
	}


	// MARK: isActive
	/**
	 * True while the player has an entity and loaded stores.
	 */
	export function isActive(userId: string): boolean {
		return activePlayers.has(normalizeUserId(userId))
	}


	// MARK: listActive
	/**
	 * User ids in the scene right now.
	 */
	export function listActive(): string[] {
		return Array.from(activePlayers.values())
	}


	// MARK: resetWipedStats
	/**
	 * Zeroes all-time stats for players whose progress a wipe just replaced.
	 * Joins do this themselves; this covers a load that succeeded later.
	 */
	export async function resetWipedStats(): Promise<void> {
		for (const userId of activePlayers.values()) {
			if (!PlayerProgressManager.takeWiped(userId)) continue
			await PlayerStatsTracker.debugReset(userId)
		}
	}
}
