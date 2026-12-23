import { timers } from "src/shared/utils/timers"


export type StorageBackedStateOptions<T extends object> = {
	key           : string
	createDefault : () => T
	normalize     : (raw: unknown) => T
	onPublish     : (state: T) => void
	writeOnUpdate ?: boolean
}

/**
 * Answer to "may this server write storage now?". `retry` tries the same
 * write again shortly. `refuse` drops it and does not try again.
 */
export type SaveVerdict = 'allow' | 'retry' | 'refuse'


// MARK: StorageBackedState
/**
 * Server-oriented helper for JSON-backed state with queued writes.
 * Subclasses supply the concrete storage read/write transport.
 *
 * With `writeOnUpdate: false` an update only changes memory and publishes.
 * Call `persist()` at a checkpoint to write it.
 */
export abstract class StorageBackedState<T extends object> {

	private static readonly RETRY_DELAY_MS = 1000
	private static saveGuard: (() => Promise<SaveVerdict>) | null = null

	protected readonly key          : string
	private   readonly createDefault: () => T
	private   readonly normalize    : (raw: unknown) => T
	private   readonly onPublish    : (state: T) => void
	private   readonly writeOnUpdate: boolean

	private state           : T
	private writeQueue      : Promise<void> = Promise.resolve()
	private isReady         : boolean       = false
	private isDirty         : boolean       = false
	private isRetryScheduled: boolean       = false


	// MARK: constructor
	constructor(options: StorageBackedStateOptions<T>) {
		this.key           = options.key
		this.createDefault = options.createDefault
		this.normalize     = options.normalize
		this.onPublish     = options.onPublish
		this.writeOnUpdate = options.writeOnUpdate ?? true
		this.state         = this.createDefault()
	}


	// MARK: setSaveGuard
	/**
	 * Sets the check every store runs before each write. `VersionManager`
	 * uses it to stop an outdated server from saving. It must not throw.
	 */
	public static setSaveGuard(guard: () => Promise<SaveVerdict>): void {
		StorageBackedState.saveGuard = guard
	}


	// MARK: readRaw
	/**
	 * Reads the raw serialized value from the underlying storage transport.
	 */
	protected abstract readRaw(): Promise<string | null | undefined>


	// MARK: writeRaw
	/**
	 * Writes a serialized value to the underlying storage transport.
	 * Returns true when the value was persisted, false when it was not.
	 */
	protected abstract writeRaw(serialized: string): Promise<boolean>


	// MARK: storageLabel
	/**
	 * Label used in log messages for this storage entry.
	 */
	protected storageLabel(): string {
		return `"${this.key}"`
	}


	// MARK: init
	/**
	 * Loads storage, normalizes the result, and publishes it.
	 * Queued so it cannot race with later updates.
	 */
	public async init(): Promise<void> {
		return this.enqueue(async () => {
			if (this.isReady) {
				return
			}

			if (!await this.load()) {
				return
			}

			this.publish()
		})
	}


	// MARK: isLoaded
	/**
	 * True once storage has been read. Until then `get()` returns defaults,
	 * and updates and writes are refused.
	 */
	public isLoaded(): boolean {
		return this.isReady
	}


	// MARK: get
	/**
	 * Returns the current in-memory state.
	 */
	public get(): T {
		return this.state
	}


	// MARK: update
	/**
	 * Applies a synchronous mutator, publishes, and optionally persists.
	 */
	public update(mutator: (state: T) => T): void {
		this.enqueue(async () => {
			await this.applyUpdate(async (state) => mutator(state))
		})
	}


	// MARK: updateAsync
	/**
	 * Applies an async mutator, publishes, and optionally persists.
	 * Resolves when this queued update has finished.
	 */
	public updateAsync(mutator: (state: T) => Promise<T>): Promise<void> {
		return this.enqueue(async () => {
			await this.applyUpdate(mutator)
		})
	}


	// MARK: remember
	/**
	 * Copies `mutator`'s result into memory and marks it for the next
	 * `persist`. Does not publish.
	 *
	 * For a checkpoint of state that already lives on a component. Publishing
	 * that copy would wait at the queue, then write it back over anything
	 * that changed in the meantime: an upgrade pick, a pickup, a score.
	 */
	public remember(mutator: (state: T) => T): Promise<void> {
		return this.enqueue(async () => {
			if (!await this.load()) {
				console.error(`StorageBackedState: remember: dropped an update for ${this.storageLabel()} because storage has not been read`)
				return
			}

			// The read inside `mutator` and this write stay in one turn.
			// An await between them would let a newer change get copied over.
			this.state   = this.normalize(mutator(this.state))
			this.isDirty = true
		})
	}


	// MARK: persist
	/**
	 * Writes the current in-memory state to storage when dirty.
	 */
	public persist(): Promise<void> {
		return this.enqueue(async () => {
			await this.persistBusy()
		})
	}


	// MARK: enqueue
	private enqueue(work: () => Promise<void>): Promise<void> {
		const run = this.writeQueue.then(work)

		this.writeQueue = run.catch((error) => {
			console.error(`StorageBackedState: enqueue: failed for ${this.storageLabel()}`, error)
		})

		return run
	}


	// MARK: applyUpdate
	private async applyUpdate(mutator: (state: T) => Promise<T>): Promise<void> {
		if (!await this.load()) {
			console.error(`StorageBackedState: applyUpdate: dropped an update for ${this.storageLabel()} because storage has not been read`)
			return
		}

		this.state   = this.normalize(await mutator(this.state))
		this.isDirty = true
		this.publish()

		if (this.writeOnUpdate) {
			await this.persistBusy()
		}
	}


	// MARK: persistBusy
	private async persistBusy(): Promise<void> {
		if (!this.isReady || !this.isDirty) {
			return
		}

		const verdict = await StorageBackedState.saveGuard?.() ?? 'allow'
		if (verdict !== 'allow') {
			if (verdict === 'retry') this.scheduleRetry()
			return
		}

		const snapshot = JSON.stringify(this.state)
		this.isDirty   = false

		try {
			const saved = await this.writeRaw(snapshot)
			if (saved) {
				console.log(`StorageBackedState: persistBusy: wrote ${this.storageLabel()}`, this.state)
				return
			}

			this.isDirty = true
			console.error(`StorageBackedState: persistBusy: storage rejected write for ${this.storageLabel()} — will retry`)
			this.scheduleRetry()
		} catch (error) {
			this.isDirty = true
			console.error(`StorageBackedState: persistBusy: failed to write ${this.storageLabel()}`, error)
			this.scheduleRetry()
		}
	}


	// MARK: scheduleRetry
	private scheduleRetry(): void {
		if (this.isRetryScheduled) {
			return
		}

		this.isRetryScheduled = true

		timers.setTimeout(() => {
			this.isRetryScheduled = false
			this.persist()
		}, StorageBackedState.RETRY_DELAY_MS)
	}


	// MARK: load
	/**
	 * Reads storage once. A missing key loads the defaults. A read that
	 * fails, or a stored value that cannot be parsed, leaves the state
	 * unloaded so the defaults are never written over the stored value.
	 * The read is tried again on the next operation.
	 */
	private async load(): Promise<boolean> {
		if (this.isReady) {
			return true
		}

		try {
			const raw = await this.readRaw()

			this.state   = raw ? this.normalize(JSON.parse(raw)) : this.createDefault()
			this.isReady = true
			this.isDirty = false
			return true
		} catch (error) {
			console.error(`StorageBackedState: load: failed to read ${this.storageLabel()}, nothing will be written until a read succeeds`, error)
			return false
		}
	}


	// MARK: publish
	private publish(): void {
		this.onPublish(this.state)
	}
}
