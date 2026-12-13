import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'
import { encodeEvent } from '@dcl/sdk/network/events/protocol'
import type { EventTypes } from '@dcl/sdk/network/events/registry'

import { GameStatus } from 'src/shared/enums'
import { ParticleLevel } from 'src/shared/playerPreferences'


// MARK: MessageTypes
export enum MessageType {
	REQUEST_GAME_STATE_NEXT = 'requestGameStateNext',
	REQUEST_GAME_STATE_SET  = 'requestGameStateSet',

	REQUEST_PLAYER_PREFERENCES_UPDATE = 'requestPlayerPreferencesUpdate',
	REQUEST_PLAYER_SCORE_CHANGE       = 'requestPlayerScoreChange',

	NOTIFY_SERVER_TIME = "notifyServerTime",
}

type MessageSpec = Parameters<typeof Schemas.Map>[0]


// MARK: notifySchema
/**
 * Schema for a server-to-client `NOTIFY_*` message. Adds `sentAt`, the
 * server clock at send time, which the client feeds to `clockSync`.
 * Use it for every `NOTIFY_*` message instead of `Schemas.Map`.
 */
function notifySchema<T extends MessageSpec>(fields: T) {
	return Schemas.Map({
		...fields,
		sentAt: Schemas.Int64,
	})
}


// MARK: Message schemas
const Messages = {
	[MessageType.REQUEST_GAME_STATE_NEXT]: Schemas.Map({}),

	[MessageType.REQUEST_GAME_STATE_SET]: Schemas.Map({
		status: Schemas.EnumString<GameStatus>(GameStatus, GameStatus.LOBBY),
	}),

	[MessageType.REQUEST_PLAYER_PREFERENCES_UPDATE]: Schemas.Map({
		tooltipsEnabled       : Schemas.Boolean,
		sfxEnabled            : Schemas.Boolean,
		sfxVolume             : Schemas.Number,
		musicEnabled          : Schemas.Boolean,
		musicVolume           : Schemas.Number,
		particles             : Schemas.EnumString<ParticleLevel>(ParticleLevel, ParticleLevel.FULL),
		screenShakeEnabled    : Schemas.Boolean,
		reducedFlashingEnabled: Schemas.Boolean,
	}),

	[MessageType.REQUEST_PLAYER_SCORE_CHANGE]: Schemas.Map({
		delta: Schemas.Int,
	}),

	[MessageType.NOTIFY_SERVER_TIME]: notifySchema({}),
}

export type MessagePayloads = EventTypes<typeof Messages>

// Export net
export const net = registerMessages(Messages)


// MARK: stampSentAt
/**
 * Adds `sentAt` to a `NOTIFY_*` payload. Call it at the moment of sending.
 */
export function stampSentAt<T extends object>(payload: T): T & { sentAt: number } {
	return { ...payload, sentAt: Date.now() }
}


// MARK: getMessagePayloadSizeBytes
/**
 * Returns the number of bytes a message takes on the wire, to check a
 * large payload against the comms limit while developing. Nothing calls
 * this by default, and it encodes the message a second time, so do not
 * leave it in a hot path.
 */
export function getMessagePayloadSizeBytes<K extends MessageType>(
	type   : K,
	payload: MessagePayloads[K]
): number {
	// One extra byte is the comms message type that wraps every event.
	return encodeEvent(type, payload, Messages).byteLength + 1
}
