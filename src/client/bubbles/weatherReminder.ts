import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { clockSync } from 'src/shared/utils/clockSync'
import { timers } from 'src/shared/utils/timers'
import { activeExtraUntil } from 'src/shared/weather'

import { GuideArrows } from 'src/client/bubbles/guideArrows'
import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { ShopStations } from 'src/client/bubbles/shopStations'


/**
 * When to remind the local player that the weather station is there. Due
 * once nobody's boost or extra cloud has run for `IDLE_MS`, a boost can be
 * bought, the player has the stall open, and no floor arrows are leading
 * them somewhere else. It stays up until they dismiss it or someone uses the
 * weather. Dismissed, it waits for the weather to be used and go quiet again.
 */
export namespace WeatherReminder {

	// MARK: Vars
	const IDLE_MS = 5 * 60 * 1000

	let lastActiveAt = 0
	let due          = false
	let dismissed    = false
	let previewing   = false
	let didInit      = false


	// MARK: init
	/** Starts watching the weather. Idempotent. */
	export function init(): void {
		if (didInit) return
		didInit = true
		timers.setInterval(tick, 1000)
	}


	// MARK: isShowing
	/** True while the reminder should be on screen. */
	export function isShowing(): boolean {
		if (previewing) return true
		return due && !dismissed && PlayerAbilities.canShowAbilityHint()
	}


	// MARK: dismiss
	/** The player closed the reminder. */
	export function dismiss(): void {
		if (previewing) previewing = false
		else dismissed = true
	}


	// MARK: preview
	/** Shows the reminder now. Debug > UI tests calls this. */
	export function preview(): void {
		previewing = true
	}


	// MARK: tick
	function tick(): void {
		const now        = Date.now() - clockSync.getOffset()
		const sky        = ComponentStore.getOrNull(SharedWeather)
		const boostUntil = Number(sky?.boostUntil ?? 0)

		// The quiet time counts from joining at the earliest
		if (lastActiveAt === 0) lastActiveAt = now
		if (boostUntil > now || activeExtraUntil(sky?.extraUntil, now).length > 0) {
			lastActiveAt = now
			dismissed    = false
		}

		due = now - lastActiveAt >= IDLE_MS
			&& now >= Number(sky?.cooldownUntil ?? 0)
			&& ShopDoor.isOpen()
			&& ShopStations.isStationOpen('weather')
			&& !GuideArrows.isGuiding()
	}
}
