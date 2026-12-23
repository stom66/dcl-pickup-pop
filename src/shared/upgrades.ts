import { getAscensionBonuses, PerkStat } from 'src/shared/ascension'
import { formatNumber } from 'src/shared/utils/formatNumber'


/**
 * Player stats and the upgrades that raise them. Each level-up gives one
 * upgrade point; the player spends it on one of three offered upgrades.
 * Shop upgrades (`shop: true`) are bought with pops instead. Stats come only from
 * these ranks (plus the debug reach bonus), so both runtimes compute the same
 * values from the synced `PlayerBubbleStats` component and the score.
 */


export enum UpgradeId {
	REACH          = 'reach',
	SPEED          = 'speed',
	PULSE_RADIUS   = 'pulseRadius',
	PULSE_COOLDOWN = 'pulseCooldown',
	BACKPACK       = 'backpack',
	DEPOSIT_RANGE  = 'depositRange',
	ZOOP_COOLDOWN  = 'zoopCooldown',
}


export type UpgradeRanks = Record<UpgradeId, number>


/** Field on `PlayerBubbleStats` that stores each upgrade's rank. */
export const RANK_FIELDS = {
	[UpgradeId.REACH]         : 'reachRank',
	[UpgradeId.SPEED]         : 'speedRank',
	[UpgradeId.PULSE_RADIUS]  : 'pulseRadiusRank',
	[UpgradeId.PULSE_COOLDOWN]: 'pulseCooldownRank',
	[UpgradeId.BACKPACK]      : 'backpackRank',
	[UpgradeId.DEPOSIT_RANGE] : 'depositRangeRank',
	[UpgradeId.ZOOP_COOLDOWN] : 'zoopCooldownRank',
} as const


export type RankFields = { [K in (typeof RANK_FIELDS)[UpgradeId]]: number }


export type UpgradeDefinition = {
	id     : UpgradeId
	label  : string
	icon   : string
	maxRank: number
	/** Formats the stat this upgrade changes, for "before -> after" text. */
	format : (stats: PlayerStats) => string
	/** Bought with pops at a shop computer, never offered on level-up. */
	shop?  : boolean
}


export type PlayerStats = {
	level          : number
	reachBonus     : number
	pickupDiameter : number
	jogSpeed       : number
	runSpeed       : number
	pulseRadius    : number
	pulseCooldownMs: number
	/** Pops the backpack holds before pickups stop. */
	backpackCapacity: number
	/** Metres from a tank's wall within which walking onto the pad banks. */
	depositRange   : number
	/** Zoop's cooldown from its level-up ranks and the ascension perk. */
	zoopCooldownMs : number
}


export const UpgradeSettings = {
	// Pickup reach (circle diameter, metres)
	BASE_PICKUP_DIAMETER   : 1,
	REACH_PER_RANK         : 1,
	/** Absolute cap on the pickup radius in metres, after ranks and the ascension perk. */
	MAX_PICKUP_RADIUS      : 7.5,

	// Movement (client defaults: jog 8, run 10)
	BASE_JOG_SPEED         : 8,
	BASE_RUN_SPEED         : 10,
	SPEED_PER_RANK         : 0.5,

	// Pulse ability (E)
	BASE_PULSE_RADIUS      : 6,
	/** Pulse radius at max rank, before the perk: 2x the fully upgraded pickup radius. Ranks split the gap from the base evenly. */
	MAX_PULSE_RADIUS       : 10,
	BASE_PULSE_COOLDOWN_MS : 8000,
	PULSE_COOLDOWN_PER_RANK: 750,

	// Zoop ability (F); cooldown ranks are level-up cards offered once Zoop is owned
	BASE_ZOOP_COOLDOWN_MS  : 20000,
	ZOOP_COOLDOWN_PER_RANK : 2000,

	// Backpack (pops carried before banking); doubles with each rank
	BASE_BACKPACK          : 50,

	// Tank interaction distance, metres from the tank wall; ranks bought at the tank range computer
	BASE_DEPOSIT_RANGE     : 2.5,
	DEPOSIT_RANGE_PER_RANK : 1.5,
	/** First tank range rank's price in pops; doubles each rank. */
	DEPOSIT_RANGE_BASE_COST: 100,

	// Upgrade cards offered per level-up
	OFFER_COUNT            : 3,
	/** The first this-many offers always include the backpack, while it can rank up. */
	BACKPACK_OFFERS        : 3,

	// Debug reach bonus, metres on top of the ranks
	MAX_REACH_BONUS        : 40,
	REACH_BONUS_PRESETS    : [-5, -1, 1, 5],
} as const


export const UPGRADES: UpgradeDefinition[] = [
	{
		id     : UpgradeId.REACH,
		label  : 'Reach',
		icon   : 'magnet',
		// 9 ranks: 0.5 m to 5 m radius (1 m to 10 m across) from upgrades alone
		maxRank: 9,
		format : (stats) => `${formatNumber(stats.pickupDiameter, 1)}m`,
	},
	{
		id     : UpgradeId.SPEED,
		label  : 'Speed',
		icon   : 'sprint',
		maxRank: 12,
		format : (stats) => formatNumber(stats.jogSpeed, 1),
	},
	{
		id     : UpgradeId.PULSE_RADIUS,
		label  : 'Pulse radius',
		icon   : 'echo-ripples',
		maxRank: 10,
		format : (stats) => `${formatNumber(Math.round(stats.pulseRadius * 100) / 100)}m`,
	},
	{
		id     : UpgradeId.PULSE_COOLDOWN,
		label  : 'Pulse cooldown',
		icon   : 'stopwatch',
		maxRank: 8,
		format : (stats) => `${formatNumber(Math.round(stats.pulseCooldownMs / 10) / 100)}s`,
	},
	{
		id     : UpgradeId.BACKPACK,
		label  : 'Backpack',
		icon   : 'backpack',
		maxRank: 10,
		format : (stats) => formatNumber(stats.backpackCapacity),
	},
	{
		id     : UpgradeId.ZOOP_COOLDOWN,
		label  : 'Zoop cooldown',
		icon   : 'stopwatch',
		maxRank: 5,
		format : (stats) => `${formatNumber(Math.round(stats.zoopCooldownMs / 10) / 100)}s`,
	},
	{
		id     : UpgradeId.DEPOSIT_RANGE,
		label  : 'Deposit range',
		icon   : 'radar-sweep',
		maxRank: 8,
		format : (stats) => `${formatNumber(stats.depositRange, 1)}m`,
		shop   : true,
	},
]


/** Pulse radius ranks, read from its upgrade definition. */
const PULSE_RADIUS_RANKS = UPGRADES.find((upgrade) => upgrade.id === UpgradeId.PULSE_RADIUS)?.maxRank ?? 1


// MARK: createEmptyRanks
/**
 * Ranks for a player who has picked no upgrades.
 */
export function createEmptyRanks(): UpgradeRanks {
	return {
		[UpgradeId.REACH]         : 0,
		[UpgradeId.SPEED]         : 0,
		[UpgradeId.PULSE_RADIUS]  : 0,
		[UpgradeId.PULSE_COOLDOWN]: 0,
		[UpgradeId.BACKPACK]      : 0,
		[UpgradeId.DEPOSIT_RANGE] : 0,
		[UpgradeId.ZOOP_COOLDOWN] : 0,
	}
}


// MARK: readRanks
/**
 * Upgrade ranks from a `PlayerBubbleStats` value. Missing values read as 0.
 */
export function readRanks(value: Partial<RankFields> | null | undefined): UpgradeRanks {
	const ranks = createEmptyRanks()
	if (!value) return ranks
	for (const upgrade of UPGRADES) {
		ranks[upgrade.id] = value[RANK_FIELDS[upgrade.id]] ?? 0
	}
	return ranks
}


// MARK: getUpgrade
/**
 * The definition for an upgrade id, or undefined for an unknown id.
 */
export function getUpgrade(id: string): UpgradeDefinition | undefined {
	return UPGRADES.find((upgrade) => upgrade.id === id)
}


// MARK: getSpentPoints
/**
 * Upgrade points already spent. Shop upgrades are paid in pops, so their
 * ranks do not count.
 */
export function getSpentPoints(ranks: UpgradeRanks): number {
	let spent = 0
	for (const upgrade of UPGRADES) {
		if (upgrade.shop !== true) spent += ranks[upgrade.id] ?? 0
	}
	return spent
}


// MARK: getUnspentPoints
/**
 * Points still to spend: one per level gained, minus those spent.
 */
export function getUnspentPoints(
	level: number,
	ranks: UpgradeRanks
): number {
	return Math.max(0, level - 1 - getSpentPoints(ranks))
}


// MARK: canUpgrade
/**
 * True while an upgrade is below its maximum rank.
 */
export function canUpgrade(
	ranks: UpgradeRanks,
	id   : UpgradeId
): boolean {
	const upgrade = getUpgrade(id)
	return upgrade !== undefined && (ranks[id] ?? 0) < upgrade.maxRank
}


// MARK: isLevelUpUpgrade
/**
 * True for the upgrades bought with level-up points, false for shop
 * upgrades and unknown ids.
 */
export function isLevelUpUpgrade(id: UpgradeId): boolean {
	const upgrade = getUpgrade(id)
	return upgrade !== undefined && upgrade.shop !== true
}


// MARK: getDepositRangeCost
/**
 * Price in pops of the next tank range rank after `rank`:
 * `DEPOSIT_RANGE_BASE_COST` doubled once per rank owned (100, 200, 400, ...).
 */
export function getDepositRangeCost(rank: number): number {
	return UpgradeSettings.DEPOSIT_RANGE_BASE_COST * Math.pow(2, Math.max(0, Math.floor(rank)))
}


// MARK: isPulseUpgrade
/**
 * True for the upgrades that improve Auto pulse; they are only offered
 * once the player has bought it.
 */
export function isPulseUpgrade(id: UpgradeId): boolean {
	return id === UpgradeId.PULSE_RADIUS || id === UpgradeId.PULSE_COOLDOWN
}


// MARK: isZoopUpgrade
/**
 * True for the upgrades that improve Zoop; they are only offered once the
 * player has bought it.
 */
export function isZoopUpgrade(id: UpgradeId): boolean {
	return id === UpgradeId.ZOOP_COOLDOWN
}


// MARK: getOfferedUpgrades
/**
 * The upgrades offered for the next point: `OFFER_COUNT` of the unmaxed
 * ones, shuffled with the number of points already spent as the seed, so the
 * offer stays the same until the player picks. The first `BACKPACK_OFFERS`
 * offers always include the backpack. Pulse upgrades need `ownsPulse`, Zoop
 * upgrades need `ownsZoop`;
 * shop upgrades are never offered.
 */
export function getOfferedUpgrades(
	ranks    : UpgradeRanks,
	ownsPulse: boolean,
	ownsZoop : boolean
): UpgradeDefinition[] {
	const open  = UPGRADES.filter((upgrade) => upgrade.shop !== true && canUpgrade(ranks, upgrade.id) && (ownsPulse || !isPulseUpgrade(upgrade.id)) && (ownsZoop || !isZoopUpgrade(upgrade.id)))
	const spent = getSpentPoints(ranks)
	let seed    = (spent + 1) * 2654435761

	for (let i = open.length - 1; i > 0; i--) {
		seed   = (Math.imul(seed, 1103515245) + 12345) >>> 0
		const j = seed % (i + 1)
		const t = open[i]
		open[i] = open[j]
		open[j] = t
	}

	const offer = open.slice(0, UpgradeSettings.OFFER_COUNT)
	if (spent < UpgradeSettings.BACKPACK_OFFERS && !offer.some((upgrade) => upgrade.id === UpgradeId.BACKPACK)) {
		const backpack = open.find((upgrade) => upgrade.id === UpgradeId.BACKPACK)
		if (backpack !== undefined) offer[offer.length - 1] = backpack
	}
	return offer
}


// MARK: getPlayerStats
/**
 * A player's properties from their upgrade ranks. `reachBonus` (debug) adds
 * metres to the pickup circle's diameter. Ascension perks (`perks`, a perk
 * mask) raise pickup range, backpack and Auto pulse by their shares.
 */
export function getPlayerStats(
	level     : number,
	ranks     : UpgradeRanks,
	reachBonus: number = 0,
	perks     : number = 0
): PlayerStats {
	const S     = UpgradeSettings
	const P     = getAscensionBonuses(perks)
	const bonus = Math.max(0, Math.min(S.MAX_REACH_BONUS, reachBonus || 0))
	const speed = (ranks[UpgradeId.SPEED] ?? 0) * S.SPEED_PER_RANK
	const reach = Math.min(S.MAX_PICKUP_RADIUS * 2, (S.BASE_PICKUP_DIAMETER + (ranks[UpgradeId.REACH] ?? 0) * S.REACH_PER_RANK) * (1 + P[PerkStat.PICKUP_RANGE]))
	const pulse = S.BASE_PULSE_RADIUS + (ranks[UpgradeId.PULSE_RADIUS] ?? 0) * (S.MAX_PULSE_RADIUS - S.BASE_PULSE_RADIUS) / PULSE_RADIUS_RANKS
	const wait  = S.BASE_PULSE_COOLDOWN_MS - (ranks[UpgradeId.PULSE_COOLDOWN] ?? 0) * S.PULSE_COOLDOWN_PER_RANK
	const zoop  = S.BASE_ZOOP_COOLDOWN_MS - (ranks[UpgradeId.ZOOP_COOLDOWN] ?? 0) * S.ZOOP_COOLDOWN_PER_RANK
	const pack  = S.BASE_BACKPACK * Math.pow(2, ranks[UpgradeId.BACKPACK] ?? 0)

	return {
		level,
		reachBonus      : bonus,
		pickupDiameter  : reach + bonus,
		jogSpeed        : S.BASE_JOG_SPEED + speed,
		runSpeed        : S.BASE_RUN_SPEED + speed,
		pulseRadius     : pulse * (1 + P[PerkStat.PULSE_RADIUS]),
		pulseCooldownMs : Math.round(wait * (1 - P[PerkStat.PULSE_COOLDOWN])),
		backpackCapacity: Math.floor(pack * (1 + P[PerkStat.BACKPACK])),
		depositRange    : S.BASE_DEPOSIT_RANGE + (ranks[UpgradeId.DEPOSIT_RANGE] ?? 0) * S.DEPOSIT_RANGE_PER_RANK,
		zoopCooldownMs  : Math.round(zoop * (1 - P[PerkStat.ZOOP_COOLDOWN])),
	}
}


// MARK: getUpgradedStats
/**
 * Stats as they would be with one more rank in `id`, for previews.
 */
export function getUpgradedStats(
	level     : number,
	ranks     : UpgradeRanks,
	reachBonus: number,
	id        : UpgradeId,
	perks     : number = 0
): PlayerStats {
	return getPlayerStats(level, { ...ranks, [id]: (ranks[id] ?? 0) + 1 }, reachBonus, perks)
}
