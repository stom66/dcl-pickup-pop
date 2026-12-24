/**
 * The admin menu: gifts for players (XP packs and ascensions, claimed from
 * the reward popup) and scene-wide treats (an extra cloud, special
 * pop drops and rushes). Only wallets on `src/shared/data/admins.ts` see the menu,
 * and the server checks that list again for every request.
 */
export const AdminSettings = {
	/** Level packs the menu offers: XP for this many whole levels from the player's current level. */
	XP_LEVELS       : [1, 2, 5, 10],
	/** Ascensions one press gives back. */
	ASCENSIONS      : 1,
	/** How long a special pop rush lasts. */
	RUSH_MS         : 5 * 60 * 1000,
	/** A rush adds pops of its kind, this many times as often as normal special pops. */
	RUSH_MULTIPLIER : 3,
} as const


export enum AdminAction {
	/** Gift: XP for `amount` levels. */
	GIFT_XP_LEVELS = 'giftXpLevels',
	/** Gift: `amount` ascensions back. */
	GIFT_ASCENSIONS = 'giftAscensions',
	/** Scene: one free extra cloud. */
	CLOUD          = 'cloud',
	/** Scene: start a lightning storm now. */
	LIGHTNING      = 'lightning',
	/** Scene: special pops of kind `target` fall more often for a while. */
	SPECIAL_RUSH   = 'specialRush',
	/** Scene: drop one special pop of kind `target` now. */
	SPECIAL_DROP   = 'specialDrop',
}


/** `target` value that sends a gift to everyone in the scene. */
export const ADMIN_TARGET_EVERYONE = '*'
