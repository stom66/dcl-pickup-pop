import { BubbleSettings } from 'src/shared/bubbles'
import { isNearShopSpot, WEATHER_SPOTS } from 'src/shared/shop'


/**
 * The shared sky, and the two weather computers in the shop
 * (`WEATHER_SPOTS` in `shop.ts`). Boost doubles the rain for a short time.
 * A summoned cloud adds one cloud's share of the base spawn rate for
 * several minutes.
 */
export const WeatherSettings = {
	BOOST_COST         : 150,
	BOOST_MS           : 30000,
	/** Runs from the end of the boost, not from the purchase. */
	BOOST_COOLDOWN_MS  : 60000,
	BOOST_MULTIPLIER   : 2,

	CLOUD_MS           : 5 * 60 * 1000,
	/** Share of a cloud's own output the buyer pays up front. */
	CLOUD_COST_FRACTION: 0.25,
	MAX_EXTRA_CLOUDS   : 6,
} as const


export type StandId = 'boost' | 'cloud'


export type WeatherKind = 'sun' | 'cloud' | 'dark' | 'darks' | 'storm'


/** The weather computers, in the order the shop builds them. */
export const WEATHER_STANDS: StandId[] = ['boost', 'cloud']


const WEATHER_LABELS: Record<WeatherKind, string> = {
	sun  : 'Sun and cloud',
	cloud: 'Cloud',
	dark : 'Dark cloud',
	darks: 'Dark clouds',
	storm: 'Lightning',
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
 * Pops charged for one extra cloud: a quarter of what that cloud emits
 * over its life at the current base rate (the boost is not included).
 */
export function getExtraCloudCost(baseRate: number): number {
	const pops = perCloudRate(baseRate) * (WeatherSettings.CLOUD_MS / 1000)
	return Math.max(1, Math.round(pops * WeatherSettings.CLOUD_COST_FRACTION))
}


// MARK: getEffectiveSpawnRate
/**
 * Pops per second actually falling: the base rate, plus one cloud's share
 * for each extra cloud, doubled while a boost is running.
 */
export function getEffectiveSpawnRate(
	baseRate  : number,
	extraCount: number,
	boosted   : boolean
): number {
	const extras = Math.max(0, extraCount) * perCloudRate(baseRate)
	const rate   = Math.max(0, baseRate) + extras
	return boosted ? rate * WeatherSettings.BOOST_MULTIPLIER : rate
}


// MARK: getWeatherKind
/**
 * Which sky the status icon shows for a falling rate, in pops per second.
 * The default rain (10/s) is a single cloud. One summoned cloud (11.7/s)
 * already darkens it; a boost (20/s) shows dark clouds, and a boost with a
 * few summoned clouds brings lightning.
 */
export function getWeatherKind(rate: number): WeatherKind {
	if (rate < 6)  return 'sun'
	if (rate < 11) return 'cloud'
	if (rate < 18) return 'dark'
	if (rate < 30) return 'darks'
	return 'storm'
}


// MARK: getWeatherLabel
/**
 * Short name for a weather icon.
 */
export function getWeatherLabel(kind: WeatherKind): string {
	return WEATHER_LABELS[kind]
}
