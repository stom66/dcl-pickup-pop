import { POP_COLORS } from "src/shared/bubbles"
import { MortarSettings, RoombaSettings } from "src/shared/gadgets"
import { RANK_FIELDS, UPGRADES, UpgradeId } from "src/shared/upgrades"


/**
 * Per-player progress saved across visits: score (XP and level), upgrade
 * ranks, backpack, tank fill, colour tallies, and how many Roombas they own.
 * The debug reach bonus is not part of it.
 */
export type PlayerProgressState = {
	score             : number
	roombaCount       : number
	reachRank         : number
	speedRank         : number
	pulseRadiusRank   : number
	pulseCooldownRank : number
	backpackRank      : number
	depositRangeRank  : number
	mortarCooldownRank: number
	carried           : number[]
	tankFill          : number[]
	tanksLaunched     : number
	popsByColor       : number[]
}


// MARK: createDefaultPlayerProgress
/**
 * Progress for a player with nothing saved.
 */
export function createDefaultPlayerProgress(): PlayerProgressState {
	return {
		score             : 0,
		roombaCount       : 0,
		reachRank         : 0,
		speedRank         : 0,
		pulseRadiusRank   : 0,
		pulseCooldownRank : 0,
		backpackRank      : 0,
		depositRangeRank  : 0,
		mortarCooldownRank: 0,
		carried           : emptyCounts(),
		tankFill          : emptyCounts(),
		tanksLaunched     : 0,
		popsByColor       : emptyCounts(),
	}
}


// MARK: normalizePlayerProgress
/**
 * Defensively maps untrusted storage JSON onto the current progress shape.
 * Ranks are clamped to their caps. Counts are non-negative integers.
 */
export function normalizePlayerProgress(raw: unknown): PlayerProgressState {
	const defaults = createDefaultPlayerProgress()
	if (!raw || typeof raw !== 'object') return defaults

	const record = raw as Record<string, unknown>
	const ranks  = {} as Record<UpgradeId, number>
	for (const upgrade of UPGRADES) {
		ranks[upgrade.id] = readInt(record[RANK_FIELDS[upgrade.id]], 0, upgrade.maxRank)
	}

	return {
		score             : readInt(record.score, 0, Number.MAX_SAFE_INTEGER),
		roombaCount       : readInt(record.roombaCount, 0, RoombaSettings.MAX_PER_PLAYER),
		reachRank         : ranks[UpgradeId.REACH],
		speedRank         : ranks[UpgradeId.SPEED],
		pulseRadiusRank   : ranks[UpgradeId.PULSE_RADIUS],
		pulseCooldownRank : ranks[UpgradeId.PULSE_COOLDOWN],
		backpackRank      : ranks[UpgradeId.BACKPACK],
		depositRangeRank  : ranks[UpgradeId.DEPOSIT_RANGE],
		mortarCooldownRank: readInt(record.mortarCooldownRank, 0, MortarSettings.MAX_COOLDOWN_RANK),
		carried           : readCounts(record.carried),
		tankFill          : readCounts(record.tankFill),
		tanksLaunched     : readInt(record.tanksLaunched, 0, Number.MAX_SAFE_INTEGER),
		popsByColor       : readCounts(record.popsByColor),
	}
}


// MARK: samePlayerProgress
/**
 * True when two progress records would save the same JSON.
 */
export function samePlayerProgress(
	a: PlayerProgressState,
	b: PlayerProgressState
): boolean {
	if (a.score !== b.score || a.roombaCount !== b.roombaCount) return false
	if (a.reachRank !== b.reachRank || a.speedRank !== b.speedRank) return false
	if (a.pulseRadiusRank !== b.pulseRadiusRank || a.pulseCooldownRank !== b.pulseCooldownRank) return false
	if (a.backpackRank !== b.backpackRank || a.depositRangeRank !== b.depositRangeRank) return false
	if (a.mortarCooldownRank !== b.mortarCooldownRank || a.tanksLaunched !== b.tanksLaunched) return false
	return sameCounts(a.carried, b.carried) && sameCounts(a.tankFill, b.tankFill) && sameCounts(a.popsByColor, b.popsByColor)
}


// MARK: emptyCounts
function emptyCounts(): number[] {
	return new Array<number>(POP_COLORS.length).fill(0)
}


// MARK: readInt
function readInt(
	value  : unknown,
	minimum: number,
	maximum: number
): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return minimum
	return Math.max(minimum, Math.min(maximum, Math.floor(value)))
}


// MARK: readCounts
function readCounts(value: unknown): number[] {
	const counts = emptyCounts()
	if (!Array.isArray(value)) return counts
	for (let i = 0; i < counts.length; i++) counts[i] = readInt(value[i], 0, Number.MAX_SAFE_INTEGER)
	return counts
}


// MARK: sameCounts
function sameCounts(
	a: readonly number[],
	b: readonly number[]
): boolean {
	if (a.length !== b.length) return false
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
	return true
}
