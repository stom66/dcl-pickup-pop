import { BOOST_DURATION_MS, BOOST_FIELDS, BoostKind, getBoostUntil } from "src/shared/boosts"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBoosts } from "src/shared/components/definitions/shared.playerRewards"
import { SpecialPopSettings as SP } from "src/shared/specialPops"
import { normalizeUserId } from "src/shared/utils/userId"


/**
 * Temporary per-player boosts from special pops (`src/shared/boosts.ts`).
 * The end times live on the synced `PlayerBoosts` component (for the HUD
 * and the client's own prediction) and are not saved; a boost ends early if
 * the player leaves.
 */
export namespace BoostManager {

	/** Players given a cloud seed, by normalised id, until it runs out. */
	const seeded = new Map<string, string>()


	// MARK: start
	/**
	 * Starts, or extends to its full duration from now, one of a player's boosts.
	 */
	export function start(
		userId: string,
		kind  : BoostKind
	): void {
		const boosts = ComponentStore.getMutableOrNull(PlayerBoosts, userId)
		if (boosts === null) return
		boosts[BOOST_FIELDS[kind]] = Date.now() + BOOST_DURATION_MS[kind]
		if (kind === BoostKind.CLOUD) seeded.set(normalizeUserId(userId), userId)
	}


	// MARK: isActive
	/** True while a player's boost runs, and for `graceMs` after it ends. */
	export function isActive(
		userId : string,
		kind   : BoostKind,
		graceMs: number = 0
	): boolean {
		return getBoostUntil(ComponentStore.getOrNull(PlayerBoosts, userId), kind) + graceMs > Date.now()
	}


	// MARK: xpMultiplier
	/** 2 while the player's double XP runs, else 1. */
	export function xpMultiplier(userId: string): number {
		return isActive(userId, BoostKind.XP) ? SP.BOOST_MULTIPLIER : 1
	}


	// MARK: popsMultiplier
	/** 2 while the player's double pops runs, else 1. */
	export function popsMultiplier(userId: string): number {
		return isActive(userId, BoostKind.POPS) ? SP.BOOST_MULTIPLIER : 1
	}


	// MARK: reachToleranceMultiplier
	/**
	 * 2 while the player's double speed runs (and just after), else 1. A
	 * faster player gets further ahead of the position the server knows, so
	 * the latency tolerance on pickup checks grows by the same factor.
	 */
	export function reachToleranceMultiplier(userId: string): number {
		return isActive(userId, BoostKind.SPEED, SP.GRACE_MS) ? SP.BOOST_MULTIPLIER : 1
	}


	// MARK: cooldownMultiplier
	/**
	 * `ICE_COOLDOWN_SHARE` when an ice pop shortens a cooldown that began at
	 * `lastUse`, else 1. A cooldown keeps its cut when the ice pop runs out
	 * part-way through it, as it does on the client.
	 */
	export function cooldownMultiplier(
		userId : string,
		lastUse: number
	): number {
		const until = getBoostUntil(ComponentStore.getOrNull(PlayerBoosts, userId), BoostKind.ICE)
		return until > 0 && until + SP.GRACE_MS > lastUse ? SP.ICE_COOLDOWN_SHARE : 1
	}


	// MARK: listSeeded
	/** Players with a cloud seed raining on them now. */
	export function listSeeded(): string[] {
		const active: string[] = []
		for (const [key, userId] of seeded) {
			if (isActive(userId, BoostKind.CLOUD)) active.push(userId)
			else seeded.delete(key)
		}
		return active
	}
}
