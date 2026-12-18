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
	/** Pops the first (red) tank holds before it launches; each colour after holds double (`getTankCapacity`). */
	BASE_CAPACITY  : 500,
	/** XP for launching a full tank. */
	LAUNCH_XP      : 400,
	/**
	 * Each colour's pod is this much wider than red's, per colour: red 1x,
	 * purple 1.5x (`getTankScale`). Only the width grows, so every pod's
	 * height, pipe and roof exit stay the same. The radii above are red's.
	 */
	SCALE_STEP     : 0.1,
} as const


// MARK: getTankScale
/**
 * How much wider a colour's pod is than red's: `1 + SCALE_STEP` per colour.
 */
export function getTankScale(colorIndex: number): number {
	const steps = Math.max(0, Math.min(POP_COLORS.length - 1, Math.floor(colorIndex) || 0))
	return 1 + steps * TankSettings.SCALE_STEP
}


// MARK: getTankRadius
/**
 * Outer radius of a colour's pod body: its collider, and where its banking
 * range starts.
 */
export function getTankRadius(colorIndex: number): number {
	return TankSettings.RADIUS * getTankScale(colorIndex)
}


// MARK: getTankCapacity
/**
 * Pops a colour's tank holds before it launches: `BASE_CAPACITY` doubled
 * once per colour after red (500, 1,000, 2,000 ... 16,000 for purple).
 */
export function getTankCapacity(colorIndex: number): number {
	const steps = Math.max(0, Math.min(POP_COLORS.length - 1, Math.floor(colorIndex) || 0))
	return TankSettings.BASE_CAPACITY * Math.pow(2, steps)
}


/**
 * The tank exchange: a screen in the shop (the side room), on its west
 * wall beside the door from the hall. It shows how many full tanks of each colour the
 * player holds and trades `TRADE_COST` tanks of one colour for one tank
 * of the next. Traded tanks count toward the next colour's unlock.
 * Switched off (`ENABLED`) while converter pipes (`PipeSettings`) do its job.
 */
export const ExchangeSettings = {
	/** False hides the screen and the server refuses every trade. */
	ENABLED    : false,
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


/**
 * Converter pipes: one between each tank and the next colour's, five in
 * all, each with a valve wheel and a small clear holding tank at its
 * middle. Pipes are per player. While a tank's pipe is on, pops banked
 * into it (and pops arriving from the pipe below) skip that tank and go
 * up to the next at `RATIO` to 1. What does not divide evenly waits in the
 * holding tank for the next bank; switching the valve off empties it back
 * into the source tank. A pipe can only be switched on once the next
 * colour is unlocked.
 */
export const PipeSettings = {
	/** Pops in for each pop out. */
	RATIO       : 3,
	/** Height of the pipe's centre line above `FLOOR_Y`. */
	Y           : 3.4,
	RADIUS      : 0.24,
	/** The clear holding tank at the pipe's middle. */
	MINI_RADIUS : 0.62,
	MINI_HEIGHT : 1.7,
	/** The valve wheel, on a post south of the holding tank, facing the hall. */
	VALVE_Y     : 1.5,
	VALVE_RADIUS: 0.5,
	VALVE_SOUTH : 1.1,
	/** Metres from the valve within which a click works. */
	RANGE       : 8,
	TOLERANCE   : 3,
} as const


export type PipeRoute = {
	/** The tank the pops end up in, and how many arrive there. */
	color  : number
	amount : number
	/** Pops entering each pipe on the way, by source colour; zero where the pops did not pass. */
	through: number[]
	/** Each pipe's holding tank afterwards. */
	held   : number[]
}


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
	for (let i = 0; i < POP_COLORS.length; i++) {
		const reach   = getTankRadius(i) + range
		const reachSq = reach * reach
		const tank    = getTankPosition(i)
		const dx      = x - tank.x
		const dz      = z - tank.z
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
	const reach = getTankRadius(colorIndex) + range + extra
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
	for (let i = 0; i < POP_COLORS.length; i++) {
		const clear = TankSettings.BASE_RADIUS * getTankScale(i) + BubbleSettings.BUBBLE_DIAMETER + 0.2
		const tank  = getTankPosition(i)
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


// MARK: getPipeCenter
/**
 * Middle of the pipe from a colour's tank to the next, on the ground:
 * where its holding tank and valve stand.
 */
export function getPipeCenter(fromColor: number): TankPosition {
	const a = getTankPosition(fromColor)
	const b = getTankPosition(fromColor + 1)
	return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
}


// MARK: getPipeValve
/**
 * The valve wheel of a colour's pipe, on the ground, south of its
 * holding tank.
 */
export function getPipeValve(fromColor: number): TankPosition {
	const center = getPipeCenter(fromColor)
	return { x: center.x, z: center.z - PipeSettings.VALVE_SOUTH }
}


// MARK: isNearPipeValve
/**
 * True when (x, z) is close enough to a pipe's valve to turn it, with
 * `extra` metres of slack.
 */
export function isNearPipeValve(
	fromColor: number,
	x        : number,
	z        : number,
	extra    : number = 0
): boolean {
	const valve = getPipeValve(fromColor)
	const dx    = x - valve.x
	const dz    = z - valve.z
	const reach = PipeSettings.RANGE + extra
	return dx * dx + dz * dz <= reach * reach
}


// MARK: isPipeOn
/**
 * True when the pipe from `fromColor` is on in a `pipesOn` bit mask and
 * can carry pops: the next colour is unlocked.
 */
export function isPipeOn(
	pipesOn  : number,
	fromColor: number,
	unlocked : number
): boolean {
	if (fromColor < 0 || fromColor + 1 >= Math.min(unlocked, POP_COLORS.length)) return false
	return ((pipesOn >> fromColor) & 1) === 1
}


// MARK: routeThroughPipes
/**
 * Where `amount` pops banked into `color`'s tank end up: while that tank's
 * pipe is on, they join its holding tank, `RATIO` of them become one pop
 * of the next colour, and the remainder stays held. Pipes chain, so the
 * pops climb until a tank with its pipe off (or nothing left to carry).
 * Pure: returns the new holding tanks instead of changing `held`.
 */
export function routeThroughPipes(
	pipesOn : number,
	held    : readonly number[],
	color   : number,
	amount  : number,
	unlocked: number
): PipeRoute {
	const nextHeld = POP_COLORS.map((_c, i) => Math.max(0, Math.floor(held[i] ?? 0)))
	const through  = POP_COLORS.map(() => 0)
	let at         = color
	let carry      = Math.max(0, Math.floor(amount))

	while (carry > 0 && isPipeOn(pipesOn, at, unlocked)) {
		const total  = nextHeld[at] + carry
		through[at]  = carry
		nextHeld[at] = total % PipeSettings.RATIO
		carry        = Math.floor(total / PipeSettings.RATIO)
		at          += 1
	}

	return { color: at, amount: carry, through, held: nextHeld }
}
