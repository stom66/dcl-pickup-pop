import { getAscensionBonuses, PerkStat } from 'src/shared/ascension'
import { BubbleSettings } from 'src/shared/bubbles'
import { avoidTanks } from 'src/shared/tanks'


/**
 * Rules for the mortar ability and the Roomba shop, shared by both runtimes.
 *
 * Mortar: aim a blast circle on the ground (F), fire (left click), and every
 * landed pop in the blast flies back to the shooter, up to the free space in
 * their backpack. The blast radius matches the shooter's current pickup
 * radius. The server checks the cooldown, the range and the blast.
 *
 * Roombas: the shop's Roomba counter has a display Roomba per colour that sells Roombas of that
 * colour, for pops from the backpack, once the colour is unlocked. A new
 * Roomba starts beside its colour's tank.
 * The first costs `BASE_COST` and each one after costs double the last,
 * whatever its colour. Each one drifts around the hall, heads for nearby
 * pops of its own colour, and sends them to its owner's backpack, while
 * there is room in it. The server simulates them. A Roomba sells back at
 * its colour's computer for half the price of the player's latest one.
 * Another player's Roomba can be kicked: it lands `KICK_DISTANCE` metres
 * along the kicker's look direction (`roombaKickLanding`).
 */
/**
 * Abilities bought in the shop (`ABILITY_SPOTS` in `shop.ts`). A new player has neither: Auto pulse pulls in nearby pops by itself
 * on a cooldown, and Zoop (the mortar, F) fires a blast that sends landed
 * pops back. Each is bought once, with pops from the backpack.
 */
export const AbilitySettings = {
	PULSE_COST: 800,
	ZOOP_COST : 3200,
} as const


export type AbilityId = 'pulse' | 'mortar'


// MARK: isAbilityId
/**
 * True for an id the ability shop sells.
 */
export function isAbilityId(value: unknown): value is AbilityId {
	return value === 'pulse' || value === 'mortar'
}


// MARK: getAbilityCost
/**
 * Pops an ability costs at the ability shop.
 */
export function getAbilityCost(id: AbilityId): number {
	return id === 'pulse' ? AbilitySettings.PULSE_COST : AbilitySettings.ZOOP_COST
}


export const MortarSettings = {
	/** Base cooldown. Each rank bought at the Zoop shop computer removes `COOLDOWN_STEP_MS`. */
	COOLDOWN_MS       : 20000,
	COOLDOWN_STEP_MS  : 3000,
	MAX_COOLDOWN_RANK : 5,
	/** Price of the first cooldown rank; each rank after costs double. */
	UPGRADE_BASE_COST : 100,
	/** Furthest a shell can land from the shooter, in metres. */
	RANGE             : 30,
	/** How long the shell takes to land, in milliseconds. */
	FLIGHT_MS         : 600,
	ARC_HEIGHT        : 12,
	ZOOM_DURATION_MS  : 900,
	/** Pops start flying at the edge of the blast wave, this fast (m/s). */
	BLAST_WAVE_SPEED  : 30,
	/** Server slack: the shooter moves while the shell flies. */
	RANGE_TOLERANCE   : 6,
	BLAST_TOLERANCE   : 1,
	EARLY_MS          : 500,
	/** Follow-up chunks of one blast are accepted within this window. */
	WINDOW_MS         : 1500,
} as const


export const RoombaSettings = {
	/** Price of a player's first Roomba; each one after costs double. */
	BASE_COST        : 100,
	MAX_PER_PLAYER   : 6,
	/** Metres per second. */
	SPEED            : 1.6,
	PICKUP_RADIUS    : 1.2,
	SEEK_RADIUS      : 12,
	RETARGET_MS      : 4000,
	SIM_INTERVAL_MS  : 100,
	SYNC_INTERVAL_MS : 200,
	/** Keeps Roombas off the hall walls. */
	EDGE_MARGIN      : 2,
	SIZE             : 0.8,

	/** How far a kick punts another player's Roomba, in metres. */
	KICK_DISTANCE    : 16,
	/** How high a kicked Roomba rises above the floor at the top of its arc, in metres. */
	KICK_ARC_HEIGHT  : 2.5,
	/** How close you must be before the Kick prompt shows, in metres. */
	KICK_RANGE       : 4,
	/** Diameter of the invisible click sphere around a Roomba. */
	KICK_HIT_DIAMETER: 2.4,
	/** Minimum gap between kicks of the same Roomba, so one click is one punt. */
	KICK_COOLDOWN_MS : 400,

	// Speed ranks, bought in the shop; one rank covers all of a player's Roombas
	MAX_SPEED_RANK   : 6,
	/** Metres per second added by each speed rank. */
	SPEED_STEP       : 0.4,
	/** Price of the first speed rank; each one after costs double. */
	SPEED_BASE_COST  : 200,

	/** Price of Roomba lights, the seventh Roomba upgrade, bought once at the upgrade computer after the speed ranks: a band round the base of every one of the player's Roombas, glowing in its pop colour. */
	LIGHTS_COST      : 1600,
} as const


// MARK: getRoombaCost
/**
 * Price of a player's next Roomba when they already own `owned`:
 * `BASE_COST` doubled once per Roomba owned (100, 200, 400, ...).
 */
export function getRoombaCost(owned: number): number {
	return RoombaSettings.BASE_COST * Math.pow(2, Math.max(0, Math.floor(owned)))
}


// MARK: getRoombaRefund
/**
 * Pops paid back for selling one Roomba when the player owns `owned`:
 * half the price of their latest one, so buying and selling never gains
 * pops. Zero when they own none.
 */
export function getRoombaRefund(owned: number): number {
	const count = Math.floor(owned)
	if (!(count > 0)) return 0
	return Math.floor(getRoombaCost(count - 1) / 2)
}


// MARK: getRoombaSpeed
/**
 * A Roomba's speed in metres per second for its owner's speed rank,
 * raised by their Roomba speed perk (`perks`, a perk mask).
 */
export function getRoombaSpeed(
	rank : number,
	perks: number = 0
): number {
	const steps = Math.max(0, Math.min(RoombaSettings.MAX_SPEED_RANK, Math.floor(rank) || 0))
	const base  = RoombaSettings.SPEED + steps * RoombaSettings.SPEED_STEP
	return base * (1 + getAscensionBonuses(perks)[PerkStat.ROOMBA_SPEED])
}


// MARK: getRoombaCap
/**
 * Roombas a player may own at once: `MAX_PER_PLAYER`, plus one for each
 * Roomba perk in `perks` (a perk mask).
 */
export function getRoombaCap(perks: number = 0): number {
	return RoombaSettings.MAX_PER_PLAYER + Math.floor(getAscensionBonuses(perks)[PerkStat.ROOMBA_CAP])
}


// MARK: getRoombaSpeedCost
/**
 * Price of the next speed rank when a player has `rank`:
 * `SPEED_BASE_COST` doubled once per rank owned (200, 400, 800, ...).
 */
export function getRoombaSpeedCost(rank: number): number {
	return RoombaSettings.SPEED_BASE_COST * Math.pow(2, Math.max(0, Math.floor(rank)))
}


// MARK: getMortarCooldownMs
/**
 * Mortar cooldown for a stand rank. Rank 0 is the base; each rank is
 * `COOLDOWN_STEP_MS` shorter, down to the rank cap. The Zoop cooldown
 * perk in `perks` (a perk mask) shortens the result by its share.
 */
export function getMortarCooldownMs(
	rank : number,
	perks: number = 0
): number {
	const steps = Math.max(0, Math.min(MortarSettings.MAX_COOLDOWN_RANK, Math.floor(rank) || 0))
	const base  = MortarSettings.COOLDOWN_MS - steps * MortarSettings.COOLDOWN_STEP_MS
	return Math.round(base * (1 - getAscensionBonuses(perks)[PerkStat.ZOOP_COOLDOWN]))
}


// MARK: getMortarBlastRadius
/**
 * Zoop blast radius in metres: the same as the player's current pickup
 * radius, which is half of `pickupDiameter`.
 */
export function getMortarBlastRadius(pickupDiameter: number): number {
	return Math.max(0, pickupDiameter) / 2
}


// MARK: getMortarUpgradeCost
/**
 * Price of the next mortar cooldown rank when the player already has `rank`.
 */
export function getMortarUpgradeCost(rank: number): number {
	return MortarSettings.UPGRADE_BASE_COST * Math.pow(2, Math.max(0, Math.floor(rank)))
}


// MARK: RoombaKickLanding
/** Where a kick puts a Roomba: ground position and the heading it faces. */
export type RoombaKickLanding = {
	x      : number
	z      : number
	heading: number
}


// MARK: roombaKickLanding
/**
 * Where a kick sends a Roomba that is at (x, z): `KICK_DISTANCE` metres
 * along a horizontal look direction. The direction is normalised, so a
 * client cannot stretch the punt. Null when the direction has no length.
 * The spot is kept inside the hall and pushed out of any tank.
 */
export function roombaKickLanding(
	x   : number,
	z   : number,
	dirX: number,
	dirZ: number
): RoombaKickLanding | null {
	if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(dirX) || !Number.isFinite(dirZ)) return null
	const length = Math.hypot(dirX, dirZ)
	if (length < 0.01) return null

	const nx     = dirX / length
	const nz     = dirZ / length
	const minX   = BubbleSettings.ARENA_OFFSET + RoombaSettings.EDGE_MARGIN
	const maxX   = BubbleSettings.ARENA_OFFSET + BubbleSettings.ARENA_SIZE_X - RoombaSettings.EDGE_MARGIN
	const minZ   = BubbleSettings.ARENA_OFFSET + RoombaSettings.EDGE_MARGIN
	const maxZ   = BubbleSettings.ARENA_OFFSET + BubbleSettings.ARENA_SIZE_Z - RoombaSettings.EDGE_MARGIN
	const landed = avoidTanks(
		Math.max(minX, Math.min(maxX, x + nx * RoombaSettings.KICK_DISTANCE)),
		Math.max(minZ, Math.min(maxZ, z + nz * RoombaSettings.KICK_DISTANCE))
	)
	return { x: landed.x, z: landed.z, heading: Math.atan2(nx, nz) }
}
