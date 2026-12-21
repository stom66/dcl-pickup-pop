import { GameStatus } from 'src/shared/enums'
import { AbilityId } from 'src/shared/gadgets'
import { MessageType, net } from 'src/shared/net'
import { PlayerPreferencesState } from 'src/shared/playerPreferences'
import { UpgradeId } from 'src/shared/upgrades'
import { RequestBubblesBankPayload, RequestBubblesCollectPayload, RequestBubblesMortarPayload, RequestBubblesReachPayload, RequestBubblesSettingsPayload, RequestGameStateNextPayload, RequestGameStateSetPayload, RequestPlayerPreferencesUpdatePayload, RequestPlayerScoreChangePayload, RequestPlayerUpgradeChoosePayload, RequestRoombasBuyPayload, RequestRoombasKickPayload, RequestRoombasSellPayload, RequestAbilitiesBuyPayload, RequestAscensionPerkPayload, RequestTanksTradePayload } from 'src/shared/types/shared-types'


export namespace ClientMessaging {

	// MARK: requestRewardClaim
	/**
	 * Asks the server to grant one of the local player's pending rewards.
	 */
	export function requestRewardClaim(id: string): void {
		console.log('ClientMessaging: requestRewardClaim:', id)
		net.send(MessageType.REQUEST_REWARD_CLAIM, { id })
	}


	// MARK: requestSpecialPopCollect
	/**
	 * Tells the server the local player reached a golden or lucky pop.
	 */
	export function requestSpecialPopCollect(id: number): void {
		net.send(MessageType.REQUEST_SPECIAL_POP_COLLECT, { id })
	}


	// MARK: requestBubblesClear
	/**
	 * Asks the server to remove every bubble. Debug-only.
	 */
	export function requestBubblesClear(): void {
		console.log('ClientMessaging: requestBubblesClear')
		net.send(MessageType.REQUEST_BUBBLES_CLEAR, {})
	}


	// MARK: requestBubblesCollect
	/**
	 * Sends a batch of locally predicted pickups for the server to check.
	 * Not logged: it runs many times a second while collecting.
	 */
	export function requestBubblesCollect(
		epoch: number,
		ids  : number[]
	): void {
		const payload: RequestBubblesCollectPayload = { epoch, ids }
		net.send(MessageType.REQUEST_BUBBLES_COLLECT, payload)
	}


	// MARK: requestBubblesMortar
	/**
	 * Requests a Zoop along the horizontal look direction.
	 */
	export function requestBubblesMortar(payload: RequestBubblesMortarPayload): void {
		net.send(MessageType.REQUEST_BUBBLES_MORTAR, payload)
	}


	// MARK: requestRoombasBuy
	/**
	 * Asks the server to buy a Roomba of one colour with pops from the backpack.
	 */
	export function requestRoombasBuy(color: number): void {
		console.log('ClientMessaging: requestRoombasBuy:', color)

		const payload: RequestRoombasBuyPayload = { color }
		net.send(MessageType.REQUEST_ROOMBAS_BUY, payload)
	}


	// MARK: requestRoombasKick
	/**
	 * Asks the server to punt another player's Roomba along the local
	 * player's look direction. The client has already shown the landing.
	 */
	export function requestRoombasKick(
		id  : number,
		dirX: number,
		dirZ: number
	): void {
		const payload: RequestRoombasKickPayload = { id, dirX, dirZ }
		net.send(MessageType.REQUEST_ROOMBAS_KICK, payload)
	}


	// MARK: requestRoombasSell
	/**
	 * Asks the server to sell one of the local player's Roombas of one colour.
	 */
	export function requestRoombasSell(color: number): void {
		console.log('ClientMessaging: requestRoombasSell:', color)

		const payload: RequestRoombasSellPayload = { color }
		net.send(MessageType.REQUEST_ROOMBAS_SELL, payload)
	}


	// MARK: requestRoombasUpgrade
	/**
	 * Asks the server to buy the next Roomba speed rank.
	 */
	export function requestRoombasUpgrade(): void {
		console.log('ClientMessaging: requestRoombasUpgrade')
		net.send(MessageType.REQUEST_ROOMBAS_UPGRADE, {})
	}


	// MARK: requestRoombasLights
	/**
	 * Asks the server to buy Roomba lights.
	 */
	export function requestRoombasLights(): void {
		console.log('ClientMessaging: requestRoombasLights')
		net.send(MessageType.REQUEST_ROOMBAS_LIGHTS, {})
	}


	// MARK: requestMortarUpgrade
	/**
	 * Asks the server to buy the next Zoop duration rank.
	 */
	export function requestMortarUpgrade(): void {
		console.log('ClientMessaging: requestMortarUpgrade')
		net.send(MessageType.REQUEST_MORTAR_UPGRADE, {})
	}


	// MARK: requestWeatherBoost
	/**
	 * Asks the server to double the rain for a short time.
	 */
	export function requestWeatherBoost(): void {
		console.log('ClientMessaging: requestWeatherBoost')
		net.send(MessageType.REQUEST_WEATHER_BOOST, {})
	}


	// MARK: requestAdminAction
	/**
	 * Sends an admin menu request. The server ignores it unless the sender
	 * is an admin.
	 */
	export function requestAdminAction(
		action: string,
		target: string = '',
		amount: number = 0
	): void {
		console.log('ClientMessaging: requestAdminAction:', action, target, amount)
		net.send(MessageType.REQUEST_ADMIN_ACTION, { action, target, amount })
	}


	// MARK: requestWeatherCloud
	/**
	 * Asks the server to summon an extra cloud.
	 */
	export function requestWeatherCloud(): void {
		console.log('ClientMessaging: requestWeatherCloud')
		net.send(MessageType.REQUEST_WEATHER_CLOUD, {})
	}


	// MARK: requestBubblesPulse
	/**
	 * Sends the bubbles caught by the local player's pulse ability.
	 */
	export function requestBubblesPulse(
		epoch: number,
		ids  : number[]
	): void {
		console.log('ClientMessaging: requestBubblesPulse: count', ids.length)

		const payload: RequestBubblesCollectPayload = { epoch, ids }
		net.send(MessageType.REQUEST_BUBBLES_PULSE, payload)
	}


	// MARK: requestTanksTrade
	/**
	 * Asks the server to trade the local player's full tanks of one colour
	 * for one tank of the next colour.
	 */
	export function requestTanksTrade(from: number): void {
		console.log('ClientMessaging: requestTanksTrade:', from)

		const payload: RequestTanksTradePayload = { from }
		net.send(MessageType.REQUEST_TANKS_TRADE, payload)
	}


	// MARK: requestAscensionAscend
	/**
	 * Asks the server to ascend the local player at the Ascension terminal.
	 */
	export function requestAscensionAscend(): void {
		console.log('ClientMessaging: requestAscensionAscend')
		net.send(MessageType.REQUEST_ASCENSION_ASCEND, {})
	}


	// MARK: requestAscensionPerk
	/**
	 * Asks the server to spend a perk point on one ascension perk.
	 */
	export function requestAscensionPerk(perk: number): void {
		console.log('ClientMessaging: requestAscensionPerk:', perk)

		const payload: RequestAscensionPerkPayload = { perk }
		net.send(MessageType.REQUEST_ASCENSION_PERK, payload)
	}


	// MARK: requestPlayerProgressReset
	/**
	 * Debug: asks the server to reset all of the local player's progress.
	 */
	export function requestPlayerProgressReset(): void {
		console.log('ClientMessaging: requestPlayerProgressReset')
		net.send(MessageType.REQUEST_PLAYER_PROGRESS_RESET, {})
	}


	// MARK: requestPlayerProgressResetAll
	/**
	 * Debug: asks the server to reset every player's saved progress.
	 */
	export function requestPlayerProgressResetAll(): void {
		console.log('ClientMessaging: requestPlayerProgressResetAll')
		net.send(MessageType.REQUEST_PLAYER_PROGRESS_RESET_ALL, {})
	}


	// MARK: requestAscensionUnlock
	/**
	 * Debug: asks the server to unlock ascension for the local player.
	 */
	export function requestAscensionUnlock(): void {
		console.log('ClientMessaging: requestAscensionUnlock')
		net.send(MessageType.REQUEST_ASCENSION_UNLOCK, {})
	}


	// MARK: requestTanksRangeUpgrade
	/**
	 * Asks the server to buy the next tank deposit range rank.
	 */
	export function requestTanksRangeUpgrade(): void {
		console.log('ClientMessaging: requestTanksRangeUpgrade')
		net.send(MessageType.REQUEST_TANKS_RANGE_UPGRADE, {})
	}


	// MARK: requestAbilitiesBuy
	/**
	 * Asks the server to sell the local player an ability at the ability shop.
	 */
	export function requestAbilitiesBuy(ability: AbilityId): void {
		console.log('ClientMessaging: requestAbilitiesBuy:', ability)

		const payload: RequestAbilitiesBuyPayload = { ability }
		net.send(MessageType.REQUEST_ABILITIES_BUY, payload)
	}


	// MARK: requestBubblesBank
	/**
	 * Asks the server to empty the local backpack's pops of one colour into
	 * that colour's tank.
	 */
	export function requestBubblesBank(color: number): void {
		console.log('ClientMessaging: requestBubblesBank:', color)

		const payload: RequestBubblesBankPayload = { color }
		net.send(MessageType.REQUEST_BUBBLES_BANK, payload)
	}


	// MARK: requestBubblesReach
	/**
	 * Asks the server to set the local player's pickup reach bonus. Debug-only.
	 */
	export function requestBubblesReach(reachBonus: number): void {
		console.log('ClientMessaging: requestBubblesReach:', reachBonus)

		const payload: RequestBubblesReachPayload = { reachBonus }
		net.send(MessageType.REQUEST_BUBBLES_REACH, payload)
	}


	// MARK: requestBubblesSettings
	/**
	 * Asks the server to change the spawn rate and bubble cap. Debug-only.
	 */
	export function requestBubblesSettings(
		spawnRate : number,
		maxBubbles: number
	): void {
		console.log('ClientMessaging: requestBubblesSettings: rate', spawnRate, 'max', maxBubbles)

		const payload: RequestBubblesSettingsPayload = { spawnRate, maxBubbles }
		net.send(MessageType.REQUEST_BUBBLES_SETTINGS, payload)
	}


	// MARK: requestBubblesSnapshot
	/**
	 * Asks the server for every bubble already on the ground.
	 */
	export function requestBubblesSnapshot(): void {
		console.log('ClientMessaging: requestBubblesSnapshot')
		net.send(MessageType.REQUEST_BUBBLES_SNAPSHOT, {})
	}


	// MARK: requestGameStateNext
	/**
	 * Asks the server to advance the match lifecycle to the next phase.
	 */
	export function requestGameStateNext(): void {
		console.log('ClientMessaging: requestGameStateNext')

		const payload: RequestGameStateNextPayload = {}
		net.send(MessageType.REQUEST_GAME_STATE_NEXT, payload)
	}


	// MARK: requestGameStateSet
	/**
	 * Asks the server to jump the match lifecycle to `status`.
	 */
	export function requestGameStateSet(status: GameStatus): void {
		console.log('ClientMessaging: requestGameStateSet: status', status)

		const payload: RequestGameStateSetPayload = {
			status,
		}
		net.send(MessageType.REQUEST_GAME_STATE_SET, payload)
	}


	// MARK: requestPlayerPreferencesUpdate
	/**
	 * Asks the server to save the local player's Settings menu choices.
	 */
	export function requestPlayerPreferencesUpdate(preferences: PlayerPreferencesState): void {
		console.log('ClientMessaging: requestPlayerPreferencesUpdate', preferences)

		const payload: RequestPlayerPreferencesUpdatePayload = { ...preferences }
		net.send(MessageType.REQUEST_PLAYER_PREFERENCES_UPDATE, payload)
	}


	// MARK: requestPlayerScoreChange
	/**
	 * Asks the server to apply a score delta for the local player.
	 * Defaults to +1 when no delta is provided.
	 */
	export function requestPlayerScoreChange(delta: number = 1): void {
		console.log('ClientMessaging: requestPlayerScoreChange: delta', delta)

		const payload: RequestPlayerScoreChangePayload = {
			delta,
		}
		net.send(MessageType.REQUEST_PLAYER_SCORE_CHANGE, payload)
	}


	// MARK: requestPlayerUpgradeChoose
	/**
	 * Asks the server to spend one upgrade point on `upgrade`. `token` is
	 * reused when the same click is sent again, so the server applies it once.
	 */
	export function requestPlayerUpgradeChoose(
		upgrade: UpgradeId,
		token  : number
	): void {
		console.log('ClientMessaging: requestPlayerUpgradeChoose:', upgrade)

		const payload: RequestPlayerUpgradeChoosePayload = { upgrade, token }
		net.send(MessageType.REQUEST_PLAYER_UPGRADE_CHOOSE, payload)
	}
}
