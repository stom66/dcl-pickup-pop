import { POP_COLORS } from "src/shared/bubbles"
import { PlayerStatsEnum, PlayerStatsRecord, TANKS_BY_COLOR_STATS } from "src/shared/metrics/playerStats"
import { formatNumber } from "src/shared/utils/formatNumber"


/**
 * One achievement: reached when the player's all-time `stat` is at least
 * `target`. `id` is saved per player, so never rename one that has shipped.
 */
export type AchievementDef = {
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


export const AchievementSettings = {
	/** Seconds the toast stays up after it slides in. */
	TOAST_SECONDS  : 3,
	/** Confetti pieces in the toast's burst. */
	CONFETTI_COUNT : 92,
	/** Gap between toasts when several achievements land at once, in ms. */
	TOAST_GAP_MS   : 600,
	/** Pops paid into the backpack for an achievement whose target is 1. */
	REWARD_BASE    : 50,
	/** Extra pops for each tenfold increase in the achievement's target. */
	REWARD_STEP    : 150,
} as const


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
 * One achievement per target for a stat.
 */
function tiers(
	prefix : string,
	stat   : PlayerStatsEnum,
	targets: number[],
	icon   : string,
	tint   : string,
	title  : (target: number) => string,
	text   : (target: number) => string
): AchievementDef[] {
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
 * PROJECT FILE — every achievement, in the order the wall shows them.
 */
export const ACHIEVEMENTS: AchievementDef[] = [
	...tiers('pops', PlayerStatsEnum.POPS_COLLECTED,
		[100, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000],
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

	...POP_COLORS.map((color, index): AchievementDef => ({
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


/** Achievements by id. */
export const ACHIEVEMENTS_BY_ID = new Map(ACHIEVEMENTS.map((achievement) => [achievement.id, achievement]))


// MARK: getAchievementPops
/**
 * Pops an achievement pays into the backpack: `REWARD_BASE`, plus
 * `REWARD_STEP` for each tenfold increase in its target. A target of 1
 * pays 25, 100 pays 55, and 1,000,000 pays 115.
 */
export function getAchievementPops(target: number): number {
	const steps = Math.log10(Math.max(1, target))
	return Math.round(AchievementSettings.REWARD_BASE + AchievementSettings.REWARD_STEP * steps)
}


// MARK: getReachedAchievements
/**
 * Ids of the achievements `stats` reaches, in wall order.
 */
export function getReachedAchievements(stats: PlayerStatsRecord): string[] {
	return ACHIEVEMENTS
		.filter((achievement) => (stats[achievement.stat] ?? 0) >= achievement.target)
		.map((achievement) => achievement.id)
}


// MARK: getAchievementProgress
/**
 * How far `stats` is toward an achievement, 0 to 1.
 */
export function getAchievementProgress(
	achievement: AchievementDef,
	stats      : PlayerStatsRecord
): number {
	return Math.max(0, Math.min(1, (stats[achievement.stat] ?? 0) / achievement.target))
}


// MARK: formatAchievementProgress
/**
 * "1,234 / 2,500", or "20 / 60 min" style text for time-based ones.
 */
export function formatAchievementProgress(
	achievement: AchievementDef,
	stats      : PlayerStatsRecord
): string {
	const value = Math.min(stats[achievement.stat] ?? 0, achievement.target)
	if (achievement.stat === PlayerStatsEnum.PLAY_SECONDS) {
		return `${trim(Math.floor(value / 360) / 10)} / ${achievement.target / 3_600} h`
	}
	return `${formatNumber(Math.floor(value))} / ${formatNumber(achievement.target)}`
}
