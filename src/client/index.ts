import { engine, Transform } from '@dcl/sdk/ecs'
import { isStateSyncronized } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'

import { ComponentManager } from 'src/shared/components/componentManager'
import { CHRISTMAS_REINDEER, GameSettings, IS_DEV } from 'src/shared/settings'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { timers } from 'src/shared/utils/timers'

import { AbilityShop } from 'src/client/bubbles/abilityShop'
import { AscensionBadges } from 'src/client/bubbles/ascensionBadges'
import { AscensionTerminal } from 'src/client/bubbles/ascensionTerminal'
import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Clouds } from 'src/client/bubbles/clouds'
import { Reindeer } from 'src/client/bubbles/reindeer'
import { FrameRate } from 'src/client/bubbles/frameRate'
import { GuideArrows } from 'src/client/bubbles/guideArrows'
import { LeaderboardWall } from 'src/client/bubbles/leaderboardWall'
import { MilestoneWall } from 'src/client/bubbles/milestoneWall'
import { Mortar } from 'src/client/bubbles/mortar'
import { PickupRings } from 'src/client/bubbles/pickupRings'
import { Pipes } from 'src/client/bubbles/pipes'
import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { Roombas } from 'src/client/bubbles/roombas'
import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { ShopSigns } from 'src/client/bubbles/shopSigns'
import { ShopStations } from 'src/client/bubbles/shopStations'
import { ShopZones } from 'src/client/bubbles/shopZones'
import { SystemProfiler } from 'src/client/bubbles/systemProfiler'
import { TankExchange } from 'src/client/bubbles/tankExchange'
import { TankRangeShop } from 'src/client/bubbles/tankRangeShop'
import { SeedClouds } from 'src/client/bubbles/seedClouds'
import { SpecialPops } from 'src/client/bubbles/specialPops'
import { Tanks } from 'src/client/bubbles/tanks'
import { Vacuums } from 'src/client/bubbles/vacuums'
import { WeatherReminder } from 'src/client/bubbles/weatherReminder'
import { WeatherStands } from 'src/client/bubbles/weatherStands'
import { ClientHandler } from 'src/client/clientHandler'
import { ClientStore } from 'src/client/clientStore'
import { setLoadingNow } from 'src/client/loadingStatus'
import { PlayerFeedback } from 'src/client/playerFeedback'
import { ClientPlayerSceneEventPayload, initPlayerLifecycle } from 'src/client/playerLifecycle'


// MARK: initClient
/**
 * Boots the client scene, UI, stores, and component sync.
 */
export async function initClient() {

	// Before any system is added, so the stress readout can time each one
	SystemProfiler.install()

	setLoadingNow('client init')

	// MARK: Enter Scene Trigger
	var hasEnteredScene = !!getPlayer()
	initPlayerLifecycle()
	eventBus.on(ClientEvents.PLAYER_SCENE_ENTER, (data: ClientPlayerSceneEventPayload) => {
		if (data.isLocalPlayer) {
			hasEnteredScene = true
		}
	})


	// MARK: waitForSceneReady
	/**
	 * Resolves once the local player, camera, and network sync are available.
	 */
	function waitForSceneReady(): Promise<void> {
		return new Promise((resolve) => {
			// MARK: sys_waitForLoad
			function sys_waitForLoad() {
				setLoadingNow('getPlayer()')
				if (!getPlayer())                                  { console.log("initClient: waitForSceneReady: userData");           return }

				setLoadingNow('onEnterScene()')
				if (!hasEnteredScene)                              { console.log("initClient: waitForSceneReady: onEnterScene");       return }

				setLoadingNow('isStateSyncronized()')
				if (!isStateSyncronized())                         { console.log("initClient: waitForSceneReady: isStateSyncronized"); return }

				setLoadingNow('engine.PlayerEntity')
				if (!Transform.getOrNull(engine.PlayerEntity))     { console.log("initClient: waitForSceneReady: PlayerEntity");       return }

				setLoadingNow('engine.CameraEntity')
				if (!Transform.getOrNull(engine.CameraEntity))     { console.log("initClient: waitForSceneReady: CameraEntity");       return }

				engine.removeSystem(sys_waitForLoad)
				if (!ComponentManager.isReady()) setLoadingNow('ComponentManager')
				resolve()
			}

			engine.addSystem(sys_waitForLoad)
		})
	}


	// MARK: onGameLoaded
	/**
	 * Emits LOAD_COMPLETE once the scene is ready.
	 * Production holds the loading screen for `GameSettings.LOADING_SCREEN_DELAY`.
	 * Development dismisses it immediately.
	 * Call only after SetupUI so the loading layer has already subscribed.
	 */
	function onGameLoaded() {
		console.log("initClient: onGameLoaded")
		const delay = IS_DEV ? 0 : GameSettings.LOADING_SCREEN_DELAY
		timers.setTimeout(() => {
			eventBus.emit(ClientEvents.LOAD_COMPLETE, {})
		}, delay)
	}


	// Load the UI first, so we get the loading screen
	const { SetupUI } = await import('src/client/ui-screen')
	SetupUI()


	// MARK: Client Store
	void ClientStore.getInstance()
	ClientHandler.init()

	// MARK: Components
	ComponentManager.init()

	// Scene gate + component gate — then one sequential init path.
	void Promise.all([
		waitForSceneReady(),
		ComponentManager.onClientReady(),
	]).then(async () => {
		setLoadingNow('ClientStore')
		await ClientStore.getInstance().init()
		BubbleField.init()
		PickupRings.init()
		PlayerAbilities.init()
		Tanks.init()
		Mortar.init()
		Roombas.init()
		Vacuums.init()
		WeatherStands.init()
		AbilityShop.init()
		TankRangeShop.init()
		ShopSigns.init()
		ShopZones.init()
		TankExchange.init()
		Pipes.init()
		AscensionTerminal.init()
		AscensionBadges.init()
		ShopDoor.init()
		ShopStations.init()
		GuideArrows.init()
		WeatherReminder.init()
		MilestoneWall.init()
		LeaderboardWall.init()
		SpecialPops.init()
		SeedClouds.init()
		PlayerFeedback.init()
		onGameLoaded()
	}).catch((error: unknown) => {
		console.error('initClient: load failed', error)
		setLoadingNow(error instanceof Error ? error.message : 'init failed')
	})


	// MARK: Bubble rain
	// Clouds and the frame-rate probe need no server data. The bubble field
	// and rings start in the ready gate above, once the player and synced
	// state exist.
	if (CHRISTMAS_REINDEER) Reindeer.init()
	else                    Clouds.init()
	FrameRate.init()
	PopAudio.init()
}
