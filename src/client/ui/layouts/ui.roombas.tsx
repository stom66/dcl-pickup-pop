import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Column, FontAwesome, Row, Text, alpha, getTheme, resolveTypographySize, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { POP_COLORS } from 'src/shared/bubbles'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { Roombas } from 'src/client/bubbles/roombas'


type OwnedSwatch = {
	color: number
	count: number
	fill : Color4
}


// MARK: Vars
const ICON_PX    = 26
const NAME_PX    = 14
const COUNT_PX   = 14
const SQUARE     = 28
const SQUARE_GAP = 4
const PAD_X      = 12
const PAD_Y      = 8
const ICON_GAP   = 2
const NAME_GAP   = 6
/** Share of the drawn font size one character takes. DynaPuff runs wide. */
const GLYPH_EM   = 0.74
const INK_LIGHT  = Color4.fromHexString('#f4f7fbff')
const INK_DARK   = Color4.fromHexString('#1c2029ff')
const SWATCHES   = POP_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))


// MARK: drawnScale
/** How much bigger kit text draws than the design size, from the screen-width bonus. */
function drawnScale(): number {
	const base = resolveTypographySize(36)
	if (base <= 0) return 1
	return scaleThemeFontSize(36) / base
}


// MARK: lineBox
/** Height of one line of kit text, tall enough that the next line does not overlap it. */
function lineBox(fontPx: number): number {
	return Math.ceil(scaleThemeFontSize(fontPx) * 1.3)
}


// MARK: textWidth
/** Width a nowrap line needs, from its character count and the drawn font size. */
function textWidth(
	text  : string,
	fontPx: number,
): number {
	return Math.ceil(Math.max(1, text.length) * scaleThemeFontSize(fontPx) * GLYPH_EM)
}


// MARK: squareInk
/** Dark digits on a bright square, light digits on a dark one. */
function squareInk(fill: Color4): Color4 {
	const luma = 0.299 * fill.r + 0.587 * fill.g + 0.114 * fill.b
	return luma > 0.62 ? INK_DARK : INK_LIGHT
}


// MARK: ownedSwatches
/** Colours the local player owns at least one Roomba of, in pop-colour order. */
function ownedSwatches(): OwnedSwatch[] {
	const owned: OwnedSwatch[] = []
	for (let color = 0; color < POP_COLORS.length; color++) {
		const count = Roombas.getOwnedOfColor(color)
		if (count > 0) owned.push({ color, count, fill: SWATCHES[color] })
	}
	return owned
}


// MARK: roombaHudSize
/** Width and height of the Roomba tally beside the weather pill. */
export function roombaHudSize(): { width: number, height: number } {
	const owned    = ownedSwatches()
	const icon     = Math.ceil(ICON_PX * drawnScale())
	const nameH    = lineBox(NAME_PX)
	const nameW    = textWidth('Roombas', NAME_PX)
	const squaresW = owned.length === 0 ? 0 : owned.length * SQUARE + (owned.length - 1) * SQUARE_GAP
	const width    = Math.max(icon, nameW, squaresW) + PAD_X * 2
	const height   = PAD_Y + icon + ICON_GAP + nameH + (owned.length > 0 ? NAME_GAP + SQUARE : 0) + PAD_Y
	return { width, height }
}


// MARK: roombaHud
/**
 * Robot, the word Roombas, and a coloured square with a count for each
 * colour the local player owns. Colours they do not own are left out.
 * Clicking a square marks those Roombas with a gold beam (`Roombas.locate`).
 */
export function roombaHud(): ReactEcs.JSX.Element {
	const theme  = getTheme()
	const owned  = ownedSwatches()
	const size   = roombaHudSize()
	const icon   = Math.ceil(ICON_PX * drawnScale())
	const nameH  = lineBox(NAME_PX)
	const innerW = size.width - PAD_X * 2

	return (
		<Column
			key          = "roombas-hud"
			spacing      = {0}
			uiTransform  = {{
				width        : size.width,
				height       : size.height,
				padding      : { left: PAD_X, right: PAD_X, top: PAD_Y, bottom: PAD_Y },
				borderRadius : 18,
				alignItems   : 'center',
				pointerFilter: 'none',
			}}
			uiBackground = {{ color: alpha(theme.colors.dark, 0.82) }}
		>
			<UiEntity
				key         = "roombas-hud-icon"
				uiTransform = {{ width: innerW, height: icon, justifyContent: 'center', alignItems: 'center', margin: { bottom: ICON_GAP } }}
			>
				<FontAwesome icon="robot" fontSize={ICON_PX} fontColor={theme.colors.light} />
			</UiEntity>
			<Text
				key         = "roombas-hud-name"
				uiTransform = {{ width: innerW, height: nameH, minHeight: nameH }}
				value       = "Roombas"
				fontSize    = {NAME_PX}
				fontColor   = {theme.colors.light}
				textAlign   = "middle-center"
				textWrap    = "nowrap"
			/>
			{owned.length > 0 && (
				<Row
					key         = "roombas-hud-counts"
					spacing     = {SQUARE_GAP}
					uiTransform = {{ width: innerW, height: SQUARE, margin: { top: NAME_GAP }, justifyContent: 'center' }}
				>
					{owned.map((swatch) => (
						<UiEntity
							key          = {`roombas-hud-${swatch.color}`}
							uiTransform  = {{ width: SQUARE, height: SQUARE, borderRadius: 4, justifyContent: 'center', alignItems: 'center', pointerFilter: 'block' }}
							uiBackground = {{ color: swatch.fill }}
							onMouseDown  = {() => Roombas.locate(swatch.color)}
						>
							<Text
								key         = {`roombas-hud-${swatch.color}-count`}
								uiTransform = {{ width: SQUARE, height: SQUARE, minHeight: SQUARE }}
								value       = {formatNumber(swatch.count)}
								fontSize    = {COUNT_PX}
								fontColor   = {squareInk(swatch.fill)}
								textAlign   = "middle-center"
								textWrap    = "nowrap"
							/>
						</UiEntity>
					))}
				</Row>
			)}
		</Column>
	)
}
