import { engine } from "@dcl/sdk/ecs"

import { ComponentStore } from "src/shared/components/componentStore"
import { SharedWeather } from "src/shared/components/definitions/shared.weather"
import { getExtraCloudCost, isNearStand, WeatherSettings as WS } from "src/shared/weather"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { findPlayerPosition } from "src/server/utils/playerPosition"


type WeatherState = {
	boostUntil    : number
	cooldownUntil : number
	extraUntil    : number[]
}


/**
 * Server owner of `SharedWeather`. Two of the south-edge stands pay with
 * pops from the backpack for a shared rain boost and a shared extra cloud.
 * The third, the Zoop stand, belongs to `BubbleManager.upgradeMortar`,
 * which owns the player's cooldown rank.
 */
export namespace WeatherManager {

	let elapsed = 0
	let didInit = false


	// MARK: init
	/**
	 * Starts the system that drops expired extra clouds from the synced list.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(tick, undefined, 'WeatherManager.tick')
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

		state.boostUntil    = now + WS.BOOST_MS
		state.cooldownUntil = state.boostUntil + WS.BOOST_COOLDOWN_MS
		write(state)
		console.log('WeatherManager: boost:', userId, 'until', state.boostUntil)
	}


	// MARK: summonCloud
	/**
	 * Adds one cloud for `CLOUD_MS`. The price is a quarter of the pops
	 * that cloud emits at the current base rate. Rejected when the sky is
	 * already full or the buyer cannot pay.
	 */
	export function summonCloud(userId: string): void {
		if (!near(userId, 'cloud')) return

		const now   = Date.now()
		const state = read()
		state.extraUntil = state.extraUntil.filter((until) => until > now)
		if (state.extraUntil.length >= WS.MAX_EXTRA_CLOUDS) {
			console.log('WeatherManager: summonCloud: rejected, sky full', userId)
			return
		}

		const cost = getExtraCloudCost(BubbleManager.getSpawnRate())
		if (!BubbleManager.spendCarried(userId, cost)) {
			console.log('WeatherManager: summonCloud: rejected, not enough pops', userId, cost)
			return
		}

		let until = now + WS.CLOUD_MS
		while (state.extraUntil.indexOf(until) !== -1) until += 1
		state.extraUntil.push(until)
		write(state)
		console.log('WeatherManager: summonCloud:', userId, 'paid', cost, 'until', until)
	}


	// MARK: tick
	function tick(dt: number): void {
		elapsed += dt
		if (elapsed < 0.5) return
		elapsed = 0

		const now   = Date.now()
		const state = read()
		const alive = state.extraUntil.filter((until) => until > now)
		if (alive.length === state.extraUntil.length) return
		state.extraUntil = alive
		write(state)
	}


	// MARK: near
	/** True when the player is at the stand, or the server has no transform. */
	function near(
		userId: string,
		id    : 'boost' | 'cloud'
	): boolean {
		const position = findPlayerPosition(userId)
		if (position !== null && !isNearStand(id, position.x, position.z, WS.STAND_TOLERANCE)) {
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
		}
	}


	// MARK: write
	function write(state: WeatherState): void {
		ComponentStore.createOrReplace(SharedWeather, state)
	}
}
