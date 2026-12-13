import { MessageType, net, stampSentAt } from "src/shared/net"


/**
 * Server-to-client sends. Wrap every `NOTIFY_*` payload in `stampSentAt`
 * so clients can keep their clock offset current from any message.
 */
export namespace ServerMessaging {

	// MARK: sendServerTime
	/**
	 * Broadcasts the current server clock so clients can sync offsets.
	 */
	export function sendServerTime() {
		net.send(MessageType.NOTIFY_SERVER_TIME, stampSentAt({}))
	}
}
