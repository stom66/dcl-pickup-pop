import { Storage } from "@dcl/sdk/server"

import { ComponentStore } from "src/shared/components/componentStore"
import { SharedServerVersion } from "src/shared/components/definitions/shared.serverVersion"
import { VERSION } from "src/shared/data/version"
import { IS_DEV } from "src/shared/settings"
import { SaveVerdict, StorageBackedState } from "src/shared/storage/storageBackedState"
import { getVersionStamp, isPlaceholderVersion } from "src/shared/versionStamp"


/**
 * Stops a server left over from an earlier deploy from saving.
 *
 * Scene storage holds one value, `latestVersion`. A server compares its own
 * version with it at boot and before every save. A newer server raises it.
 * A server that finds a newer value there stops saving for good, and tells
 * everyone in the session, including later joiners, through
 * `SharedServerVersion`.
 */
export namespace VersionManager {

	// MARK: Vars
	const STORAGE_KEY = 'latestVersion'

	/** The newer version found in storage, or empty while this one is the latest. */
	let newerVersion = ''
	/** True once storage is known to have held this version or an equal one. */
	let isRecorded   = false
	/** The check in progress. Saves that start together share it. */
	let pending      : Promise<SaveVerdict> | null = null


	// MARK: init
	/**
	 * Runs the boot check, and puts the same check in front of every save.
	 * Call once on the server, before anything writes storage.
	 */
	export async function init(): Promise<void> {
		// A deploy made by hand has no stamp. It would look older than every
		// real deploy, and nobody's progress would save.
		if (!IS_DEV && isPlaceholderVersion(VERSION)) {
			console.error('VersionManager: init: this build has no deploy stamp, so the version check is off. Deploy with the GitHub action.')
			return
		}

		StorageBackedState.setSaveGuard(check)
		await check()
	}


	// MARK: publish
	/**
	 * Copies the result to the synced component. The main entity must exist,
	 * so the server also calls this once after `ComponentManager.init`.
	 */
	export function publish(): void {
		const state = ComponentStore.getMutableOrNull(SharedServerVersion)
		if (state !== null) state.newerVersion = newerVersion
	}


	// MARK: check
	/**
	 * Compares this server with the version in storage. `retry` means storage
	 * could not be read, so the save waits.
	 */
	function check(): Promise<SaveVerdict> {
		if (newerVersion) return Promise.resolve<SaveVerdict>('refuse')
		if (pending === null) {
			pending = compare().finally(() => { pending = null })
		}
		return pending
	}


	// MARK: compare
	async function compare(): Promise<SaveVerdict> {
		try {
			// Another server writes this key, so skip this server's read cache
			const stored      = await Storage.get<string>(STORAGE_KEY, { fresh: true })
			const storedStamp = getVersionStamp(stored) ?? 0
			const ownStamp    = getVersionStamp(VERSION) ?? 0

			if (storedStamp > ownStamp) {
				newerVersion = String(stored)
				console.error('VersionManager: compare: this server is out of date and has stopped saving. own', VERSION, 'latest', newerVersion)
				publish()
				return 'refuse'
			}

			// Raised once only: an old value read after that is a late read
			if (!isRecorded) {
				isRecorded = storedStamp === ownStamp || await Storage.set(STORAGE_KEY, VERSION)
				console.log('VersionManager: compare: own', VERSION, 'stored', stored, 'recorded', isRecorded)
			}
			return 'allow'
		} catch (error) {
			console.error('VersionManager: compare: could not read the latest version', error)
			return 'retry'
		}
	}
}
