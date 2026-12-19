import { isAscensionUnlocked } from 'src/shared/ascension'
import type { AbilityId } from 'src/shared/gadgets'
import type { StandId } from 'src/shared/weather'


/**
 * The shop ("SHOP & UPGRADES"): the side room through the door at the east
 * end of the hall. Most things for sale have a small computer against a
 * wall. Walking in through the door (facing east): abilities, tank range
 * and the Ascension terminal are on the left (north) wall, the terminal
 * turned into the northeast corner; the Roomba counter and the Roomba
 * upgrade computer are across the far (east) end; weather is on the right
 * (south) wall. Leaderboards and achievements are on the west wall, which
 * faces the main hall. Computers sit between the wall columns.
 */
export type ShopSpot = {
	/** Centre of the computer on the ground, in scene metres. */
	x  : number
	z  : number
	/** Degrees about Y the computer's screen faces: 0 is north (+z). */
	yaw: number
}


export type ShopSign = {
	text : string
	x    : number
	/** Height of the sign's centre above `FLOOR_Y`. */
	y    : number
	z    : number
	/** Degrees about Y; 0 reads from the south (the sign faces -z). */
	yaw  : number
	width: number
}


export const ShopSettings = {
	/** Metres from a computer within which a click works. */
	RANGE               : 4,
	/** Extra metres the server allows for latency. */
	TOLERANCE           : 3,
	/** Level that opens the shop door on a first run. */
	OPEN_LEVEL          : 3,
	/** Level that shows the Roomba counter on a first run. */
	ROOMBA_LEVEL        : 6,
	/** Level that shows the ability computers on a first run. */
	ABILITY_LEVEL       : 10,
	/** Level that shows the weather computers on a first run. */
	WEATHER_LEVEL       : 15,
	/** Level that shows the Roomba upgrade computer on a first run. */
	ROOMBA_UPGRADE_LEVEL: 20,
	/** Level that shows the tank-range computer on a first run. */
	TANK_RANGE_LEVEL    : 25,
} as const


/** A shop stall that can stay hidden until its first-run unlock. */
export type ShopStation = 'roombas' | 'abilities' | 'weather' | 'roombaUpgrades' | 'tankRange'


/** The doorway from the hall into the shop, in the hall's east wall, on the ground. */
export const SHOP_DOOR = { x: 158.55, z: 68 }


/**
 * The doors that close the doorway until the shop opens for a player: the
 * Quaternius sci-fi double door (`door-double-l/r.gltf`), at the wall
 * piece's 2x scale, its leaves meeting at the middle of the doorway and
 * sliding apart into the wall. `X` is the middle of the door jamb.
 */
export const ShopDoorSettings = {
	X    : 158.78,
	/** The model's scale: the wall's 2x, thinned to fit inside the jamb. */
	SCALE: { x: 2, y: 2, z: 1.3 },
	/** Model units each leaf slides sideways to open: one leaf's width. */
	SLIDE: 1.35,
} as const


// Wall faces inside the side room, less room for a computer in front of each
const NORTH_Z = 85.1
const SOUTH_Z = 42.9


/** Left wall, between the columns at x 135 and 143. */
export const ABILITY_SPOTS: Record<AbilityId, ShopSpot> = {
	pulse : { x: 169.2, z: NORTH_Z, yaw: 180 },
	mortar: { x: 172.8, z: NORTH_Z, yaw: 180 },
}


/** Left wall, in the bay east of the abilities, under UPGRADES: tank range. */
export const TANK_RANGE_SPOT: ShopSpot = { x: 179.8, z: NORTH_Z, yaw: 180 }


/** Right wall, opposite the abilities. */
export const WEATHER_SPOTS: Record<StandId, ShopSpot> = {
	boost: { x: 169.2, z: SOUTH_Z, yaw: 0 },
	cloud: { x: 172.8, z: SOUTH_Z, yaw: 0 },
}


/**
 * The Roomba counter across the east end of the shop. A podium per colour
 * stands behind it, red on the left as you face it (north), each with a
 * display Roomba hovering above it; the player reaches over the counter to
 * buy. The counter's ends turn back to the east wall, so the podiums are
 * out of reach. Distances in metres, heights above `FLOOR_Y`.
 */
export const RoombaCounterSettings = {
	/** Middle of the counter along z, and of the row of podiums. */
	CENTER_Z      : 60,
	/** Centre line of the counter (x), its depth and height. */
	COUNTER_X     : 184.6,
	COUNTER_DEPTH : 0.8,
	COUNTER_HEIGHT: 1.1,
	/** The counter runs this far along z, centred on `CENTER_Z`. */
	COUNTER_LENGTH: 16.8,
	/** The east wall's face, where the counter's ends meet it. */
	WALL_X        : 189.9,
	/** Podium centres: x, spacing along z, radius and height. */
	PODIUM_X      : 187.2,
	PODIUM_GAP    : 2.6,
	PODIUM_RADIUS : 0.55,
	PODIUM_HEIGHT : 0.9,
	/** Height of a display Roomba's middle above its podium top, and its bob. */
	HOVER         : 0.55,
	BOB           : 0.06,
} as const


/** Behind the counter: a podium per colour, red on the left (north). The spot faces west, over the counter. */
export const ROOMBA_SPOTS: ShopSpot[] = [0, 1, 2, 3, 4, 5].map((index) => ({
	x  : RoombaCounterSettings.PODIUM_X,
	z  : RoombaCounterSettings.CENTER_Z + (2.5 - index) * RoombaCounterSettings.PODIUM_GAP,
	yaw: -90,
}))


/**
 * The Roomba upgrade computer, on the east wall just north of the counter,
 * facing west into the room. Six speed ranks, then lights as the seventh
 * upgrade. One computer covers every Roomba the player owns.
 */
export const ROOMBA_SPEED_SPOT: ShopSpot = {
	x  : RoombaCounterSettings.WALL_X - 0.8,
	z  : RoombaCounterSettings.CENTER_Z + RoombaCounterSettings.COUNTER_LENGTH / 2 + 2.4,
	yaw: -90,
}


/** The door sign, on the hall side, and a heading over each wall's computers. */
export const SHOP_SIGNS: ShopSign[] = [
	// Half a metre into the hall, so the board clears the east wall
	{ text: 'SHOP & UPGRADES', x: 157.1,                        y: 6.9, z: 68,                  yaw: 90,  width: 10.4 },
	{ text: 'ABILITIES',       x: 171,                          y: 5.6, z: 85.9,                yaw: 0,   width: 5.4 },
	{ text: 'UPGRADES',        x: TANK_RANGE_SPOT.x,            y: 5.6, z: 85.9,                yaw: 0,   width: 4.6 },
	{ text: 'ROOMBAS',         x: RoombaCounterSettings.WALL_X, y: 5.6, z: 60,                  yaw: 90,  width: 4.6 },
	{ text: 'UPGRADES',        x: RoombaCounterSettings.WALL_X, y: 5.6, z: ROOMBA_SPEED_SPOT.z, yaw: 90,  width: 4.6 },
	{ text: 'WEATHER',         x: 171,                          y: 5.6, z: 42.1,                yaw: 180, width: 4.6 },
]


/** Station heading ids, matching `SHOP_SIGNS` after the hall door sign. */
export const SHOP_SIGN_IDS = ['door', 'abilities', 'tankRange', 'roombas', 'roombaUpgrades', 'weather'] as const


// MARK: getRoombaSpot
/**
 * The podium behind the Roomba counter that sells Roombas of a colour.
 */
export function getRoombaSpot(colorIndex: number): ShopSpot {
	return ROOMBA_SPOTS[colorIndex] ?? ROOMBA_SPOTS[0]
}


// MARK: isNearShopSpot
/**
 * True when (x, z) is close enough to a shop computer to use it, with
 * `extra` metres of slack.
 */
export function isNearShopSpot(
	spot : ShopSpot,
	x    : number,
	z    : number,
	extra: number = 0
): boolean {
	const dx    = x - spot.x
	const dz    = z - spot.z
	const reach = ShopSettings.RANGE + extra
	return dx * dx + dz * dz <= reach * reach
}


// MARK: isInShop
/**
 * True when x is east of the door's wall, inside the shop.
 */
export function isInShop(x: number): boolean {
	return x > SHOP_DOOR.x
}


// MARK: getShopSpotFront
/**
 * The point on the floor `distance` metres in front of a shop computer's
 * screen, where a player stands to use it.
 */
export function getShopSpotFront(
	spot    : ShopSpot,
	distance: number
): { x: number, z: number } {
	const yaw = spot.yaw * Math.PI / 180
	return { x: spot.x + Math.sin(yaw) * distance, z: spot.z + Math.cos(yaw) * distance }
}


// MARK: isShopOpen
/**
 * True once the shop is open to a player: they have reached
 * `ShopSettings.OPEN_LEVEL`, or they have ascended. Once open it stays
 * open through later runs, because ascending keeps the count above zero.
 */
export function isShopOpen(
	level     : number,
	ascensions: number
): boolean {
	return ascensions > 0 || level >= ShopSettings.OPEN_LEVEL
}


// MARK: isShopStationOpen
/**
 * True when a shop stall is available. After the first ascension every
 * stall stays open. On a first run the stall waits for its level.
 */
export function isShopStationOpen(
	station   : ShopStation,
	level     : number,
	ascensions: number
): boolean {
	if (ascensions > 0) return true
	if (!isShopOpen(level, ascensions)) return false
	if (station === 'roombas')        return level >= ShopSettings.ROOMBA_LEVEL
	if (station === 'abilities')      return level >= ShopSettings.ABILITY_LEVEL
	if (station === 'weather')        return level >= ShopSettings.WEATHER_LEVEL
	if (station === 'roombaUpgrades') return level >= ShopSettings.ROOMBA_UPGRADE_LEVEL
	return level >= ShopSettings.TANK_RANGE_LEVEL
}


// MARK: isAscensionTerminalVisible
/**
 * True when the Ascension terminal is in the shop. After the first
 * ascension it stays, even while the current run is still locked. On a
 * first run it appears once that run has launched enough purple tanks.
 */
export function isAscensionTerminalVisible(
	ascensions     : number,
	launchesByColor: readonly number[]
): boolean {
	return ascensions > 0 || isAscensionUnlocked(launchesByColor)
}


/**
 * The achievements wall: the shop's west wall south of the door, facing
 * east into the room. One tile per achievement, in `ACHIEVEMENTS` order,
 * left to right then down. Centre of its face on the ground, in metres.
 * `LIFT` raises the whole board above the shared wall-board height.
 */
export const AchievementWallSettings = {
	X       : 159.8,
	CENTER_Z: 54,
	LIFT    : 0.75,
	WIDTH   : 18,
	HEIGHT  : 6.0,
	COLUMNS : 10,
} as const


/**
 * The leaderboards: the shop's west wall north of the door (where the
 * switched-off tank exchange screen was), facing east. Pops on the left as
 * you face them, ascensions on the right.
 */
export const LeaderboardWallSettings = {
	X       : 159.8,
	CENTER_Z: [74.6, 81.6],
	WIDTH   : 6.4,
	HEIGHT  : 5.1,
} as const
