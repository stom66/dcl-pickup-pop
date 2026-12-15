import { POP_COLORS } from "src/shared/bubbles"
import { MortarSettings, RoombaSettings } from "src/shared/gadgets"
import { clampUnlocked, getEarnedUnlocks } from "src/shared/progression"
import { RANK_FIELDS, UPGRADES, UpgradeId } from "src/shared/upgrades"


/**
 * Per-player progress saved across visits: score (XP and level), upgrade
 * ranks, abilities bought, backpack, tank fill, colour tallies, unlocked colours, and how
 * many Roombas of each colour they own.
 * The debug reach bonus is not part of it.
 */
export type PlayerProgressState = {
	score             : number
	roombasByColor    : number[]
	reachRank         : number
	speedRank         : number
	pulseRadiusRank   : number
	pulseCooldownRank : number
	backpackRank      : number
	depositRangeRank  : number
	ownsPulse         : boolean
	ownsMortar        : boolean
	mortarCooldownRank: number
	roombaSpeedRank   : number
	carried           : number[]
	tankFill          : number[]
	tanksLaunched     : number
	popsByColor       : number[]
	unlockedColors    : number
	launchesByColor   : number[]
}


// MARK: createDefaultPlayerProgress
/**
 * Progress for a player with nothing saved.
 */
export function createDefaultPlayerProgress(): PlayerProgressState {
	return {
		score             : 0,
		roombasByColor    : emptyCounts(),
		reachRank         : 0,
		speedRank         : 0,
		pulseRadiusRank   : 0,
		pulseCooldownRank : 0,
		backpackRank      : 0,
		depositRangeRank  : 0,
		ownsPulse         : false,
		ownsMortar        : false,
		mortarCooldownRank: 0,
		roombaSpeedRank   : 0,
		carried           : emptyCounts(),
		tankFill          : emptyCounts(),
		tanksLaunched     : 0,
		popsByColor       : emptyCounts(),
		unlockedColors    : 1,
		launchesByColor   : emptyCounts(),
	}
}


// MARK: normalizePlayerProgress
/**
 * Defensively maps untrusted storage JSON onto the current progress shape.
 * Ranks are clamped to their caps. Counts are non-negative integers.
 * A save from before colour unlocks starts on the first colour, with any
 * carried pops of locked colours moved to it so none are stranded. Stages
 * already finished unlock their colour (saves from the pay-to-unlock
 * version), and a Roomba count from before Roomba colours becomes red ones.
 */
export function normalizePlayerProgress(raw: unknown): PlayerProgressState {
	const defaults = createDefaultPlayerProgress()
	if (!raw || typeof raw !== 'object') return defaults

	const record = raw as Record<string, unknown>
	const ranks  = {} as Record<UpgradeId, number>
	for (const upgrade of UPGRADES) {
		ranks[upgrade.id] = readInt(record[RANK_FIELDS[upgrade.id]], 0, upgrade.maxRank)
	}

	const launchesByColor = readCounts(record.launchesByColor)
	const unlockedColors  = getEarnedUnlocks({
		unlockedColors : clampUnlocked(readInt(record.unlockedColors, 1, POP_COLORS.length)),
		launchesByColor: launchesByColor,
	})
	const carried         = readCounts(record.carried)
	for (let c = unlockedColors; c < carried.length; c++) {
		carried[0] += carried[c]
		carried[c]  = 0
	}
	const roombasByColor  = readRoombas(record, unlockedColors)

	return {
		score             : readInt(record.score, 0, Number.MAX_SAFE_INTEGER),
		roombasByColor    : roombasByColor,
		reachRank         : ranks[UpgradeId.REACH],
		speedRank         : ranks[UpgradeId.SPEED],
		pulseRadiusRank   : ranks[UpgradeId.PULSE_RADIUS],
		pulseCooldownRank : ranks[UpgradeId.PULSE_COOLDOWN],
		backpackRank      : ranks[UpgradeId.BACKPACK],
		depositRangeRank  : ranks[UpgradeId.DEPOSIT_RANGE],
		ownsPulse         : record.ownsPulse === true,
		ownsMortar        : record.ownsMortar === true,
		mortarCooldownRank: readInt(record.mortarCooldownRank, 0, MortarSettings.MAX_COOLDOWN_RANK),
		roombaSpeedRank   : readInt(record.roombaSpeedRank, 0, RoombaSettings.MAX_SPEED_RANK),
		carried           : carried,
		tankFill          : readCounts(record.tankFill),
		tanksLaunched     : readInt(record.tanksLaunched, 0, Number.MAX_SAFE_INTEGER),
		popsByColor       : readCounts(record.popsByColor),
		unlockedColors    : unlockedColors,
		launchesByColor   : launchesByColor,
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
	if (a.score !== b.score || !sameCounts(a.roombasByColor, b.roombasByColor)) return false
	if (a.reachRank !== b.reachRank || a.speedRank !== b.speedRank) return false
	if (a.pulseRadiusRank !== b.pulseRadiusRank || a.pulseCooldownRank !== b.pulseCooldownRank) return false
	if (a.backpackRank !== b.backpackRank || a.depositRangeRank !== b.depositRangeRank) return false
	if (a.mortarCooldownRank !== b.mortarCooldownRank || a.tanksLaunched !== b.tanksLaunched) return false
	if (a.ownsPulse !== b.ownsPulse || a.ownsMortar !== b.ownsMortar) return false
	if (a.roombaSpeedRank !== b.roombaSpeedRank) return false
	if (a.unlockedColors !== b.unlockedColors) return false
	if (!sameCounts(a.launchesByColor, b.launchesByColor)) return false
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


// MARK: readRoombas
/**
 * Roombas owned per colour, at most `MAX_PER_PLAYER` in all and only of
 * unlocked colours. A save with only `roombaCount` gets that many red ones.
 */
function readRoombas(
	record  : Record<string, unknown>,
	unlocked: number
): number[] {
	const counts = Array.isArray(record.roombasByColor)
		? readCounts(record.roombasByColor)
		: emptyCounts()
	if (!Array.isArray(record.roombasByColor)) counts[0] = readInt(record.roombaCount, 0, RoombaSettings.MAX_PER_PLAYER)

	let left = RoombaSettings.MAX_PER_PLAYER
	for (let c = 0; c < counts.length; c++) {
		counts[c] = c < unlocked ? Math.min(counts[c], left) : 0
		left     -= counts[c]
	}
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
