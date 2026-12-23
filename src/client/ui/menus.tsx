import { isMobile } from '@dcl/sdk/platform'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { FontAwesome, Layer, Text, Toggle, getTheme, resolveTypographySize, scaleThemeFontSize } from '@stom66/dcl-ui-component-kit'

import { fitFontSize } from 'src/client/ui/fitFontSize'


// MARK: Vars
export const MENU_BUTTON_SIZE  = 72
export const MENU_BUTTON_TOP   = 8
export const MENU_BUTTON_RIGHT = 24
export const MENU_BUTTON_GAP   = 8
export const MENU_PANEL_TOP    = MENU_BUTTON_TOP + MENU_BUTTON_SIZE + 8
export const MENU_CLOSE_SIZE   = 36
export const MENU_ROW_HEIGHT   = 44
export const MENU_ROW_COMPACT  = 28

const MENU_ICON_SIZE  = 32
/** Drawn size of a button label on every screen: the largest that fits FEEDBACK in the button. */
const MENU_LABEL_SIZE = 12.5
const MENU_LABEL_GAP  = 5

/** Top-right menu panels by id. Opening one closes the others. */
const panels = new Map<string, Layer>()

/**
 * Id of the toggle the pointer went down on. The kit's Toggle fires onChange
 * on any mouse-up over it, including a release that started elsewhere (a
 * camera drag), which would flip a setting the player never clicked.
 */
let pressedToggle: string | null = null

/** Key of the close button under the pointer. */
let hoveredClose: string | null = null


// MARK: menuButtonRight
/**
 * Distance from the right edge of the screen to the menu button in `slot`.
 * Slot 0 is the rightmost button.
 */
export function menuButtonRight(slot: number): number {
	return MENU_BUTTON_RIGHT + slot * (MENU_BUTTON_SIZE + MENU_BUTTON_GAP)
}


// MARK: registerMenuPanel
/**
 * Registers a hideable panel layer so `toggleMenuPanel` can open it and
 * close the other menus.
 */
export function registerMenuPanel(
	id   : string,
	layer: Layer,
): void {
	panels.set(id, layer)
}


// MARK: isMenuPanelOpen
/**
 * True while the panel with `id` is showing.
 */
export function isMenuPanelOpen(id: string): boolean {
	const panel = panels.get(id)
	return panel != null && !panel.visibility.isHidden
}


// MARK: isAnyMenuPanelOpen
/**
 * True while any top-right menu panel is showing.
 */
export function isAnyMenuPanelOpen(): boolean {
	return Array.from(panels.keys()).some(isMenuPanelOpen)
}


// MARK: closeMenuPanel
/**
 * Slides the panel with `id` out of view. `duration` 0 hides it at once.
 */
export function closeMenuPanel(
	id       : string,
	duration?: number,
): void {
	if (!isMenuPanelOpen(id)) return
	panels.get(id)?.hide(duration)
}


// MARK: toggleMenuPanel
/**
 * Opens the panel with `id`, closing every other menu panel, or closes it
 * when it is already open.
 */
export function toggleMenuPanel(id: string): void {
	const panel = panels.get(id)
	if (!panel) {
		console.error('menus: toggleMenuPanel: unknown panel', id)
		return
	}

	if (isMenuPanelOpen(id)) {
		panel.hide()
		return
	}

	for (const otherId of panels.keys()) {
		if (otherId !== id) closeMenuPanel(otherId, 0)
	}
	panel.show()
}


// MARK: menuLabelFontSize
/**
 * Font size that makes kit text draw at `MENU_LABEL_SIZE`. Kit text grows with
 * the screen width and on mobile, which would push labels out of the button.
 */
function menuLabelFontSize(): number {
	const platform = resolveTypographySize(1)
	const growth   = scaleThemeFontSize(1) - platform
	return Math.max(1, (MENU_LABEL_SIZE - growth) / platform)
}


// MARK: menuButton
/**
 * Square icon button with a label underneath, for the top-right menu row.
 */
export function menuButton(
	key    : string,
	slot   : number,
	icon   : string,
	label  : string,
	onPress: () => void,
): ReactEcs.JSX.Element {
	const theme = getTheme()

	return (
		<UiEntity
			key         = {`${key}-position`}
			uiTransform = {{
				positionType : 'absolute',
				position     : { right: menuButtonRight(slot), top: MENU_BUTTON_TOP },
				pointerFilter: 'block',
			}}
		>
			<UiEntity
				key         = {key}
				uiTransform = {{
					width         : MENU_BUTTON_SIZE,
					height        : MENU_BUTTON_SIZE,
					flexDirection : 'column',
					alignItems    : 'center',
					justifyContent: 'flex-end',
					padding       : { bottom: MENU_LABEL_GAP },
					borderRadius  : 9,
					borderWidth   : 2,
					borderColor   : theme.colors.primary,
				}}
				uiBackground = {{ color: theme.colors.body }}
				onMouseDown  = {onPress}
			>
				<UiEntity uiTransform={{ width: '100%', flexGrow: 1, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}>
					<FontAwesome icon={icon} fontSize={MENU_ICON_SIZE} fontColor={theme.colors.light} />
				</UiEntity>
				<Text
					value       = {label}
					fontSize    = {menuLabelFontSize()}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-center"
					textWrap    = "nowrap"
					width       = "100%"
					height      = {MENU_LABEL_SIZE + 2}
					uiTransform = {{ alignSelf: 'center', pointerFilter: 'none' }}
				/>
			</UiEntity>
		</UiEntity>
	)
}


// MARK: menuCloseButton
/** Square X button, placed absolutely inside its parent. Turns red under the pointer. */
export function menuCloseButton(
	key     : string,
	position: { top: number, right: number },
	onClose : () => void,
	size    : number = MENU_CLOSE_SIZE,
): ReactEcs.JSX.Element {
	const theme   = getTheme()
	const hovered = hoveredClose === key
	const glyph   = size * 20 / MENU_CLOSE_SIZE * (hovered ? 1.2 : 1)

	return (
		<UiEntity
			key         = {`${key}-close`}
			uiTransform = {{
				positionType  : 'absolute',
				position,
				width         : size,
				height        : size,
				alignItems    : 'center',
				justifyContent: 'center',
				borderRadius  : 6,
				pointerFilter : 'block',
			}}
			uiBackground = {{ color: hovered ? theme.colors.danger : theme.colors.dark }}
			onMouseEnter = {() => { hoveredClose = key }}
			onMouseLeave = {() => { if (hoveredClose === key) hoveredClose = null }}
			onMouseDown  = {() => {
				hoveredClose = null
				onClose()
			}}
		>
			<FontAwesome icon="xmark" fontSize={Math.round(glyph)} fontColor={theme.colors.light} />
		</UiEntity>
	)
}


// MARK: menuPanelHeader
/**
 * Title row of a menu panel, with a close button in its top-right corner.
 */
export function menuPanelHeader(
	key    : string,
	title  : string,
	padding: number,
	onClose: () => void,
	fontSize: number = 20,
): ReactEcs.JSX.Element[] {
	const theme = getTheme()

	return [
		<Text
			key         = {`${key}-title`}
			value       = {title}
			fontSize    = {fontSize}
			fontColor   = {theme.colors.primary}
			textAlign   = "middle-left"
			textWrap    = "nowrap"
			width       = "100%"
			height      = {MENU_CLOSE_SIZE}
			uiTransform = {{ padding: { right: MENU_CLOSE_SIZE + 8 } }}
		/>,
		menuCloseButton(key, { top: padding, right: padding }, onClose),
	]
}


// MARK: menuSectionHeader
/**
 * Small section heading inside a menu panel, such as AUDIO or ADMIN.
 */
export function menuSectionHeader(
	key  : string,
	label: string,
): ReactEcs.JSX.Element {
	const theme = getTheme()

	return (
		<Text
			key         = {key}
			value       = {label}
			fontSize    = {14}
			fontColor   = {theme.colors.primary}
			textAlign   = "bottom-left"
			textWrap    = "nowrap"
			width       = "100%"
			height      = {24}
			uiTransform = {{ margin: { top: 4 } }}
		/>
	)
}


// MARK: menuToggleRow
/**
 * A label on the left and an on/off toggle on the right. `onChange` runs
 * only for a press that started on this toggle. `compact` is the short
 * row the debug menu uses.
 */
export function menuToggleRow(
	id      : string,
	label   : string,
	enabled : boolean,
	onChange: (value: boolean) => void,
	compact : boolean = false,
): ReactEcs.JSX.Element {
	const theme        = getTheme()
	const rowHeight    = compact ? MENU_ROW_COMPACT : MENU_ROW_HEIGHT
	const toggleHeight = compact ? 20 : 30

	return (
		<UiEntity
			key          = {`menu-toggle-${id}`}
			uiTransform  = {{ width: '100%', height: rowHeight, positionType: 'relative', borderRadius: 6 }}
			uiBackground = {{ color: theme.colors.dark }}
		>
			<Text
				value       = {label}
				fontSize    = {compact ? fitFontSize(12) : 15}
				fontColor   = {theme.colors.light}
				textWrap    = "nowrap"
				uiTransform = {{ positionType: 'absolute', position: { left: 12, top: 0 }, width: '70%', height: '100%', justifyContent: 'center' }}
			/>
			<Toggle
				id              = {`menu-toggle-${id}`}
				value           = {enabled}
				height          = {toggleHeight}
				backgroundColor = {enabled ? theme.colors.primary : theme.colors.light}
				toggleColor     = {enabled ? theme.colors.light : theme.colors.dark}
				borderColor     = {enabled ? theme.colors.primary : theme.colors.dark}
				borderWidth     = {1}
				borderRadius    = {toggleHeight / 2}
				uiTransform     = {{ positionType: 'absolute', position: { right: 8, top: (rowHeight - toggleHeight) / 2 } }}
				onMouseDown     = {() => { pressedToggle = id }}
				onMouseUp       = {() => { pressedToggle = null }}
				onChange        = {(value) => { if (isMobile() || pressedToggle === id) onChange(value) }}
			/>
		</UiEntity>
	)
}
