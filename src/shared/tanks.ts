import { BubbleSettings, POP_COLORS } from 'src/shared/bubbles'
import { RoombaSettings } from 'src/shared/gadgets'
import { WeatherSettings, WEATHER_STANDS } from 'src/shared/weather'


/**
 * Colour tanks: one giant canister per pop colour, spaced around the west,
 * north and east edges of the arena (the south edge has the weather stands).
 * Players carry pops in a backpack and bank them by running onto the pad of
 * the matching colour. Filling a tank launches it up its pipe: the tank
 * empties, and the player gets bonus XP. Fill levels are per player.
 */
export const TankSettings = {
	RADIUS         : 2.2,
	/** Radius of the canister's base plinth; no pop lands inside it. */
	BASE_RADIUS    : 2.85,
	HEIGHT         : 10,
	/** Height of the ceiling the tank's pipe runs up to. */
	PIPE_TOP       : 17.7,
	/** Metres from the tank's surface within which walking onto the pad banks. */
	/** Extra metres the server allows for latency when checking a bank request. */
	BANK_TOLERANCE : 3,
	/** Pops a tank holds before it launches. */
	CAPACITY       : 150,
	/** XP for launching a full tank. */
	LAUNCH_XP      : 400,
} as const


export type TankPosition = {
	x: number
	z: number
}


/**
 * Tank centres by `POP_COLORS` index, clockwise from the north-west. They sit
 * 7.5 m in from the walls, so each pipe clears the gantry railing above.
 */
const TANK_POSITIONS: TankPosition[] = [
	{ x: 22,   z: 56.5 },
	{ x: 42,   z: 56.5 },
	{ x: 56.5, z: 46   },
	{ x: 56.5, z: 18   },
	{ x: 7.5,  z: 18   },
	{ x: 7.5,  z: 46   },
]


// MARK: getTankPosition
/**
 * Centre of the tank for a `POP_COLORS` index, on the ground.
 */
export function getTankPosition(colorIndex: number): TankPosition {
	const position = TANK_POSITIONS[colorIndex] ?? TANK_POSITIONS[0]
	return { x: position.x, z: position.z }
}


// MARK: getTankInRange
/**
 * Index of the tank whose banking zone (`range` metres from its wall)
 * contains (x, z), or -1.
 */
export function getTankInRange(
	x    : number,
	z    : number,
	range: number
): number {
	const reach   = TankSettings.RADIUS + range
	const reachSq = reach * reach
	for (let i = 0; i < POP_COLORS.length; i++) {
		const tank = getTankPosition(i)
		const dx   = x - tank.x
		const dz   = z - tank.z
		if (dx * dx + dz * dz <= reachSq) return i
	}
	return -1
}


// MARK: isNearTank
/**
 * True when (x, z) is within `range` metres of a colour's tank wall,
 * with `extra` metres of slack.
 */
export function isNearTank(
	colorIndex: number,
	x         : number,
	z         : number,
	range     : number,
	extra     : number = 0
): boolean {
	const tank  = getTankPosition(colorIndex)
	const reach = TankSettings.RADIUS + range + extra
	const dx    = x - tank.x
	const dz    = z - tank.z
	return dx * dx + dz * dz <= reach * reach
}


// MARK: avoidTanks
/**
 * Moves a drop point that would land inside a tank or the Roomba shop to
 * just outside it, so no pop is unreachable behind a wall. Returns the
 * point unchanged otherwise.
 */
export function avoidTanks(
	x: number,
	z: number
): TankPosition {
	const clear = TankSettings.BASE_RADIUS + BubbleSettings.BUBBLE_DIAMETER + 0.2
	for (let i = 0; i < POP_COLORS.length; i++) {
		const tank = getTankPosition(i)
		const dx   = x - tank.x
		const dz   = z - tank.z
		const dist = Math.sqrt(dx * dx + dz * dz)
		if (dist >= clear) continue

		// Push straight out; a point at the exact centre goes south
		const nx = dist > 0.001 ? dx / dist : 0
		const nz = dist > 0.001 ? dz / dist : -1
		return { x: tank.x + nx * clear, z: tank.z + nz * clear }
	}

	// The Roomba shop kiosk: push out east of it
	const half = RoombaSettings.SHOP_SIZE / 2 + BubbleSettings.BUBBLE_DIAMETER + 0.2
	if (Math.abs(x - RoombaSettings.SHOP_X) < half && Math.abs(z - RoombaSettings.SHOP_Z) < half) {
		return { x: RoombaSettings.SHOP_X + half, z }
	}

	// Weather stands on the south edge: push north, into the arena
	const standX = WeatherSettings.STAND_WIDTH / 2 + BubbleSettings.BUBBLE_DIAMETER + 0.2
	const standZ = WeatherSettings.STAND_DEPTH / 2 + BubbleSettings.BUBBLE_DIAMETER + 0.2
	for (const stand of WEATHER_STANDS) {
		if (Math.abs(x - stand.x) < standX && Math.abs(z - WeatherSettings.STAND_Z) < standZ) {
			return { x, z: WeatherSettings.STAND_Z + standZ }
		}
	}
	return { x, z }
}


// MARK: sumCounts
/**
 * Total of a per-colour count array.
 */
export function sumCounts(counts: readonly number[]): number {
	let total = 0
	for (const count of counts) total += count ?? 0
	return total
}
