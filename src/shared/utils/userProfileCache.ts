/**
 * Player identity + Catalyst profile cache, safe on client and server.
 * Ids are matched case-insensitively. Omit userId to mean the local player (client only).
 */

import { engine, Entity, PlayerIdentityData } from '@dcl/sdk/ecs'
import { isServer } from '@dcl/sdk/network'
import { getPlayer, onEnterScene } from '@dcl/sdk/players'

import type { DecentralandProfile } from 'src/shared/types/userProfiles'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'


// MARK: Vars
const PROFILE_URL    = 'https://peer.decentraland.org/lambdas/profiles/'
const RETRY_DELAY_MS = 1000 * 30

type ScenePlayer = NonNullable<ReturnType<typeof getPlayer>>

type ProfileEntry = {
	userId     : string
	displayName: string
	avatarUrl  : string
	profile    : DecentralandProfile | null
	isResolved : boolean
	retryAt    : number
}

type ProfileFetchResult = {
	profile   : DecentralandProfile | null
	isResolved: boolean
}


// MARK: UserProfileCache
class UserProfileCache {
	private entries                = new Map<string, ProfileEntry>()
	private inFlight               = new Map<string, Promise<DecentralandProfile | null>>()
	private pendingAvatarCallbacks = new Map<string, Set<() => void>>()

	private localUserId: string | undefined
	private initPromise: Promise<void> | null = null


	// MARK: constructor
	constructor() {}


	// MARK: init
	/**
	 * Starts caching names for players entering the scene. On the client it
	 * also waits for the local player and prefetches profiles. On the server
	 * it resolves at once, because there is no local player.
	 */
	init(): Promise<void> {
		if (this.initPromise) return this.initPromise

		console.log('UserProfileCache: init')

		onEnterScene((player) => {
			if (!player?.userId) return

			this.rememberDisplayName(player.userId, player.name)
			if (!isServer()) void this.getUserProfile(player.userId)
		})

		this.initPromise = isServer() ? Promise.resolve() : this.initLocalPlayer()
		return this.initPromise
	}


	// MARK: initLocalPlayer
	private async initLocalPlayer(): Promise<void> {
		try {
			this.localUserId = await this.waitForLocalPlayer()
			this.rememberDisplayName(this.localUserId, getPlayer()?.name)
			void this.getUserProfile(this.localUserId)
		} catch (error) {
			console.error('UserProfileCache: initLocalPlayer: failed', error)
		}
	}


	// MARK: waitForLocalPlayer
	/**
	 * Resolves with the local player's userId once the SDK reports it (client only).
	 */
	waitForLocalPlayer(): Promise<string> {
		return new Promise((resolve) => {
			const system = () => {
				const player = getPlayer()

				if (player?.userId) {
					engine.removeSystem(system)
					resolve(player.userId)
				}
			}

			engine.addSystem(system)
		})
	}


	// MARK: getLocalUserId
	/**
	 * Returns the local player's id, or '' on the server and before the SDK reports it.
	 */
	getLocalUserId(): string {
		if (isServer()) return ''

		if (!this.localUserId) {
			this.localUserId = getPlayer()?.userId || undefined
		}
		return this.localUserId ?? ''
	}


	// MARK: isLocalUser
	/**
	 * True when `userId` is the local player, ignoring case. Always false on the server.
	 */
	isLocalUser(userId: string | null | undefined): boolean {
		return isSameUserId(userId, this.getLocalUserId())
	}


	// MARK: findScenePlayer
	/**
	 * Looks a player up in the scene ignoring case. The SDK's own lookup is case-sensitive.
	 */
	private findScenePlayer(userId: string): ScenePlayer | null {
		for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			if (!isSameUserId(identity.address, userId)) continue
			return getPlayer({ userId: identity.address })
		}
		return null
	}


	// MARK: ensureEntry
	private ensureEntry(userId: string): ProfileEntry {
		const key = normalizeUserId(userId)

		let entry = this.entries.get(key)
		if (!entry) {
			entry = {
				userId     : userId,
				displayName: '',
				avatarUrl  : '',
				profile    : null,
				isResolved : false,
				retryAt    : 0,
			}
			this.entries.set(key, entry)
		}
		return entry
	}


	// MARK: rememberDisplayName
	private rememberDisplayName(
		userId     : string | undefined,
		displayName: string | undefined
	): void {
		const trimmedDisplayName = displayName?.trim()
		if (!userId || !trimmedDisplayName) return

		const entry = this.ensureEntry(userId)
		if (entry.profile === null) {
			entry.displayName = trimmedDisplayName
		}
	}


	// MARK: resolveDisplayName
	/**
	 * Best known name: claimed name, unclaimed name, in-scene name, the
	 * last name seen, then a shortened address.
	 */
	private resolveDisplayName(entry: ProfileEntry): string {
		const avatar          = entry.profile?.avatars?.[0]
		const userId          = entry.userId
		const shortenedUserId = userId.length > 10 ? `${userId.slice(0, 6)}...${userId.slice(-4)}` : userId

		return avatar?.name?.trim()
			|| avatar?.unclaimedName?.trim()
			|| this.findScenePlayer(userId)?.name?.trim()
			|| entry.displayName
			|| shortenedUserId
	}


	// MARK: resolveUserId
	private resolveUserId(userId?: string | null): string {
		return userId || this.getLocalUserId()
	}


	// MARK: getPlayerEntity
	/** Returns the ECS entity for a player in the scene, or `undefined` if not found. */
	getPlayerEntity(userId?: string | null): Entity | undefined {
		const id = this.resolveUserId(userId)
		if (!id) return undefined

		return this.findScenePlayer(id)?.entity
	}


	// MARK: getUserProfile
	/**
	 * Returns a cached or freshly fetched Decentraland profile, or null when
	 * the player has none. A "no profile" answer is cached too. Only a failed
	 * request is tried again, after a short delay.
	 */
	async getUserProfile(userId?: string | null): Promise<DecentralandProfile | null> {
		if (!userId && !isServer()) await this.init()

		const id = this.resolveUserId(userId)
		if (!id) {
			console.error('UserProfileCache: getUserProfile: no userId')
			return null
		}

		const key   = normalizeUserId(id)
		const entry = this.ensureEntry(id)
		if (entry.isResolved)           return entry.profile
		if (Date.now() < entry.retryAt) return null

		const pending = this.inFlight.get(key)
		if (pending) return pending

		const request = this.fetchAndStore(entry)
		this.inFlight.set(key, request)

		try {
			return await request
		} finally {
			this.inFlight.delete(key)
		}
	}


	// MARK: fetchAndStore
	private async fetchAndStore(entry: ProfileEntry): Promise<DecentralandProfile | null> {
		const result = await this.fetchProfile(entry.userId)

		if (!result.isResolved) {
			entry.retryAt = Date.now() + RETRY_DELAY_MS
			return null
		}

		entry.isResolved = true
		entry.profile    = result.profile
		entry.avatarUrl  = this.face256FromProfile(result.profile)

		if (result.profile) {
			entry.displayName = this.resolveDisplayName(entry)
			console.log('UserProfileCache: fetchAndStore: got profile for', entry.userId)
		}
		return result.profile
	}


	// MARK: getCachedDisplayName
	/** Synchronous best known display name; no network. */
	getCachedDisplayName(userId?: string | null): string {
		const id = this.resolveUserId(userId)
		if (!id) return ''

		return this.resolveDisplayName(this.ensureEntry(id))
	}


	// MARK: getUserDisplayName
	/** Awaits the profile fetch (or cache hit) then returns the display name, or `''` if there is no userId. */
	async getUserDisplayName(userId?: string | null): Promise<string> {
		if (!userId && !isServer()) await this.init()

		const id = this.resolveUserId(userId)
		if (!id) {
			console.error('UserProfileCache: getUserDisplayName: no userId')
			return ''
		}

		await this.getUserProfile(id)
		return this.resolveDisplayName(this.ensureEntry(id))
	}


	// MARK: getCachedAvatarUrl
	/** Synchronous face256 URL from an already-cached profile; no network. */
	getCachedAvatarUrl(userId?: string | null): string {
		const id = this.resolveUserId(userId)
		if (!id) return ''

		return this.entries.get(normalizeUserId(id))?.avatarUrl ?? ''
	}


	// MARK: whenAvatarUrlAvailable
	/**
	 * Invokes onAvailable after a non-empty avatar URL is available, or when it is already cached.
	 * Dedupes loads per userId. A player known to have no avatar is not fetched again.
	 */
	whenAvatarUrlAvailable(
		userId     : string,
		onAvailable: () => void
	): void {
		if (!userId) return

		const key = normalizeUserId(userId)
		const url = this.getCachedAvatarUrl(userId)
		if (url) {
			void Promise.resolve().then(() => onAvailable())
			return
		}

		const entry = this.ensureEntry(userId)
		if (entry.isResolved || Date.now() < entry.retryAt) return

		let listeners = this.pendingAvatarCallbacks.get(key)
		if (!listeners) {
			listeners = new Set()
			this.pendingAvatarCallbacks.set(key, listeners)
		}
		listeners.add(onAvailable)

		if (listeners.size !== 1) return

		void this.getUserAvatarUrl(userId).then((newUrl) => {
			const callbacks = this.pendingAvatarCallbacks.get(key)
			this.pendingAvatarCallbacks.delete(key)
			if (!newUrl || !callbacks) return

			for (const callback of callbacks) {
				callback()
			}
		})
	}


	// MARK: getUserAvatarUrl
	/**
	 * Returns the face256 snapshot URL after a profile fetch or cache hit.
	 */
	async getUserAvatarUrl(userId?: string | null): Promise<string> {
		const profile = await this.getUserProfile(userId)
		return this.face256FromProfile(profile)
	}


	// MARK: face256FromProfile
	private face256FromProfile(profile: DecentralandProfile | null | undefined): string {
		const avatarUrl = profile?.avatars?.[0]?.avatar?.snapshots?.face256
		return typeof avatarUrl === 'string' ? avatarUrl : ''
	}


	// MARK: fetchProfile
	/**
	 * `isResolved` is true when Catalyst answered, with a profile or with
	 * "no such profile". It is false when the request itself failed.
	 */
	private async fetchProfile(userId: string): Promise<ProfileFetchResult> {
		try {
			const response = await fetch(PROFILE_URL + userId)
			if (!response.ok) {
				const isMissing = response.status === 404
				if (!isMissing) {
					console.error('UserProfileCache: fetchProfile: response not ok', response.status, response.statusText)
				}
				return { profile: null, isResolved: isMissing }
			}

			const data: DecentralandProfile = await response.json()

			if (!data || !Array.isArray(data.avatars) || data.avatars.length === 0) {
				console.log('UserProfileCache: fetchProfile: no avatar data for', userId)
				return { profile: null, isResolved: true }
			}

			return { profile: data, isResolved: true }
		}
		catch (error) {
			console.error('UserProfileCache: fetchProfile: failed to fetch profile', error)
			return { profile: null, isResolved: false }
		}
	}
}

export const userProfileCache = new UserProfileCache()
