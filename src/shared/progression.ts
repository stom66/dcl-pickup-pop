import { POP_COLORS } from 'src/shared/bubbles'


/**
 * Colour progression. A new player starts with only the first colour (red).
 * Each stage asks them to launch `TANKS_PER_STAGE` tanks of their newest
 * colour; then they pay pops into the next colour's tank to unlock it, and a
 * cloud of that colour drops out of the ceiling vent. Unlocks are per player
 * and saved. The server rains every colour that someone present has unlocked;
 * a player only sees and collects the colours they have unlocked.
 */
export const ProgressionSettings = {
	/** Tanks of the newest colour to launch before the next can be unlocked. */
	TANKS_PER_STAGE   : 3,
	/** Pops paid into the second colour's tank to unlock it. */
	FIRST_UNLOCK_COST : 250,
	/** Each later unlock costs this many times the one before. */
	UNLOCK_COST_GROWTH: 2,
	/** Spawn rate gained per extra active colour, as a share of the base rate. */
	COLOR_RATE_STEP   : 0.5,
	/** How long a new colour's cloud takes to drop out of the vent; it rains after. */
	CLOUD_EMERGE_MS   : 5000,
	/** Mouth of the ceiling vent, in scene metres. */
	VENT_X            : 32,
	VENT_Y            : 13.3,
	VENT_Z            : 32,
} as const


export type ColorProgress = {
	unlockedColors : number
	unlockPaid     : number
	launchesByColor: readonly number[]
}


/** What the player should do next. */
export type Objective =
	| { kind: 'launch', color: number, launched: number, needed: number }
	| { kind: 'unlock', color: number, paid: number, cost: number }
	| { kind: 'done' }


// MARK: clampUnlocked
/**
 * A colour count between one and every colour.
 */
export function clampUnlocked(count: number | undefined): number {
	const value = Math.floor(count ?? 1)
	if (!Number.isFinite(value)) return 1
	return Math.max(1, Math.min(POP_COLORS.length, value))
}


// MARK: getUnlockCost
/**
 * Pops needed to unlock the next colour when `unlocked` colours are open:
 * 250 for the second, then doubling.
 */
export function getUnlockCost(unlocked: number): number {
	const step = Math.max(0, clampUnlocked(unlocked) - 1)
	return Math.round(ProgressionSettings.FIRST_UNLOCK_COST * Math.pow(ProgressionSettings.UNLOCK_COST_GROWTH, step))
}


// MARK: getObjective
/**
 * The current objective: launch tanks of the newest colour, pay into the
 * next colour's tank, or nothing left to unlock.
 */
export function getObjective(progress: ColorProgress): Objective {
	const unlocked = clampUnlocked(progress.unlockedColors)
	const newest   = unlocked - 1
	const launched = progress.launchesByColor[newest] ?? 0
	const needed   = ProgressionSettings.TANKS_PER_STAGE

	if (launched < needed) return { kind: 'launch', color: newest, launched, needed }
	if (unlocked >= POP_COLORS.length) return { kind: 'done' }
	return { kind: 'unlock', color: unlocked, paid: Math.max(0, progress.unlockPaid ?? 0), cost: getUnlockCost(unlocked) }
}


// MARK: getColorSpawnRate
/**
 * Total spawn rate with `colors` active colours. It grows with each colour
 * but by less than one colour's worth, so each colour gets fewer pops as
 * more open up.
 */
export function getColorSpawnRate(
	baseRate: number,
	colors  : number
): number {
	const extra = Math.max(0, clampUnlocked(colors) - 1)
	return Math.max(0, baseRate) * (1 + extra * ProgressionSettings.COLOR_RATE_STEP)
}
