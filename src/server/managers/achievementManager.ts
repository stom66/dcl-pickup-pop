import { ACHIEVEMENTS_BY_ID, getAchievementPops, getReachedAchievements } from "src/shared/achievements"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerAchievements } from "src/shared/components/definitions/shared.playerAchievements"
import { MessageType, net, stampSentAt } from "src/shared/net"
import { PlayerBackedState } from "src/shared/storage/player.storageBackedState"
import { normalizeUserId } from "src/shared/utils/userId"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"


/** Unlocked achievement ids, each with the server time it was unlocked. */
export type PlayerAchievementsState = {
	unlocked: Record<string, number>
}


type AchievementSession = {
	userId: string
	backed: PlayerBackedState<PlayerAchievementsState>
	/** Ids unlocked, kept in step at once; the stored state catches up when its queued update runs. */
	known : Set<string> | null
}


/**
 * Per-player achievements (`src/shared/achievements.ts`). They are checked
 * against the player's all-time stats each time `PlayerStatsTracker`
 * publishes them. A new one is added to the synced `PlayerAchievements`
 * component, its pop reward goes into the backpack, a toast message goes
 * to the player, and an early save is asked for. Storage is written at
 * checkpoints by `PlayerSessionManager`.
 * Nothing is checked until both stores have been read, so a slow load
 * cannot replay old toasts.
 */
export namespace AchievementManager {

	const STORAGE_KEY = 'playerAchievements'
	const sessions    = new Map<string, AchievementSession>()
	let onUnlocked    : ((userId: string) => void) | null = null


	// MARK: init
	/**
	 * Checks achievements whenever a player's stats are published.
	 */
	export function init(): void {
		PlayerStatsTracker.setOnPublished((userId) => check(userId))
	}


	// MARK: setOnUnlocked
	/**
	 * Called after a player unlocks an achievement, so their save can be
	 * brought forward without this module importing the session manager.
	 */
	export function setOnUnlocked(listener: (userId: string) => void): void {
		onUnlocked = listener
	}


	// MARK: createDefault
	function createDefault(): PlayerAchievementsState {
		return { unlocked: {} }
	}


	// MARK: normalize
	/**
	 * Keeps known ids with a finite time. Ids that no longer exist are dropped.
	 */
	function normalize(raw: unknown): PlayerAchievementsState {
		const state = createDefault()
		if (!raw || typeof raw !== 'object') return state

		const unlocked = (raw as Record<string, unknown>).unlocked
		if (!unlocked || typeof unlocked !== 'object') return state

		for (const [id, at] of Object.entries(unlocked as Record<string, unknown>)) {
			if (!ACHIEVEMENTS_BY_ID.has(id)) continue
			state.unlocked[id] = typeof at === 'number' && Number.isFinite(at) ? at : 0
		}
		return state
	}


	// MARK: publish
	function publish(
		userId: string,
		state : PlayerAchievementsState
	): void {
		if (ComponentStore.getOrNull(PlayerAchievements, userId) === null) return

		const entries = Object.entries(state.unlocked).sort((a, b) => a[1] - b[1])
		ComponentStore.createOrReplace(PlayerAchievements, {
			ids       : entries.map(([id]) => id),
			unlockedAt: entries.map(([, at]) => at),
		}, userId)
	}


	// MARK: createSession
	function createSession(userId: string): AchievementSession {
		const key = normalizeUserId(userId)
		const session: AchievementSession = {
			userId,
			backed: undefined as unknown as PlayerBackedState<PlayerAchievementsState>,
			known : null,
		}
		session.backed = new PlayerBackedState<PlayerAchievementsState>({
			userId,
			key          : STORAGE_KEY,
			createDefault: createDefault,
			normalize    : normalize,
			writeOnUpdate: false,
			onPublish    : (state) => {
				if (sessions.get(key) !== session) return
				publish(userId, state)
			},
		})
		return session
	}


	// MARK: sessionStart
	/**
	 * Loads the player's achievements and publishes them. The player entity
	 * must already exist.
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
		check(userId)
	}


	// MARK: check
	/**
	 * Unlocks every achievement the player's all-time stats now reach.
	 */
	function check(userId: string): void {
		const session = sessions.get(normalizeUserId(userId))
		if (!session?.backed.isLoaded() || !PlayerStatsTracker.isLoaded(userId)) return
		// Wait to record the unlock until the backpack can take the reward, so a slow load cannot drop it
		if (!BubbleManager.isProgressReady(userId)) return

		session.known ??= new Set(Object.keys(session.backed.get().unlocked))
		const known = session.known
		const fresh = getReachedAchievements(PlayerStatsTracker.getAllTimeStats(userId)).filter((id) => !known.has(id))
		if (fresh.length === 0) return
		for (const id of fresh) known.add(id)

		const now = Date.now()
		session.backed.update((state) => {
			const next = { unlocked: { ...state.unlocked } }
			for (const id of fresh) next.unlocked[id] ??= now
			return next
		})

		const color = Math.max(0, BubbleManager.getUnlockedColors(userId) - 1)
		const paid  : string[] = []
		for (const id of fresh) {
			const pops = BubbleManager.addCarried(userId, color, getAchievementPops(ACHIEVEMENTS_BY_ID.get(id)?.target ?? 1))
			paid.push(`${id}:${pops}`)
			void net.send(MessageType.NOTIFY_ACHIEVEMENT_UNLOCKED, stampSentAt({ userId, id, pops, color }))
		}
		console.log('AchievementManager: check: unlocked', userId, paid.join(', '))
		onUnlocked?.(userId)
	}


	// MARK: persist
	/**
	 * Writes the player's achievements to storage if they changed.
	 */
	export async function persist(userId: string): Promise<void> {
		await sessions.get(normalizeUserId(userId))?.backed.persist()
	}


	// MARK: sessionEnd
	/**
	 * Writes the player's achievements and stops tracking them.
	 */
	export async function sessionEnd(userId: string): Promise<void> {
		const key     = normalizeUserId(userId)
		const session = sessions.get(key)
		if (!session) return

		await session.backed.persist()
		if (sessions.get(key) === session) sessions.delete(key)
	}
}
