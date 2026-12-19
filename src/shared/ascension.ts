import { POP_COLORS } from 'src/shared/bubbles'


/**
 * Ascension: the end of the full loop. Launching `UNLOCK_LAUNCHES` tanks of
 * the last colour (purple) in a run unlocks the Ascension terminal in the
 * shop; until then it reads "unavailable". Ascending there resets the run (XP, upgrades, backpack,
 * tanks, colours, abilities, shop ranks, Roombas and pipes) and adds one
 * to the player's ascension count, which is one perk point to spend in the
 * ascension tree. Perks, the count and all-time stats are kept. Perks raise
 * base values, so each run starts stronger.
 *
 * Perks are stored as a bit mask (`PlayerBubbleStats.perks`), bit `id`.
 * Within a `tier`, perks replace each other: the strongest owned counts.
 * Different tiers of the same stat add up.
 */
export const AscensionSettings = {
	/** Launches of the last colour in one run that unlock the terminal. */
	UNLOCK_LAUNCHES: 3,
	/**
	 * The terminal, in the shop's northeast corner. Turned 45 degrees so
	 * its screen faces into the room (southwest), about 1.4 m clear of the
	 * north and east walls, so it sits evenly in the corner.
	 */
	TERMINAL_X     : 188.5,
	TERMINAL_Z     : 84.5,
	TERMINAL_YAW   : 225,
	/** Metres from the terminal within which a click works, and the server's latency slack. */
	RANGE          : 4,
	TOLERANCE      : 3,
} as const


export enum PerkStat {
	XP             = 'xp',
	PICKUP_RANGE   = 'pickupRange',
	BONUS_POPS     = 'bonusPops',
	BACKPACK       = 'backpack',
	RAIN           = 'rain',
	ROOMBA_SPEED   = 'roombaSpeed',
	ROOMBA_CAP     = 'roombaCap',
	PULSE_COOLDOWN = 'pulseCooldown',
	ZOOP_COOLDOWN  = 'zoopCooldown',
	PULSE_RADIUS   = 'pulseRadius',
	ZOOP_RADIUS    = 'zoopRadius',
}


export type PerkBranch = 'root' | 'collector' | 'weather' | 'robotics' | 'abilities' | 'capstone'


export type PerkDefinition = {
	/** Bit in the perk mask; also the node's number in the tree, less one. */
	id    : number
	branch: PerkBranch
	label : string
	icon  : string
	stat  : PerkStat
	/** Perks in the same tier replace each other; the strongest counts. */
	tier  : string
	/** Share for percentages (0.2 is 20%), count for the Roomba cap, pops per pickup for bonus pops. */
	value : number
	/** Bonus pops only: one bonus of `bonus` pops for every `every` picked up. */
	every?: number
	bonus?: number
	/** Perks this one connects from; owning any one of them opens it. */
	needs : number[]
}


export type AscensionBonuses = Record<PerkStat, number> & {
	/** The bonus pops rule: `bonusAmount` extra for every `bonusEvery` picked up, or `bonusEvery` 0 for none. */
	bonusEvery : number
	bonusAmount: number
}


// MARK: perk
function perk(
	id    : number,
	branch: PerkBranch,
	label : string,
	icon  : string,
	stat  : PerkStat,
	tier  : string,
	value : number,
	needs : number[]
): PerkDefinition {
	return { id, branch, label, icon, stat, tier, value, needs }
}


// MARK: bonusPerk
function bonusPerk(
	id   : number,
	label: string,
	every: number,
	bonus: number,
	needs: number[]
): PerkDefinition {
	return { id, branch: 'collector', label, icon: 'cash', stat: PerkStat.BONUS_POPS, tier: 'bonusPops', value: bonus / every, every, bonus, needs }
}


/** The tree from the GDD (section 4.12): a root, four branches and a capstone, 23 perks. */
export const PERKS: PerkDefinition[] = [
	perk(0,  'root',      '+5% XP',                    'stars-stack',    PerkStat.XP,              'xpRoot',      0.05, []),
	perk(1,  'collector', '+20% pickup range',         'magnet',         PerkStat.PICKUP_RANGE,    'pickup',      0.2,  [0]),
	bonusPerk(2,  '+1 pop per 10 picked up',   10, 1, [1]),
	perk(3,  'collector', '+20% base backpack',        'backpack',       PerkStat.BACKPACK,        'backpack',    0.2,  [2]),
	bonusPerk(4,  '+2 pops per 15 picked up',  15, 2, [3]),
	bonusPerk(5,  '+1 pop per 5 picked up',    5,  1, [4]),
	perk(6,  'weather',   '+5% rain',                  'raining',        PerkStat.RAIN,            'rain',        0.05, [0]),
	perk(7,  'weather',   '+10% rain',                 'raining',        PerkStat.RAIN,            'rain',        0.1,  [6]),
	perk(8,  'weather',   '+15% rain',                 'raining',        PerkStat.RAIN,            'rain',        0.15, [7]),
	perk(9,  'weather',   '+20% rain',                 'raining',        PerkStat.RAIN,            'rain',        0.2,  [8]),
	perk(10, 'weather',   '+25% rain',                 'raining',        PerkStat.RAIN,            'rain',        0.25, [9]),
	perk(11, 'robotics',  '+20% Roomba speed',         'vacuum-cleaner', PerkStat.ROOMBA_SPEED,    'roombaSpeed', 0.2,  [0]),
	perk(12, 'robotics',  '+40% Roomba speed',         'vacuum-cleaner', PerkStat.ROOMBA_SPEED,    'roombaSpeed', 0.4,  [11]),
	perk(13, 'robotics',  '+1 Roomba',                 'robot-grab',     PerkStat.ROOMBA_CAP,      'roombaCap1',  1,    [12]),
	perk(14, 'robotics',  '+60% Roomba speed',         'vacuum-cleaner', PerkStat.ROOMBA_SPEED,    'roombaSpeed', 0.6,  [13]),
	perk(15, 'robotics',  '+80% Roomba speed',         'vacuum-cleaner', PerkStat.ROOMBA_SPEED,    'roombaSpeed', 0.8,  [14]),
	perk(16, 'robotics',  '+1 Roomba',                 'robot-grab',     PerkStat.ROOMBA_CAP,      'roombaCap2',  1,    [15]),
	perk(17, 'robotics',  '+100% Roomba speed',        'vacuum-cleaner', PerkStat.ROOMBA_SPEED,    'roombaSpeed', 1,    [16]),
	perk(18, 'abilities', '-20% Auto pulse cooldown',  'stopwatch',      PerkStat.PULSE_COOLDOWN,  'pulseCd',     0.2,  [0]),
	perk(19, 'abilities', '-20% Zoop cooldown',        'stopwatch',      PerkStat.ZOOP_COOLDOWN,   'zoopCd',      0.2,  [18]),
	perk(20, 'abilities', '+20% Auto pulse radius',    'echo-ripples',   PerkStat.PULSE_RADIUS,    'pulseRadius', 0.2,  [19]),
	perk(21, 'abilities', '+20% Zoop blast radius',    'mortar',         PerkStat.ZOOP_RADIUS,     'zoopRadius',  0.2,  [20]),
	perk(22, 'capstone',  '+10% XP',                   'star-formation', PerkStat.XP,              'xpCap',       0.1,  [5, 10, 17, 21]),
]


/** Every perk bit set: the whole tree owned. */
export const ALL_PERKS = PERKS.reduce((mask, definition) => mask | (1 << definition.id), 0)


// MARK: hasPerk
/**
 * True when `perks` (a bit mask) includes perk `id`.
 */
export function hasPerk(
	perks: number,
	id   : number
): boolean {
	return ((perks >>> id) & 1) === 1
}


// MARK: countPerks
/**
 * How many perks a mask holds.
 */
export function countPerks(perks: number): number {
	let count = 0
	for (const definition of PERKS) if (hasPerk(perks, definition.id)) count += 1
	return count
}


// MARK: getPerkPoints
/**
 * Perk points still to spend: one per ascension, less the perks taken.
 */
export function getPerkPoints(
	ascensions: number,
	perks     : number
): number {
	return Math.max(0, Math.floor(ascensions || 0) - countPerks(perks))
}


// MARK: isPerkOpen
/**
 * True when perk `id` can be taken: not owned yet, and it is the root or
 * connects from an owned perk. For the capstone, every branch's last perk
 * must be owned.
 */
export function isPerkOpen(
	perks: number,
	id   : number
): boolean {
	const definition = PERKS[id]
	if (!definition || hasPerk(perks, id)) return false
	if (definition.needs.length === 0) return true
	if (definition.branch === 'capstone') return definition.needs.every((need) => hasPerk(perks, need))
	return definition.needs.some((need) => hasPerk(perks, need))
}


// MARK: getAscensionBonuses
/**
 * What a perk mask adds up to, per stat. Shares are fractions (0.2 is
 * +20%), the Roomba cap is a count. The strongest perk of each tier counts.
 */
export function getAscensionBonuses(perks: number): AscensionBonuses {
	const best = new Map<string, PerkDefinition>()
	for (const definition of PERKS) {
		if (!hasPerk(perks, definition.id)) continue
		const current = best.get(definition.tier)
		if (!current || definition.value > current.value) best.set(definition.tier, definition)
	}

	const bonuses: AscensionBonuses = {
		[PerkStat.XP]            : 0,
		[PerkStat.PICKUP_RANGE]  : 0,
		[PerkStat.BONUS_POPS]    : 0,
		[PerkStat.BACKPACK]      : 0,
		[PerkStat.RAIN]          : 0,
		[PerkStat.ROOMBA_SPEED]  : 0,
		[PerkStat.ROOMBA_CAP]    : 0,
		[PerkStat.PULSE_COOLDOWN]: 0,
		[PerkStat.ZOOP_COOLDOWN] : 0,
		[PerkStat.PULSE_RADIUS]  : 0,
		[PerkStat.ZOOP_RADIUS]   : 0,
		bonusEvery               : 0,
		bonusAmount              : 0,
	}
	for (const definition of best.values()) {
		bonuses[definition.stat] += definition.value
		if (definition.stat === PerkStat.BONUS_POPS) {
			bonuses.bonusEvery  = definition.every ?? 0
			bonuses.bonusAmount = definition.bonus ?? 0
		}
	}
	return bonuses
}


// MARK: isAscensionUnlocked
/**
 * True once a run has launched `UNLOCK_LAUNCHES` tanks of the last colour.
 */
export function isAscensionUnlocked(launchesByColor: readonly number[]): boolean {
	return (launchesByColor[POP_COLORS.length - 1] ?? 0) >= AscensionSettings.UNLOCK_LAUNCHES
}


// MARK: isNearTerminal
/**
 * True when (x, z) is close enough to the Ascension terminal to use it,
 * with `extra` metres of slack.
 */
export function isNearTerminal(
	x    : number,
	z    : number,
	extra: number = 0
): boolean {
	const dx    = x - AscensionSettings.TERMINAL_X
	const dz    = z - AscensionSettings.TERMINAL_Z
	const reach = AscensionSettings.RANGE + extra
	return dx * dx + dz * dz <= reach * reach
}

