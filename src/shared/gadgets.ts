/**
 * Rules for the mortar ability and the Roomba shop, shared by both runtimes.
 *
 * Mortar: aim a blast circle on the ground (F), fire (left click), and every
 * landed pop in the blast flies back to the shooter, up to the free space in
 * their backpack. The server checks the cooldown, the range and the blast.
 *
 * Roombas: bought at the shop kiosk with pops from the backpack. The first
 * costs `BASE_COST` and each one after costs double the last. Each one
 * drifts around the field, heads for nearby pops, picks them up and sends
 * them straight into its owner's colour tanks. The server simulates them.
 */
export const MortarSettings = {
	/** Base cooldown. Each purchase at the mortar stand removes `COOLDOWN_STEP_MS`. */
	COOLDOWN_MS      : 20000,
	COOLDOWN_STEP_MS : 3000,
	MAX_COOLDOWN_RANK: 5,
	/** Price of the first cooldown rank; each rank after costs double. */
	UPGRADE_BASE_COST: 100,
	/** Furthest a shell can land from the shooter, in metres. */
	RANGE           : 30,
	BLAST_RADIUS    : 6,
	FLIGHT_MS       : 1200,
	ARC_HEIGHT      : 12,
	ZOOM_DURATION_MS: 900,
	/** Pops start flying at the edge of the blast wave, this fast (m/s). */
	BLAST_WAVE_SPEED: 30,
	/** Server slack: the shooter moves while the shell flies. */
	RANGE_TOLERANCE : 6,
	BLAST_TOLERANCE : 1,
	EARLY_MS        : 500,
	/** Follow-up chunks of one blast are accepted within this window. */
	WINDOW_MS       : 1500,
} as const


export const RoombaSettings = {
	/** Price of a player's first Roomba; each one after costs double. */
	BASE_COST       : 100,
	MAX_PER_PLAYER  : 6,
	/** Metres per second. */
	SPEED           : 1.6,
	PICKUP_RADIUS   : 1.2,
	SEEK_RADIUS     : 12,
	RETARGET_MS     : 4000,
	SIM_INTERVAL_MS : 100,
	SYNC_INTERVAL_MS: 200,
	/** Keeps Roombas off the scene edge. */
	EDGE_MARGIN     : 2,
	SIZE            : 0.8,

	// Shop kiosk on the west edge
	SHOP_X          : 4,
	SHOP_Z          : 32,
	SHOP_SIZE       : 1.6,
	/** Metres from the kiosk centre within which E buys. */
	SHOP_RANGE      : 4,
	SHOP_TOLERANCE  : 3,
} as const


// MARK: isNearShop
/**
 * True when (x, z) is close enough to the Roomba shop to buy, with `extra`
 * metres of slack.
 */
export function isNearShop(
	x    : number,
	z    : number,
	extra: number = 0
): boolean {
	const dx    = x - RoombaSettings.SHOP_X
	const dz    = z - RoombaSettings.SHOP_Z
	const reach = RoombaSettings.SHOP_RANGE + extra
	return dx * dx + dz * dz <= reach * reach
}


// MARK: getRoombaCost
/**
 * Price of a player's next Roomba when they already own `owned`:
 * `BASE_COST` doubled once per Roomba owned (100, 200, 400, ...).
 */
export function getRoombaCost(owned: number): number {
	return RoombaSettings.BASE_COST * Math.pow(2, Math.max(0, Math.floor(owned)))
}


// MARK: getMortarCooldownMs
/**
 * Mortar cooldown for a stand rank. Rank 0 is the base; each rank is
 * `COOLDOWN_STEP_MS` shorter, down to the rank cap.
 */
export function getMortarCooldownMs(rank: number): number {
	const steps = Math.max(0, Math.min(MortarSettings.MAX_COOLDOWN_RANK, Math.floor(rank) || 0))
	return MortarSettings.COOLDOWN_MS - steps * MortarSettings.COOLDOWN_STEP_MS
}


// MARK: getMortarUpgradeCost
/**
 * Price of the next mortar cooldown rank when the player already has `rank`.
 */
export function getMortarUpgradeCost(rank: number): number {
	return MortarSettings.UPGRADE_BASE_COST * Math.pow(2, Math.max(0, Math.floor(rank)))
}
