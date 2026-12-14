import { BubbleSettings, POP_COLORS } from 'src/shared/bubbles'


/**
 * Colour tanks: one giant pod per pop colour (`tank-pod.gltf`), evenly spaced along the
 * north wall of the hall (the south wall has the weather stands). Players
 * carry pops in a backpack and bank them by running onto the pad of the
 * matching colour. Filling a tank launches it up its pipe, which leaves
 * through the ceiling and runs north off the edge of the factory: the tank
 * empties, and the player gets bonus XP. Fill levels are per player. Each
 * tank has a Roomba shop beside it that sells Roombas of its colour.
 */
export const TankSettings = {
	/** Outer radius of the pod's body: its collider, and where the banking range starts. */
	RADIUS         : 2.9,
	/** Radius of the pod's base and feet; no pop lands inside it. */
	BASE_RADIUS    : 3,
	/** Height of the pod's top cap, where the pipe leaves it. */
	HEIGHT         : 11.5,
	/** The pod's glass section, which the fill column rises inside. */
	GLASS_RADIUS   : 1.95,
	GLASS_BOTTOM   : 1.9,
	GLASS_TOP      : 9.6,
	/** Height of the ceiling the tank's pipe runs up through, above the floor. */
	PIPE_TOP       : 17.7,
	/** Height of the pipe's bend above the roof, where it turns north. */
	PIPE_BEND      : 19.6,
	/** Extra metres the server allows for latency when checking a bank request. */
	BANK_TOLERANCE : 3,
	/** Pops a tank holds before it launches. */
	CAPACITY       : 500,
	/** XP for launching a full tank. */
	LAUNCH_XP      : 400,
} as const


/**
 * The tank exchange: a screen in the shop (the side room), on its west
 * wall beside the door from the hall. It shows how many full tanks of each colour the
 * player holds and trades `TRADE_COST` tanks of one colour for one tank
 * of the next. Traded tanks count toward the next colour's unlock.
 */
export const ExchangeSettings = {
	/** Tanks of a colour given up for one tank of the next colour. */
	TRADE_COST : 3,
	/** Centre of the screen's face, on the ground: the side room's west wall, north of the door. */
	X          : 127.8,
	Z          : 46.5,
	WIDTH      : 13.5,
	HEIGHT     : 5.2,
	/** Metres from the screen within which a trade button works. */
	RANGE      : 14,
	TOLERANCE  : 3,
} as const


export type TankPosition = {
	x: number
	z: number
}


/**
 * Tank centres by `POP_COLORS` index, west to east along the north wall,
 * 20 m apart around the hall's centre. They sit 7.5 m in from the wall, so
 * each pipe clears the gantry railing above. The tank frame model's pipe
 * runs north from here, so every tank must stay on this wall.
 */
const TANK_POSITIONS: TankPosition[] = [
	{ x: 14,  z: 56.5 },
	{ x: 34,  z: 56.5 },
	{ x: 54,  z: 56.5 },
	{ x: 74,  z: 56.5 },
	{ x: 94,  z: 56.5 },
	{ x: 114, z: 56.5 },
]


// MARK: getTankPosition
/**
 * Centre of the tank for a `POP_COLORS` index, on the ground.
 */
export function getTankPosition(colorIndex: number): TankPosition {
	const position = TANK_POSITIONS[colorIndex] ?? TANK_POSITIONS[0]
	return { x: position.x, z: position.z }
}


// MARK: isNearExchange
/**
 * True when (x, z) is close enough to the tank exchange screen to trade,
 * with `extra` metres of slack.
 */
export function isNearExchange(
	x    : number,
	z    : number,
	extra: number = 0
): boolean {
	const dx    = x - ExchangeSettings.X
	const dz    = z - ExchangeSettings.Z
	const reach = ExchangeSettings.RANGE + extra
	return dx * dx + dz * dz <= reach * reach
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
 * Moves a drop point that would land inside a tank to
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
