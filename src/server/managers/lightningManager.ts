import { engine } from "@dcl/sdk/ecs"

import { ComponentStore } from "src/shared/components/componentStore"
import { SharedWeather } from "src/shared/components/definitions/shared.weather"
import { LightningSettings as LS } from "src/shared/lightning"

import { BubbleManager } from "src/server/managers/bubbleManager"


/**
 * Times the lightning zaps. During a lightning storm, which
 * `WeatherManager` starts and the top HUD icon shows, it asks `BubbleManager` for a zap every
 * `GAP_MIN_MS` to `GAP_MAX_MS`. Rainbow storms have no zaps.
 */
export namespace LightningManager {

	const CHECK_S = 0.5

	let elapsed   = 0
	let nextZapAt = 0
	let didInit   = false


	// MARK: init
	/** Starts the zap timer. Idempotent. */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(tick, undefined, 'LightningManager.tick')
	}


	// MARK: tick
	function tick(dt: number): void {
		elapsed += dt
		if (elapsed < CHECK_S) return
		elapsed = 0

		const now = Date.now()
		if (!isLightningStorm(now)) {
			nextZapAt = 0
			return
		}
		if (nextZapAt === 0) nextZapAt = now + LS.FIRST_ZAP_MS
		if (now < nextZapAt) return

		nextZapAt = now + randomGap()
		BubbleManager.zap()
	}


	// MARK: isLightningStorm
	/** True during a lightning storm, when the HUD's sky icon shows lightning. */
	function isLightningStorm(now: number): boolean {
		const sky = ComponentStore.getOrNull(SharedWeather)
		return Number(sky?.lightningUntil ?? 0) > now && Number(sky?.stormUntil ?? 0) <= now
	}


	// MARK: randomGap
	function randomGap(): number {
		return LS.GAP_MIN_MS + Math.random() * (LS.GAP_MAX_MS - LS.GAP_MIN_MS)
	}
}
