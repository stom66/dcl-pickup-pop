import { engine } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { isAscensionTerminalVisible, isShopStationOpen, ROOMBA_SPEED_SPOT, TANK_RANGE_SPOT, type ShopStation } from 'src/shared/shop'

import { AbilityShop } from 'src/client/bubbles/abilityShop'
import { AscensionTerminal } from 'src/client/bubbles/ascensionTerminal'
import { BubbleField } from 'src/client/bubbles/bubbleField'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { RoombaCounter } from 'src/client/bubbles/roombaCounter'
import { Roombas } from 'src/client/bubbles/roombas'
import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { ShopSigns } from 'src/client/bubbles/shopSigns'
import { ShopZones } from 'src/client/bubbles/shopZones'
import { TankRangeShop } from 'src/client/bubbles/tankRangeShop'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { WeatherStands } from 'src/client/bubbles/weatherStands'


type StationShot = {
	station: ShopStation
	from   : Vector3
	at     : Vector3
	banner : string
	color  : Color4
}


// MARK: Vars
const SETTLE_MS     = 4000
const SHOT_HOLD_MS  = 4500
const BANNER_MS     = 5000
const STATION_ORDER : ShopStation[] = ['roombas', 'abilities', 'weather', 'roombaUpgrades', 'tankRange']
const ROOMBA_COLOR  = Color4.fromHexString('#7cf27cff')
const ABILITY_COLOR = Color4.fromHexString('#7fe7ffff')
const WEATHER_COLOR = Color4.fromHexString('#9fa8ffff')
const UPGRADE_COLOR = Color4.fromHexString('#5cffb0ff')


/**
 * Per-player shop stalls. On a first run each stall stays hidden until
 * its level; after the first ascension every stall stays visible. When a
 * stall opens during the session, a short camera shot looks at it.
 * Joining already past a gate shows the stall with no replay.
 */
export namespace ShopStations {

	const pendingShots: StationShot[] = []
	const seenOpen     = new Map<ShopStation, StationShot | null>()
	let statsSeenAt    = 0
	let settled        = false
	let didInit        = false


	// MARK: init
	/**
	 * Starts the stall visibility and unlock-shot system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(update, undefined, 'ShopStations.update')
	}


	// MARK: isStationOpen
	/**
	 * True when `station` is available to the local player.
	 */
	export function isStationOpen(station: ShopStation): boolean {
		const progress = localProgress()
		if (progress === null) return false
		return isShopStationOpen(station, progress.level, progress.ascensions)
	}


	// MARK: update
	function update(): void {
		const progress = localProgress()
		if (progress === null) return
		applyVisibility(progress)

		const now = Date.now()
		if (statsSeenAt === 0) statsSeenAt = now
		if (now - statsSeenAt < SETTLE_MS) {
			seenOpen.clear()
			for (const station of STATION_ORDER) {
				if (isShopStationOpen(station, progress.level, progress.ascensions)) seenOpen.set(station, null)
			}
			return
		}

		if (!settled) {
			settled = true
			console.log('ShopStations: update: stalls settled')
		}

		for (const station of STATION_ORDER) {
			if (!isShopStationOpen(station, progress.level, progress.ascensions)) {
				const shot = seenOpen.get(station)
				if (shot) {
					const index = pendingShots.indexOf(shot)
					if (index >= 0) pendingShots.splice(index, 1)
					UnlockCamera.cancelShot(shot.from)
				}
				seenOpen.delete(station)
				continue
			}
			if (seenOpen.has(station)) continue
			const shot = shotFor(station)
			seenOpen.set(station, shot)
			pendingShots.push(shot)
			console.log('ShopStations: update: unlocked', station)
		}

		queueShots()
	}


	// MARK: applyVisibility
	/** Shows or hides each stall, heading and floor zone for the local player. */
	function applyVisibility(progress: { level: number, ascensions: number, launchesByColor: readonly number[] }): void {
		const roombas        = isShopStationOpen('roombas', progress.level, progress.ascensions)
		const abilities      = isShopStationOpen('abilities', progress.level, progress.ascensions)
		const weather        = isShopStationOpen('weather', progress.level, progress.ascensions)
		const roombaUpgrades = isShopStationOpen('roombaUpgrades', progress.level, progress.ascensions)
		const tankRange      = isShopStationOpen('tankRange', progress.level, progress.ascensions)
		const ascension      = isAscensionTerminalVisible(progress.ascensions, progress.launchesByColor)

		Roombas.setCounterVisible(roombas)
		Roombas.setUpgradeVisible(roombaUpgrades)
		AbilityShop.setVisible(abilities)
		WeatherStands.setVisible(weather)
		TankRangeShop.setVisible(tankRange)
		AscensionTerminal.setVisible(ascension)

		ShopSigns.setVisible('roombas', roombas)
		ShopSigns.setVisible('roombaUpgrades', roombaUpgrades)
		ShopSigns.setVisible('abilities', abilities)
		ShopSigns.setVisible('tankRange', tankRange)
		ShopSigns.setVisible('weather', weather)
		ShopSigns.setVisible('ascension', ascension)

		ShopZones.setVisible('roombas', roombas)
		ShopZones.setVisible('weather', weather)
		ShopZones.setVisible('abilities', abilities || tankRange)
		ShopZones.setVisible('ascension', ascension)
	}


	// MARK: queueShots
	/** Hands waiting unlock shots to the camera once the shop door is open. */
	function queueShots(): void {
		if (pendingShots.length === 0) return
		if (!ShopDoor.isOpen() || ShopDoor.isCinematic()) return

		while (pendingShots.length > 0) {
			const shot = pendingShots.shift()
			if (shot === undefined) return
			UnlockCamera.playShot(shot.from, shot.at, SHOT_HOLD_MS, () => {
				PopAudio.playUnlock()
				Tanks.showHint(shot.banner, shot.color, BANNER_MS)
			})
		}
	}


	// MARK: shotFor
	function shotFor(station: ShopStation): StationShot {
		if (station === 'roombas') {
			const shot = RoombaCounter.getShot()
			return { station, from: shot.from, at: shot.at, banner: 'NEW SHOP UNLOCKED!   YOU CAN NOW BUY ROOMBAS', color: ROOMBA_COLOR }
		}
		if (station === 'abilities') {
			return {
				station,
				from  : Vector3.create(171, BS.FLOOR_Y + 2.6, 78.8),
				at    : Vector3.create(171, BS.FLOOR_Y + 1.6, 85.1),
				banner: 'NEW SHOP UNLOCKED!   YOU CAN NOW BUY AUTO PULSE AND ZOOP',
				color : ABILITY_COLOR,
			}
		}
		if (station === 'weather') {
			return {
				station,
				from  : Vector3.create(171, BS.FLOOR_Y + 2.6, 49.2),
				at    : Vector3.create(171, BS.FLOOR_Y + 1.6, 42.9),
				banner: 'NEW SHOP UNLOCKED!   YOU CAN NOW INFLUENCE THE WEATHER',
				color : WEATHER_COLOR,
			}
		}
		if (station === 'roombaUpgrades') {
			return {
				station,
				from  : Vector3.create(ROOMBA_SPEED_SPOT.x - 6.5, BS.FLOOR_Y + 2.6, ROOMBA_SPEED_SPOT.z),
				at    : Vector3.create(ROOMBA_SPEED_SPOT.x, BS.FLOOR_Y + 1.6, ROOMBA_SPEED_SPOT.z),
				banner: 'NEW SHOP UNLOCKED!   YOU CAN NOW UPGRADE YOUR ROOMBAS',
				color : ROOMBA_COLOR,
			}
		}
		return {
			station,
			from  : Vector3.create(TANK_RANGE_SPOT.x, BS.FLOOR_Y + 2.6, TANK_RANGE_SPOT.z - 6.2),
			at    : Vector3.create(TANK_RANGE_SPOT.x, BS.FLOOR_Y + 1.6, TANK_RANGE_SPOT.z),
			banner: 'NEW SHOP UNLOCKED!   YOU CAN NOW UPGRADE TANK RANGE',
			color : UPGRADE_COLOR,
		}
	}


	// MARK: localProgress
	function localProgress(): { level: number, ascensions: number, launchesByColor: readonly number[] } | null {
		const userId = getPlayer()?.userId
		const stats  = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		if (stats === null) return null
		return {
			level          : BubbleField.getLocalStats().level,
			ascensions     : stats.ascensions ?? 0,
			launchesByColor: stats.launchesByColor ?? [],
		}
	}
}
