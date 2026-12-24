/**
 * Special pops: rare pops that fall now and then from a cloud.
 * Unlike rain, every player can collect each one (once each) until it
 * expires. A golden pop gives half the XP the collector's current level
 * requires, and some pops of their newest colour. A lucky pop gives one
 * random lucky reward.
 * The rest each start one boost (`src/shared/boosts.ts`): speed doubles
 * movement speed, range doubles pickup and Auto pulse range, ice halves the
 * Auto pulse and Zoop cooldowns, ink turns every pop picked up into the
 * collector's newest colour, and a cloud seed rains pops on them.
 */
export enum SpecialPopKind {
	GOLDEN = 'golden',
	LUCKY  = 'lucky',
	SPEED  = 'speed',
	RANGE  = 'range',
	ICE    = 'ice',
	INK    = 'ink',
	CLOUD  = 'cloud',
}


export enum LuckyReward {
	/** Double XP for `BOOST_MS`. */
	DOUBLE_XP   = 'doubleXp',
	/** Double pops for `BOOST_MS`. */
	DOUBLE_POPS = 'doublePops',
	/** An instant share of the level's XP. */
	XP_BURST    = 'xpBurst',
}


export const SpecialPopSettings = {
	/** Seconds between special pops of any kind, picked at random in this range. */
	GAP_S              : [45, 75],
	/** Seconds a special pop stays on the ground. */
	LIFETIME_S         : 30,
	/** Most special pops on the ground at once. */
	MAX_ACTIVE         : 6,
	/** Share of the XP the collector's current level requires. */
	GOLDEN_XP_SHARE    : 0.5,
	/** Pops of the collector's newest colour a golden pop adds. They may overflow the backpack. */
	GOLDEN_POPS        : 25,
	/** Share of the level's XP an `XP_BURST` lucky reward gives. */
	LUCKY_XP_SHARE     : 0.25,
	/** How long a lucky double XP or double pops boost lasts. */
	BOOST_MS           : 60_000,
	/** How long each boost pop's effect lasts. */
	SPEED_MS           : 10_000,
	RANGE_MS           : 30_000,
	ICE_MS             : 20_000,
	INK_MS             : 15_000,
	CLOUD_MS           : 30_000,
	/** Multiplier while a boost runs. */
	BOOST_MULTIPLIER   : 2,
	/** Share of the normal cooldown left while an ice pop runs. */
	ICE_COOLDOWN_SHARE : 0.5,

	/** Pops per second a cloud seed rains on its player. */
	SEED_RATE          : 20,
	/** Most pops per second from all cloud seeds together; more seeds share it. */
	SEED_TOTAL_RATE    : 100,
	/** Radius of the seed cloud's rain, in metres. */
	SEED_RADIUS        : 2.5,
	/** Height of the seed cloud above the floor, in metres. */
	SEED_CLOUD_HEIGHT  : 4.5,
	/** How long its pops take to fall. */
	SEED_FALL_MS       : 500,
	/** Most metres the cloud and its rain run ahead of a moving player. */
	SEED_MAX_LEAD      : 5,

	/** Ms after a boost ends that the server still allows for it, for latency. */
	GRACE_MS           : 1_000,
	/** Metres the server allows beyond the player's pickup reach, for latency. */
	COLLECT_TOLERANCE  : 2.5,
	/** Size of a special pop's ball, in metres. */
	SIZE               : 1.05,
} as const


export const LUCKY_REWARDS: LuckyReward[] = [LuckyReward.DOUBLE_XP, LuckyReward.DOUBLE_POPS, LuckyReward.XP_BURST]


// MARK: describeLuckyReward
/** Short text for the collect popup. */
export function describeLuckyReward(reward: LuckyReward): string {
	switch (reward) {
		case LuckyReward.DOUBLE_XP  : return `Double XP for ${SpecialPopSettings.BOOST_MS / 1000}s!`
		case LuckyReward.DOUBLE_POPS: return `Double pops for ${SpecialPopSettings.BOOST_MS / 1000}s!`
		case LuckyReward.XP_BURST   : return 'XP burst!'
	}
}


// MARK: getSeedLead
/**
 * How far ahead of a player moving at (vx, vz) metres per second a cloud
 * seed aims, so pops that take `ms` to arrive land on them. Capped at
 * `SEED_MAX_LEAD`.
 */
export function getSeedLead(
	vx: number,
	vz: number,
	ms: number
): { x: number, z: number } {
	const x      = vx * ms / 1000
	const z      = vz * ms / 1000
	const length = Math.hypot(x, z)
	const scale  = length > SpecialPopSettings.SEED_MAX_LEAD ? SpecialPopSettings.SEED_MAX_LEAD / length : 1
	return { x: x * scale, z: z * scale }
}
