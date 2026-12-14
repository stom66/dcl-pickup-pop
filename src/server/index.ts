import { engine, PlayerIdentityData, Transform } from "@dcl/sdk/ecs"
import { onEnterScene, onLeaveScene } from "@dcl/sdk/players"

import { ComponentManager } from "src/shared/components/componentManager"
import { ComponentStore } from "src/shared/components/componentStore"
import { SharedGameData } from "src/shared/components/definitions/shared.gameData"
import { ServerSettings } from "src/shared/settings"
import { DiscordWebhooks } from "src/shared/utils/discord-webhooks"
import { eventBus, ServerEvents } from "src/shared/utils/eventBus"
import { timers } from "src/shared/utils/timers"
import { isSameUserId, normalizeUserId } from "src/shared/utils/userId"
import { userProfileCache } from "src/shared/utils/userProfileCache"

import { GameStateManager } from "src/server/gameStates/gameStateManager"
import { BubbleManager } from "src/server/managers/bubbleManager"
import { LeaderboardManager } from "src/server/managers/leaderboardManager"
import { PlayerSessionManager } from "src/server/managers/playerSessionManager"
import { RoombaManager } from "src/server/managers/roombaManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { WeatherManager } from "src/server/managers/weatherManager"
import { isBlockedPlayer } from "src/server/metrics/blocklist"
import { Metrics } from "src/server/metrics/client"
import { serverHandler } from "src/server/serverHandler"
import { ServerMessaging } from "src/server/serverMessaging"


const acceptedPlayers = new Set<string>()


// MARK: ensureConnectedPlayer
/**
 * Recreates per-player synced state for someone already in the scene.
 * `onEnterScene` does not re-fire after a hot reload.
 */
function ensureConnectedPlayer(
	userId: string,
	name  : string
): boolean {
	const key = normalizeUserId(userId)
	if (!key || acceptedPlayers.has(key)) return false
	acceptedPlayers.add(key)

	const gameData = ComponentStore.getMutableOrNull(SharedGameData)
	if (gameData !== null) {
		const prior = gameData.players ?? []
		if (!prior.some((playerId) => isSameUserId(playerId, userId))) {
			gameData.players = [...prior, userId]
		}
	}

	ScoreBoard.ensurePlayer(userId)
	void PlayerSessionManager.sessionStart(userId).then(() => {
		// The player can leave while their stored state is loading.
		if (!acceptedPlayers.has(key)) return
		Metrics.sessionStart(userId, name)
	})
	return true
}


// MARK: seedPresentPlayers
/**
 * `PlayerIdentityData` is the SDK roster. After a remount those avatars are
 * already here, so we treat them like a join.
 */
function seedPresentPlayers(): void {
	let sawAvatar = false
	for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
		const userId = identity.address
		if (!userId) continue
		sawAvatar = true
		ensureConnectedPlayer(userId, userId)
	}
	if (sawAvatar) engine.removeSystem(seedPresentPlayers)
}


// MARK: initServer
/**
 * Boots authoritative state, persistence, metrics, and player lifecycle.
 */
export async function initServer(): Promise<void> {
		console.log("initServer: starting")

	await Metrics.init()

	ComponentManager.init()
	GameStateManager.init()
	LeaderboardManager.init()
	BubbleManager.init()
	RoombaManager.init()
	WeatherManager.init()
	void userProfileCache.init()

	serverHandler.init()

	// Periodically send the server time to the clients
	timers.setInterval(() => {
		ServerMessaging.sendServerTime()
	}, ServerSettings.SERVER_TIME_UPDATE_INTERVAL)


	// MARK: Event bindings
	onEnterScene((player) => {
		ServerMessaging.sendServerTime()
		const isNew = ensureConnectedPlayer(player.userId, player.name)
		if (!isNew) return

		if (!isBlockedPlayer(player.userId)) {
			const playerPosition = Transform.getOrNull(player.entity)?.position
			DiscordWebhooks.newPlayer(player.name, player.userId, playerPosition)
		}

		eventBus.emit(ServerEvents.PLAYER_SCENE_ENTER, { player })
	})

	onLeaveScene((userId) => {
		acceptedPlayers.delete(normalizeUserId(userId))

		const gameData = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData !== null) {
			gameData.players = (gameData.players ?? []).filter((playerId) => !isSameUserId(playerId, userId))
		}

		BubbleManager.forgetPlayer(userId)
		RoombaManager.forgetPlayer(userId)
		ScoreBoard.removePlayer(userId)
		eventBus.emit(ServerEvents.PLAYER_SCENE_LEAVE, { userId })

		// Metrics reads the player's stats and activity, so it runs before
		// the session manager writes them to storage and removes the entity.
		Metrics.sessionEnd(userId)
		void PlayerSessionManager.sessionEnd(userId)
	})

	engine.addSystem(seedPresentPlayers)
}
