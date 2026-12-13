import ReactEcs, { PositionUnit, UiEntity } from '@dcl/sdk/react-ecs'
import { Column, Layer, RangeSlider, SegmentedControl, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { ParticleLevel, PlayerPreferencesState } from 'src/shared/playerPreferences'

import { getLocalPlayerPreferences, previewLocalPlayerPreference, setLocalPlayerPreference } from 'src/client/playerPreferences'
import { MENU_PANEL_TOP, MENU_ROW_HEIGHT, closeMenuPanel, menuButton, menuButtonRight, menuPanelHeader, menuSectionHeader, menuToggleRow, registerMenuPanel, toggleMenuPanel } from 'src/client/ui/menus'


type ToggleKey = { [K in keyof PlayerPreferencesState]: PlayerPreferencesState[K] extends boolean ? K : never }[keyof PlayerPreferencesState]
type VolumeKey = { [K in keyof PlayerPreferencesState]: PlayerPreferencesState[K] extends number ? K : never }[keyof PlayerPreferencesState]

type SettingsRow =
	| { kind: 'header',    label: string }
	| { kind: 'toggle',    key  : ToggleKey, label: string }
	| { kind: 'volume',    key  : VolumeKey }
	| { kind: 'particles', label: string }


// MARK: Vars
const SETTINGS_PANEL_ID   = 'settings'
const SETTINGS_SLOT       = 0      // rightmost menu button
const PANEL_WIDTH         = 420
const PANEL_PADDING       = 16
const VOLUME_SLIDER_WIDTH = 0.75   // share of the panel's inner width, right-aligned
const VOLUME_ROW_HEIGHT   = 30
const VOLUME_LABEL_WIDTH  = 48     // fits "100%"
const PARTICLES_WIDTH     = 228
const PARTICLES_HEIGHT    = 30

/**
 * PROJECT FILE — the Settings panel's rows, top to bottom. Add a row here
 * after adding its field in `src/shared/playerPreferences.ts`.
 */
const SETTINGS_ROWS: SettingsRow[] = [
	{ kind: 'header',    label: 'PLAYER' },
	{ kind: 'toggle',    key  : 'tooltipsEnabled',        label: 'Tutorial tips' },
	{ kind: 'header',    label: 'AUDIO' },
	{ kind: 'toggle',    key  : 'sfxEnabled',             label: 'Sound effects' },
	{ kind: 'volume',    key  : 'sfxVolume' },
	{ kind: 'toggle',    key  : 'musicEnabled',           label: 'Music' },
	{ kind: 'volume',    key  : 'musicVolume' },
	{ kind: 'header',    label: 'EFFECTS' },
	{ kind: 'particles', label: 'Particles' },
	{ kind: 'toggle',    key  : 'screenShakeEnabled',     label: 'Screen shake' },
	{ kind: 'toggle',    key  : 'reducedFlashingEnabled', label: 'Reduce flashing' },
]

/** The Particles choices, left to right. */
const PARTICLE_LEVELS: { value: ParticleLevel, label: string }[] = [
	{ value: ParticleLevel.DISABLED, label: 'Disabled' },
	{ value: ParticleLevel.REDUCED,  label: 'Reduced' },
	{ value: ParticleLevel.FULL,     label: 'Full' },
]


// MARK: toggleSettingsPanel
function toggleSettingsPanel(): void {
	toggleMenuPanel(SETTINGS_PANEL_ID)
}


// MARK: closeSettingsPanel
function closeSettingsPanel(): void {
	closeMenuPanel(SETTINGS_PANEL_ID)
}


// MARK: PlayerSettingsLayer
/**
 * Gear button in the top-right corner that opens the Settings panel.
 */
export class PlayerSettingsLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({ id: 'player-settings', zone: ZoneType.TopRight, zIndex: 450 })
	}


	// MARK: body
	protected body() {
		return [
			menuButton('player-settings-button', SETTINGS_SLOT, 'gear', 'SETTINGS', toggleSettingsPanel),
		]
	}
}


// MARK: PlayerSettingsPanelLayer
/**
 * The Settings panel: the local player's preferences, saved per player on
 * the server. Code that plays sound, spawns particles or shakes the camera
 * reads them with `getLocalPlayerPreferences`.
 */
export class PlayerSettingsPanelLayer extends Layer {

	// MARK: constructor
	constructor() {
		super({
			id         : 'player-settings-panel',
			zone       : ZoneType.TopRight,
			canBeHidden: true,
			startHidden: true,
			showFrom   : 'top',
			hideTo     : 'top',
			zIndex     : 460,
		})
		registerMenuPanel(SETTINGS_PANEL_ID, this)
	}


	// MARK: volumeRow
	/** A right-aligned volume slider. It previews while dragged and saves on release. */
	private volumeRow(
		key  : VolumeKey,
		value: number,
	) {
		const theme      = getTheme()
		const innerWidth = PANEL_WIDTH - PANEL_PADDING * 2

		return (
			<UiEntity
				key         = {`setting-${key}`}
				uiTransform = {{ width: '100%', height: VOLUME_ROW_HEIGHT + 4, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', padding: { right: 8 } }}
			>
				<Text
					value       = {`${Math.round(value * 100)}%`}
					fontSize    = {14}
					fontColor   = {theme.colors.light}
					textAlign   = "middle-right"
					textWrap    = "nowrap"
					width       = {VOLUME_LABEL_WIDTH}
					height      = {VOLUME_ROW_HEIGHT}
					uiTransform = {{ margin: { right: 10 }, pointerFilter: 'none' }}
				/>
				<RangeSlider
					id          = {`setting-${key}`}
					value       = {value}
					min         = {0}
					max         = {1}
					step        = {0.05}
					width       = {Math.round(innerWidth * VOLUME_SLIDER_WIDTH)}
					height      = {VOLUME_ROW_HEIGHT}
					onChange    = {(next) => previewLocalPlayerPreference(key, next)}
					onChangeEnd = {(next) => setLocalPlayerPreference(key, next)}
				/>
			</UiEntity>
		)
	}


	// MARK: particlesRow
	/**
	 * The Particles label and a Disabled / Reduced / Full control. The kit
	 * control is display only: clear cells laid over it take the press on
	 * mouse down, so a release that started elsewhere cannot change it.
	 */
	private particlesRow(
		label: string,
		level: ParticleLevel,
	) {
		const theme = getTheme()
		const cell  = 100 / PARTICLE_LEVELS.length

		return (
			<UiEntity
				key          = "setting-particles"
				uiTransform  = {{ width: '100%', height: MENU_ROW_HEIGHT, positionType: 'relative', borderRadius: 6 }}
				uiBackground = {{ color: theme.colors.dark }}
			>
				<Text
					value       = {label}
					fontSize    = {15}
					fontColor   = {theme.colors.light}
					textWrap    = "nowrap"
					uiTransform = {{ positionType: 'absolute', position: { left: 12, top: 0 }, width: 120, height: '100%', justifyContent: 'center' }}
				/>
				<UiEntity uiTransform={{ positionType: 'absolute', position: { right: 8, top: (MENU_ROW_HEIGHT - PARTICLES_HEIGHT) / 2 }, width: PARTICLES_WIDTH, height: PARTICLES_HEIGHT }}>
					<SegmentedControl
						id              = "setting-particles"
						value           = {level}
						readOnly
						width           = {PARTICLES_WIDTH}
						height          = {PARTICLES_HEIGHT}
						borderRadius    = {15}
						backgroundColor = {theme.colors.dark}
						borderColor     = {theme.colors.primary}
						borderWidth     = {1}
						options         = {PARTICLE_LEVELS.map((option) => ({
							value : option.value,
							render: (state) => (
								<Text
									value       = {option.label}
									fontSize    = {13}
									fontColor   = {state.color}
									textAlign   = "middle-center"
									textWrap    = "nowrap"
									width       = "100%"
									height      = "100%"
									uiTransform = {{ alignSelf: 'center', pointerFilter: 'none' }}
								/>
							),
						}))}
					/>
					<UiEntity uiTransform={{ positionType: 'absolute', position: { left: 0, top: 0 }, width: '100%', height: '100%', flexDirection: 'row' }}>
						{PARTICLE_LEVELS.map((option) => (
							<UiEntity
								key         = {`setting-particles-${option.value}`}
								uiTransform = {{ width: `${cell}%` as PositionUnit, height: '100%', pointerFilter: 'block' }}
								onMouseDown = {() => { if (option.value !== level) setLocalPlayerPreference('particles', option.value) }}
							/>
						))}
					</UiEntity>
				</UiEntity>
			</UiEntity>
		)
	}


	// MARK: row
	private row(
		row        : SettingsRow,
		preferences: PlayerPreferencesState,
	): ReactEcs.JSX.Element {
		switch (row.kind) {
			case 'header':
				return menuSectionHeader(`setting-header-${row.label}`, row.label)
			case 'volume':
				return this.volumeRow(row.key, preferences[row.key])
			case 'particles':
				return this.particlesRow(row.label, preferences.particles)
			case 'toggle':
				return menuToggleRow(`setting-${row.key}`, row.label, preferences[row.key], (value) => setLocalPlayerPreference(row.key, value))
		}
	}


	// MARK: body
	protected body() {
		const theme       = getTheme()
		const preferences = getLocalPlayerPreferences()

		return [
			<Column
				key             = "settings-panel"
				uiTransform     = {{ positionType: 'absolute', position: { right: menuButtonRight(SETTINGS_SLOT), top: MENU_PANEL_TOP }, pointerFilter: 'block' }}
				width           = {PANEL_WIDTH}
				padding         = {PANEL_PADDING}
				spacing         = {8}
				backgroundColor = {theme.colors.body}
				borderColor     = {theme.colors.primary}
				borderWidth     = {2}
				borderRadius    = {12}
			>
				{...menuPanelHeader('settings', 'SETTINGS', PANEL_PADDING, closeSettingsPanel)}
				{...SETTINGS_ROWS.map((row) => this.row(row, preferences))}
			</Column>,
		]
	}
}
