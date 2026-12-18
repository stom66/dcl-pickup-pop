import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBoosts } from "src/shared/components/definitions/shared.playerRewards"
import { SpecialPopSettings } from "src/shared/specialPops"


/**
 * Temporary per-player boosts from lucky pops: double XP and double pops.
 * The end times live on the synced `PlayerBoosts` component (for the HUD)
 * and are not saved; a boost ends early if the player leaves.
 */
export namespace BoostManager {

	// MARK: start
	/**
	 * Starts, or extends to a full `BOOST_MS` from now, one of a player's boosts.
	 */
	export function start(
		userId: string,
		kind  : 'xp' | 'pops'
	): void {
		const current = ComponentStore.getOrNull(PlayerBoosts, userId)
		if (current === null) return

		const until = Date.now() + SpecialPopSettings.BOOST_MS
		ComponentStore.createOrReplace(PlayerBoosts, {
			xpUntil  : kind === 'xp'   ? until : Number(current.xpUntil ?? 0),
			popsUntil: kind === 'pops' ? until : Number(current.popsUntil ?? 0),
		}, userId)
	}


	// MARK: xpMultiplier
	/** 2 while the player's double XP runs, else 1. */
	export function xpMultiplier(userId: string): number {
		const until = Number(ComponentStore.getOrNull(PlayerBoosts, userId)?.xpUntil ?? 0)
		return until > Date.now() ? SpecialPopSettings.BOOST_MULTIPLIER : 1
	}


	// MARK: popsMultiplier
	/** 2 while the player's double pops runs, else 1. */
	export function popsMultiplier(userId: string): number {
		const until = Number(ComponentStore.getOrNull(PlayerBoosts, userId)?.popsUntil ?? 0)
		return until > Date.now() ? SpecialPopSettings.BOOST_MULTIPLIER : 1
	}
}
