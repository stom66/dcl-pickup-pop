import { getAbilityCost, getRoombaCost, getRoombaSpeedCost } from 'src/shared/gadgets'
import { ABILITY_SPOTS, isShopStationOpen, ROOMBA_SPEED_SPOT, ROOMBA_SPOTS, ShopSettings, ShopSpot, ShopStation, TANK_RANGE_SPOT, WEATHER_SPOTS } from 'src/shared/shop'
import { getDepositRangeCost, getPlayerStats, RankFields, readRanks, UpgradeId } from 'src/shared/upgrades'
import { WeatherSettings } from 'src/shared/weather'


/**
 * Things a player unlocks in the shop and has not bought yet. While one is
 * due, floor arrows lead the player to it (`GuideArrows`). On a first run,
 * the first time they reach it short of pops, the server tops up their
 * backpack with red pops so they can buy it at once (`UnlockGiftManager`).
 */
export type UnlockId = 'roomba' | 'pulse' | 'mortar' | 'weather' | 'roombaUpgrades' | 'tankRange'


export type UnlockDef = {
	id     : UnlockId
	station: ShopStation
	/** Computers that sell it. The arrows lead to the first. */
	spots  : ShopSpot[]
	/** Metres in front of the computer where the arrows end. */
	forward: number
	/** Price of the first purchase, in pops. */
	cost   : number
}


/** The `PlayerBubbleStats` fields that decide what is due. */
export type UnlockStats = Partial<RankFields> & {
	ascensions     : number
	perks          : number
	ownsPulse      : boolean
	ownsMortar     : boolean
	roombaSpeedRank: number
	weatherUsed    : boolean
}


/** Extra metres past `ShopSettings.RANGE` at which the top-up arrives, so it is there before they click. */
const GIFT_EXTRA_RANGE = 1.5


/** Saved gifts are bits by index in this list: add new ones at the end and never reorder. */
export const UNLOCKS: UnlockDef[] = [
	// The counter stands between the player and the podium
	{ id: 'roomba',         station: 'roombas',        spots: [ROOMBA_SPOTS[0]],                         forward: 4,   cost: getRoombaCost(0, 0) },
	{ id: 'pulse',          station: 'abilities',      spots: [ABILITY_SPOTS.pulse],                     forward: 1.8, cost: getAbilityCost('pulse') },
	{ id: 'mortar',         station: 'abilities',      spots: [ABILITY_SPOTS.mortar],                    forward: 1.8, cost: getAbilityCost('mortar') },
	// Enough for either weather computer: a boost or the first extra cloud
	{ id: 'weather',        station: 'weather',        spots: [WEATHER_SPOTS.boost, WEATHER_SPOTS.cloud], forward: 1.8, cost: Math.max(WeatherSettings.BOOST_COST, WeatherSettings.CLOUD_BASE_COST) },
	{ id: 'roombaUpgrades', station: 'roombaUpgrades', spots: [ROOMBA_SPEED_SPOT],                       forward: 1.8, cost: getRoombaSpeedCost(0) },
	{ id: 'tankRange',      station: 'tankRange',      spots: [TANK_RANGE_SPOT],                         forward: 1.8, cost: getDepositRangeCost(0) },
]


// MARK: getDueUnlocks
/**
 * What the player has unlocked and not bought, in `UNLOCKS` order.
 * After the first ascension every stall is always open, so nothing there is
 * a new unlock: only the abilities are due again, once the pack can hold
 * their price.
 */
export function getDueUnlocks(
	stats  : UnlockStats,
	level  : number,
	roombas: number
): UnlockDef[] {
	const firstRun = (stats.ascensions ?? 0) === 0
	const ranks    = readRanks(stats)
	const capacity = getPlayerStats(level, ranks, 0, stats.perks ?? 0).backpackCapacity

	return UNLOCKS.filter((unlock) => {
		if (!isShopStationOpen(unlock.station, level, stats.ascensions ?? 0)) return false
		switch (unlock.id) {
			case 'pulse'         : return !stats.ownsPulse && (firstRun || capacity >= unlock.cost)
			// Zoop follows Auto pulse, once the pack can hold its price
			case 'mortar'        : return !stats.ownsMortar && stats.ownsPulse && capacity >= unlock.cost
			case 'roomba'        : return firstRun && roombas === 0
			case 'weather'       : return firstRun && !stats.weatherUsed
			case 'roombaUpgrades': return firstRun && roombas > 0 && (stats.roombaSpeedRank ?? 0) === 0
			case 'tankRange'     : return firstRun && ranks[UpgradeId.DEPOSIT_RANGE] === 0
		}
	})
}


// MARK: getUnlockBit
/** The bit that records an unlock's top-up in `unlockGifts`. */
export function getUnlockBit(id: UnlockId): number {
	return 1 << UNLOCKS.findIndex((unlock) => unlock.id === id)
}


// MARK: findUnlockAt
/**
 * The nearest of `unlocks` with a computer in reach of (x, z), or null. Only
 * one at a time: a top-up for a neighbour would count the same pops twice.
 */
export function findUnlockAt(
	unlocks: UnlockDef[],
	x      : number,
	z      : number
): UnlockDef | null {
	let nearest : UnlockDef | null = null
	let distance = ShopSettings.RANGE + GIFT_EXTRA_RANGE
	for (const unlock of unlocks) {
		for (const spot of unlock.spots) {
			const d = Math.hypot(x - spot.x, z - spot.z)
			if (d > distance) continue
			nearest  = unlock
			distance = d
		}
	}
	return nearest
}
