/**
 * Lightning zaps: during a lightning storm, a bolt drops from one of the colour clouds and turns the pops
 * around where it lands into that cloud's colour. Storms run on their own
 * timer, whatever the rain or the number of players.
 */
export const LightningSettings = {
	/** Width of the circle a zap converts, in metres. */
	DIAMETER    : 12,
	/** How long a lightning storm lasts. */
	STORM_MS    : 90 * 1000,
	/** Clear sky from the end of one lightning storm to the start of the next. */
	STORM_GAP_MIN_MS: 6 * 60 * 1000,
	STORM_GAP_MAX_MS: 10 * 60 * 1000,
	/** The first zap comes this long into a storm. */
	FIRST_ZAP_MS: 5000,
	/** Gap between zaps, picked at random between these. */
	GAP_MIN_MS  : 20000,
	GAP_MAX_MS  : 40000,
	/** A zap lands within this distance of its cloud, in metres. */
	REACH       : 12,
	/** Random spots tried per zap; the one with the most pops to convert wins. */
	AIM_TRIES   : 6,
	/** Most pops one zap converts. Keeps the message under the transport limit. */
	MAX_POPS    : 1000,
	/** Time for the colour change to spread from the middle to the edge. */
	SPREAD_MS   : 250,
	/** How long the bolt stays visible. */
	BOLT_MS     : 380,
} as const
