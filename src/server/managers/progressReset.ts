import { ServerBackedState } from "src/shared/storage/server.storageBackedState"


type ResetEpochState = {
	epoch: number
}


/**
 * The generation of a "reset every player's progress" wipe. Saved progress
 * and all-time stats from before this number are thrown away the next time
 * that player is in the scene. Scene storage, so a restart keeps it.
 */
export namespace ProgressReset {

	const backed = new ServerBackedState<ResetEpochState>({
		key          : 'progressResetEpoch',
		createDefault: () => ({ epoch: 0 }),
		normalize    : normalizeEpoch,
		onPublish    : (state) => {
			epoch = state.epoch
		},
	})

	let epoch = 0


	// MARK: normalizeEpoch
	function normalizeEpoch(raw: unknown): ResetEpochState {
		const value = raw && typeof raw === 'object' ? (raw as { epoch?: unknown }).epoch : 0
		const next  = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
		return { epoch: next }
	}


	// MARK: init
	/**
	 * Loads the wipe generation. Call once, before any player session starts.
	 */
	export async function init(): Promise<void> {
		await backed.init()
		epoch = backed.get().epoch
		console.log('ProgressReset: init: epoch', epoch)
	}


	// MARK: current
	/**
	 * The wipe generation saves must match. `0` until `init` has loaded storage.
	 */
	export function current(): number {
		return epoch
	}


	// MARK: bump
	/**
	 * Starts a new wipe. Saves from the previous generation are discarded
	 * the next time they load. Resolves with the new generation.
	 */
	export async function bump(): Promise<number> {
		const next = epoch + 1
		await backed.updateAsync(async () => ({ epoch: next }))
		epoch = backed.get().epoch
		console.log('ProgressReset: bump: epoch', epoch)
		return epoch
	}
}
