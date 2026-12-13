import { userProfileCache } from 'src/shared/utils/userProfileCache'


// MARK: Type
export type ClientState = {
	userId     : string
	displayName: string
}


// MARK: ClientStore
/**
 * Holds local player identity for the current client session.
 */
export class ClientStore {
	private static instance: ClientStore | undefined

	private readonly clientState: ClientState = {
		userId     : "",
		displayName: "",
	}


	// MARK: constructor
	private constructor() {
		console.log('ClientStore: constructor')
	}


	// MARK: init
	/**
	 * Loads the local player id and display name from the profile cache,
	 * so every client module agrees on who the local player is.
	 */
	async init(): Promise<void> {
		await userProfileCache.init()

		const userId = userProfileCache.getLocalUserId()
		if (!userId) {
			console.error('ClientStore: init: failed - local player not found')
			return
		}
		this.setUserId(userId)
		this.setDisplayName(userProfileCache.getCachedDisplayName(userId))

		// The claimed name arrives with the Catalyst profile, a moment later.
		void userProfileCache.getUserDisplayName(userId).then((displayName) => {
			if (displayName) this.setDisplayName(displayName)
		})

		console.log('ClientStore: init: success. userId:', this.getUserId(), 'displayName:', this.getDisplayName())
	}


	// MARK: getInstance
	/**
	 * Returns the singleton client store, creating it on first use.
	 */
	static getInstance(): ClientStore {
		if (!ClientStore.instance) ClientStore.instance = new ClientStore()
		return ClientStore.instance
	}


	// MARK: setUserId
	/**
	 * Stores the local player's wallet or guest id.
	 */
	setUserId(value: string) {
		this.clientState.userId = value
	}


	// MARK: getUserId
	/**
	 * Returns the local player's wallet or guest id.
	 */
	getUserId(): string {
		return this.clientState.userId
	}


	// MARK: setDisplayName
	/**
	 * Stores the local player's display name.
	 */
	setDisplayName(value: string) {
		this.clientState.displayName = value
	}


	// MARK: getDisplayName
	/**
	 * Returns the local player's display name.
	 */
	getDisplayName(): string {
		return this.clientState.displayName
	}
}
