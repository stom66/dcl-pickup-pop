import { GameStatus } from "src/shared/enums"
import { PlayerPreferencesState } from "src/shared/playerPreferences"
import { UpgradeId } from "src/shared/upgrades"


// MARK: RequestBubblesMortarPayload
export type RequestBubblesMortarPayload = {
	epoch  : number
	x      : number
	z      : number
	originX: number
	originZ: number
}


// MARK: NotifyRoombasCollectPayload
export type NotifyRoombasCollectPayload = {
	epoch   : number
	roombaId: number
	ids     : number[]
	sentAt  : number
}


// MARK: NotifyMilestoneUnlockedPayload
export type NotifyMilestoneUnlockedPayload = {
	userId: string
	id    : string
	/** Pops that fit in the backpack. 0 when it was full. */
	pops  : number
	/** Backpack colour the pops were paid in, a `POP_COLORS` index. */
	color : number
	sentAt: number
}


// MARK: NotifySpecialPopCollectedPayload
export type NotifySpecialPopCollectedPayload = {
	userId: string
	id    : number
	kind  : string
	reward: string
	xp    : number
	pops  : number
	sentAt: number
}


// MARK: RequestBubblesBankPayload
export type RequestBubblesBankPayload = {
	color: number
}


// MARK: RequestRoombasBuyPayload
export type RequestRoombasBuyPayload = {
	color: number
}


// MARK: RequestRoombasKickPayload
export type RequestRoombasKickPayload = {
	id  : number
	dirX: number
	dirZ: number
}


// MARK: RequestRoombasSellPayload
export type RequestRoombasSellPayload = {
	color: number
}


// MARK: RequestTanksTradePayload
export type RequestTanksTradePayload = {
	from: number
}


// MARK: RequestAbilitiesBuyPayload
export type RequestAbilitiesBuyPayload = {
	ability: string
}


// MARK: RequestAscensionPerkPayload
export type RequestAscensionPerkPayload = {
	perk: number
}


// MARK: NotifyBubblesTankLaunchPayload
export type NotifyBubblesTankLaunchPayload = {
	userId: string
	color : number
	xp    : number
	sentAt: number
}


// MARK: NotifyBubblesPipeDrainPayload
export type NotifyBubblesPipeDrainPayload = {
	userId: string
	color : number
	amount: number
	sentAt: number
}


// MARK: NotifyBubblesClearPayload
export type NotifyBubblesClearPayload = {
	epoch : number
	sentAt: number
}


// MARK: NotifyBubblesCollectPayload
export type NotifyBubblesCollectPayload = {
	epoch : number
	userId: string
	ids   : number[]
	sentAt: number
}


// MARK: NotifyBubblesSnapshotPayload
export type NotifyBubblesSnapshotPayload = {
	epoch    : number
	ids      : number[]
	positions: number[]
	sentAt   : number
}


// MARK: NotifyBubblesSpawnPayload
export type NotifyBubblesSpawnPayload = {
	epoch    : number
	firstId  : number
	positions: number[]
	sentAt   : number
}


// MARK: RequestBubblesCollectPayload
export type RequestBubblesCollectPayload = {
	epoch: number
	ids  : number[]
}


// MARK: RequestBubblesReachPayload
export type RequestBubblesReachPayload = {
	reachBonus: number
}


// MARK: RequestBubblesSettingsPayload
export type RequestBubblesSettingsPayload = {
	spawnRate : number
	maxBubbles: number
}


// MARK: NotifyServerTimePayload
export type NotifyServerTimePayload = {
	sentAt : number
}


// MARK: RequestGameStateNextPayload
export type RequestGameStateNextPayload = {
}


// MARK: RequestGameStateSetPayload
export type RequestGameStateSetPayload = {
	status: GameStatus
}


// MARK: RequestPlayerPreferencesUpdatePayload
/** The whole settings record. The server normalizes it before saving. */
export type RequestPlayerPreferencesUpdatePayload = PlayerPreferencesState


// MARK: RequestPlayerScoreChangePayload
export type RequestPlayerScoreChangePayload = {
	delta: number
}


// MARK: RequestPlayerUpgradeChoosePayload
export type RequestPlayerUpgradeChoosePayload = {
	upgrade: UpgradeId
	token  : number
}


// MARK: GameDataSnapshot
export type GameDataSnapshot = {
	players    : string[]
	startTime  : number
	phaseEndsAt: number
	status     : GameStatus
}


// MARK: RequestAdminActionPayload
export type RequestAdminActionPayload = {
	action: string
	/** A user id, or `ADMIN_TARGET_EVERYONE`; empty for scene actions. */
	target: string
	amount: number
}
