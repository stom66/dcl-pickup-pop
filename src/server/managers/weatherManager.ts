import { engine } from "@dcl/sdk/ecs"

import { ComponentStore } from "src/shared/components/componentStore"
import { SharedWeather } from "src/shared/components/definitions/shared.weather"
import { LightningSettings as LS } from "src/shared/lightning"
import { ShopSettings } from "src/shared/shop"
import { getExtraCloudCost, isNearStand, WeatherSettings as WS } from "src/shared/weather"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { findPlayerPosition } from "src/server/utils/playerPosition"


type WeatherState = {
	boostUntil    : number
	cooldownUntil : number
	extraUntil    : number[]
	extraBy       : string[]
	burstUntil    : number
	stormUntil    : number
	lightningUntil: number
}


/**
 * Server owner of `SharedWeather`. The shop's two weather computers pay
 * with pops from the backpack for a shared rain boost and a shared extra
 * cloud. It also starts the random rain bursts, one early burst for a
 * brand new player, and the occasional rainbow storm.
 */
export namespace WeatherManager {

	let elapsed     = 0
	let didInit     = false
	let nextBurstAt = 0
	let nextStormAt = 0
	let nextLightningAt = 0


	// MARK: init
	/**
	 * Starts the system that drops expired extra clouds from the synced list
	 * and starts rain bursts.
	 */
	export function init(): void {
		if (didInit) return
		didInit     = true
		nextBurstAt = Date.now() + randomBetween(WS.BURST_GAP_MIN_MS, WS.BURST_GAP_MAX_MS)
		nextStormAt = Date.now() + WS.STORM_ROLL_MS
		nextLightningAt = Date.now() + randomBetween(LS.STORM_GAP_MIN_MS, LS.STORM_GAP_MAX_MS)
		engine.addSystem(tick, undefined, 'WeatherManager.tick')
	}


	// MARK: introBurst
	/**
	 * Brings the next rain burst forward to `INTRO_BURST_MS` from now, so a
	 * brand new player meets one early. A burst that is running, or ended
	 * within `INTRO_RECENT_MS`, already counts.
	 */
	export function introBurst(userId: string): void {
		const now   = Date.now()
		const state = read()
		if (state.burstUntil > now - WS.INTRO_RECENT_MS) {
			console.log('WeatherManager: introBurst: recent burst counts for', userId)
			return
		}
		nextBurstAt = Math.min(nextBurstAt, now + WS.INTRO_BURST_MS)
		console.log('WeatherManager: introBurst: next burst at', nextBurstAt, 'for', userId)
	}


	// MARK: boost
	/**
	 * Doubles the rain for `BOOST_MS`, then locks the stand for a further
	 * `BOOST_COOLDOWN_MS` once the boost ends.
	 * Rejected when the buyer is too far, the stand is cooling down, or they
	 * cannot pay.
	 */
	export function boost(userId: string): void {
		if (!near(userId, 'boost')) return

		const now   = Date.now()
		const state = read()
		if (now < state.cooldownUntil) {
			console.log('WeatherManager: boost: rejected, cooling down', userId)
			return
		}
		if (!BubbleManager.spendCarried(userId, WS.BOOST_COST)) {
			console.log('WeatherManager: boost: rejected, not enough pops', userId)
			return
		}
		BubbleManager.noteWeatherUsed(userId)

		state.boostUntil    = now + WS.BOOST_MS
		state.cooldownUntil = state.boostUntil + WS.BOOST_COOLDOWN_MS
		write(state)
		console.log('WeatherManager: boost:', userId, 'until', state.boostUntil)
	}


	// MARK: summonCloud
	/**
	 * Adds one cloud for `CLOUD_MS`. The price starts at `CLOUD_BASE_COST`
	 * and doubles for each extra cloud already in the sky. Rejected when
	 * the sky is already full or the buyer cannot pay.
	 */
	export function summonCloud(userId: string): void {
		if (!near(userId, 'cloud')) return

		const now   = Date.now()
		const state = read()
		dropExpiredClouds(state, now)
		if (state.extraUntil.length >= WS.MAX_EXTRA_CLOUDS) {
			console.log('WeatherManager: summonCloud: rejected, sky full', userId)
			return
		}

		const cost = getExtraCloudCost(state.extraUntil.length)
		if (!BubbleManager.spendCarried(userId, cost)) {
			console.log('WeatherManager: summonCloud: rejected, not enough pops', userId, cost)
			return
		}
		BubbleManager.noteWeatherUsed(userId)

		const until = addCloud(state, userId, now)
		write(state)
		console.log('WeatherManager: summonCloud:', userId, 'paid', cost, 'until', until)
	}


	// MARK: adminCloud
	/**
	 * Admin: adds one free cloud for `CLOUD_MS`, wherever the admin is,
	 * in the admin's name.
	 * Still limited to `MAX_EXTRA_CLOUDS`. Returns false when the sky is full.
	 */
	export function adminCloud(adminId: string): boolean {
		const now   = Date.now()
		const state = read()
		dropExpiredClouds(state, now)
		if (state.extraUntil.length >= WS.MAX_EXTRA_CLOUDS) {
			console.log('WeatherManager: adminCloud: rejected, sky full')
			return false
		}

		const until = addCloud(state, adminId, now)
		write(state)
		console.log('WeatherManager: adminCloud: until', until)
		return true
	}


	// MARK: adminLightning
	/**
	 * Admin: starts a full lightning storm now, or restarts the one running.
	 * The next one is timed from its end.
	 */
	export function adminLightning(): void {
		const state = read()
		startLightning(state, Date.now())
		write(state)
	}


	// MARK: startLightning
	function startLightning(
		state: WeatherState,
		now  : number
	): void {
		state.lightningUntil = now + LS.STORM_MS
		nextLightningAt      = state.lightningUntil + randomBetween(LS.STORM_GAP_MIN_MS, LS.STORM_GAP_MAX_MS)
		console.log('WeatherManager: startLightning: until', state.lightningUntil, 'next at', nextLightningAt)
	}


	// MARK: tick
	function tick(dt: number): void {
		elapsed += dt
		if (elapsed < 0.5) return
		elapsed = 0

		const now   = Date.now()
		const state = read()
		let changed = false

		if (dropExpiredClouds(state, now)) changed = true

		if (now >= nextBurstAt && state.burstUntil <= now) {
			state.burstUntil = now + randomBetween(WS.BURST_MIN_MS, WS.BURST_MAX_MS)
			nextBurstAt      = state.burstUntil + randomBetween(WS.BURST_GAP_MIN_MS, WS.BURST_GAP_MAX_MS)
			changed          = true
			console.log('WeatherManager: tick: rain burst until', state.burstUntil, 'next at', nextBurstAt)
		}

		if (now >= nextStormAt) {
			nextStormAt = now + WS.STORM_ROLL_MS
			if (state.stormUntil <= now && Math.random() < WS.STORM_CHANCE) {
				state.stormUntil = now + WS.STORM_MS
				changed          = true
				console.log('WeatherManager: tick: rainbow storm until', state.stormUntil)
			}
		}

		// Waits out a rainbow storm, so the two never start together
		if (now >= nextLightningAt && state.stormUntil <= now) {
			startLightning(state, now)
			changed = true
		}

		if (changed) write(state)
	}


	// MARK: addCloud
	/**
	 * Adds a cloud summoned by `userId` and returns when it expires. Expiry
	 * times are kept unique, because clients tell clouds apart by them.
	 */
	function addCloud(
		state : WeatherState,
		userId: string,
		now   : number
	): number {
		let until = now + WS.CLOUD_MS
		while (state.extraUntil.indexOf(until) !== -1) until += 1
		state.extraUntil.push(until)
		state.extraBy.push(userId)
		return until
	}


	// MARK: dropExpiredClouds
	/**
	 * Removes expired clouds along with who summoned them. Returns true when
	 * any were removed.
	 */
	function dropExpiredClouds(
		state: WeatherState,
		now  : number
	): boolean {
		const before     = state.extraUntil.length
		state.extraBy    = state.extraBy.filter((_, index) => state.extraUntil[index] > now)
		state.extraUntil = state.extraUntil.filter((until) => until > now)
		return state.extraUntil.length !== before
	}


	// MARK: randomBetween
	function randomBetween(
		min: number,
		max: number
	): number {
		return Math.round(min + Math.random() * (max - min))
	}


	// MARK: near
	/** True when the player is at the stand, or the server has no transform. */
	function near(
		userId: string,
		id    : 'boost' | 'cloud'
	): boolean {
		const position = findPlayerPosition(userId)
		if (position !== null && !isNearStand(id, position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('WeatherManager: near: rejected, too far from', id, userId)
			return false
		}
		return true
	}


	// MARK: read
	function read(): WeatherState {
		const value = ComponentStore.getOrNull(SharedWeather)
		return {
			boostUntil   : Number(value?.boostUntil ?? 0),
			cooldownUntil: Number(value?.cooldownUntil ?? 0),
			extraUntil   : (value?.extraUntil ?? []).map((until) => Number(until)),
			extraBy      : [...(value?.extraBy ?? [])],
			burstUntil   : Number(value?.burstUntil ?? 0),
			stormUntil   : Number(value?.stormUntil ?? 0),
			lightningUntil: Number(value?.lightningUntil ?? 0),
		}
	}


	// MARK: write
	function write(state: WeatherState): void {
		ComponentStore.createOrReplace(SharedWeather, state)
	}
}
