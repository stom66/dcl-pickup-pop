import { getCloudPathTime } from 'src/shared/cloudPace'


/**
 * Shared bubble-rain rules: tuning values, cloud paths, level maths, and the
 * packed position format. Both runtimes import this, so it must stay free of
 * client-only and server-only APIs.
 */


export const BubbleSettings = {
	// Play area, the main hall in scene-local metres (8x4 parcels; the side
	// room fills the two parcel columns east of it)
	ARENA_OFFSET           : 32,
	ARENA_SIZE_X           : 128,
	ARENA_SIZE_Z           : 64,
	EDGE_MARGIN            : 1,
	/** Height of the factory floor. Everything on the ground sits on it. */
	FLOOR_Y                : 0.5,

	// Clouds
	CLOUD_COUNT            : 6,
	/** Height of a cloud's centre above the floor. Pops start their fall here, inside the cloud. */
	CLOUD_HEIGHT           : 10.2,
	CLOUD_DROP_RADIUS      : 4,

	// Bubbles
	BUBBLE_DIAMETER        : 0.3,
	FALL_DURATION_MS       : 1400,

	// Spawning (server)
	DEFAULT_SPAWN_RATE     : 10,
	DEFAULT_MAX_BUBBLES    : 15000,
	SPAWN_RATE_PRESETS     : [0, 10, 25, 50, 100, 250, 500, 1000],
	MAX_BUBBLE_PRESETS     : [1000, 2500, 5000, 10000, 15000, 25000, 50000],
	MAX_SPAWN_RATE         : 5000,
	MAX_BUBBLES_LIMIT      : 100000,
	SPAWN_BATCH_INTERVAL_MS: 200,
	STATS_INTERVAL_MS      : 500,

	// Messages stay well under the 13 KB transport limit
	SPAWN_CHUNK_SIZE       : 1000,
	SNAPSHOT_CHUNK_SIZE    : 1000,
	COLLECT_CHUNK_SIZE     : 1000,

	// Pickup
	FIRST_LEVEL_COUNT      : 100,
	/** Each level needs this many times the XP of the one before, up to `LEVEL_MAX_STEP` more. */
	LEVEL_GROWTH           : 1.5,
	/** Most extra XP a level needs over the one before, so later levels grow evenly. */
	LEVEL_MAX_STEP         : 250,
	COLLECT_TOLERANCE      : 3,
	LAND_TOLERANCE_MS      : 300,
	COLLECT_FLUSH_MS       : 100,
	COLLECT_PENDING_MS     : 3000,
	// Pickup flight: hop to head height, then zip into the chest
	ZOOM_DURATION_MS       : 300,
	ZOOM_HOP_HEIGHT        : 1.8,
	ZOOM_TARGET_LIFT       : 1.0,
	ZOOM_WOBBLE            : 0.18,

	// Pulse ability (E); radius and cooldown are stats, see upgrades.ts
	PULSE_WAVE_SPEED       : 70,
	PULSE_ZOOM_DURATION_MS : 340,
	PULSE_EARLY_MS         : 500,
	PULSE_WINDOW_MS        : 1000,
} as const


/**
 * Packed positions are hall-relative and use centimetres: 13 bits for z (to 81 m) and 14 for x
 * (to 163 m). The pop colour sits above both, so a packed value stays
 * under 2^31.
 */
const PACK_SCALE = 100
const PACK_SHIFT = 8192
const PACK_COLOR = 8192 * 16384


export type PopColor = {
	name: string
	hex : string
}


/**
 * Pop colours, saturated and far apart in hue. `assets/gltf/pops/pop_<i>.gltf`
 * bakes the same list in order, then white (`RAIN_COLORS`; regenerate with `scripts/gen-pop-mesh.js`).
 */
export const POP_COLORS: PopColor[] = [
	{ name: 'Red',    hex: '#ff2626' },
	{ name: 'Orange', hex: '#ff6a00' },
	{ name: 'Yellow', hex: '#fff23a' },
	{ name: 'Green',  hex: '#1fd93a' },
	{ name: 'Blue',   hex: '#1f6bff' },
	{ name: 'Purple', hex: '#b02cff' },
]


/**
 * Rainbow storm pops. They fall for everyone, whatever they have unlocked,
 * and bank into any tank. Their index sits after the tank colours.
 */
export const WHITE_POP = POP_COLORS.length


/** Every pop that can fall, by index: the tank colours, then white. */
export const RAIN_COLORS: PopColor[] = [...POP_COLORS, { name: 'White', hex: '#ffffff' }]


/** Backpack slots: one per tank colour, then white. */
export const CARRY_SLOTS = RAIN_COLORS.length


export type LevelInfo = {
	level      : number
	intoLevel  : number
	levelTarget: number
}


export type CloudPath = {
	centerX: number
	centerZ: number
	ampX   : number
	ampZ   : number
	speedX : number
	speedZ : number
	phase  : number
}


// Fixed paths so the server and every client agree where each cloud is. Each
// colour's cloud sweeps most of the hall's length (x 16-112) while drifting
// across it, and stays clear of the tank row on the north wall.
const CLOUD_PATHS: CloudPath[] = [
	{ centerX: 96, centerZ: 60, ampX: 48, ampZ: 10, speedX: 0.041, speedZ: 0.067, phase: 0.0 },
	{ centerX: 96, centerZ: 68, ampX: 46, ampZ: 9,  speedX: 0.037, speedZ: 0.059, phase: 1.7 },
	{ centerX: 96, centerZ: 62, ampX: 48, ampZ: 11, speedX: 0.033, speedZ: 0.071, phase: 3.1 },
	{ centerX: 96, centerZ: 66, ampX: 44, ampZ: 10, speedX: 0.045, speedZ: 0.053, phase: 4.4 },
	{ centerX: 96, centerZ: 58, ampX: 46, ampZ: 9,  speedX: 0.039, speedZ: 0.063, phase: 2.2 },
	{ centerX: 96, centerZ: 70, ampX: 48, ampZ: 9,  speedX: 0.035, speedZ: 0.049, phase: 5.3 },
]


// Pace ids for summoned clouds start here, clear of the colour indexes
const EXTRA_PACE_ID = 1000


// MARK: getCloudPosition
/**
 * Returns the cloud's ground-plane centre at a server timestamp. Its pace
 * along the path varies over time, see `cloudPace.ts`.
 */
export function getCloudPosition(
	index       : number,
	serverTimeMs: number
): { x: number, z: number } {
	const path = CLOUD_PATHS[index % CLOUD_PATHS.length]
	const t    = getCloudPathTime(index, serverTimeMs)
	return {
		x: path.centerX + Math.sin(t * path.speedX + path.phase) * path.ampX,
		z: path.centerZ + Math.cos(t * path.speedZ + path.phase * 1.3) * path.ampZ,
	}
}


// MARK: getExtraCloudPosition
/**
 * Ground centre of a summoned cloud. `seed` is its expiry timestamp, so
 * the path stays put for that cloud's whole life and matches on every client.
 */
export function getExtraCloudPosition(
	seed        : number,
	serverTimeMs: number
): { x: number, z: number } {
	const slot  = Math.abs(Math.floor(seed / 1000)) % CLOUD_PATHS.length
	const path  = CLOUD_PATHS[slot]
	const phase = path.phase + ((Math.abs(seed) % 997) / 997) * Math.PI * 2
	const t     = getCloudPathTime(EXTRA_PACE_ID + (Math.abs(seed) % 997), serverTimeMs)
	return {
		x: clampX(path.centerX + Math.sin(t * path.speedX * 0.85 + phase) * path.ampX * 0.75 + 6),
		z: clampZ(path.centerZ + Math.cos(t * path.speedZ * 0.85 + phase * 1.3) * path.ampZ * 0.75 - 4),
	}
}


// MARK: clampX
/**
 * Clamps an x coordinate inside the hall, away from its walls.
 */
export function clampX(value: number): number {
	const min = BubbleSettings.ARENA_OFFSET + BubbleSettings.EDGE_MARGIN
	const max = BubbleSettings.ARENA_OFFSET + BubbleSettings.ARENA_SIZE_X - BubbleSettings.EDGE_MARGIN
	return Math.max(min, Math.min(max, value))
}


// MARK: clampZ
/**
 * Clamps a z coordinate inside the hall, away from its walls.
 */
export function clampZ(value: number): number {
	const min = BubbleSettings.ARENA_OFFSET + BubbleSettings.EDGE_MARGIN
	const max = BubbleSettings.ARENA_OFFSET + BubbleSettings.ARENA_SIZE_Z - BubbleSettings.EDGE_MARGIN
	return Math.max(min, Math.min(max, value))
}


// MARK: packPosition
/**
 * Packs a pop's ground position and its `RAIN_COLORS` index into one
 * integer for compact messages.
 */
export function packPosition(
	x    : number,
	z    : number,
	color: number
): number {
	const xq = Math.round((clampX(x) - BubbleSettings.ARENA_OFFSET) * PACK_SCALE)
	const zq = Math.round((clampZ(z) - BubbleSettings.ARENA_OFFSET) * PACK_SCALE)
	const c  = Math.max(0, Math.min(RAIN_COLORS.length - 1, Math.floor(color)))
	return c * PACK_COLOR + xq * PACK_SHIFT + zq
}


// MARK: repackColor
/**
 * The same packed position with another pop colour.
 */
export function repackColor(
	packed: number,
	color : number
): number {
	return color * PACK_COLOR + packed % PACK_COLOR
}


// MARK: canCollectColor
/**
 * True when a player with `unlocked` colours sees and can pick up pops of
 * `color`: an unlocked colour, or white.
 */
export function canCollectColor(
	color   : number,
	unlocked: number
): boolean {
	return color === WHITE_POP || color < unlocked
}


// MARK: unpackX
/**
 * Reads the x coordinate from a packed position.
 */
export function unpackX(packed: number): number {
	return Math.floor((packed % PACK_COLOR) / PACK_SHIFT) / PACK_SCALE + BubbleSettings.ARENA_OFFSET
}


// MARK: unpackZ
/**
 * Reads the z coordinate from a packed position.
 */
export function unpackZ(packed: number): number {
	return (packed % PACK_SHIFT) / PACK_SCALE + BubbleSettings.ARENA_OFFSET
}


// MARK: unpackColor
/**
 * Reads the pop's `POP_COLORS` index from a packed position.
 */
export function unpackColor(packed: number): number {
	return Math.floor(packed / PACK_COLOR)
}


// MARK: getLevelInfo
/**
 * Converts a total XP count to a level. Level 1 needs `FIRST_LEVEL_COUNT`
 * XP, and each level after that needs `LEVEL_GROWTH` times as much as the
 * one before, but never more than `LEVEL_MAX_STEP` extra: 100, 150, 225,
 * 338, 507, 757, then 250 more each level.
 */
export function getLevelInfo(total: number): LevelInfo {
	let level     = 1
	let remaining = Math.max(0, Math.floor(total))
	let target    : number = BubbleSettings.FIRST_LEVEL_COUNT

	while (remaining >= target) {
		remaining -= target
		target     = Math.min(Math.round(target * BubbleSettings.LEVEL_GROWTH), target + BubbleSettings.LEVEL_MAX_STEP)
		level     += 1
	}

	return { level, intoLevel: remaining, levelTarget: target }
}


// MARK: getSpawnStaggerMs
/**
 * Spreads one spawn batch over the batch interval so rain falls evenly.
 * The server and the client use the same offsets.
 */
export function getSpawnStaggerMs(
	index: number,
	count: number
): number {
	if (count <= 0) return 0
	return (index * BubbleSettings.SPAWN_BATCH_INTERVAL_MS) / count
}
