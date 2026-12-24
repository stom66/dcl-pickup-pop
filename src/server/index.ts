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

import { BubbleManager } from "src/server/managers/bubbleManager"
import { LeaderboardManager } from "src/server/managers/leaderboardManager"
import { LightningManager } from "src/server/managers/lightningManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { PlayerSessionManager } from "src/server/managers/playerSessionManager"
import { ProgressReset } from "src/server/managers/progressReset"
import { RoombaManager } from "src/server/managers/roombaManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { SpecialPopManager } from "src/server/managers/specialPopManager"
import { UnlockGiftManager } from "src/server/managers/unlockGiftManager"
import { VersionManager } from "src/server/managers/versionManager"
import { WeatherManager } from "src/server/managers/weatherManager"
import { isBlockedPlayer } from "src/server/metrics/blocklist"
import { Metrics } from "src/server/metrics/client"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"
import { serverHandler } from "src/server/serverHandler"
import { ServerMessaging } from "src/server/serverMessaging"
import { installWriteGuard } from "src/server/writeGuard"


const acceptedPlayers     = new Set<string>()
// When onLeaveScene fired. A player still here after the grace period was a
// dropped connection, not a real exit, and gets their session back.
const leftAt              = new Map<string, number>()
const RECONCILE_GRACE_MS  = 2000
let reconcileElapsed      = 0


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

	// First, so no client write can arrive before it
	installWriteGuard()

	// Before anything that can write storage
	await VersionManager.init()
	await ProgressReset.init()
	await Metrics.init()

	ComponentManager.init()
	VersionManager.publish()
	LeaderboardManager.init()
	PlayerStatsTracker.init()
	PlayerSessionManager.init()
	BubbleManager.init()
	SpecialPopManager.init()
	RoombaManager.init()
	WeatherManager.init()
	LightningManager.init()
	UnlockGiftManager.init()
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
		const key = normalizeUserId(userId)
		acceptedPlayers.delete(key)
		leftAt.set(key, Date.now())

		const gameData = ComponentStore.getMutableOrNull(SharedGameData)
		if (gameData !== null) {
			gameData.players = (gameData.players ?? []).filter((playerId) => !isSameUserId(playerId, userId))
		}

		// Settle accepted pickups first. Roombas and the scoreboard stay until
		// the session has copied progress out of them.
		BubbleManager.forgetPlayer(userId)
		eventBus.emit(ServerEvents.PLAYER_SCENE_LEAVE, { userId })

		// Metrics reads the player's stats and activity, so it runs before
		// the session manager writes them to storage and removes the entity.
		Metrics.sessionEnd(userId)
		void PlayerSessionManager.sessionEnd(userId).finally(() => {
			if (PlayerSessionManager.isActive(userId)) return
			RoombaManager.forgetPlayer(userId)
			ScoreBoard.removePlayer(userId)
		})
	})

	PlayerProgressManager.setOnReady((userId) => {
		if (!PlayerSessionManager.isActive(userId)) return
		const progress = PlayerProgressManager.get(userId)
		RoombaManager.ensureOwned(userId, progress.roombasByColor)
		// Nothing saved yet: a first visit gets an early rain burst
		if (progress.score === 0) WeatherManager.introBurst(userId)
	})

	engine.addSystem(seedPresentPlayers)
	engine.addSystem(reconcileTick, undefined, 'initServer.reconcilePlayers')
}


// MARK: reconcileTick
/**
 * Restores a session for an avatar that is still in the scene after a leave,
 * and retries progress loads that failed.
 */
function reconcileTick(dt: number): void {
	reconcileElapsed += dt
	if (reconcileElapsed < 1) return
	reconcileElapsed = 0

	const now = Date.now()
	for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
		const userId = identity.address
		if (!userId) continue
		const key = normalizeUserId(userId)
		if (acceptedPlayers.has(key)) {
			leftAt.delete(key)
			continue
		}

		const left = leftAt.get(key)
		if (left !== undefined && now - left < RECONCILE_GRACE_MS) continue

		leftAt.delete(key)
		console.log('initServer: reconcileTick: player still in the scene, restoring session', userId)
		ensureConnectedPlayer(userId, userId)
	}

	void PlayerProgressManager.retryUnloaded().then(() => PlayerSessionManager.resetWipedStats())

	for (const [key, left] of leftAt) {
		if (now - left >= RECONCILE_GRACE_MS) leftAt.delete(key)
	}
}
