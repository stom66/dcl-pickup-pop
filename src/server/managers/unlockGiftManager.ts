import { engine } from "@dcl/sdk/ecs"

import { getLevelInfo } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { sumCounts } from "src/shared/tanks"
import { findUnlockAt, getDueUnlocks, getUnlockBit } from "src/shared/unlocks"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { RoombaManager } from "src/server/managers/roombaManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { findPlayerPosition } from "src/server/utils/playerPosition"


/**
 * Tops up a player who walks to something they have just unlocked in the
 * shop and cannot afford it: enough red pops go in their backpack to buy it
 * at once, past its capacity if need be. Once per unlock per player, on
 * their first run only (`unlockGifts`).
 */
export namespace UnlockGiftManager {

	const CHECK_S = 0.5
	const RED     = 0

	let elapsed = 0
	let didInit = false


	// MARK: init
	/** Starts the check. Idempotent. */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(tick, undefined, 'UnlockGiftManager.tick')
	}


	// MARK: tick
	function tick(dt: number): void {
		elapsed += dt
		if (elapsed < CHECK_S) return
		elapsed = 0
		for (const userId of ComponentStore.getOrNull(SharedGameData)?.players ?? []) check(userId)
	}


	// MARK: check
	function check(userId: string): void {
		if (!BubbleManager.isProgressReady(userId)) return
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null || (stats.ascensions ?? 0) > 0) return
		const position = findPlayerPosition(userId)
		if (position === null) return

		const level  = getLevelInfo(ScoreBoard.getScore(userId)).level
		const due    = getDueUnlocks(stats, level, RoombaManager.ownedCount(userId))
		const unlock = findUnlockAt(due, position.x, position.z)
		if (unlock === null) return

		const gifts = stats.unlockGifts ?? 0
		const bit   = getUnlockBit(unlock.id)
		if ((gifts & bit) !== 0) return

		// Someone who can already pay keeps their top-up for later
		const missing = unlock.cost - sumCounts(stats.carried)
		if (missing <= 0) return
		if (BubbleManager.addCarried(userId, RED, missing) === 0) return

		const mutable = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (mutable === null) return
		mutable.unlockGifts = gifts | bit
		console.log('UnlockGiftManager: check: topped up', userId, 'for', unlock.id, 'with', missing)
	}
}
