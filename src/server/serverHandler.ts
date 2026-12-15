import { ComponentStore } from 'src/shared/components/componentStore'
import { ServerData } from 'src/shared/components/definitions/server.data'
import { isAdmin } from 'src/shared/data/admins'
import { GameStatus } from 'src/shared/enums'
import { MessageType, net } from 'src/shared/net'
import { IS_DEV } from 'src/shared/settings'
import { RequestBubblesBankPayload, RequestBubblesCollectPayload, RequestBubblesMortarPayload, RequestBubblesReachPayload, RequestBubblesSettingsPayload, RequestGameStateSetPayload, RequestPlayerPreferencesUpdatePayload, RequestPlayerScoreChangePayload, RequestPlayerUpgradeChoosePayload, RequestRoombasBuyPayload, RequestRoombasSellPayload, RequestAbilitiesBuyPayload, RequestTanksTradePayload } from 'src/shared/types/shared-types'

import { GameStateManager } from 'src/server/gameStates/gameStateManager'
import { BubbleManager } from 'src/server/managers/bubbleManager'
import { PlayerPreferencesManager } from 'src/server/managers/playerPreferencesManager'
import { RoombaManager } from 'src/server/managers/roombaManager'
import { ScoreBoard } from 'src/server/managers/scoreBoard'
import { WeatherManager } from 'src/server/managers/weatherManager'


export namespace serverHandler {


	// MARK: getUserId
	function getUserId(context: any): string {
		return typeof context?.from === 'string' ? context.from : ''
	}


	// MARK: init
	/**
	 * Binds authoritative net-message handlers.
	 */
	export function init() {
		net.onMessage(MessageType.REQUEST_BUBBLES_CLEAR, (_data, context) => {
			handleRequestBubblesClear(context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_COLLECT, (data, context) => {
			handleRequestBubblesCollect(data, context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_PULSE, (data, context) => {
			handleRequestBubblesPulse(data, context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_MORTAR, (data, context) => {
			handleRequestBubblesMortar(data, context)
		})
		net.onMessage(MessageType.REQUEST_ROOMBAS_BUY, (data, context) => {
			handleRequestRoombasBuy(data, context)
		})
		net.onMessage(MessageType.REQUEST_ROOMBAS_SELL, (data, context) => {
			handleRequestRoombasSell(data, context)
		})
		net.onMessage(MessageType.REQUEST_TANKS_TRADE, (data, context) => {
			handleRequestTanksTrade(data, context)
		})
		net.onMessage(MessageType.REQUEST_TANKS_RANGE_UPGRADE, (_data, context) => {
			handleRequestTanksRangeUpgrade(context)
		})
		net.onMessage(MessageType.REQUEST_ABILITIES_BUY, (data, context) => {
			handleRequestAbilitiesBuy(data, context)
		})
		net.onMessage(MessageType.REQUEST_ROOMBAS_UPGRADE, (_data, context) => {
			handleRequestRoombasUpgrade(context)
		})
		net.onMessage(MessageType.REQUEST_MORTAR_UPGRADE, (_data, context) => {
			handleRequestMortarUpgrade(context)
		})
		net.onMessage(MessageType.REQUEST_WEATHER_BOOST, (_data, context) => {
			handleRequestWeatherBoost(context)
		})
		net.onMessage(MessageType.REQUEST_WEATHER_CLOUD, (_data, context) => {
			handleRequestWeatherCloud(context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_BANK, (data, context) => {
			handleRequestBubblesBank(data, context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_REACH, (data, context) => {
			handleRequestBubblesReach(data, context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_SETTINGS, (data, context) => {
			handleRequestBubblesSettings(data, context)
		})
		net.onMessage(MessageType.REQUEST_BUBBLES_SNAPSHOT, (_data, context) => {
			handleRequestBubblesSnapshot(context)
		})
		net.onMessage(MessageType.REQUEST_GAME_STATE_NEXT, (_data, context) => {
			handleRequestGameStateNext(context)
		})
		net.onMessage(MessageType.REQUEST_GAME_STATE_SET, (data, context) => {
			handleRequestGameStateSet(data, context)
		})
		net.onMessage(MessageType.REQUEST_PLAYER_PREFERENCES_UPDATE, (data, context) => {
			handleRequestPlayerPreferencesUpdate(data, context)
		})
		net.onMessage(MessageType.REQUEST_PLAYER_SCORE_CHANGE, (data, context) => {
			handleRequestPlayerScoreChange(data, context)
		})
		net.onMessage(MessageType.REQUEST_PLAYER_UPGRADE_CHOOSE, (data, context) => {
			handleRequestPlayerUpgradeChoose(data, context)
		})
	}


	// MARK: assertDebugRequest
	/**
	 * Debug-only game-state requests. Rejects missing senders. Outside
	 * development, only wallets in `src/shared/data/admins.ts` are allowed.
	 */
	function assertDebugRequest(
		context     : any,
		functionName: string
	): boolean {
		const userId = getUserId(context)
		if (!userId) {
			console.error(`serverHandler: ${functionName}: missing sender`)
			return false
		}
		if (!IS_DEV && !isAdmin(userId)) {
			console.log(`serverHandler: ${functionName}: ignored, sender is not an admin`, userId)
			return false
		}
		return true
	}


	// MARK: handleRequestBubblesClear
	/**
	 * Removes every bubble. Debug-only.
	 */
	export function handleRequestBubblesClear(context: any) {
		if (!assertDebugRequest(context, 'handleRequestBubblesClear')) return
		BubbleManager.clear()
	}


	// MARK: handleRequestBubblesCollect
	/**
	 * Pickup request from a player. Trust only `context.from`; the manager
	 * checks each bubble against the server-read player position.
	 */
	export function handleRequestBubblesCollect(
		data   : RequestBubblesCollectPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestBubblesCollect: missing sender')
			return
		}
		BubbleManager.collect(userId, data?.epoch, data?.ids, 'pickup')
	}


	// MARK: handleRequestBubblesPulse
	/**
	 * Pulse ability request. Same checks as a pickup, against the pulse radius
	 * and the per-player cooldown.
	 */
	export function handleRequestBubblesPulse(
		data   : RequestBubblesCollectPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestBubblesPulse: missing sender')
			return
		}
		BubbleManager.collect(userId, data?.epoch, data?.ids, 'pulse')
	}


	// MARK: handleRequestBubblesMortar
	/**
	 * A mortar blast's catch. Trust only `context.from`; the manager checks
	 * the cooldown, the range to the blast and each pop's distance from it.
	 */
	export function handleRequestBubblesMortar(
		data   : RequestBubblesMortarPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestBubblesMortar: missing sender')
			return
		}
		BubbleManager.collect(userId, data?.epoch, data?.ids, 'mortar', { x: data?.x, z: data?.z })
	}


	// MARK: handleRequestRoombasBuy
	/**
	 * Buys a Roomba of one colour for the sender. The manager checks the
	 * colour, the shop distance, the per-player limit and the cost.
	 */
	export function handleRequestRoombasBuy(
		data   : RequestRoombasBuyPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestRoombasBuy: missing sender')
			return
		}
		RoombaManager.buy(userId, data?.color)
	}


	// MARK: handleRequestRoombasSell
	/**
	 * Sells one of the sender's Roombas of one colour. The manager checks the
	 * colour, the shop distance, ownership and the room for the refund.
	 */
	export function handleRequestRoombasSell(
		data   : RequestRoombasSellPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestRoombasSell: missing sender')
			return
		}
		RoombaManager.sell(userId, data?.color)
	}


	// MARK: handleRequestTanksTrade
	/**
	 * Trades the sender's full tanks of one colour for one of the next. The
	 * manager checks the colour, the exchange distance and the tank count.
	 */
	export function handleRequestTanksTrade(
		data   : RequestTanksTradePayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestTanksTrade: missing sender')
			return
		}
		BubbleManager.tradeTanks(userId, data?.from)
	}


	// MARK: handleRequestTanksRangeUpgrade
	/**
	 * Buys the sender's next tank deposit range rank. The manager checks the
	 * computer distance, the rank cap and the cost.
	 */
	export function handleRequestTanksRangeUpgrade(context: any) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestTanksRangeUpgrade: missing sender')
			return
		}
		BubbleManager.upgradeDepositRange(userId)
	}


	// MARK: handleRequestAbilitiesBuy
	/**
	 * Buys Auto pulse or Zoop for the sender. The manager checks the id,
	 * the stand distance, ownership and the cost.
	 */
	export function handleRequestAbilitiesBuy(
		data   : RequestAbilitiesBuyPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestAbilitiesBuy: missing sender')
			return
		}
		BubbleManager.buyAbility(userId, data?.ability)
	}


	// MARK: handleRequestRoombasUpgrade
	/**
	 * Buys the sender's next Roomba speed rank. The manager checks the
	 * computer distance, Roomba ownership, the rank cap and the cost.
	 */
	export function handleRequestRoombasUpgrade(context: any) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestRoombasUpgrade: missing sender')
			return
		}
		BubbleManager.upgradeRoombaSpeed(userId)
	}


	// MARK: handleRequestMortarUpgrade
	/**
	 * Buys the sender's next mortar cooldown rank. The manager checks the
	 * stand distance, the rank cap and the cost.
	 */
	export function handleRequestMortarUpgrade(context: any) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestMortarUpgrade: missing sender')
			return
		}
		BubbleManager.upgradeMortar(userId)
	}


	// MARK: handleRequestWeatherBoost
	/**
	 * Doubles the shared rain. The manager checks the stand, the cooldown
	 * and the cost.
	 */
	export function handleRequestWeatherBoost(context: any) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestWeatherBoost: missing sender')
			return
		}
		WeatherManager.boost(userId)
	}


	// MARK: handleRequestWeatherCloud
	/**
	 * Summons an extra cloud. The manager checks the stand, the cap and the cost.
	 */
	export function handleRequestWeatherCloud(context: any) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestWeatherCloud: missing sender')
			return
		}
		WeatherManager.summonCloud(userId)
	}


	// MARK: handleRequestBubblesBank
	/**
	 * Banks the sender's pops of one colour. Trust only `context.from`; the
	 * manager checks the colour and the distance to the tank.
	 */
	export function handleRequestBubblesBank(
		data   : RequestBubblesBankPayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestBubblesBank: missing sender')
			return
		}
		BubbleManager.bank(userId, data?.color)
	}


	// MARK: handleRequestBubblesReach
	/**
	 * Sets the sender's own pickup reach bonus. Debug-only.
	 */
	export function handleRequestBubblesReach(
		data   : RequestBubblesReachPayload,
		context: any
	) {
		if (!assertDebugRequest(context, 'handleRequestBubblesReach')) return
		BubbleManager.setReachBonus(getUserId(context), data?.reachBonus)
	}


	// MARK: handleRequestBubblesSettings
	/**
	 * Sets the spawn rate and bubble cap. Debug-only.
	 */
	export function handleRequestBubblesSettings(
		data   : RequestBubblesSettingsPayload,
		context: any
	) {
		if (!assertDebugRequest(context, 'handleRequestBubblesSettings')) return
		BubbleManager.setSettings(data?.spawnRate, data?.maxBubbles)
	}


	// MARK: handleRequestBubblesSnapshot
	/**
	 * Sends the live bubbles to the requesting player only.
	 */
	export function handleRequestBubblesSnapshot(context: any) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestBubblesSnapshot: missing sender')
			return
		}
		BubbleManager.sendSnapshot(userId)
	}


	// MARK: handleRequestGameStateNext
	/**
	 * Advances the match lifecycle. Debug-only.
	 */
	export function handleRequestGameStateNext(context: any) {
		if (!assertDebugRequest(context, 'handleRequestGameStateNext')) return

		const manager = GameStateManager.get()
		manager.nextState()
		console.log('serverHandler: handleRequestGameStateNext: status', manager.getStatus())
	}


	// MARK: handleRequestGameStateSet
	/**
	 * Jumps the match lifecycle to `data.status`. Debug-only.
	 */
	export function handleRequestGameStateSet(
		data   : RequestGameStateSetPayload,
		context: any
	) {
		if (!assertDebugRequest(context, 'handleRequestGameStateSet')) return

		const status = data?.status
		if (!Object.values(GameStatus).includes(status)) {
			console.error('serverHandler: handleRequestGameStateSet: invalid status', status)
			return
		}

		const manager = GameStateManager.get()
		manager.setState(status)
		console.log('serverHandler: handleRequestGameStateSet: status', manager.getStatus())
	}


	// MARK: handleRequestPlayerPreferencesUpdate
	/**
	 * Saves the sender's Settings menu choices. Trust only `context.from`:
	 * a player can change only their own preferences.
	 */
	export function handleRequestPlayerPreferencesUpdate(
		data   : RequestPlayerPreferencesUpdatePayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestPlayerPreferencesUpdate: missing sender')
			return
		}

		PlayerPreferencesManager.update(userId, data)
	}


	// MARK: handleRequestPlayerScoreChange
	/**
	 * Applies a client-requested score delta. Trust only `context.from`.
	 *
	 * PROJECT HOOK: replace this structural check with gameplay validation
	 * (earned points, anti-cheat, rate limits) before accepting the change.
	 */
	export function handleRequestPlayerScoreChange(
		data   : RequestPlayerScoreChangePayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestPlayerScoreChange: missing sender')
			return
		}

		const delta = data?.delta
		if (typeof delta !== 'number' || !Number.isInteger(delta)) {
			console.error('serverHandler: handleRequestPlayerScoreChange: invalid delta', delta)
			return
		}

		// PROJECT HOOK: authenticate that this score change is valid for the current game.
		const next = ScoreBoard.applyDelta(userId, delta)
		if (next === null) return

		const serverData = ComponentStore.getMutableOrNull(ServerData)
		if (serverData !== null) {
			serverData.internalCounter += 1
		}

		console.log('serverHandler: handleRequestPlayerScoreChange: userId', userId, 'delta', delta, 'score', next)
	}


	// MARK: handleRequestPlayerUpgradeChoose
	/**
	 * Spends one of the sender's upgrade points. Trust only `context.from`;
	 * the manager checks the points and the rank cap.
	 */
	export function handleRequestPlayerUpgradeChoose(
		data   : RequestPlayerUpgradeChoosePayload,
		context: any
	) {
		const userId = getUserId(context)
		if (!userId) {
			console.error('serverHandler: handleRequestPlayerUpgradeChoose: missing sender')
			return
		}
		BubbleManager.chooseUpgrade(userId, data?.upgrade, data?.token ?? 0)
	}
}
