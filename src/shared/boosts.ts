import { PlayerBoosts } from 'src/shared/components/definitions/shared.playerRewards'
import { SpecialPopKind, SpecialPopSettings as SP } from 'src/shared/specialPops'
import { PlayerStats } from 'src/shared/upgrades'


/**
 * Temporary boosts a player gets from special pops. Each one is an end time
 * on the synced `PlayerBoosts` component, so the server and every client
 * work out the same effect from it.
 */
export enum BoostKind {
	XP    = 'xp',
	POPS  = 'pops',
	SPEED = 'speed',
	RANGE = 'range',
	ICE   = 'ice',
	INK   = 'ink',
	CLOUD = 'cloud',
}


export type BoostTimes = ReturnType<typeof PlayerBoosts.get>


/** The `PlayerBoosts` field holding each boost's end time. */
export const BOOST_FIELDS: Record<BoostKind, keyof BoostTimes> = {
	[BoostKind.XP]   : 'xpUntil',
	[BoostKind.POPS] : 'popsUntil',
	[BoostKind.SPEED]: 'speedUntil',
	[BoostKind.RANGE]: 'rangeUntil',
	[BoostKind.ICE]  : 'iceUntil',
	[BoostKind.INK]  : 'inkUntil',
	[BoostKind.CLOUD]: 'cloudUntil',
}


/** How long each boost lasts. */
export const BOOST_DURATION_MS: Record<BoostKind, number> = {
	[BoostKind.XP]   : SP.BOOST_MS,
	[BoostKind.POPS] : SP.BOOST_MS,
	[BoostKind.SPEED]: SP.SPEED_MS,
	[BoostKind.RANGE]: SP.RANGE_MS,
	[BoostKind.ICE]  : SP.ICE_MS,
	[BoostKind.INK]  : SP.INK_MS,
	[BoostKind.CLOUD]: SP.CLOUD_MS,
}


/** The special pops whose whole reward is one boost. */
export const POP_BOOSTS: Partial<Record<SpecialPopKind, BoostKind>> = {
	[SpecialPopKind.SPEED]: BoostKind.SPEED,
	[SpecialPopKind.RANGE]: BoostKind.RANGE,
	[SpecialPopKind.ICE]  : BoostKind.ICE,
	[SpecialPopKind.INK]  : BoostKind.INK,
	[SpecialPopKind.CLOUD]: BoostKind.CLOUD,
}


// MARK: getBoostUntil
/** Server time a boost ends (or ended), 0 when the player never had it. */
export function getBoostUntil(
	boosts: BoostTimes | null | undefined,
	kind  : BoostKind
): number {
	return Number(boosts?.[BOOST_FIELDS[kind]] ?? 0)
}


// MARK: getBoostedStats
/**
 * `stats` with the range pop (pickup and Auto pulse range) and the ice pop
 * (Auto pulse and Zoop cooldowns) applied. Returns `stats` itself when
 * neither is running.
 */
export function getBoostedStats(
	stats: PlayerStats,
	range: boolean,
	ice  : boolean
): PlayerStats {
	if (!range && !ice) return stats
	const reach = range ? SP.BOOST_MULTIPLIER : 1
	const wait  = ice ? SP.ICE_COOLDOWN_SHARE : 1
	return {
		...stats,
		pickupDiameter : stats.pickupDiameter * reach,
		pulseRadius    : stats.pulseRadius * reach,
		pulseCooldownMs: Math.round(stats.pulseCooldownMs * wait),
		zoopCooldownMs : Math.round(stats.zoopCooldownMs * wait),
	}
}
