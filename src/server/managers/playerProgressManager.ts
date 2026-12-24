import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { createAscendedProgress, createDefaultPlayerProgress, normalizePlayerProgress, PlayerProgressState, samePlayerProgress } from "src/shared/playerProgress"
import { PlayerBackedState } from "src/shared/storage/player.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"

import { ProgressReset } from "src/server/managers/progressReset"
import { ScoreBoard } from "src/server/managers/scoreBoard"


type ProgressSession = {
	userId: string
	backed: PlayerBackedState<PlayerProgressState>
}


/**
 * Per-player score, upgrades, backpack, tanks and Roomba count. The synced
 * `PlayerBubbleStats` component and the scoreboard are the live values.
 * Storage is written at checkpoints by `PlayerSessionManager`.
 * Does not create or remove the player entity.
 */
export namespace PlayerProgressManager {

	const STORAGE_KEY = 'playerProgress'
	const sessions    = new Map<string, ProgressSession>()
	/** Players whose loaded save was behind `ProgressReset` and has been replaced. */
	const wiped       = new Set<string>()
	let onReady       : ((userId: string) => void) | null = null


	// MARK: setOnReady
	/**
	 * Called once, when a player's saved progress has just been loaded.
	 * Used to put their Roombas back without this module importing the
	 * Roomba manager.
	 */
	export function setOnReady(listener: (userId: string) => void): void {
		onReady = listener
	}


	// MARK: createSession
	function createSession(userId: string): ProgressSession {
		const key = normalizeUserId(userId)
		const session: ProgressSession = {
			userId,
			backed: undefined as unknown as PlayerBackedState<PlayerProgressState>,
		}
		session.backed = new PlayerBackedState<PlayerProgressState>({
			userId,
			key          : STORAGE_KEY,
			createDefault: createDefaultPlayerProgress,
			normalize    : normalizePlayerProgress,
			writeOnUpdate: false,
			// A leave can delete this session while a read is still in flight.
			// Publishing then would write over the next visit's entity.
			onPublish    : (state) => {
				if (sessions.get(key) !== session) return
				// A save from before the latest wipe is replaced before anyone sees it.
				if (state.resetEpoch < ProgressReset.current()) return
				publish(userId, state)
			},
		})
		return session
	}


	// MARK: publish
	/**
	 * Writes loaded progress onto the live component and scoreboard.
	 * Keeps a debug reach bonus already on the component. Skips the write
	 * when the player entity is already gone, so a late publish cannot
	 * recreate a scoreboard entry for someone who left.
	 */
	function publish(
		userId: string,
		state : PlayerProgressState
	): void {
		const current = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (current === null) {
			console.error('PlayerProgressManager: publish: no player entity, skipping', userId)
			return
		}

		ComponentStore.createOrReplace(PlayerBubbleStats, {
			reachBonus        : current.reachBonus ?? 0,
			reachRank         : state.reachRank,
			speedRank         : state.speedRank,
			pulseRadiusRank   : state.pulseRadiusRank,
			pulseCooldownRank : state.pulseCooldownRank,
			zoopCooldownRank  : state.zoopCooldownRank,
			backpackRank      : state.backpackRank,
			depositRangeRank  : state.depositRangeRank,
			ownsPulse         : state.ownsPulse,
			ownsMortar        : state.ownsMortar,
			mortarCooldownRank: state.mortarCooldownRank,
			roombaSpeedRank   : state.roombaSpeedRank,
			roombaLights      : state.roombaLights,
			carried           : state.carried,
			tankFill          : state.tankFill,
			tanksLaunched     : state.tanksLaunched,
			popsByColor       : state.popsByColor,
			unlockedColors    : state.unlockedColors,
			launchesByColor   : state.launchesByColor,
			pipesOn           : state.pipesOn,
			pipeHeld          : state.pipeHeld,
			ascensions        : state.ascensions,
			perks             : state.perks,
			weatherUsed       : state.weatherUsed,
			unlockGifts       : state.unlockGifts,
		}, userId)
		ScoreBoard.setScore(userId, state.score)
	}


	// MARK: readLive
	/**
	 * Progress as it is right now on the component and scoreboard, or null
	 * when the player entity is gone.
	 */
	function readLive(
		userId : string,
		roombas: number[]
	): PlayerProgressState | null {
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return null

		return normalizePlayerProgress({
			resetEpoch        : 0,
			score             : ScoreBoard.getScore(userId),
			roombasByColor    : roombas,
			reachRank         : stats.reachRank,
			speedRank         : stats.speedRank,
			pulseRadiusRank   : stats.pulseRadiusRank,
			pulseCooldownRank : stats.pulseCooldownRank,
			zoopCooldownRank  : stats.zoopCooldownRank,
			backpackRank      : stats.backpackRank,
			depositRangeRank  : stats.depositRangeRank,
			ownsPulse         : stats.ownsPulse,
			ownsMortar        : stats.ownsMortar,
			mortarCooldownRank: stats.mortarCooldownRank,
			roombaSpeedRank   : stats.roombaSpeedRank,
			roombaLights      : stats.roombaLights,
			carried           : stats.carried,
			tankFill          : stats.tankFill,
			tanksLaunched     : stats.tanksLaunched,
			popsByColor       : stats.popsByColor,
			unlockedColors    : stats.unlockedColors,
			launchesByColor   : stats.launchesByColor,
			pipesOn           : stats.pipesOn,
			pipeHeld          : stats.pipeHeld,
			ascensions        : stats.ascensions,
			perks             : stats.perks,
			weatherUsed       : stats.weatherUsed,
			unlockGifts       : stats.unlockGifts,
		})
	}


	// MARK: notifyReady
	function notifyReady(userId: string): void {
		const state = sessions.get(normalizeUserId(userId))?.backed.get()
		console.log('PlayerProgressManager: notifyReady:', userId, 'score', state?.score ?? 0, 'roombas', state?.roombasByColor ?? [])
		onReady?.(userId)
	}


	// MARK: sessionStart
	/**
	 * Loads stored progress and publishes it. The player entity must already
	 * exist. Resolves once storage has been tried.
	 */
	export async function sessionStart(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key) return

		let session = sessions.get(key)
		if (!session) {
			session = createSession(userId)
			sessions.set(key, session)
		}

		const wasLoaded = session.backed.isLoaded()
		await session.backed.init()
		if (sessions.get(key) !== session) return
		await applyStoredReset(session)
		if (sessions.get(key) !== session) return
		if (!wasLoaded && session.backed.isLoaded()) notifyReady(userId)
	}


	// MARK: retryUnloaded
	/**
	 * Tries again to load progress for players whose storage read failed.
	 * Until a read succeeds, their actions stay blocked and nothing is written.
	 */
	export async function retryUnloaded(): Promise<void> {
		for (const session of sessions.values()) {
			if (session.backed.isLoaded()) continue
			await session.backed.init()
			if (sessions.get(normalizeUserId(session.userId)) !== session) continue
			await applyStoredReset(session)
			if (sessions.get(normalizeUserId(session.userId)) !== session) continue
			if (session.backed.isLoaded()) notifyReady(session.userId)
		}
	}


	// MARK: isReady
	/**
	 * True once this visit's stored progress has been read. Actions that
	 * change progress wait for this, so a slow read cannot be overwritten
	 * by a few seconds of play, and a failed read cannot be saved as a reset.
	 */
	export function isReady(userId: string): boolean {
		return sessions.get(normalizeUserId(userId))?.backed.isLoaded() ?? false
	}


	// MARK: takeWiped
	/**
	 * True once, when this player's loaded save was behind the current wipe
	 * and has been replaced with a new player's progress. The caller resets
	 * the stats that would otherwise put them back on the boards.
	 */
	export function takeWiped(userId: string): boolean {
		const key = normalizeUserId(userId)
		if (!wiped.has(key)) return false
		wiped.delete(key)
		return true
	}


	// MARK: get
	/**
	 * The loaded progress, or defaults when it is not loaded yet.
	 */
	export function get(userId: string): PlayerProgressState {
		return sessions.get(normalizeUserId(userId))?.backed.get() ?? createDefaultPlayerProgress()
	}


	// MARK: capture
	/**
	 * Copies the live score, stats and Roombas into memory when they differ
	 * from the last copy. `roombas` (owned per colour) is read at copy time.
	 * The copy stays in memory: writing it back onto the component would
	 * replace a pick or a pickup that landed while the save waited.
	 */
	async function capture(
		userId : string,
		roombas: () => number[]
	): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded()) return

		await session.backed.remember((current) => {
			const live = readLive(userId, roombas())
			if (live === null) {
				console.error('PlayerProgressManager: capture: no player entity, leaving stored progress unchanged', userId)
				return current
			}
			// The component has no wipe generation; keep the one already saved.
			live.resetEpoch = current.resetEpoch
			if (samePlayerProgress(current, live)) return current
			return live
		})
	}


	// MARK: ascend
	/**
	 * Starts a new run for a player who ascends: writes the ascended
	 * progress (`createAscendedProgress`) onto the live component and the
	 * scoreboard, then saves it. The caller removes their Roombas first.
	 * Returns false, changing nothing, when their progress is not loaded or
	 * their entity is gone.
	 */
	export async function ascend(userId: string): Promise<boolean> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded()) return false

		const live = readLive(userId, [])
		if (live === null) return false

		publish(userId, createAscendedProgress(live))
		await persist(userId, () => [])
		return true
	}


	// MARK: applyStoredReset
	/**
	 * Replaces a save from before the current wipe with a new player's
	 * progress. Remembers the player for `takeWiped`.
	 */
	async function applyStoredReset(session: ProgressSession): Promise<void> {
		if (!session.backed.isLoaded()) return
		if (session.backed.get().resetEpoch >= ProgressReset.current()) return

		console.log('PlayerProgressManager: applyStoredReset:', session.userId, 'epoch', ProgressReset.current())
		await writeDefaults(session)
		wiped.add(normalizeUserId(session.userId))
	}


	// MARK: writeDefaults
	/**
	 * Saves a new player's progress at the current wipe generation, and
	 * publishes it. Publishing goes through the store, which skips a save
	 * that is still behind the wipe.
	 */
	async function writeDefaults(session: ProgressSession): Promise<void> {
		const fresh = createDefaultPlayerProgress()
		fresh.resetEpoch = ProgressReset.current()
		await session.backed.updateAsync(async () => fresh)
		await session.backed.persist()
	}


	// MARK: reset
	/**
	 * Debug: puts a player back to a new player's progress, ascension
	 * included, and saves it at the current wipe generation. The caller
	 * removes their Roombas first. Returns false, changing nothing, when
	 * their progress is not loaded or their entity is gone.
	 */
	export async function reset(userId: string): Promise<boolean> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded()) return false
		if (ComponentStore.getOrNull(PlayerBubbleStats, userId) === null) return false

		await writeDefaults(session)
		return true
	}


	// MARK: persist
	/**
	 * Writes the player's progress to storage if it changed.
	 */
	export async function persist(
		userId : string,
		roombas: () => number[]
	): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) return

		await capture(userId, roombas)
		await session.backed.persist()
	}


	// MARK: sessionEnd
	/**
	 * Writes the player's progress and stops tracking them.
	 */
	export async function sessionEnd(
		userId : string,
		roombas: () => number[]
	): Promise<void> {
		const key     = normalizeUserId(userId)
		const session = sessions.get(key)
		if (!session) return

		await persist(userId, roombas)
		if (sessions.get(key) === session) sessions.delete(key)
	}
}
