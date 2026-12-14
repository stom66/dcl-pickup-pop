import { DYNAPUFF_FONT } from 'src/shared/fonts'


/**
 * Spread into raw `uiText`. Kit text picks the same file up from the theme.
 * `font` is the fallback while the face loads, and the only face on mobile.
 */
export const uiFont = {
	font   : 'sans-serif' as const,
	fontSrc: DYNAPUFF_FONT,
}
