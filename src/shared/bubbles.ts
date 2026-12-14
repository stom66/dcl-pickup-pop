/**
 * Shared bubble-rain rules: tuning values, cloud paths, level maths, and the
 * packed position format. Both runtimes import this, so it must stay free of
 * client-only and server-only APIs.
 */


export const BubbleSettings = {
	// Play area, in scene-local metres (4x4 parcels)
	SCENE_SIZE             : 64,
	EDGE_MARGIN            : 1,

	// Clouds
	CLOUD_COUNT            : 6,
	CLOUD_HEIGHT           : 9,
	CLOUD_DROP_RADIUS      : 4,

	// Bubbles
	BUBBLE_DIAMETER        : 0.3,
	FALL_DURATION_MS       : 1400,

	// Spawning (server)
	DEFAULT_SPAWN_RATE     : 10,
	DEFAULT_MAX_BUBBLES    : 5000,
	SPAWN_RATE_PRESETS     : [0, 10, 25, 50, 100, 250, 500, 1000],
	MAX_BUBBLE_PRESETS     : [1000, 2500, 5000, 10000, 25000, 50000],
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
	/** Each level needs this many times the XP of the one before. */
	LEVEL_GROWTH           : 1.5,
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
	PULSE_WAVE_SPEED       : 20,
	PULSE_ZOOM_DURATION_MS : 340,
	PULSE_EARLY_MS         : 500,
	PULSE_WINDOW_MS        : 1000,
} as const


/**
 * Packed positions use centimetres; 64 m fits in 13 bits per axis. The pop
 * colour sits above both, so a packed value stays under 2^31.
 */
const PACK_SCALE = 100
const PACK_SHIFT = 8192
const PACK_COLOR = 67108864


export type PopColor = {
	name: string
	hex : string
}


/**
 * Pop colours, saturated and far apart in hue. `assets/gltf/pops/pop_<i>.gltf`
 * bakes the same list in order (regenerate with `scripts/gen-pop-mesh.js`).
 */
export const POP_COLORS: PopColor[] = [
	{ name: 'Red',    hex: '#ff2626' },
	{ name: 'Orange', hex: '#ff8c00' },
	{ name: 'Yellow', hex: '#ffe000' },
	{ name: 'Green',  hex: '#1fd93a' },
	{ name: 'Blue',   hex: '#1f6bff' },
	{ name: 'Purple', hex: '#b02cff' },
]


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


// Fixed paths so the server and every client agree where each cloud is
const CLOUD_PATHS: CloudPath[] = [
	{ centerX: 12, centerZ: 16, ampX: 10, ampZ: 12, speedX: 0.071, speedZ: 0.053, phase: 0.0 },
	{ centerX: 32, centerZ: 14, ampX: 14, ampZ: 10, speedX: 0.049, speedZ: 0.067, phase: 1.7 },
	{ centerX: 52, centerZ: 18, ampX: 10, ampZ: 13, speedX: 0.063, speedZ: 0.041, phase: 3.1 },
	{ centerX: 12, centerZ: 48, ampX: 10, ampZ: 13, speedX: 0.057, speedZ: 0.073, phase: 4.4 },
	{ centerX: 32, centerZ: 50, ampX: 14, ampZ: 10, speedX: 0.077, speedZ: 0.047, phase: 2.2 },
	{ centerX: 52, centerZ: 46, ampX: 10, ampZ: 12, speedX: 0.043, speedZ: 0.061, phase: 5.3 },
]


// MARK: getCloudPosition
/**
 * Returns the cloud's ground-plane centre at a server timestamp.
 */
export function getCloudPosition(
	index       : number,
	serverTimeMs: number
): { x: number, z: number } {
	const path = CLOUD_PATHS[index % CLOUD_PATHS.length]
	const t    = serverTimeMs / 1000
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
	const t     = serverTimeMs / 1000
	return {
		x: clampToPlayArea(path.centerX + Math.sin(t * path.speedX * 0.85 + phase) * path.ampX * 0.75 + 6),
		z: clampToPlayArea(path.centerZ + Math.cos(t * path.speedZ * 0.85 + phase * 1.3) * path.ampZ * 0.75 - 4),
	}
}


// MARK: clampToPlayArea
/**
 * Clamps a coordinate inside the scene, away from the boundary.
 */
export function clampToPlayArea(value: number): number {
	const min = BubbleSettings.EDGE_MARGIN
	const max = BubbleSettings.SCENE_SIZE - BubbleSettings.EDGE_MARGIN
	return Math.max(min, Math.min(max, value))
}


// MARK: packPosition
/**
 * Packs a pop's ground position and its `POP_COLORS` index into one
 * integer for compact messages.
 */
export function packPosition(
	x    : number,
	z    : number,
	color: number
): number {
	const xq = Math.round(clampToPlayArea(x) * PACK_SCALE)
	const zq = Math.round(clampToPlayArea(z) * PACK_SCALE)
	const c  = Math.max(0, Math.min(POP_COLORS.length - 1, Math.floor(color)))
	return c * PACK_COLOR + xq * PACK_SHIFT + zq
}


// MARK: unpackX
/**
 * Reads the x coordinate from a packed position.
 */
export function unpackX(packed: number): number {
	return Math.floor((packed % PACK_COLOR) / PACK_SHIFT) / PACK_SCALE
}


// MARK: unpackZ
/**
 * Reads the z coordinate from a packed position.
 */
export function unpackZ(packed: number): number {
	return (packed % PACK_SHIFT) / PACK_SCALE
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
 * Converts a total pickup count to a level. Level 1 needs
 * `FIRST_LEVEL_COUNT` pickups, and each level after that needs
 * `LEVEL_GROWTH` times as many as the one before (100, 150, 225, ...).
 */
export function getLevelInfo(total: number): LevelInfo {
	let level     = 1
	let remaining = Math.max(0, Math.floor(total))
	let target    : number = BubbleSettings.FIRST_LEVEL_COUNT

	while (remaining >= target) {
		remaining -= target
		target     = Math.round(target * BubbleSettings.LEVEL_GROWTH)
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
