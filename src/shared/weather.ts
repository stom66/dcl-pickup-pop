import { BubbleSettings } from 'src/shared/bubbles'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { isNearShopSpot, WEATHER_SPOTS } from 'src/shared/shop'
import { hashPair, mulberry32 } from 'src/shared/utils/seededRandom'


/**
 * The shared sky, and the two weather computers in the shop
 * (`WEATHER_SPOTS` in `shop.ts`). Boost doubles the rain for a short time.
 * A summoned cloud adds one cloud's share of the base spawn rate for
 * several minutes. On top of that the rain drifts up and down by itself
 * (`getRateWander`), and the server starts a short rain burst now and then.
 */
export const WeatherSettings = {
	BOOST_COST         : 150,
	BOOST_MS           : 30000,
	/** Runs from the end of the boost, not from the purchase. */
	BOOST_COOLDOWN_MS  : 60000,
	BOOST_MULTIPLIER   : 2,

	CLOUD_MS           : 5 * 60 * 1000,
	/** Pops for an extra cloud when none are up. Each cloud already in the sky doubles it. */
	CLOUD_BASE_COST    : 200,
	MAX_EXTRA_CLOUDS   : 6,

	// Rain drift: a multiplier on the rate that eases to a new target every 30-60 s
	WANDER_MIN         : 0.6,
	WANDER_MAX         : 1.4,
	WANDER_STEP_S      : 45,
	WANDER_JITTER_S    : 7.5,

	// Rain bursts: brief heavy rain at random
	BURST_MULTIPLIER   : 2.5,
	BURST_MIN_MS       : 15000,
	BURST_MAX_MS       : 25000,
	/** Gap from the end of one burst to the start of the next. */
	BURST_GAP_MIN_MS   : 3 * 60 * 1000,
	BURST_GAP_MAX_MS   : 6 * 60 * 1000,
	/** A brand new player gets a burst this long after joining. */
	INTRO_BURST_MS     : 90000,
	/** A burst that ended this recently counts as the new player's burst. */
	INTRO_RECENT_MS    : 60000,

	// Rainbow storms: every cloud rains white pops, which bank into any tank
	STORM_ROLL_MS      : 5 * 60 * 1000,
	STORM_CHANCE       : 0.25,
	STORM_MS           : 20000,
	/** Pops per second during a storm, before a boost or rain burst. */
	STORM_RATE         : 50,

	// Rain scales with players present, so each player's share stays the same
	/** Players counted at most; rain stops growing past this many. */
	PLAYER_SCALE_MAX   : 8,
} as const


export type StandId = 'boost' | 'cloud'


export type WeatherKind = 'sun' | 'cloud' | 'dark' | 'darks' | 'storm' | 'rainbow'


/** The weather computers, in the order the shop builds them. */
export const WEATHER_STANDS: StandId[] = ['boost', 'cloud']


const WEATHER_LABELS: Record<WeatherKind, string> = {
	sun    : 'Sun and cloud',
	cloud  : 'Cloud',
	dark   : 'Dark cloud',
	darks  : 'Dark clouds',
	storm  : 'Lightning',
	rainbow: 'Rainbow storm',
}

const REINDEER_LABELS: Record<WeatherKind, string> = {
	sun    : 'Winter sky',
	cloud  : 'Reindeer overhead',
	dark   : 'Reindeer rush',
	darks  : 'Reindeer herd',
	storm  : 'Reindeer squall',
	rainbow: 'Rainbow reindeer',
}


// MARK: isNearStand
/**
 * True when (x, z) is close enough to a weather computer to use it, with
 * `extra` metres of slack.
 */
export function isNearStand(
	id   : StandId,
	x    : number,
	z    : number,
	extra: number = 0
): boolean {
	return isNearShopSpot(WEATHER_SPOTS[id], x, z, extra)
}


// MARK: activeExtraUntil
/**
 * Expiry timestamps that are still in the future.
 */
export function activeExtraUntil(
	until: readonly number[] | undefined,
	now  : number
): number[] {
	if (!until || until.length === 0) return []
	const alive: number[] = []
	for (const value of until) {
		const t = Number(value)
		if (t > now) alive.push(t)
	}
	return alive
}


// MARK: perCloudRate
/**
 * Pops per second one cloud is responsible for, at a base spawn rate.
 */
export function perCloudRate(baseRate: number): number {
	return Math.max(0, baseRate) / BubbleSettings.CLOUD_COUNT
}


// MARK: getExtraCloudCost
/**
 * Pops charged for the next extra cloud. The first costs
 * `CLOUD_BASE_COST`, and each extra cloud already in the sky doubles it
 * (200, 400, 800, ...). `active` is how many are up right now.
 */
export function getExtraCloudCost(active: number): number {
	const n = Math.max(0, Math.floor(active) || 0)
	return WeatherSettings.CLOUD_BASE_COST * Math.pow(2, n)
}


// MARK: getRainScale
/**
 * Multiplier on the whole rain: one share per player present (up to
 * `PLAYER_SCALE_MAX`), raised by the best rain perk among them.
 */
export function getRainScale(
	players  : number,
	rainBonus: number
): number {
	const counted = Math.max(1, Math.min(WeatherSettings.PLAYER_SCALE_MAX, Math.floor(players)))
	return counted * (1 + Math.max(0, rainBonus))
}


// MARK: getEffectiveSpawnRate
/**
 * Pops per second actually falling: the base rate, plus one cloud's share
 * for each extra cloud, scaled by the rain's drift, doubled while a boost is
 * running and raised again during a rain burst.
 */
export function getEffectiveSpawnRate(
	baseRate  : number,
	extraCount: number,
	boosted   : boolean,
	wander    : number,
	bursting  : boolean
): number {
	const extras = Math.max(0, extraCount) * perCloudRate(baseRate)
	let rate     = (Math.max(0, baseRate) + extras) * Math.max(0, wander)
	if (boosted)  rate *= WeatherSettings.BOOST_MULTIPLIER
	if (bursting) rate *= WeatherSettings.BURST_MULTIPLIER
	return rate
}


// MARK: getStormSpawnRate
/**
 * Pops per second during a rainbow storm: a flat `STORM_RATE`, doubled
 * while a boost is running and raised again during a rain burst.
 */
export function getStormSpawnRate(
	boosted : boolean,
	bursting: boolean
): number {
	let rate = WeatherSettings.STORM_RATE as number
	if (boosted)  rate *= WeatherSettings.BOOST_MULTIPLIER
	if (bursting) rate *= WeatherSettings.BURST_MULTIPLIER
	return rate
}


// MARK: getRateWander
/**
 * The rain's drift at a server timestamp: a multiplier between
 * `WANDER_MIN` and `WANDER_MAX` that eases between targets set every
 * 30-60 seconds. Worked out from the clock, so the server and every client
 * agree without syncing it.
 */
export function getRateWander(serverTimeMs: number): number {
	const step = WeatherSettings.WANDER_STEP_S
	const t    = serverTimeMs / 1000
	let k      = Math.floor(t / step)
	if (wanderKnotTime(k) > t) k -= 1
	else if (wanderKnotTime(k + 1) <= t) k += 1

	const start = wanderKnotTime(k)
	const end   = wanderKnotTime(k + 1)
	const f     = Math.max(0, Math.min(1, (t - start) / (end - start)))
	const ease  = f * f * (3 - 2 * f)
	const a     = wanderKnotValue(k)
	return a + (wanderKnotValue(k + 1) - a) * ease
}


// MARK: wanderKnotTime
/** When the drift reaches its `k`th target, in seconds. */
function wanderKnotTime(k: number): number {
	const jitter = (mulberry32(hashPair(k, 0x5741))() * 2 - 1) * WeatherSettings.WANDER_JITTER_S
	return k * WeatherSettings.WANDER_STEP_S + jitter
}


// MARK: wanderKnotValue
/** The drift's `k`th target. */
function wanderKnotValue(k: number): number {
	const roll = mulberry32(hashPair(k, 0x5742))()
	return WeatherSettings.WANDER_MIN + (WeatherSettings.WANDER_MAX - WeatherSettings.WANDER_MIN) * roll
}


// MARK: getWeatherKind
/**
 * Which sky the status icon shows for a falling rate, in pops per second.
 * The default rain (10/s) is a single cloud. One summoned cloud (11.7/s)
 * already darkens it, and a boost (20/s) shows dark clouds. Lightning shows
 * only during a lightning storm (`lightningUntil`), however heavy the rain.
 */
export function getWeatherKind(
	rate     : number,
	lightning: boolean
): WeatherKind {
	if (lightning) return 'storm'
	if (rate < 6)  return 'sun'
	if (rate < 11) return 'cloud'
	if (rate < 18) return 'dark'
	return 'darks'
}


// MARK: getWeatherLabel
/**
 * Short name for a weather icon.
 */
export function getWeatherLabel(kind: WeatherKind): string {
	return (CHRISTMAS_REINDEER ? REINDEER_LABELS : WEATHER_LABELS)[kind]
}
