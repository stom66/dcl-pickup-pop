import { easingFunctions, getScreenCenter } from '@stom66/dcl-ui-component-kit'


// MARK: Vars
/** Card row in `ui.hud.tsx`. The pick animation and the confetti both start here. */
const CARD_WIDTH      = 132
const CARD_HEIGHT     = 132
const CARD_GAP        = 10
const TITLE_HEIGHT    = 30
const TITLE_GAP       = 8
const PANEL_MARGIN    = 14
const BADGE_SIZE      = 52
const SLOT_SIZE       = 68
const PACK_HEIGHT     = 34
const ROOT_MARGIN     = 18
/** Tank launch banner in `ui.hud.tsx`: 52 tall, 16 below. It sits above the cards and lifts them. */
const BANNER_HEIGHT   = 52
const BANNER_GAP      = 16
/** How long the upgrade row has to sit unpicked before it moves to the centre. */
const OFFER_CENTER_MS = 30000
/** How long that move takes, once the wait is over. */
const OFFER_LIFT_MS   = 500


// MARK: upgradeCardLift
/**
 * How far the upgrade row has travelled toward the centre of the screen.
 * 0 until the prompt has been on screen for `OFFER_CENTER_MS`, then eases
 * to 1. `shownMs` skips time a cinematic or a reward hid the prompt.
 */
export function upgradeCardLift(shownMs: number): number {
	if (shownMs < OFFER_CENTER_MS) return 0
	const t = Math.min(1, (shownMs - OFFER_CENTER_MS) / OFFER_LIFT_MS)
	return easingFunctions.easeOutCubic(t)
}


// MARK: upgradePanelSpace
/**
 * Height the upgrade prompt takes in the HUD column, title, cards and the
 * gap under them. The column keeps this gap while the row is at the centre,
 * so the hotbar does not climb into the cards.
 */
export function upgradePanelSpace(): number {
	return TITLE_HEIGHT + TITLE_GAP + CARD_HEIGHT + PANEL_MARGIN
}


// MARK: upgradeCardRise
/**
 * How far a card sits below the middle of the screen, in virtual pixels.
 * `lift` is 0 in the HUD row and 1 at the centre. Matches the bottom-centre
 * column: root margin, level badge, backpack, ability slots, then the card
 * row. A tank banner above the cards shortens it.
 */
export function upgradeCardRise(
	slotCount: number,
	lift     : number = 0,
	banner   : boolean = false,
): number {
	const half    = getScreenCenter().y
	const slots   = slotCount > 0 ? SLOT_SIZE + 20 : 0
	const notice  = banner ? BANNER_HEIGHT + BANNER_GAP : 0
	const below   = ROOT_MARGIN + BADGE_SIZE + PACK_HEIGHT + 6 + slots + 8 + PANEL_MARGIN + CARD_HEIGHT / 2 + notice
	const rise    = Math.max(0, half - below)
	const settled = Math.min(1, Math.max(0, lift))
	return rise * (1 - settled)
}


// MARK: upgradePromptTop
/**
 * Top of the upgrade prompt on the full-screen layer, in virtual pixels.
 * The card row, not the title, lands on the centre of the screen.
 */
export function upgradePromptTop(
	slotCount: number,
	lift     : number,
	banner   : boolean,
): number {
	const cardCenter = getScreenCenter().y + upgradeCardRise(slotCount, lift, banner)
	return cardCenter - CARD_HEIGHT / 2 - TITLE_GAP - TITLE_HEIGHT
}


// MARK: upgradeCardRestCenter
/**
 * Centre of an offered upgrade card before it rises, in virtual pixels.
 * `index` is its place in the row of `count` cards. `lift` and `banner`
 * match `upgradeCardRise`.
 */
export function upgradeCardRestCenter(
	index    : number,
	count    : number,
	slotCount: number,
	lift     : number = 0,
	banner   : boolean = false,
): { x: number, y: number } {
	const center = getScreenCenter()
	const startX = (index - (Math.max(count, 1) - 1) / 2) * (CARD_WIDTH + CARD_GAP)
	return {
		x: center.x + startX,
		y: center.y + upgradeCardRise(slotCount, lift, banner),
	}
}
