import { getLevelInfo, POP_COLORS } from "src/shared/bubbles"


/**
 * Rewards a player claims from a popup: daily login, login streak, the
 * first visit after an update, what their Roombas collected while they
 * were away, and playtime gifts. XP rewards are a share of the XP the
 * player's current level needs, so they scale with level. Playtime gifts
 * are a quarter of that requirement; login, streak and update rewards are
 * half. The share is worked out when the reward is claimed.
 *
 * Claiming the 60-minute gift starts a rest window: leave within
 * `REST_LEAVE_MINUTES` and stay away at least `REST_MIN_HOURS`, and the
 * next visit's returning rewards (daily, streak and offline Roombas) are
 * multiplied by `REST_MULTIPLIER`. Offline Roomba pops count at most
 * `OFFLINE_MAX_HOURS` of away time.
 */
export const RewardSettings = {
	/** Share of the current level's XP requirement for login, streak and update rewards. */
	XP_SHARE                 : 0.5,
	/** Share of the current level's XP requirement for a playtime gift. */
	GIFT_XP_SHARE            : 0.25,
	/** Minutes of play in one UTC day that each give a gift, once a day each. */
	GIFT_MINUTES             : [5, 15, 30, 45, 60],
	/** Shortest time away that earns Roomba pops. */
	OFFLINE_MIN_MINUTES      : 5,
	/** Time away counted at most. */
	OFFLINE_MAX_HOURS        : 24,
	/**
	 * Pops a Roomba collects per metre it drives, while its owner is away.
	 * About 5 a minute for a Roomba at base speed.
	 */
	OFFLINE_POPS_PER_METRE   : 0.05,
	/** Wait after joining before the first popup, so the loading view has gone. */
	FIRST_POPUP_DELAY_MS     : 4000,
	/** Playtime gift, in minutes, that opens the rest window. */
	REST_GIFT_MINUTES        : 60,
	/** Minutes after claiming that gift in which leaving arms the rest bonus. */
	REST_LEAVE_MINUTES       : 5,
	/** Hours away, after leaving in that window, before the rest bonus pays. */
	REST_MIN_HOURS           : 1,
	/** Multiplier on returning rewards when the rest bonus is earned. */
	REST_MULTIPLIER          : 2,
} as const


export enum RewardKind {
	DAILY   = 'daily',
	STREAK  = 'streak',
	UPDATE  = 'update',
	OFFLINE = 'offline',
	GIFT    = 'gift',
	/** Sent by an admin from the admin menu. */
	ADMIN   = 'admin',
}


/** A reward waiting for the player to claim it. */
export type RewardOffer = {
	id     : string
	kind   : RewardKind
	title  : string
	message: string
	/** Share of the level's XP requirement granted on claim; 0 for none. */
	xpShare: number
	/** Flat XP granted on claim (offline Roomba pickups). */
	xp     : number
	/** Pops per `POP_COLORS` index put in the backpack on claim, up to its room. */
	pops   : number[]
	/** Ascensions given back on claim (admin gifts); missing means 0. */
	ascensions?: number
}


// MARK: getRewardXp
/**
 * XP an offer grants a player with `score` XP: its share of their current
 * level's requirement plus its flat XP.
 */
export function getRewardXp(
	offer: Pick<RewardOffer, 'xpShare' | 'xp'>,
	score: number
): number {
	const share = Math.max(0, offer.xpShare) * getLevelInfo(score).levelTarget
	return Math.max(0, Math.round(share + Math.max(0, offer.xp)))
}


// MARK: getLevelsXp
/**
 * XP that takes a player with `score` XP up exactly `levels` levels: the
 * requirement of their current level and of each level after it.
 */
export function getLevelsXp(
	score : number,
	levels: number
): number {
	let total = 0
	let at    = Math.max(0, Math.floor(score))
	for (let i = 0; i < Math.max(0, Math.floor(levels)); i++) {
		const step = getLevelInfo(at).levelTarget
		total += step
		at    += step
	}
	return total
}


// MARK: utcDay
/** Days since the Unix epoch, in UTC. */
export function utcDay(timestamp: number): number {
	return Math.floor(timestamp / 86_400_000)
}


// MARK: getNextGiftMinutes
/**
 * Minutes of play today the next gift needs, or null when every gift for
 * today has been given.
 */
export function getNextGiftMinutes(giftsGiven: number): number | null {
	return RewardSettings.GIFT_MINUTES[giftsGiven] ?? null
}


// MARK: giftOfferId
/**
 * Id of one playtime gift. Stable for a UTC day and a ladder minute, so a
 * gift already offered or claimed cannot be offered again that day.
 */
export function giftOfferId(
	day    : number,
	minutes: number
): string {
	return `gift-${day}-${minutes}`
}


// MARK: maxGiftAccrualSeconds
/**
 * Most play seconds one tick may add toward gifts. The shortest gap in
 * `GIFT_MINUTES` is the longest step that can still cross only one line.
 */
export function maxGiftAccrualSeconds(): number {
	const lines = RewardSettings.GIFT_MINUTES
	let gap    = Number(lines[0] ?? 1)
	for (let i = 1; i < lines.length; i++) gap = Math.min(gap, lines[i] - lines[i - 1])
	return Math.max(1, gap * 60 - 1)
}


// MARK: isHourGift
/**
 * True when this offer is the playtime gift that opens the rest window.
 */
export function isHourGift(offer: Pick<RewardOffer, 'id' | 'kind'>): boolean {
	return offer.kind === RewardKind.GIFT && offer.id.endsWith(`-${RewardSettings.REST_GIFT_MINUTES}`)
}


// MARK: isReturningReward
/**
 * True for a reward offered because the player came back: daily login,
 * streak, or Roomba pops collected while they were away.
 */
export function isReturningReward(kind: RewardKind): boolean {
	return kind === RewardKind.DAILY || kind === RewardKind.STREAK || kind === RewardKind.OFFLINE
}


// MARK: getOfflinePops
/**
 * Pops a player's Roombas collect while they are away `seconds`, per
 * colour, from Roombas owned per colour and their speed in metres a
 * second. Away time is capped at `OFFLINE_MAX_HOURS`.
 */
export function getOfflinePops(
	roombasByColor: readonly number[],
	speed         : number,
	seconds       : number
): number[] {
	const counted = Math.min(Math.max(0, seconds), RewardSettings.OFFLINE_MAX_HOURS * 3600)
	const each    = Math.floor(counted * speed * RewardSettings.OFFLINE_POPS_PER_METRE)
	return POP_COLORS.map((_c, i) => Math.max(0, Math.floor(roombasByColor[i] ?? 0)) * each)
}


// MARK: formatDuration
/** "2h 14m", "45m", "30s". */
export function formatDuration(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds))
	const h     = Math.floor(total / 3600)
	const m     = Math.floor((total % 3600) / 60)
	if (h > 0) return `${h}h ${m}m`
	if (m > 0) return `${m}m`
	return `${total}s`
}
