/**
 * Golden and lucky pops: rare pops that fall now and then from a cloud.
 * Unlike rain, every player can collect each one (once each) until it
 * expires. A golden pop gives half the XP the collector's current level
 * requires, and some pops of their newest colour. A lucky pop gives one
 * random lucky reward.
 */
export enum SpecialPopKind {
	GOLDEN = 'golden',
	LUCKY  = 'lucky',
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
	/** Seconds between golden pops, picked at random in this range. */
	GOLDEN_GAP_S       : [60, 120],
	/** Seconds between lucky pops, picked at random in this range. */
	LUCKY_GAP_S        : [120, 240],
	/** Seconds a special pop stays on the ground. */
	LIFETIME_S         : 45,
	/** Most special pops on the ground at once. */
	MAX_ACTIVE         : 4,
	/** Share of the XP the collector's current level requires. */
	GOLDEN_XP_SHARE    : 0.5,
	/** Pops of the collector's newest colour a golden pop adds. They may overflow the backpack. */
	GOLDEN_POPS        : 25,
	/** Share of the level's XP an `XP_BURST` lucky reward gives. */
	LUCKY_XP_SHARE     : 0.25,
	/** How long a lucky double XP or double pops boost lasts. */
	BOOST_MS           : 60_000,
	/** Multiplier while a boost runs. */
	BOOST_MULTIPLIER   : 2,
	/** Metres the server allows beyond the player's pickup reach, for latency. */
	COLLECT_TOLERANCE  : 2.5,
	/** Size of a special pop's ball, in metres. */
	SIZE               : 0.7,
	/** How long it takes to fall from a cloud, ms. Christmas uses `getRainFallDuration`. */
	FALL_MS            : 1400,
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
