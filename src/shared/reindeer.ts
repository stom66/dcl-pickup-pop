import { BubbleSettings as BS } from 'src/shared/bubbles'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { hashPair, mulberry32 } from 'src/shared/utils/seededRandom'


export const ReindeerSettings = {
	HEIGHT              : 22,
	FALL_DURATION_MS    : 2600,
	LANES_PER_SOURCE    : 3,
	PASS_DURATION_MS    : 18000,
	TURN_DURATION_MS    : 10000,
	SIDE_OVERSHOOT      : 18,
	DROP_MARGIN         : BS.EDGE_MARGIN + 2,
	TAIL_BACK           : 1,
	TAIL_LIFT           : 1.5,
	TAIL_SPREAD         : 1.2,
} as const


export type ReindeerPose = {
	x  : number
	z  : number
	yaw: number
}


// MARK: getBaseReindeerPose
/**
 * Returns one colour reindeer's deterministic flight pose. Three staggered
 * lanes keep at least one reindeer over the hall while another turns outside.
 */
export function getBaseReindeerPose(
	color       : number,
	lane        : number,
	serverTimeMs: number
): ReindeerPose {
	return getReindeerPose(color, lane, serverTimeMs)
}


// MARK: getExtraReindeerPose
/**
 * Returns a summoned reindeer's deterministic flight pose. Its expiry stamp
 * is its shared path seed, matching the existing extra-cloud convention.
 */
export function getExtraReindeerPose(
	seed        : number,
	lane        : number,
	serverTimeMs: number
): ReindeerPose {
	return getReindeerPose(getExtraReindeerSource(seed), lane, serverTimeMs)
}


/** Where a reindeer is in its loop: on a straight crossing or turning, and which pass. */
export type ReindeerLeg = {
	pass       : number
	straight   : boolean
	/** End of the current crossing (only meaningful while `straight`). */
	endX       : number
	endZ       : number
	/** Time left on the current crossing (only meaningful while `straight`). */
	remainingMs: number
}


// MARK: getBaseReindeerLeg
/**
 * The current leg of a colour reindeer. Clients use it to hand each straight
 * crossing to a renderer Tween instead of moving the model every frame.
 */
export function getBaseReindeerLeg(
	color       : number,
	lane        : number,
	serverTimeMs: number
): ReindeerLeg {
	return getReindeerLeg(color, lane, serverTimeMs)
}


// MARK: getExtraReindeerLeg
/** The current leg of a summoned reindeer. */
export function getExtraReindeerLeg(
	seed        : number,
	lane        : number,
	serverTimeMs: number
): ReindeerLeg {
	return getReindeerLeg(getExtraReindeerSource(seed), lane, serverTimeMs)
}


// MARK: getExtraReindeerSource
/** Returns a stable numeric source id for a summoned extra reindeer. */
export function getExtraReindeerSource(seed: number): number {
	return hashPair(seed, 0x524549)
}


// MARK: getRainFallDuration
/** Returns the active sky mode's client and server fall duration. */
export function getRainFallDuration(): number {
	return CHRISTMAS_REINDEER ? ReindeerSettings.FALL_DURATION_MS : BS.FALL_DURATION_MS
}


// MARK: isReindeerOverHall
/** True when the pose is above the playable hall for trail visibility. */
export function isReindeerOverHall(pose: ReindeerPose): boolean {
	return pose.x >= BS.ARENA_OFFSET + BS.EDGE_MARGIN && pose.x <= BS.ARENA_OFFSET + BS.ARENA_SIZE_X - BS.EDGE_MARGIN
		&& pose.z >= BS.ARENA_OFFSET + BS.EDGE_MARGIN && pose.z <= BS.ARENA_OFFSET + BS.ARENA_SIZE_Z - BS.EDGE_MARGIN
}


// MARK: getReindeerDropPose
/**
 * Picks a currently overhead reindeer and applies a small readable trail
 * jitter. Always returns a hall point: tank avoidance happens later, and a
 * missing drop would stop the whole rain batch. The server owns the random
 * choice, clients only need the final pop.
 */
export function getReindeerDropPose(
	seed        : number,
	serverTimeMs: number
): { x: number, z: number } {
	const margin = ReindeerSettings.DROP_MARGIN
	const min    = BS.ARENA_OFFSET + margin
	const maxX   = BS.ARENA_OFFSET + BS.ARENA_SIZE_X - margin
	const maxZ   = BS.ARENA_OFFSET + BS.ARENA_SIZE_Z - margin
	const side   = (Math.random() * 2 - 1) * ReindeerSettings.TAIL_SPREAD
	const drops  : { x: number, z: number }[] = []
	let fallback  : { x: number, z: number } | null = null
	let fallbackD = Infinity
	for (let lane = 0; lane < ReindeerSettings.LANES_PER_SOURCE; lane++) {
		const pose    = getReindeerPose(seed, lane, serverTimeMs)
		const heading = pose.yaw * Math.PI / 180
		const x       = pose.x - Math.sin(heading) * ReindeerSettings.TAIL_BACK + Math.cos(heading) * side
		const z       = pose.z - Math.cos(heading) * ReindeerSettings.TAIL_BACK - Math.sin(heading) * side
		if (x >= min && x <= maxX && z >= min && z <= maxZ) {
			drops.push({ x, z })
			continue
		}

		const clamped = { x: clamp(x, min, maxX), z: clamp(z, min, maxZ) }
		const dx      = x - clamped.x
		const dz      = z - clamped.z
		const dist    = dx * dx + dz * dz
		if (dist < fallbackD) {
			fallback  = clamped
			fallbackD = dist
		}
	}
	if (drops.length > 0) return drops[Math.floor(Math.random() * drops.length)]
	return fallback ?? { x: (min + maxX) / 2, z: (min + maxZ) / 2 }
}


// MARK: getReindeerClock
/** Pass number and time into it for a reindeer, shared by its pose and leg. */
function getReindeerClock(
	seed        : number,
	lane        : number,
	serverTimeMs: number
): { pass: number, elapsed: number } {
	const period  = ReindeerSettings.PASS_DURATION_MS + ReindeerSettings.TURN_DURATION_MS
	const clock   = serverTimeMs + lane * period / ReindeerSettings.LANES_PER_SOURCE + hashPair(seed, 17) % period
	const pass    = Math.floor(clock / period)
	return { pass, elapsed: clock - pass * period }
}


// MARK: getReindeerLeg
function getReindeerLeg(
	seed        : number,
	lane        : number,
	serverTimeMs: number
): ReindeerLeg {
	const { pass, elapsed } = getReindeerClock(seed, lane, serverTimeMs)
	const flight            = ReindeerSettings.PASS_DURATION_MS
	if (elapsed >= flight) return { pass, straight: false, endX: 0, endZ: 0, remainingMs: 0 }

	const { end } = crossing(seed, lane, pass)
	return { pass, straight: true, endX: end.x, endZ: end.z, remainingMs: flight - elapsed }
}


// MARK: getReindeerPose
function getReindeerPose(
	seed        : number,
	lane        : number,
	serverTimeMs: number
): ReindeerPose {
	const flight  = ReindeerSettings.PASS_DURATION_MS
	const { pass, elapsed } = getReindeerClock(seed, lane, serverTimeMs)
	const route   = crossing(seed, lane, pass)
	const { start, end } = route

	if (elapsed < flight) {
		const t  = elapsed / flight
		const dx = end.x - start.x
		const dz = end.z - start.z
		return { x: start.x + dx * t, z: start.z + dz * t, yaw: Math.atan2(dx, dz) * 180 / Math.PI }
	}

	// Adjacent sides share an outer corner. Pull the turn towards it so
	// the reindeer stays in the padding until its next crossing.
	const next = crossing(seed, lane, pass + 1).start
	const cx   = route.acrossX ? end.x : next.x
	const cz   = route.acrossX ? next.z : end.z
	const t    = (elapsed - flight) / ReindeerSettings.TURN_DURATION_MS
	const u    = 1 - t
	const dx   = (cx - end.x) * u * u + (next.x - cx) * t * t
	const dz   = (cz - end.z) * u * u + (next.z - cz) * t * t
	return {
		x  : cx + (end.x - cx) * u ** 3 + (next.x - cx) * t ** 3,
		z  : cz + (end.z - cz) * u ** 3 + (next.z - cz) * t ** 3,
		yaw: Math.atan2(dx, dz) * 180 / Math.PI,
	}
}


// MARK: crossing
// Alternate axes, rolling fresh endpoints and direction on every pass.
// Even the shorter crossing spends 10.44 s inside the drop zone, longer than
// the 9.33 s gap between lanes.
function crossing(
	seed: number,
	lane: number,
	pass: number
) {
	const acrossX = (pass + lane + seed) % 2 === 0
	const random  = mulberry32(hashPair(hashPair(seed, lane), pass))
	const low     = BS.ARENA_OFFSET - ReindeerSettings.SIDE_OVERSHOOT
	const high    = BS.ARENA_OFFSET + (acrossX ? BS.ARENA_SIZE_X : BS.ARENA_SIZE_Z) + ReindeerSettings.SIDE_OVERSHOOT
	const span    = (acrossX ? BS.ARENA_SIZE_Z : BS.ARENA_SIZE_X) - 16
	const a       = BS.ARENA_OFFSET + 8 + random() * span
	const b       = BS.ARENA_OFFSET + 8 + random() * span
	const first   = acrossX ? { x: low, z: a } : { x: a, z: low }
	const last    = acrossX ? { x: high, z: b } : { x: b, z: high }
	return random() < 0.5 ? { acrossX, start: first, end: last } : { acrossX, start: last, end: first }
}


// MARK: clamp
function clamp(
	value: number,
	min  : number,
	max  : number
): number {
	return Math.max(min, Math.min(max, value))
}

