import { BubbleSettings as BS } from 'src/shared/bubbles'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { hashPair, mulberry32 } from 'src/shared/utils/seededRandom'


export const ReindeerSettings = {
	HEIGHT              : 22,
	FALL_DURATION_MS    : 2600,
	LANES_PER_SOURCE    : 3,
	PASS_DURATION_MS    : 18000,
	SIDE_OVERSHOOT      : 18,
	DROP_JITTER_ALONG   : 1.6,
	DROP_JITTER_SIDEWAYS: 2.4,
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


// MARK: getExtraReindeerSource
/** Returns a stable numeric source id for a summoned extra reindeer. */
export function getExtraReindeerSource(seed: number): number {
	return hashPair(Math.floor(seed / 1000), 0x524549)
}


// MARK: getRainFallDuration
/** Returns the active sky mode's client and server fall duration. */
export function getRainFallDuration(): number {
	return CHRISTMAS_REINDEER ? ReindeerSettings.FALL_DURATION_MS : BS.FALL_DURATION_MS
}


// MARK: isReindeerOverHall
/** True when the pose is above the playable hall and can safely drop pops. */
export function isReindeerOverHall(pose: ReindeerPose): boolean {
	return pose.x >= BS.ARENA_OFFSET + BS.EDGE_MARGIN && pose.x <= BS.ARENA_OFFSET + BS.ARENA_SIZE_X - BS.EDGE_MARGIN
		&& pose.z >= BS.ARENA_OFFSET + BS.EDGE_MARGIN && pose.z <= BS.ARENA_OFFSET + BS.ARENA_SIZE_Z - BS.EDGE_MARGIN
}


// MARK: getReindeerDropPose
/**
 * Picks a currently overhead reindeer and applies a small readable trail
 * jitter. The server owns the random choice, clients only need the final pop.
 */
export function getReindeerDropPose(
	seed        : number,
	serverTimeMs: number
): { x: number, z: number } {
	const poses: ReindeerPose[] = []
	for (let lane = 0; lane < ReindeerSettings.LANES_PER_SOURCE; lane++) {
		const pose = getReindeerPose(seed, lane, serverTimeMs)
		if (isReindeerOverHall(pose)) poses.push(pose)
	}

	const source = poses[Math.floor(Math.random() * poses.length)] ?? getReindeerPose(seed, 0, serverTimeMs)
	const heading = source.yaw * Math.PI / 180
	const along   = (Math.random() * 2 - 1) * ReindeerSettings.DROP_JITTER_ALONG
	const side    = (Math.random() * 2 - 1) * ReindeerSettings.DROP_JITTER_SIDEWAYS
	return {
		x: clamp(source.x + Math.sin(heading) * along + Math.cos(heading) * side, BS.EDGE_MARGIN, BS.ARENA_SIZE_X - BS.EDGE_MARGIN),
		z: clamp(source.z + Math.cos(heading) * along - Math.sin(heading) * side, BS.EDGE_MARGIN, BS.ARENA_SIZE_Z - BS.EDGE_MARGIN),
	}
}


// MARK: getReindeerPose
function getReindeerPose(
	seed        : number,
	lane        : number,
	serverTimeMs: number
): ReindeerPose {
	const random = mulberry32(hashPair(seed, lane))
	const zA     = BS.ARENA_OFFSET + 8 + random() * (BS.ARENA_SIZE_Z - 16)
	const zB     = BS.ARENA_OFFSET + 8 + random() * (BS.ARENA_SIZE_Z - 16)
	const offset = (lane % ReindeerSettings.LANES_PER_SOURCE) / ReindeerSettings.LANES_PER_SOURCE
	const cycle  = ReindeerSettings.PASS_DURATION_MS * 2
	const phase  = ((serverTimeMs / cycle + offset) % 1 + 1) % 1
	const forward = phase < 0.5
	const t      = forward ? phase * 2 : (phase - 0.5) * 2
	const minX   = BS.ARENA_OFFSET - ReindeerSettings.SIDE_OVERSHOOT
	const maxX   = BS.ARENA_OFFSET + BS.ARENA_SIZE_X + ReindeerSettings.SIDE_OVERSHOOT
	const x      = forward ? minX + (maxX - minX) * t : maxX + (minX - maxX) * t
	const z      = forward ? zA + (zB - zA) * t : zB + (zA - zB) * t
	const dx     = forward ? maxX - minX : minX - maxX
	const dz     = forward ? zB - zA : zA - zB
	return { x, z, yaw: Math.atan2(dx, dz) * 180 / Math.PI }
}


// MARK: clamp
function clamp(
	value: number,
	min  : number,
	max  : number
): number {
	return Math.max(min, Math.min(max, value))
}
