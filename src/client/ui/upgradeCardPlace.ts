import { getScreenCenter } from '@stom66/dcl-ui-component-kit'


// MARK: Vars
/** Card row in `ui.hud.tsx`. The pick animation and the confetti both start here. */
const CARD_WIDTH  = 132
const CARD_HEIGHT = 132
const CARD_GAP    = 10
const BADGE_SIZE  = 52
const SLOT_SIZE   = 68
const PACK_HEIGHT = 34
const ROOT_MARGIN = 18


// MARK: upgradeCardRise
/**
 * How far a card at rest sits below the middle of the screen, in virtual
 * pixels. Matches the bottom-centre HUD column: root margin, level badge,
 * backpack, ability slots, then the card row.
 */
export function upgradeCardRise(slotCount: number): number {
	const half  = getScreenCenter().y
	const below = ROOT_MARGIN + BADGE_SIZE + PACK_HEIGHT + 6 + (slotCount > 0 ? SLOT_SIZE + 20 : 0) + 8 + 14 + CARD_HEIGHT / 2
	return Math.max(0, half - below)
}


// MARK: upgradeCardRestCenter
/**
 * Centre of an offered upgrade card before it rises, in virtual pixels.
 * `index` is its place in the row of `count` cards.
 */
export function upgradeCardRestCenter(
	index    : number,
	count    : number,
	slotCount: number,
): { x: number, y: number } {
	const center = getScreenCenter()
	const startX = (index - (Math.max(count, 1) - 1) / 2) * (CARD_WIDTH + CARD_GAP)
	return {
		x: center.x + startX,
		y: center.y + upgradeCardRise(slotCount),
	}
}
