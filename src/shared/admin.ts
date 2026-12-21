/**
 * The admin menu: gifts for players (XP packs and ascensions, claimed from
 * the reward popup) and scene-wide treats (an extra cloud, golden and
 * lucky rushes). Only wallets on `src/shared/data/admins.ts` see the menu,
 * and the server checks that list again for every request.
 */
export const AdminSettings = {
	/** Level packs the menu offers: XP for this many whole levels from the player's current level. */
	XP_LEVELS       : [1, 2, 5, 10],
	/** Ascensions one press gives back. */
	ASCENSIONS      : 1,
	/** How long a golden or lucky rush lasts. */
	RUSH_MS         : 5 * 60 * 1000,
	/** Golden or lucky pops fall this many times as often during a rush. */
	RUSH_MULTIPLIER : 3,
} as const


export enum AdminAction {
	/** Gift: XP for `amount` levels. */
	GIFT_XP_LEVELS = 'giftXpLevels',
	/** Gift: `amount` ascensions back. */
	GIFT_ASCENSIONS = 'giftAscensions',
	/** Scene: one free extra cloud. */
	CLOUD          = 'cloud',
	/** Scene: golden pops fall more often for a while. */
	GOLDEN_RUSH    = 'goldenRush',
	/** Scene: lucky pops fall more often for a while. */
	LUCKY_RUSH     = 'luckyRush',
	/** Scene: drop one golden pop now. */
	GOLDEN_DROP    = 'goldenDrop',
	/** Scene: drop one lucky pop now. */
	LUCKY_DROP     = 'luckyDrop',
}


/** `target` value that sends a gift to everyone in the scene. */
export const ADMIN_TARGET_EVERYONE = '*'
