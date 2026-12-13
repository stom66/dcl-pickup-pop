import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerPreferences } from "src/shared/components/definitions/shared.playerPreferences"
import { createDefaultPlayerPreferences, normalizePlayerPreferences, PlayerPreferencesState } from "src/shared/playerPreferences"
import { PlayerBackedState } from "src/shared/storage/player.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"


type PreferencesSession = {
	backed: PlayerBackedState<PlayerPreferencesState>
}


/**
 * Per-player Settings menu choices. The synced component is the live value.
 * Storage is written at checkpoints by `PlayerSessionManager`.
 * Does not create or remove the player entity.
 */
export namespace PlayerPreferencesManager {

	const STORAGE_KEY = 'playerPreferences'
	const sessions    = new Map<string, PreferencesSession>()


	// MARK: createSession
	function createSession(userId: string): PreferencesSession {
		return {
			backed: new PlayerBackedState<PlayerPreferencesState>({
				userId,
				key          : STORAGE_KEY,
				createDefault: createDefaultPlayerPreferences,
				normalize    : normalizePlayerPreferences,
				writeOnUpdate: false,
				onPublish    : (state) => {
					ComponentStore.createOrReplace(PlayerPreferences, state, userId)
				},
			}),
		}
	}


	// MARK: sessionStart
	/**
	 * Loads stored preferences and publishes the component.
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
	}


	// MARK: update
	/**
	 * Applies a client's requested preferences after normalizing them.
	 * Ignored for a player without a session.
	 */
	export function update(
		userId : string,
		changes: Partial<PlayerPreferencesState>
	): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) {
			console.log('PlayerPreferencesManager: update: ignored, no session for', userId)
			return
		}

		void session.backed.updateAsync(async (current) => normalizePlayerPreferences({ ...current, ...changes }))
	}


	// MARK: persist
	/**
	 * Writes the player's preferences to storage if they changed.
	 */
	export async function persist(userId: string): Promise<void> {
		const session = sessions.get(normalizeUserId(userId))
		if (!session) return

		await session.backed.persist()
	}


	// MARK: sessionEnd
	/**
	 * Writes the player's preferences and releases the session.
	 */
	export async function sessionEnd(userId: string): Promise<void> {
		const key     = normalizeUserId(userId)
		const session = sessions.get(key)
		if (!session) return

		await session.backed.persist()
		if (sessions.get(key) === session) sessions.delete(key)
	}
}
