import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerActivity } from "src/shared/components/definitions/shared.playerActivity"
import { applyPlayerActivitySessionStart, createDefaultPlayerActivity, normalizePlayerActivity, PlayerActivityState } from "src/shared/playerActivity"
import { PlayerBackedState } from "src/shared/storage/player.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"


type ActivitySession = {
	backed        : PlayerBackedState<PlayerActivityState>
	isVisitCounted: boolean
	/** The stored record as it was before this visit was counted. */
	previous      : PlayerActivityState | null
}


/**
 * Per-player activity (visits, streaks). The synced component is the live
 * value. Storage is written at checkpoints by `PlayerSessionManager`.
 * Does not create or remove the player entity.
 */
export namespace PlayerActivityManager {

	const STORAGE_KEY = 'playerActivity'
	const sessions    = new Map<string, ActivitySession>()


	// MARK: createSession
	function createSession(userId: string): ActivitySession {
		return {
			isVisitCounted: false,
			previous      : null,
			backed        : new PlayerBackedState<PlayerActivityState>({
				userId,
				key          : STORAGE_KEY,
				createDefault: createDefaultPlayerActivity,
				normalize    : normalizePlayerActivity,
				writeOnUpdate: false,
				onPublish    : (state) => {
					ComponentStore.createOrReplace(PlayerActivity, state, userId)
				},
			}),
		}
	}


	// MARK: countVisit
	/**
	 * Applies this session's visit once. If storage could not be read the
	 * visit stays uncounted and is tried again at the next checkpoint.
	 */
	async function countVisit(session: ActivitySession): Promise<void> {
		if (session.isVisitCounted) return

		await session.backed.updateAsync(async (state) => {
			session.isVisitCounted = true
			session.previous       = { ...state }
			return applyPlayerActivitySessionStart(state)
		})
	}


	// MARK: sessionStart
	/**
	 * Loads stored activity, counts this visit, and publishes the component.
	 * The player entity must already exist.
	 */
	export async function sessionStart(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key) return

		let session = sessions.get(key)
		if (!session) {
			session = createSession(userId)
			sessions.set(key, session)
		}

		await session.backed.init()
		await countVisit(session)
	}


	// MARK: persist
	/**
	 * Writes the player's activity to storage if it changed.
	 */
	export async function persist(userId: string): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) return

		await countVisit(session)
		await session.backed.persist()
	}


	// MARK: sessionEnd
	/**
	 * Writes the player's activity and stops tracking them.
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


	// MARK: getPrevious
	/**
	 * The player's activity as it was before this visit was counted, or
	 * null until the visit has been counted.
	 */
	export function getPrevious(userId: string): PlayerActivityState | null {
		return sessions.get(normalizeUserId(userId))?.previous ?? null
	}


	// MARK: get
	/**
	 * Returns the in-memory activity record, or defaults while storage is loading.
	 */
	export function get(userId: string): PlayerActivityState {
		return sessions.get(normalizeUserId(userId))?.backed.get() ?? createDefaultPlayerActivity()
	}
}
