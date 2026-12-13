import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerPreferences } from 'src/shared/components/definitions/shared.playerPreferences'
import { createDefaultPlayerPreferences, PlayerPreferencesState } from 'src/shared/playerPreferences'

import { ClientMessaging } from 'src/client/clientMessaging'
import { ClientStore } from 'src/client/clientStore'


/**
 * Values the local player has picked but the server has not echoed back yet,
 * such as a volume slider mid-drag. They apply at once, and each drops away
 * when the synced value matches it.
 */
const pending: Partial<PlayerPreferencesState> = {}


// MARK: getLocalPlayerPreferences
/**
 * The local player's settings: the synced component, defaults before it
 * loads, and any unsaved local values on top. Read it where a setting is
 * used (sound, particles, camera shake) rather than caching it.
 */
export function getLocalPlayerPreferences(): PlayerPreferencesState {
	const userId = ClientStore.getInstance().getUserId()
	const synced = (userId ? ComponentStore.getOrNull(PlayerPreferences, userId) : null) ?? createDefaultPlayerPreferences()

	for (const key of Object.keys(pending) as (keyof PlayerPreferencesState)[]) {
		if (synced[key] === pending[key]) delete pending[key]
	}

	return { ...synced, ...pending }
}


// MARK: previewLocalPlayerPreference
/**
 * Applies a setting locally without saving it, so a slider is heard while
 * it is dragged.
 */
export function previewLocalPlayerPreference<K extends keyof PlayerPreferencesState>(
	key  : K,
	value: PlayerPreferencesState[K],
): void {
	pending[key] = value
}


// MARK: setLocalPlayerPreference
/**
 * Applies a setting locally and asks the server to save it.
 */
export function setLocalPlayerPreference<K extends keyof PlayerPreferencesState>(
	key  : K,
	value: PlayerPreferencesState[K],
): void {
	previewLocalPlayerPreference(key, value)
	ClientMessaging.requestPlayerPreferencesUpdate(getLocalPlayerPreferences())
}
