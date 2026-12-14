import { POP_COLORS } from 'src/shared/bubbles'


/**
 * Colour progression. A new player starts with only the first colour (red).
 * Each stage asks them to launch `TANKS_PER_STAGE` tanks of their newest
 * colour; the last of those launches unlocks the next colour, and a cloud of
 * that colour drops out of the ceiling vent. Unlocks are per player and
 * saved. The server rains every colour that someone present has unlocked;
 * a player only sees and collects the colours they have unlocked.
 */
export const ProgressionSettings = {
	/** Tanks of the newest colour to launch to unlock the next. */
	TANKS_PER_STAGE   : 3,
	/** Spawn rate gained per extra active colour, as a share of the base rate. */
	COLOR_RATE_STEP   : 0.5,
	/** How long a new colour's cloud takes to drop out of the vent; it rains after. */
	CLOUD_EMERGE_MS   : 5000,
	/** Mouth of the ceiling vent at the centre of the hall: x and z in scene metres, y above `FLOOR_Y`. */
	VENT_X            : 64,
	VENT_Y            : 13.8,
	VENT_Z            : 32,
} as const


export type ColorProgress = {
	unlockedColors : number
	launchesByColor: readonly number[]
}


/** What the player should do next. */
export type Objective =
	| { kind: 'launch', color: number, launched: number, needed: number }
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


// MARK: getEarnedUnlocks
/**
 * Colours unlocked once every finished stage is counted: from `unlocked`,
 * each newest colour with `TANKS_PER_STAGE` launches opens the next. Used
 * after a launch, and on load so a save from the pay-to-unlock version
 * catches up.
 */
export function getEarnedUnlocks(progress: ColorProgress): number {
	let unlocked = clampUnlocked(progress.unlockedColors)
	while (unlocked < POP_COLORS.length && (progress.launchesByColor[unlocked - 1] ?? 0) >= ProgressionSettings.TANKS_PER_STAGE) {
		unlocked += 1
	}
	return unlocked
}


// MARK: getObjective
/**
 * The current objective: launch tanks of the newest colour, or nothing
 * left to unlock.
 */
export function getObjective(progress: ColorProgress): Objective {
	const unlocked = clampUnlocked(progress.unlockedColors)
	if (unlocked >= POP_COLORS.length) return { kind: 'done' }

	const newest = unlocked - 1
	const needed = ProgressionSettings.TANKS_PER_STAGE
	return { kind: 'launch', color: newest, launched: Math.min(needed, progress.launchesByColor[newest] ?? 0), needed }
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
