import { AscensionSettings, getPerkPoints, isAscensionUnlocked, isNearTerminal, isPerkOpen, PERKS } from "src/shared/ascension"
import { POP_COLORS } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { PlayerStatsEnum } from "src/shared/metrics/playerStats"
import { pipesOnForUnlocks } from "src/shared/tanks"
import { normalizeUserId } from "src/shared/utils/userId"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { LeaderboardManager } from "src/server/managers/leaderboardManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { PlayerSessionManager } from "src/server/managers/playerSessionManager"
import { ProgressReset } from "src/server/managers/progressReset"
import { RoombaManager } from "src/server/managers/roombaManager"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"
import { findPlayerPosition } from "src/server/utils/playerPosition"


/**
 * Ascension (`src/shared/ascension.ts`): ascending at the terminal, and
 * spending perk points in the ascension tree. Ascending removes the
 * player's Roombas and queued pickups, then has `PlayerProgressManager`
 * start the new run, which keeps perks, the ascension count and all-time
 * stats. The ascension count and perks live on `PlayerBubbleStats`.
 */
export namespace AscensionManager {

	// Players whose ascension is being saved, so a double click ascends once
	const ascending  = new Set<string>()
	let resettingAll = false


	// MARK: isAtTerminal
	/** True, with a log line when not, when the player stands at the terminal. */
	function isAtTerminal(
		userId: string,
		label : string
	): boolean {
		const position = findPlayerPosition(userId)
		if (position === null || isNearTerminal(position.x, position.z, AscensionSettings.TOLERANCE)) return true
		console.log(`AscensionManager: ${label}: rejected, too far from the terminal`, userId)
		return false
	}


	// MARK: ascend
	/**
	 * Ascends a player at the terminal: resets their run and adds one
	 * ascension (one perk point). Rejected until the run has launched
	 * `UNLOCK_LAUNCHES` tanks of the last colour.
	 */
	export async function ascend(userId: string): Promise<void> {
		const key = normalizeUserId(userId)
		if (!key || ascending.has(key)) return
		if (!PlayerProgressManager.isReady(userId)) {
			console.log('AscensionManager: ascend: rejected, progress not loaded', userId)
			return
		}
		if (!isAtTerminal(userId, 'ascend')) return

		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return
		if (!BubbleManager.isAscensionTerminalVisibleFor(userId)) {
			console.log('AscensionManager: ascend: rejected, terminal hidden', userId)
			return
		}
		if (!isAscensionUnlocked(stats.launchesByColor ?? [])) {
			console.log('AscensionManager: ascend: rejected, terminal locked', userId)
			return
		}

		ascending.add(key)
		try {
			RoombaManager.forgetPlayer(userId)
			BubbleManager.dropPending(userId)
			const done = await PlayerProgressManager.ascend(userId)
			if (done) PlayerStatsTracker.increment(userId, PlayerStatsEnum.ASCENSIONS)
			console.log('AscensionManager: ascend:', userId, done ? 'ascended' : 'failed', 'count', ComponentStore.getOrNull(PlayerBubbleStats, userId)?.ascensions)
		} finally {
			ascending.delete(key)
		}
	}


	// MARK: debugUnlock
	/**
	 * Debug: unlocks every colour for a player and tops up their launches
	 * of the last colour to `UNLOCK_LAUNCHES`, so the terminal unlocks and
	 * its shot plays. The caller checks the sender is allowed.
	 */
	export function debugUnlock(userId: string): void {
		if (!PlayerProgressManager.isReady(userId)) return
		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		const last     = POP_COLORS.length - 1
		const launches = POP_COLORS.map((_c, i) => stats.launchesByColor?.[i] ?? 0)
		launches[last]        = Math.max(launches[last], AscensionSettings.UNLOCK_LAUNCHES)
		stats.launchesByColor = launches
		stats.unlockedColors  = POP_COLORS.length
		stats.pipesOn         = pipesOnForUnlocks(POP_COLORS.length)
		BubbleManager.drainOpenPipes(userId)
		console.log('AscensionManager: debugUnlock:', userId)
	}


	// MARK: debugReset
	/**
	 * Debug: resets a player to a brand new player, ascension and perks
	 * included: removes their Roombas and queued pickups, then has
	 * `PlayerProgressManager` save default progress. Returns false when
	 * nothing changed. The caller checks the sender is allowed.
	 */
	export async function debugReset(userId: string): Promise<boolean> {
		const key = normalizeUserId(userId)
		if (!key || ascending.has(key)) return false
		if (!PlayerProgressManager.isReady(userId)) return false

		ascending.add(key)
		try {
			RoombaManager.forgetPlayer(userId)
			BubbleManager.dropPending(userId)
			const done = await PlayerProgressManager.reset(userId)
			console.log('AscensionManager: debugReset:', userId, done ? 'reset' : 'failed')
			return done
		} finally {
			ascending.delete(key)
		}
	}


	// MARK: debugResetAll
	/**
	 * Debug: wipes saved progress for every player. People in the scene are
	 * reset now, and the shop boards are emptied. Everyone else is reset
	 * the next time they join. The caller checks the sender is allowed.
	 */
	export async function debugResetAll(): Promise<void> {
		if (resettingAll) return
		resettingAll = true
		try {
			const epoch   = await ProgressReset.bump()
			const players = PlayerSessionManager.listActive()
			for (const userId of players) {
				const done = await debugReset(userId)
				if (done) await PlayerStatsTracker.debugReset(userId)
			}
			// After the totals are zero, so a save during the loop cannot put the old rows back.
			await LeaderboardManager.clearPlayerBoards()
			console.log('AscensionManager: debugResetAll: epoch', epoch, 'players', players.length)
		} finally {
			resettingAll = false
		}
	}


	// MARK: choosePerk
	/**
	 * Spends one of a player's perk points on perk `id`, at the terminal.
	 * Rejected without a point, for an owned perk, or one not yet connected.
	 */
	export function choosePerk(
		userId: string,
		id    : number
	): void {
		if (!Number.isInteger(id) || id < 0 || id >= PERKS.length) {
			console.log('AscensionManager: choosePerk: rejected, unknown perk', userId, id)
			return
		}
		if (!PlayerProgressManager.isReady(userId)) return
		if (!isAtTerminal(userId, 'choosePerk')) return
		if (!BubbleManager.isAscensionTerminalVisibleFor(userId)) {
			console.log('AscensionManager: choosePerk: rejected, terminal hidden', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		const perks = stats.perks ?? 0
		if (getPerkPoints(stats.ascensions ?? 0, perks) <= 0) {
			console.log('AscensionManager: choosePerk: rejected, no perk points', userId, id)
			return
		}
		if (!isPerkOpen(perks, id)) {
			console.log('AscensionManager: choosePerk: rejected, perk not open', userId, id)
			return
		}

		stats.perks = perks | (1 << id)
		console.log('AscensionManager: choosePerk:', userId, PERKS[id].label)
	}
}
