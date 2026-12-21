import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'
import { encodeEvent } from '@dcl/sdk/network/events/protocol'
import type { EventTypes } from '@dcl/sdk/network/events/registry'

import { GameStatus } from 'src/shared/enums'
import { ParticleLevel } from 'src/shared/playerPreferences'
import { UpgradeId } from 'src/shared/upgrades'


// MARK: MessageTypes
export enum MessageType {
	REQUEST_BUBBLES_BANK     = 'requestBubblesBank',
	REQUEST_BUBBLES_CLEAR    = 'requestBubblesClear',
	REQUEST_BUBBLES_COLLECT  = 'requestBubblesCollect',
	REQUEST_BUBBLES_MORTAR   = 'requestBubblesMortar',
	REQUEST_BUBBLES_PULSE    = 'requestBubblesPulse',
	REQUEST_BUBBLES_REACH    = 'requestBubblesReach',
	REQUEST_BUBBLES_SETTINGS = 'requestBubblesSettings',
	REQUEST_BUBBLES_SNAPSHOT = 'requestBubblesSnapshot',

	REQUEST_GAME_STATE_NEXT = 'requestGameStateNext',
	REQUEST_GAME_STATE_SET  = 'requestGameStateSet',

	REQUEST_PLAYER_PREFERENCES_UPDATE = 'requestPlayerPreferencesUpdate',
	REQUEST_PLAYER_UPGRADE_CHOOSE     = 'requestPlayerUpgradeChoose',
	REQUEST_PLAYER_SCORE_CHANGE       = 'requestPlayerScoreChange',
	REQUEST_PLAYER_PROGRESS_RESET     = 'requestPlayerProgressReset',
	REQUEST_PLAYER_PROGRESS_RESET_ALL = 'requestPlayerProgressResetAll',

	REQUEST_ROOMBAS_BUY     = 'requestRoombasBuy',
	REQUEST_ROOMBAS_KICK    = 'requestRoombasKick',
	REQUEST_ROOMBAS_SELL    = 'requestRoombasSell',
	REQUEST_ROOMBAS_UPGRADE = 'requestRoombasUpgrade',
	REQUEST_ROOMBAS_LIGHTS  = 'requestRoombasLights',

	REQUEST_TANKS_TRADE         = 'requestTanksTrade',
	REQUEST_TANKS_RANGE_UPGRADE = 'requestTanksRangeUpgrade',

	REQUEST_ABILITIES_BUY = 'requestAbilitiesBuy',

	REQUEST_ASCENSION_ASCEND = 'requestAscensionAscend',
	REQUEST_ASCENSION_PERK   = 'requestAscensionPerk',
	REQUEST_ASCENSION_UNLOCK = 'requestAscensionUnlock',

	REQUEST_REWARD_CLAIM         = 'requestRewardClaim',
	REQUEST_ADMIN_ACTION         = 'requestAdminAction',
	REQUEST_SPECIAL_POP_COLLECT  = 'requestSpecialPopCollect',

	REQUEST_MORTAR_UPGRADE = 'requestMortarUpgrade',
	REQUEST_WEATHER_BOOST  = 'requestWeatherBoost',
	REQUEST_WEATHER_CLOUD  = 'requestWeatherCloud',

	NOTIFY_BUBBLES_CLEAR       = 'notifyBubblesClear',
	NOTIFY_BUBBLES_COLLECT     = 'notifyBubblesCollect',
	NOTIFY_BUBBLES_PIPE_DRAIN  = 'notifyBubblesPipeDrain',
	NOTIFY_BUBBLES_SNAPSHOT    = 'notifyBubblesSnapshot',
	NOTIFY_BUBBLES_SPAWN       = 'notifyBubblesSpawn',
	NOTIFY_BUBBLES_TANK_LAUNCH = 'notifyBubblesTankLaunch',

	NOTIFY_ROOMBAS_COLLECT = 'notifyRoombasCollect',

	NOTIFY_MILESTONE_UNLOCKED = 'notifyMilestoneUnlocked',
	NOTIFY_SPECIAL_POP_COLLECTED = 'notifySpecialPopCollected',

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
	// Empties the sender's pops of one colour into that colour's tank
	[MessageType.REQUEST_BUBBLES_BANK]: Schemas.Map({
		color: Schemas.Int,
	}),

	[MessageType.REQUEST_BUBBLES_CLEAR]: Schemas.Map({}),

	[MessageType.REQUEST_BUBBLES_COLLECT]: Schemas.Map({
		epoch: Schemas.Int,
		ids  : Schemas.Array(Schemas.Int),
	}),

	// Bubbles pulled in by the pulse ability; checked against the pulse radius and cooldown
	// Origin is a development fallback when preview lacks a player transform.
	[MessageType.REQUEST_BUBBLES_MORTAR]: Schemas.Map({
		epoch  : Schemas.Int,
		x      : Schemas.Number,
		z      : Schemas.Number,
		originX: Schemas.Number,
		originZ: Schemas.Number,
	}),

	// Buys a Roomba of one colour with pops from the sender's backpack
	[MessageType.REQUEST_ROOMBAS_BUY]: Schemas.Map({
		color: Schemas.Int,
	}),

	// Punts another player's Roomba along the sender's look direction
	[MessageType.REQUEST_ROOMBAS_KICK]: Schemas.Map({
		id  : Schemas.Int,
		dirX: Schemas.Number,
		dirZ: Schemas.Number,
	}),

	// Sells one of the sender's Roombas of one colour, refunded into the backpack
	[MessageType.REQUEST_ROOMBAS_SELL]: Schemas.Map({
		color: Schemas.Int,
	}),

	// Trades full tanks of one colour for one tank of the next, at the tank exchange
	[MessageType.REQUEST_TANKS_TRADE]: Schemas.Map({
		from: Schemas.Int,
	}),

	// Next tank deposit range rank, paid from the backpack at the tank range shop computer
	[MessageType.REQUEST_TANKS_RANGE_UPGRADE]: Schemas.Map({}),

	// Buys the Auto pulse or Zoop ability with pops from the backpack, at its stand
	[MessageType.REQUEST_ABILITIES_BUY]: Schemas.Map({
		ability: Schemas.String,
	}),

	// Starts a new run with one more perk point, at the Ascension terminal
	[MessageType.REQUEST_ASCENSION_ASCEND]: Schemas.Map({}),

	// Spends a perk point on one perk of the ascension tree, by `PERKS` id
	[MessageType.REQUEST_ASCENSION_PERK]: Schemas.Map({
		perk: Schemas.Int,
	}),

	// Debug: gives the sender every colour and three launches of the last, so the terminal unlocks
	[MessageType.REQUEST_ASCENSION_UNLOCK]: Schemas.Map({}),

	// Next Roomba speed rank, paid from the backpack at the Roomba upgrade computer
	[MessageType.REQUEST_ROOMBAS_UPGRADE]: Schemas.Map({}),

	// Roomba lights, the seventh Roomba upgrade, paid from the backpack at the same computer
	[MessageType.REQUEST_ROOMBAS_LIGHTS]: Schemas.Map({}),

	// Next Zoop duration rank, paid from the backpack at the Zoop shop computer
	[MessageType.REQUEST_MORTAR_UPGRADE]: Schemas.Map({}),

	// Doubles the shared rain for a short time
	[MessageType.REQUEST_WEATHER_BOOST]: Schemas.Map({}),

	// Adds one extra cloud for several minutes
	[MessageType.REQUEST_WEATHER_CLOUD]: Schemas.Map({}),

	// Pops a Roomba picked up; they go into its owner's backpack
	[MessageType.NOTIFY_ROOMBAS_COLLECT]: notifySchema({
		epoch   : Schemas.Int,
		roombaId: Schemas.Int,
		ids     : Schemas.Array(Schemas.Int),
	}),

	[MessageType.REQUEST_BUBBLES_PULSE]: Schemas.Map({
		epoch: Schemas.Int,
		ids  : Schemas.Array(Schemas.Int),
	}),

	// Debug: sets the sender's pickup reach bonus in metres
	[MessageType.REQUEST_BUBBLES_REACH]: Schemas.Map({
		reachBonus: Schemas.Number,
	}),

	[MessageType.REQUEST_BUBBLES_SETTINGS]: Schemas.Map({
		spawnRate : Schemas.Number,
		maxBubbles: Schemas.Int,
	}),

	[MessageType.REQUEST_BUBBLES_SNAPSHOT]: Schemas.Map({}),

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

	// Debug: resets all of the sender's saved progress, ascension included, to a new player's
	[MessageType.REQUEST_PLAYER_PROGRESS_RESET]: Schemas.Map({}),

	// Debug: resets every player's saved progress, including players who are not here
	[MessageType.REQUEST_PLAYER_PROGRESS_RESET_ALL]: Schemas.Map({}),

	[MessageType.REQUEST_PLAYER_SCORE_CHANGE]: Schemas.Map({
		delta: Schemas.Int,
	}),

	// Spends one upgrade point; the server checks points and the rank cap.
	// `token` makes a retried click apply once.
	[MessageType.REQUEST_PLAYER_UPGRADE_CHOOSE]: Schemas.Map({
		upgrade: Schemas.EnumString<UpgradeId>(UpgradeId, UpgradeId.REACH),
		token  : Schemas.Int,
	}),

	[MessageType.NOTIFY_BUBBLES_CLEAR]: notifySchema({
		epoch: Schemas.Int,
	}),

	// One collector per message; ids are bubbles the server accepted
	[MessageType.NOTIFY_BUBBLES_COLLECT]: notifySchema({
		epoch : Schemas.Int,
		userId: Schemas.String,
		ids   : Schemas.Array(Schemas.Int),
	}),

	// Bubbles already on the ground, sent to one player in chunks
	[MessageType.NOTIFY_BUBBLES_SNAPSHOT]: notifySchema({
		epoch    : Schemas.Int,
		ids      : Schemas.Array(Schemas.Int),
		positions: Schemas.Array(Schemas.Int),
	}),

	// New rain: ids run from firstId upward, one packed position each
	// A player filled a colour tank; it launches and they get bonus XP
	[MessageType.NOTIFY_BUBBLES_TANK_LAUNCH]: notifySchema({
		userId: Schemas.String,
		color : Schemas.Int,
		xp    : Schemas.Int,
	}),

	// A launched tank sent its pops through its converter pipe into the next tank
	[MessageType.NOTIFY_BUBBLES_PIPE_DRAIN]: notifySchema({
		userId: Schemas.String,
		color : Schemas.Int,
		amount: Schemas.Int,
	}),

	[MessageType.NOTIFY_BUBBLES_SPAWN]: notifySchema({
		epoch    : Schemas.Int,
		firstId  : Schemas.Int,
		positions: Schemas.Array(Schemas.Int),
	}),

	// Claims the reward at the head of the sender's queue
	[MessageType.REQUEST_REWARD_CLAIM]: Schemas.Map({
		id: Schemas.String,
	}),

	// Admin menu request (`src/shared/admin.ts`); the server checks the sender is an admin
	[MessageType.REQUEST_ADMIN_ACTION]: Schemas.Map({
		action: Schemas.String,
		target: Schemas.String,
		amount: Schemas.Int,
	}),

	// The sender reached a golden or lucky pop
	[MessageType.REQUEST_SPECIAL_POP_COLLECT]: Schemas.Map({
		id: Schemas.Int,
	}),

	// A player collected a golden or lucky pop; what it gave them
	[MessageType.NOTIFY_SPECIAL_POP_COLLECTED]: notifySchema({
		userId: Schemas.String,
		id    : Schemas.Int,
		kind  : Schemas.String,
		reward: Schemas.String,
		xp    : Schemas.Int,
		pops  : Schemas.Int,
	}),

	// A player reached a milestone; only that player shows the toast.
	// `pops` is how many of `color` fit in their backpack.
	[MessageType.NOTIFY_MILESTONE_UNLOCKED]: notifySchema({
		userId: Schemas.String,
		id    : Schemas.String,
		pops  : Schemas.Int,
		color : Schemas.Int,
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
