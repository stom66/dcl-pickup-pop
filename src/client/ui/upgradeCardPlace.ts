import { getScreenCenter } from '@stom66/dcl-ui-component-kit'


// MARK: upgradeCardSize
/** Fit three portrait tiles across the kit's central 50% zone. */
export function upgradeCardSize() {
	const center = getScreenCenter()
	const gap    = Math.round(center.x / 27)
	const width  = center.x / 3 - gap
	return { gap, width, height: center.y, contentScale: Math.min(width / 156, center.y / 250) }
}


// MARK: upgradeCardRestCenter
/** Start the pick animation and confetti at the same tile centre. */
export function upgradeCardRestCenter(
	index: number,
	count: number,
): { x: number, y: number } {
	const center = getScreenCenter()
	const offset = (index - (count - 1) / 2) * (center.x / 3)
	return { x: center.x + offset, y: center.y }
}
