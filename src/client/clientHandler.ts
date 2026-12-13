import { MessageType, net } from "src/shared/net"
import type { NotifyServerTimePayload } from "src/shared/types/shared-types"
import { clockSync } from "src/shared/utils/clockSync"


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
		net.onMessage(MessageType.NOTIFY_SERVER_TIME, (data) => { handleNotifyServerTime(data) })
	}


	// MARK: syncClock
	/**
	 * Updates the clock offset from the `sentAt` carried by every `NOTIFY_*` message.
	 */
	function syncClock(data: { sentAt: number }): void {
		clockSync.updateOffset(data.sentAt)
	}


	// MARK: handleNotifyServerTime
	function handleNotifyServerTime(data: NotifyServerTimePayload) {
		console.log("ClientHandler: handleNotifyServerTime: data", data)
		syncClock(data)
	}
}
