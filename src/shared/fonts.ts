/**
 * Dynapuff, the scene's UI face. Screen text and in-world labels point
 * `fontSrc` here. The built-in sans is the fallback, and the only face the
 * mobile app will draw: it ignores custom fonts.
 */
export const DYNAPUFF_FONT = 'assets/fonts/DynaPuff/static/DynaPuff-Medium.ttf'


/**
 * Font Awesome solid, for in-world icon glyphs such as the floor arrows.
 * The mobile app ignores custom fonts, so these glyphs do not show there.
 */
export const FONT_AWESOME_SOLID = 'assets/fonts/duck-font-awesome-solid.ttf'


/**
 * Black stroke width for every in-world `TextShape`, so labels stand out on
 * any background. A share of the font atlas's SDF spread, so keep it under 0.5.
 */
export const TEXT_OUTLINE_WIDTH = 0.35
