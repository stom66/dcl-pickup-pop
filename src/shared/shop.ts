import type { AbilityId } from 'src/shared/gadgets'
import type { StandId } from 'src/shared/weather'


/**
 * The shop: the side room through the door at the east end of the hall.
 * Each thing for sale has a small computer against a wall. Walking in
 * through the door (facing east), abilities are on the left (north) wall,
 * a Roomba computer per colour on the far (east) wall, and the weather
 * controls on the right (south) wall. The tank exchange screen hangs on
 * the west wall, north of the door (`ExchangeSettings`). Computers sit
 * between the wall columns.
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
	RANGE    : 4,
	/** Extra metres the server allows for latency. */
	TOLERANCE: 3,
} as const


/** The doorway from the hall into the shop, in the hall's east wall, on the ground. */
export const SHOP_DOOR = { x: 126.55, z: 36 }


// Wall faces inside the side room, less room for a computer in front of each
const NORTH_Z = 53.1
const SOUTH_Z = 10.9
const EAST_X  = 157.1


/** Left wall, between the columns at x 135 and 143. */
export const ABILITY_SPOTS: Record<AbilityId, ShopSpot> = {
	pulse : { x: 137.2, z: NORTH_Z, yaw: 180 },
	mortar: { x: 140.8, z: NORTH_Z, yaw: 180 },
}


/** Left wall, in the next bay east of the abilities, under UPGRADES: Roomba speed, then tank range. */
export const ROOMBA_SPEED_SPOT: ShopSpot = { x: 145.2, z: NORTH_Z, yaw: 180 }
export const TANK_RANGE_SPOT  : ShopSpot = { x: 148.8, z: NORTH_Z, yaw: 180 }


/** Right wall, opposite the abilities. */
export const WEATHER_SPOTS: Record<StandId, ShopSpot> = {
	boost: { x: 137.2, z: SOUTH_Z, yaw: 0 },
	cloud: { x: 140.8, z: SOUTH_Z, yaw: 0 },
}


/** Far wall, two per bay between the columns, red on the left. */
export const ROOMBA_SPOTS: ShopSpot[] = [37.8, 34.2, 29.8, 26.2, 21.8, 18.2].map((z) => ({ x: EAST_X, z, yaw: -90 }))


/** The door sign, on the hall side, and a heading over each wall's computers. */
export const SHOP_SIGNS: ShopSign[] = [
	{ text: 'SHOP',      x: 125.6, y: 6.9, z: 36,   yaw: 90,  width: 3.4 },
	{ text: 'ABILITIES', x: 139,   y: 5.6, z: 53.9, yaw: 0,   width: 5.4 },
	{ text: 'UPGRADES',  x: 147,   y: 5.6, z: 53.9, yaw: 0,   width: 5 },
	{ text: 'ROOMBAS',   x: 157.9, y: 5.6, z: 28,   yaw: 90,  width: 4.6 },
	{ text: 'WEATHER',   x: 139,   y: 5.6, z: 10.1, yaw: 180, width: 4.6 },
]


// MARK: getRoombaSpot
/**
 * The shop computer that sells Roombas of a colour.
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
