import { POP_COLORS } from "src/shared/bubbles"
import { PlayerStatsEnum, PlayerStatsRecord, TANKS_BY_COLOR_STATS } from "src/shared/metrics/playerStats"
import { formatNumber } from "src/shared/utils/formatNumber"


/**
 * One milestone: reached when the player's all-time `stat` is at least
 * `target`. `id` is saved per player, so never rename one that has shipped.
 */
export type MilestoneDef = {
	id         : string
	title      : string
	description: string
	/** Font Awesome icon name for the toast and the wall. */
	icon       : string
	/** Icon tint, as a hex colour. */
	tint       : string
	stat       : PlayerStatsEnum
	target     : number
}


export const MilestoneSettings = {
	/** Seconds the toast stays up after it slides in. */
	TOAST_SECONDS  : 3,
	/** Confetti pieces in the toast's burst. */
	CONFETTI_COUNT : 92,
	/** Gap between toasts when several milestones land at once, in ms. */
	TOAST_GAP_MS   : 600,
} as const


/**
 * PROJECT FILE — pops each milestone pays into the backpack.
 * Edit the number beside an id. Every `MILESTONES` id needs a row.
 */
export const MILESTONE_REWARDS: Record<string, number> = {
	pops_100        : 50,
	pops_1000       : 200,
	pops_2500       : 400,
	pops_5000       : 600,
	pops_10000      : 1_000,
	pops_25000      : 2_000,
	pops_50000      : 2_500,
	pops_100000     : 5_000,
	pops_250000     : 12_500,
	pops_500000     : 20_000,
	pops_1000000    : 50_000,
	pops_2500000    : 75_000,
	pops_5000000    : 100_000,
	pops_7500000    : 110_000,
	pops_10000000   : 125_000,
	pops_15000000   : 140_000,
	pops_20000000   : 150_000,

	rainbow_1       : 100,
	rainbow_10      : 1_000,
	rainbow_100     : 10_000,
	rainbow_1000    : 25_000,
	rainbow_10000   : 50_000,

	golden_3        : 500,
	golden_5        : 1_000,
	golden_10       : 2_500,
	golden_25       : 5_000,

	lucky_3         : 500,
	lucky_5         : 1_000,
	lucky_10        : 2_500,
	lucky_25        : 5_000,

	tank_red        : 100,
	tank_orange     : 250,
	tank_yellow     : 1_000,
	tank_green      : 2_000,
	tank_blue       : 5_000,
	tank_purple     : 10_000,

	tanks_10        : 500,
	tanks_50        : 5_000,
	tanks_100       : 10_000,
	tanks_500       : 25_000,
	tanks_1000      : 50_000,

	roombas_1       : 100,
	roombas_10      : 1_000,
	roombas_50      : 25_000,
	roomba_sold_1   : 1_000,

	roomba_kick_1   : 100,
	roomba_kick_10  : 500,
	roomba_kick_25  : 1_500,
	roomba_kick_100 : 5_000,
	roomba_kick_500 : 15_000,

	ascend_1        : 250,
	ascend_3        : 500,
	ascend_5        : 1_500,
	ascend_10       : 3_000,
	ascend_25       : 7_500,

	level_5         : 2_50,
	level_10        : 5_00,
	level_25        : 1_000,
	level_50        : 2_500,
	level_100       : 7_500,

	hours_3600      : 3_600,
	hours_18000     : 18_000,
	hours_86400     : 86_400,
	hours_360000    : 360_000,

	visits_5        : 5_000,
	visits_25       : 25_000,
	visits_100      : 100_000,
}


const GOLD    = '#ffd257'
const RAINBOW = '#7fd8ff'
const LUCKY   = '#3dff7a'
const ROOMBA  = '#9be37a'
const ASCEND  = '#d9a6ff'
const LEVEL   = '#ffb36b'
const TIME    = '#a8c8ff'


// MARK: formatCount
/**
 * Short count for titles: 950, 1K, 2.5K, 25K, 1M.
 */
export function formatCount(value: number): string {
	if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`
	if (value >= 1_000)     return `${trim(value / 1_000)}K`
	return `${value}`
}


// MARK: trim
function trim(value: number): string {
	return value % 1 === 0 ? `${value}` : value.toFixed(1).replace(/\.0$/, '')
}


// MARK: withCommas
function withCommas(value: number): string {
	return formatNumber(value)
}


// MARK: tiers
/**
 * One milestone per target for a stat.
 */
function tiers(
	prefix : string,
	stat   : PlayerStatsEnum,
	targets: number[],
	icon   : string,
	tint   : string,
	title  : (target: number) => string,
	text   : (target: number) => string
): MilestoneDef[] {
	return targets.map((target) => ({
		id         : `${prefix}_${target}`,
		title      : title(target),
		description: text(target),
		icon,
		tint,
		stat,
		target,
	}))
}


/**
 * PROJECT FILE — every milestone, in the order the wall shows them.
 */
export const MILESTONES: MilestoneDef[] = [
	...tiers('pops', PlayerStatsEnum.POPS_COLLECTED,
		[100, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000,
		 2_500_000, 5_000_000, 7_500_000, 10_000_000, 15_000_000, 20_000_000],
		'trophy', GOLD,
		(n) => `${formatCount(n)} Pops`,
		(n) => `Collect ${withCommas(n)} pops`),

	...tiers('rainbow', PlayerStatsEnum.POPS_RAINBOW,
		[1, 100, 1_000, 10_000],
		'rainbow', RAINBOW,
		(n) => n === 1 ? 'Over the Rainbow' : `${formatCount(n)} Rainbow Pops`,
		(n) => n === 1 ? 'Collect a rainbow pop in a storm' : `Collect ${withCommas(n)} rainbow pops`),

	...tiers('golden', PlayerStatsEnum.POPS_GOLDEN,
		[3, 5, 10, 25],
		'star', GOLD,
		(n) => `${n} Golden Pops`,
		(n) => `Collect ${n} golden pops`),

	...tiers('lucky', PlayerStatsEnum.POPS_LUCKY,
		[3, 5, 10, 25],
		'clover', LUCKY,
		(n) => `${n} Lucky Pops`,
		(n) => `Collect ${n} lucky pops`),

	...POP_COLORS.map((color, index): MilestoneDef => ({
		id         : `tank_${color.name.toLowerCase()}`,
		title      : `${color.name} Tank`,
		description: `Bank a full ${color.name.toLowerCase()} tank`,
		icon       : 'rocket',
		tint       : color.hex,
		stat       : TANKS_BY_COLOR_STATS[index],
		target     : 1,
	})),

	...tiers('tanks', PlayerStatsEnum.TANKS_BANKED,
		[10, 50, 100, 500, 1_000],
		'rocket', GOLD,
		(n) => `${formatCount(n)} Tanks`,
		(n) => `Bank ${withCommas(n)} full tanks`),

	...tiers('roombas', PlayerStatsEnum.ROOMBAS_BOUGHT,
		[1, 10, 50],
		'robot', ROOMBA,
		(n) => n === 1 ? 'Robot Helper' : `${n} Roombas`,
		(n) => n === 1 ? 'Buy a Roomba' : `Buy ${n} Roombas`),

	{
		id         : 'roomba_sold_1',
		title      : 'Trade In',
		description: 'Sell a Roomba',
		icon       : 'robot',
		tint       : ROOMBA,
		stat       : PlayerStatsEnum.ROOMBAS_SOLD,
		target     : 1,
	},

	...tiers('roomba_kick', PlayerStatsEnum.ROOMBAS_KICKED,
		[1, 10, 25, 100, 500],
		'shoe-prints', ROOMBA,
		(n) => n === 1 ? 'First Kick' : `${n} Kicks`,
		(n) => n === 1 ? 'Kick a Roomba' : `Kick ${n} Roombas`),

	...tiers('ascend', PlayerStatsEnum.ASCENSIONS,
		[1, 3, 5, 10, 25],
		'star', ASCEND,
		(n) => n === 1 ? 'Ascended' : `${n} Ascensions`,
		(n) => n === 1 ? 'Ascend for the first time' : `Ascend ${n} times`),

	...tiers('level', PlayerStatsEnum.HIGHEST_LEVEL,
		[5, 10, 25, 50, 100],
		'arrow-up', LEVEL,
		(n) => `Level ${n}`,
		(n) => `Reach level ${n}`),

	...tiers('hours', PlayerStatsEnum.PLAY_SECONDS,
		[3_600, 18_000, 86_400, 360_000],
		'clock', TIME,
		(n) => n === 3_600 ? '1 Hour' : `${n / 3_600} Hours`,
		(n) => `Play for ${n / 3_600} hour${n === 3_600 ? '' : 's'} in all`),

	...tiers('visits', PlayerStatsEnum.PLAY_SESSIONS,
		[5, 25, 100],
		'calendar-check', TIME,
		(n) => `${n} Visits`,
		(n) => `Visit Popop ${n} times`),
]


/** Milestones by id. */
export const MILESTONES_BY_ID = new Map(MILESTONES.map((milestone) => [milestone.id, milestone]))

for (const milestone of MILESTONES) {
	if (MILESTONE_REWARDS[milestone.id] === undefined) {
		console.error('milestones: MILESTONE_REWARDS: missing', milestone.id)
	}
}


// MARK: getMilestonePops
/**
 * Pops a milestone pays into the backpack, from `MILESTONE_REWARDS`.
 */
export function getMilestonePops(id: string): number {
	return Math.max(0, Math.floor(MILESTONE_REWARDS[id] ?? 0))
}


// MARK: getReachedMilestones
/**
 * Ids of the milestones `stats` reaches, in wall order.
 */
export function getReachedMilestones(stats: PlayerStatsRecord): string[] {
	return MILESTONES
		.filter((milestone) => (stats[milestone.stat] ?? 0) >= milestone.target)
		.map((milestone) => milestone.id)
}


// MARK: formatMilestoneProgress
/**
 * "1,234 / 2,500", or "20 / 60 min" style text for time-based ones.
 */
export function formatMilestoneProgress(
	milestone: MilestoneDef,
	stats    : PlayerStatsRecord
): string {
	const value = Math.min(stats[milestone.stat] ?? 0, milestone.target)
	if (milestone.stat === PlayerStatsEnum.PLAY_SECONDS) {
		return `${trim(Math.floor(value / 360) / 10)} / ${milestone.target / 3_600} h`
	}
	return `${formatNumber(Math.floor(value))} / ${formatNumber(milestone.target)}`
}

