import { getRotatedUVs } from '@stom66/dcl-ui-component-kit'


/**
 * The pulse that points at things the player can pick: the level-up cards
 * and the perks in the skill tree. Each one grows and shrinks once while
 * purple stripes sweep across it, one after another.
 */
const STRIPE_SCALE          = 1.5
export const STRIPE_LOOP_MS = 4800 * STRIPE_SCALE
export const STRIPE_TEXTURE = 'assets/images/ui/bg-gradient-two-stripes.png'
export const FLASH_MS       = 500
/** Wait between one card's flash and the next. */
export const FLASH_DELAY_MS = 180


export type CardFlash = {
	/** 0 to 1 through the flash. */
	sweep  : number
	/** 0 at rest, 1 at the top of the pulse. */
	beat   : number
	/** How strongly the stripes show. */
	opacity: number
}


// MARK: getCardFlash
/** The flash `elapsedMs` after it began. At rest before it starts and after `FLASH_MS`. */
export function getCardFlash(elapsedMs: number): CardFlash {
	const sweep = Math.min(1, Math.max(0, elapsedMs / FLASH_MS))
	return {
		sweep,
		beat   : Math.sin(Math.PI * sweep),
		opacity: Math.min(1, sweep * 5, (1 - sweep) * 5),
	}
}


// MARK: cardStripeUVs
/** Scroll left before rotation. One loop shifts both rotated axes by a full tile. */
export function cardStripeUVs(
	width : number,
	height: number,
	phase : number,
): number[] {
	const left  = (phase % 1) * Math.SQRT2
	const right = left + 1 / STRIPE_SCALE
	const top   = height / width / STRIPE_SCALE
	return getRotatedUVs([left, 0, left, top, right, top, right, 0], 45, { x: 0, y: 0 })
}
