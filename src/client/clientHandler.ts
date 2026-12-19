import { MessageType, net } from "src/shared/net"
import type { NotifyAchievementUnlockedPayload, NotifySpecialPopCollectedPayload, NotifyBubblesClearPayload, NotifyBubblesCollectPayload, NotifyBubblesPipeDrainPayload, NotifyBubblesSnapshotPayload, NotifyBubblesSpawnPayload, NotifyBubblesTankLaunchPayload, NotifyRoombasCollectPayload, NotifyServerTimePayload } from "src/shared/types/shared-types"
import { clockSync } from "src/shared/utils/clockSync"

import { AchievementToasts } from "src/client/achievementToasts"
import { BubbleField } from "src/client/bubbles/bubbleField"
import { Pipes } from "src/client/bubbles/pipes"
import { Roombas } from "src/client/bubbles/roombas"
import { SpecialPops } from "src/client/bubbles/specialPops"
import { Tanks } from "src/client/bubbles/tanks"


/**
 * Client handlers for server `NOTIFY_*` messages. Every handler starts
 * with `syncClock(data)`.
 */
export namespace ClientHandler {

	// MARK: init
	/**
	 * Binds client net-message handlers.
	 */
	export function init() {
		net.onMessage(MessageType.NOTIFY_BUBBLES_CLEAR,    (data) => { handleNotifyBubblesClear(data) })
		net.onMessage(MessageType.NOTIFY_BUBBLES_COLLECT,  (data) => { handleNotifyBubblesCollect(data) })
		net.onMessage(MessageType.NOTIFY_BUBBLES_SNAPSHOT, (data) => { handleNotifyBubblesSnapshot(data) })
		net.onMessage(MessageType.NOTIFY_BUBBLES_SPAWN,    (data) => { handleNotifyBubblesSpawn(data) })
		net.onMessage(MessageType.NOTIFY_BUBBLES_PIPE_DRAIN, (data) => { handleNotifyBubblesPipeDrain(data) })
		net.onMessage(MessageType.NOTIFY_BUBBLES_TANK_LAUNCH, (data) => { handleNotifyBubblesTankLaunch(data) })
		net.onMessage(MessageType.NOTIFY_ROOMBAS_COLLECT,  (data) => { handleNotifyRoombasCollect(data) })
		net.onMessage(MessageType.NOTIFY_SERVER_TIME,      (data) => { handleNotifyServerTime(data) })
		net.onMessage(MessageType.NOTIFY_ACHIEVEMENT_UNLOCKED, (data) => { handleNotifyAchievementUnlocked(data) })
		net.onMessage(MessageType.NOTIFY_SPECIAL_POP_COLLECTED, (data) => { syncClock(data); SpecialPops.handleCollected(data) })
	}


	// MARK: syncClock
	/**
	 * Updates the clock offset from the `sentAt` carried by every `NOTIFY_*` message.
	 */
	function syncClock(data: { sentAt: number }): void {
		clockSync.updateOffset(data.sentAt)
	}


	// MARK: handleNotifyAchievementUnlocked
	function handleNotifyAchievementUnlocked(data: NotifyAchievementUnlockedPayload) {
		syncClock(data)
		AchievementToasts.handleUnlocked(data)
	}


	// MARK: handleNotifyRoombasCollect
	function handleNotifyRoombasCollect(data: NotifyRoombasCollectPayload) {
		syncClock(data)
		Roombas.handleCollect(data)
	}


	// MARK: handleNotifyBubblesTankLaunch
	function handleNotifyBubblesTankLaunch(data: NotifyBubblesTankLaunchPayload) {
		syncClock(data)
		Tanks.handleLaunch(data)
	}


	// MARK: handleNotifyBubblesPipeDrain
	function handleNotifyBubblesPipeDrain(data: NotifyBubblesPipeDrainPayload) {
		syncClock(data)
		Pipes.playDrain(data)
	}


	// MARK: handleNotifyBubblesClear
	function handleNotifyBubblesClear(data: NotifyBubblesClearPayload) {
		syncClock(data)
		BubbleField.handleClear(data)
	}


	// MARK: handleNotifyBubblesCollect
	function handleNotifyBubblesCollect(data: NotifyBubblesCollectPayload) {
		syncClock(data)
		BubbleField.handleCollect(data)
	}


	// MARK: handleNotifyBubblesSnapshot
	function handleNotifyBubblesSnapshot(data: NotifyBubblesSnapshotPayload) {
		syncClock(data)
		BubbleField.handleSnapshot(data)
	}


	// MARK: handleNotifyBubblesSpawn
	function handleNotifyBubblesSpawn(data: NotifyBubblesSpawnPayload) {
		syncClock(data)
		BubbleField.handleSpawn(data)
	}


	// MARK: handleNotifyServerTime
	function handleNotifyServerTime(data: NotifyServerTimePayload) {
		console.log("ClientHandler: handleNotifyServerTime: data", data)
		syncClock(data)
	}
}
