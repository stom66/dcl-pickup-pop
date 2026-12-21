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
	/** XP for launching a full red tank; each colour after doubles (`getTankLaunchXp`). */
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


// MARK: getTankLaunchXp
/**
 * XP for launching a full tank of `colorIndex`: `LAUNCH_XP` doubled once
 * per colour after red (400, 800, 1,600 ... 12,800 for purple).
 */
export function getTankLaunchXp(colorIndex: number): number {
	const steps = Math.max(0, Math.min(POP_COLORS.length - 1, Math.floor(colorIndex) || 0))
	return TankSettings.LAUNCH_XP * Math.pow(2, steps)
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
	X          : 159.8,
	Z          : 78.5,
	WIDTH      : 13.5,
	HEIGHT     : 5.2,
	/** Metres from the screen within which a trade button works. */
	RANGE      : 14,
	TOLERANCE  : 3,
} as const


/**
 * Converter pipes: one between each tank and the next colour's, five in
 * all, each with a small clear holding tank at its middle. Pipes are
 * per player. A pipe turns on by itself once the next
 * colour's tank is unlocked, and stays on. Banked pops still fill their
 * own tank. When that tank launches, its full load goes up the pipe at
 * `RATIO` to 1 into the next tank, if that tank is unlocked. What does
 * not divide evenly waits in the holding tank for the next launch.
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
} as const


export type PipeConvert = {
	/** Pops of the next colour produced by this conversion. */
	amount: number
	/** Each pipe's holding tank afterwards. */
	held  : number[]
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
	{ x: 46,  z: 88.5 },
	{ x: 66,  z: 88.5 },
	{ x: 86,  z: 88.5 },
	{ x: 106,  z: 88.5 },
	{ x: 126,  z: 88.5 },
	{ x: 146, z: 88.5 },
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
 * where its holding tank stands.
 */
export function getPipeCenter(fromColor: number): TankPosition {
	const a = getTankPosition(fromColor)
	const b = getTankPosition(fromColor + 1)
	return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
}


// MARK: pipesOnForUnlocks
/**
 * Bit mask of converter pipes that run for a player with `unlocked`
 * colours. The pipe into each unlocked tank after the first is on.
 */
export function pipesOnForUnlocks(unlocked: number): number {
	const open = Math.max(0, Math.min(POP_COLORS.length, Math.floor(unlocked)))
	if (open < 2) return 0
	return (1 << (open - 1)) - 1
}


// MARK: isPipeOn
/**
 * True when the pipe from `fromColor` carries pops. It runs on its own
 * once the next colour's tank is unlocked.
 */
export function isPipeOn(
	fromColor: number,
	unlocked : number
): boolean {
	if (fromColor < 0 || fromColor >= POP_COLORS.length - 1) return false
	return ((pipesOnForUnlocks(unlocked) >> fromColor) & 1) === 1
}


// MARK: convertLaunch
/**
 * Converts a launched tank of `color` into the next colour: while the
 * next tank is unlocked, `amount` pops join this pipe's holding tank,
 * `RATIO` of them become one pop of the next colour, and the remainder
 * stays held. Conversion stops at the next tank; that tank fills and
 * launches on its own. Pure: returns the new holding tanks instead of
 * changing `held`.
 */
export function convertLaunch(
	held    : readonly number[],
	color   : number,
	amount  : number,
	unlocked: number
): PipeConvert {
	const nextHeld = POP_COLORS.map((_c, i) => Math.max(0, Math.floor(held[i] ?? 0)))
	const carry    = Math.max(0, Math.floor(amount))
	if (carry <= 0 || !isPipeOn(color, unlocked)) return { amount: 0, held: nextHeld }

	const total     = nextHeld[color] + carry
	nextHeld[color] = total % PipeSettings.RATIO
	return { amount: Math.floor(total / PipeSettings.RATIO), held: nextHeld }
}
