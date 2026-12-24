import { ALL_PERKS } from "src/shared/ascension"
import { CARRY_SLOTS, POP_COLORS } from "src/shared/bubbles"
import { getRoombaCap, MortarSettings, RoombaSettings } from "src/shared/gadgets"
import { clampUnlocked, getEarnedUnlocks } from "src/shared/progression"
import { pipesOnForUnlocks, PipeSettings } from "src/shared/tanks"
import { UNLOCKS } from "src/shared/unlocks"
import { RANK_FIELDS, UPGRADES, UpgradeId } from "src/shared/upgrades"


/**
 * Per-player progress saved across visits: score (XP and level), upgrade
 * ranks, abilities bought, backpack, tank fill, colour tallies, unlocked colours, how
 * many Roombas of each colour they own, converter pipes, and ascension.
 * The debug reach bonus is not part of it. `resetEpoch` is the server's
 * progress-wipe generation: a save from before the current one loads as a
 * new player's.
 */
export type PlayerProgressState = {
	score             : number
	roombasByColor    : number[]
	reachRank         : number
	speedRank         : number
	pulseRadiusRank   : number
	pulseCooldownRank : number
	zoopCooldownRank  : number
	backpackRank      : number
	depositRangeRank  : number
	ownsPulse         : boolean
	ownsMortar        : boolean
	mortarCooldownRank: number
	roombaSpeedRank   : number
	roombaLights      : boolean
	carried           : number[]
	tankFill          : number[]
	tanksLaunched     : number
	popsByColor       : number[]
	unlockedColors    : number
	launchesByColor   : number[]
	pipesOn           : number
	pipeHeld          : number[]
	ascensions        : number
	perks             : number
	weatherUsed       : boolean
	unlockGifts       : number
	resetEpoch        : number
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
		zoopCooldownRank  : 0,
		backpackRank      : 0,
		depositRangeRank  : 0,
		ownsPulse         : false,
		ownsMortar        : false,
		mortarCooldownRank: 0,
		roombaSpeedRank   : 0,
		roombaLights      : false,
		carried           : emptyCounts(CARRY_SLOTS),
		tankFill          : emptyCounts(),
		tanksLaunched     : 0,
		popsByColor       : emptyCounts(),
		unlockedColors    : 1,
		launchesByColor   : emptyCounts(),
		pipesOn           : 0,
		pipeHeld          : emptyCounts(),
		ascensions        : 0,
		perks             : 0,
		weatherUsed       : false,
		unlockGifts       : 0,
		resetEpoch        : 0,
	}
}


// MARK: createAscendedProgress
/**
 * A new run after ascending from `current`: everything back to the start,
 * one more ascension, and the perks, all-time stats (pops by colour,
 * tanks launched) and used-up unlock gifts kept.
 */
export function createAscendedProgress(current: PlayerProgressState): PlayerProgressState {
	return {
		...createDefaultPlayerProgress(),
		tanksLaunched: current.tanksLaunched,
		popsByColor  : [...current.popsByColor],
		ascensions   : current.ascensions + 1,
		perks        : current.perks,
		weatherUsed  : current.weatherUsed,
		unlockGifts  : current.unlockGifts,
		resetEpoch   : current.resetEpoch,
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
	// The backpack keeps a slot for white storm pops after the colours
	const carried         = readCounts(record.carried, CARRY_SLOTS)
	for (let c = unlockedColors; c < POP_COLORS.length; c++) {
		carried[0] += carried[c]
		carried[c]  = 0
	}
	const perks          = readInt(record.perks, 0, ALL_PERKS) & ALL_PERKS
	const roombasByColor = readRoombas(record, unlockedColors, getRoombaCap(perks))
	const pipesOn        = pipesOnForUnlocks(unlockedColors)
	const tankFill       = readCounts(record.tankFill)
	const pipeHeld       = readCounts(record.pipeHeld).map((held) => held % PipeSettings.RATIO)
	// A pipe only holds pops while its next tank is unlocked. Anything left
	// in a closed pipe goes back to that colour's tank.
	for (let i = 0; i < pipeHeld.length; i++) {
		if (((pipesOn >> i) & 1) === 1) continue
		tankFill[i] += pipeHeld[i]
		pipeHeld[i]  = 0
	}

	return {
		score             : readInt(record.score, 0, Number.MAX_SAFE_INTEGER),
		roombasByColor    : roombasByColor,
		reachRank         : ranks[UpgradeId.REACH],
		speedRank         : ranks[UpgradeId.SPEED],
		pulseRadiusRank   : ranks[UpgradeId.PULSE_RADIUS],
		pulseCooldownRank : ranks[UpgradeId.PULSE_COOLDOWN],
		zoopCooldownRank  : ranks[UpgradeId.ZOOP_COOLDOWN],
		backpackRank      : ranks[UpgradeId.BACKPACK],
		depositRangeRank  : ranks[UpgradeId.DEPOSIT_RANGE],
		ownsPulse         : record.ownsPulse === true,
		ownsMortar        : record.ownsMortar === true,
		mortarCooldownRank: readInt(record.mortarCooldownRank, 0, MortarSettings.MAX_DURATION_RANK),
		roombaSpeedRank   : readInt(record.roombaSpeedRank, 0, RoombaSettings.MAX_SPEED_RANK),
		roombaLights      : record.roombaLights === true,
		carried           : carried,
		tankFill          : tankFill,
		tanksLaunched     : readInt(record.tanksLaunched, 0, Number.MAX_SAFE_INTEGER),
		popsByColor       : readCounts(record.popsByColor),
		unlockedColors    : unlockedColors,
		launchesByColor   : launchesByColor,
		pipesOn           : pipesOn,
		pipeHeld          : pipeHeld,
		ascensions        : readInt(record.ascensions, 0, Number.MAX_SAFE_INTEGER),
		perks             : perks,
		weatherUsed       : record.weatherUsed === true,
		unlockGifts       : readInt(record.unlockGifts, 0, (1 << UNLOCKS.length) - 1),
		resetEpoch        : readInt(record.resetEpoch, 0, Number.MAX_SAFE_INTEGER),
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
	if (a.pulseRadiusRank !== b.pulseRadiusRank || a.pulseCooldownRank !== b.pulseCooldownRank || a.zoopCooldownRank !== b.zoopCooldownRank) return false
	if (a.backpackRank !== b.backpackRank || a.depositRangeRank !== b.depositRangeRank) return false
	if (a.mortarCooldownRank !== b.mortarCooldownRank || a.tanksLaunched !== b.tanksLaunched) return false
	if (a.ownsPulse !== b.ownsPulse || a.ownsMortar !== b.ownsMortar) return false
	if (a.roombaSpeedRank !== b.roombaSpeedRank || a.roombaLights !== b.roombaLights) return false
	if (a.unlockedColors !== b.unlockedColors) return false
	if (!sameCounts(a.launchesByColor, b.launchesByColor)) return false
	if (a.pipesOn !== b.pipesOn || !sameCounts(a.pipeHeld, b.pipeHeld)) return false
	if (a.ascensions !== b.ascensions || a.perks !== b.perks || a.resetEpoch !== b.resetEpoch) return false
	if (a.weatherUsed !== b.weatherUsed || a.unlockGifts !== b.unlockGifts) return false
	return sameCounts(a.carried, b.carried) && sameCounts(a.tankFill, b.tankFill) && sameCounts(a.popsByColor, b.popsByColor)
}


// MARK: emptyCounts
function emptyCounts(length: number = POP_COLORS.length): number[] {
	return new Array<number>(length).fill(0)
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
function readCounts(
	value : unknown,
	length: number = POP_COLORS.length
): number[] {
	const counts = emptyCounts(length)
	if (!Array.isArray(value)) return counts
	for (let i = 0; i < counts.length; i++) counts[i] = readInt(value[i], 0, Number.MAX_SAFE_INTEGER)
	return counts
}


// MARK: readRoombas
/**
 * Roombas owned per colour, at most `cap` in all and only of
 * unlocked colours. A save with only `roombaCount` gets that many red ones.
 */
function readRoombas(
	record  : Record<string, unknown>,
	unlocked: number,
	cap     : number
): number[] {
	const counts = Array.isArray(record.roombasByColor)
		? readCounts(record.roombasByColor)
		: emptyCounts()
	if (!Array.isArray(record.roombasByColor)) counts[0] = readInt(record.roombaCount, 0, cap)

	let left = cap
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
