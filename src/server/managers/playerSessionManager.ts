import { ComponentManager } from "src/shared/components/componentManager"
import { normalizeUserId } from "src/shared/utils/userId"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { PlayerActivityManager } from "src/server/managers/playerActivityManager"
import { PlayerPreferencesManager } from "src/server/managers/playerPreferencesManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { RoombaManager } from "src/server/managers/roombaManager"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"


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
		await Promise.all([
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

			await Promise.all([
				PlayerActivityManager.sessionStart(userId),
				PlayerPreferencesManager.sessionStart(userId),
				PlayerStatsTracker.sessionStart(userId),
				PlayerProgressManager.sessionStart(userId),
			])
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

			try {
				await Promise.all([
					PlayerActivityManager.sessionEnd(activeUserId),
					PlayerPreferencesManager.sessionEnd(activeUserId),
					PlayerStatsTracker.sessionEnd(activeUserId),
					PlayerProgressManager.sessionEnd(activeUserId, ownedRoombas(activeUserId)),
				])
			} finally {
				activePlayers.delete(key)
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
}
