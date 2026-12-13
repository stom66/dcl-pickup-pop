import { VERSION } from "src/shared/data/version"


export type PlayerActivityState = {
	dataVersion      : string
	firstPlayedAt    : number
	lastPlayedAt     : number
	daysPlayed       : number
	currentPlayStreak: number
	longestPlayStreak: number
	sessionsPlayed   : number
}


const MS_PER_UTC_DAY = 86_400_000


// MARK: createDefaultPlayerActivity
/**
 * Empty activity record before the first session is applied.
 */
export function createDefaultPlayerActivity(): PlayerActivityState {
	return {
		dataVersion      : VERSION,
		firstPlayedAt    : 0,
		lastPlayedAt     : 0,
		daysPlayed       : 0,
		currentPlayStreak: 0,
		longestPlayStreak: 0,
		sessionsPlayed   : 0,
	}
}


// MARK: utcDayIndex
/**
 * UTC calendar day as days since the Unix epoch.
 */
function utcDayIndex(timestamp: number): number {
	return Math.floor(timestamp / MS_PER_UTC_DAY)
}


// MARK: readNumber
function readNumber(
	value   : unknown,
	fallback: number
): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}


// MARK: normalizePlayerActivity
/**
 * Defensively maps untrusted storage JSON onto the current activity shape.
 */
export function normalizePlayerActivity(raw: unknown): PlayerActivityState {
	const defaults = createDefaultPlayerActivity()
	if (!raw || typeof raw !== 'object') {
		return defaults
	}

	const record = raw as Record<string, unknown>

	return {
		dataVersion      : typeof record.dataVersion === 'string' ? record.dataVersion : defaults.dataVersion,
		firstPlayedAt    : readNumber(record.firstPlayedAt, defaults.firstPlayedAt),
		lastPlayedAt     : readNumber(record.lastPlayedAt, defaults.lastPlayedAt),
		daysPlayed       : readNumber(record.daysPlayed, defaults.daysPlayed),
		currentPlayStreak: readNumber(record.currentPlayStreak, defaults.currentPlayStreak),
		longestPlayStreak: readNumber(record.longestPlayStreak, defaults.longestPlayStreak),
		sessionsPlayed   : readNumber(record.sessionsPlayed, defaults.sessionsPlayed),
	}
}


// MARK: applyPlayerActivitySessionStart
/**
 * Inclusive UTC streaks: first played day is 1, the next UTC day is 2.
 * Same-day rejoins increment sessions only.
 */
export function applyPlayerActivitySessionStart(
	state: PlayerActivityState,
	now  : number = Date.now()
): PlayerActivityState {
	const today = utcDayIndex(now)
	const last  = state.lastPlayedAt > 0 ? utcDayIndex(state.lastPlayedAt) : -1

	let daysPlayed        = state.daysPlayed
	let currentPlayStreak = state.currentPlayStreak
	let firstPlayedAt     = state.firstPlayedAt

	if (last < 0) {
		firstPlayedAt     = now
		daysPlayed        = 1
		currentPlayStreak = 1
	} else if (last !== today) {
		daysPlayed        += 1
		currentPlayStreak  = last === today - 1 ? currentPlayStreak + 1 : 1
	}

	return {
		dataVersion      : VERSION,
		firstPlayedAt    : firstPlayedAt,
		lastPlayedAt     : now,
		daysPlayed       : daysPlayed,
		currentPlayStreak: currentPlayStreak,
		longestPlayStreak: Math.max(state.longestPlayStreak, currentPlayStreak),
		sessionsPlayed   : state.sessionsPlayed + 1,
	}
}
