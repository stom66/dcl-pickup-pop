/**
 * Rules for the mortar ability and the Roomba shop, shared by both runtimes.
 *
 * Mortar: aim a blast circle on the ground (F), fire (left click), and every
 * landed pop in the blast flies back to the shooter, up to the free space in
 * their backpack. The server checks the cooldown, the range and the blast.
 *
 * Roombas: bought at the shop kiosk with pops from the backpack. Each one
 * drifts around the field, heads for nearby pops, picks them up and sends
 * them straight into its owner's colour tanks. The server simulates them.
 */
export const MortarSettings = {
	COOLDOWN_MS     : 20000,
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
	COST            : 150,
	MAX_PER_PLAYER  : 3,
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
