import { engine, InputAction, inputSystem, PointerEventType } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { isMobile } from '@dcl/sdk/platform'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { ButtonHold, Column, GameIcon, H2, Layer, Row, Text, ZoneType, easingFunctions, getButtonHoldProgress, getTheme, tweenValue } from '@stom66/dcl-ui-component-kit'

import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'

import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { fitFontSize } from 'src/client/ui/fitFontSize'
import { ScreenStage } from 'src/client/ui/screenStage'


// MARK: Vars
// Bar sizes in % of the screen: the part on screen at rest, and the part kept outside it
const BAR_VISIBLE      = 10
const BAR_SPARE        = 3

// Quiet until hovered or held, as in Kaiju's join intro
const SKIP_ID          = 'cinematic-skip'
const SKIP_WIDTH       = 186
const SKIP_HEIGHT      = 52
const SKIP_INSET       = 24
const SKIP_FONT_SIZE   = 16
const SKIP_HOLD_S      = 1.8
// Desktop and web can hold this key instead of the button
const SKIP_KEY         = InputAction.IA_PRIMARY
const SKIP_KEY_LABEL   = 'E'
const SKIP_EASE_POWER  = 1.4
const SKIP_COLOR_DULL  = Color4.create(0.6, 0.6, 0.6, 0.45)
const SKIP_COLOR_LIGHT = Color4.create(1, 1, 1, 0.95)
const SKIP_COLOR_FILL  = Color4.create(1, 1, 1, 0.15)


/**
 * The black bars, with a hold-to-skip button at the right of the bottom one.
 * Holding E does the same on desktop and web.
 * The outer edges stay covered through the back easing overshoot.
 */
export class CinematicBarsLayer extends Layer {
	private amount      = 0
	private motion      = 0
	private skipHovered = false
	private keyHeld     = false
	private keyProgress = 0


	// MARK: constructor
	/** Slide both bars together on the template's cinematic events. */
	constructor() {
		super({ id: 'cinematic-bars', zone: ZoneType.FullScreen, zIndex: 5200, uiTransform: { pointerFilter: 'none' } })
		eventBus.on(ClientEvents.CINEMATIC_ENTER, () => this.slide(true))
		eventBus.on(ClientEvents.CINEMATIC_EXIT, () => this.slide(false))
		engine.addSystem((dt) => this.updateSkipKey(dt), undefined, 'CinematicBarsLayer.updateSkipKey')
	}


	// MARK: updateSkipKey
	/**
	 * Fills and drains like the kit's hold button. The press has to start
	 * during the cinematic, so holding E from buying something never skips.
	 */
	private updateSkipKey(dt: number): void {
		if (isMobile()) return
		const active = ScreenStage.isCinematic()
		if (!active || !inputSystem.isPressed(SKIP_KEY)) this.keyHeld = false
		else if (inputSystem.isTriggered(SKIP_KEY, PointerEventType.PET_DOWN)) this.keyHeld = true
		if (!this.keyHeld && this.keyProgress === 0) return

		const holdS = UnlockCamera.getSkipHoldS() ?? SKIP_HOLD_S
		if (!this.keyHeld) {
			this.keyProgress = Math.max(0, this.keyProgress - dt * 2 / holdS)
			return
		}
		this.keyProgress = Math.min(1, this.keyProgress + dt / holdS)
		if (this.keyProgress < 1) return
		this.keyHeld = false
		ScreenStage.skipCinematic()
	}


	// MARK: slide
	private slide(entering: boolean): void {
		this.skipHovered = false
		const motion = ++this.motion
		tweenValue(this.amount, entering ? 1 : 0, 0.45, (value) => {
			if (motion === this.motion) this.amount = value
		}, undefined, entering ? easingFunctions.easeOutBack : easingFunctions.easeInBack)
	}


	// MARK: body
	protected body() {
		if (this.amount <= 0) return null

		const offset = `${BAR_VISIBLE * this.amount - BAR_VISIBLE - BAR_SPARE}%` as const
		return (['top', 'bottom'] as const).map((edge) => (
			<Row
				key             = {`cinematic-${edge}`}
				width           = "100%"
				height          = {`${BAR_VISIBLE + BAR_SPARE}%`}
				backgroundColor = {Color4.Black()}
				uiTransform     = {{ positionType: 'absolute', position: { [edge]: offset, left: 0 }, pointerFilter: 'none' }}
			>
				{edge === 'bottom' && this.skipButton()}
			</Row>
		))
	}


	// MARK: skipButton
	/**
	 * Sits in the visible part of the bottom bar and slides with it. The kit
	 * button has no hover state and fills linearly, so a wrapper tracks the
	 * pointer and the fill is drawn here with a gentle ease-out.
	 */
	private skipButton() {
		const active   = ScreenStage.isCinematic()
		const progress = Math.max(getButtonHoldProgress(SKIP_ID), this.keyProgress)
		const fill     = 1 - Math.pow(1 - progress, SKIP_EASE_POWER)
		const color    = this.skipHovered || progress > 0 ? SKIP_COLOR_LIGHT : SKIP_COLOR_DULL
		return (
			<UiEntity
				key         = "cinematic-skip-area"
				uiTransform = {{
					positionType : 'absolute',
					position     : { top: 0, right: SKIP_INSET },
					height       : `${100 * BAR_VISIBLE / (BAR_VISIBLE + BAR_SPARE)}%`,
					alignItems   : 'center',
					pointerFilter: 'none',
				}}
			>
				<UiEntity
					key          = "cinematic-skip-hover"
					uiTransform  = {{ width: SKIP_WIDTH, height: SKIP_HEIGHT, flexShrink: 0 }}
					onMouseEnter = {() => { this.skipHovered = true }}
					onMouseLeave = {() => { this.skipHovered = false }}
				>
					<ButtonHold
						id              = {SKIP_ID}
						width           = {SKIP_WIDTH}
						height          = {SKIP_HEIGHT}
						fillTime        = {UnlockCamera.getSkipHoldS() ?? SKIP_HOLD_S}
						backgroundColor = {Color4.Clear()}
						fillColor       = {Color4.Clear()}
						borderColor     = {color}
						borderWidth     = {1}
						pulse           = {false}
						disabled        = {!active}
						onComplete      = {() => { if (ScreenStage.isCinematic()) ScreenStage.skipCinematic() }}
					>
						<UiEntity
							key          = "cinematic-skip-fill"
							uiTransform  = {{ positionType: 'absolute', position: { left: 0, top: 0 }, width: `${fill * 100}%`, height: '100%', pointerFilter: 'none' }}
							uiBackground = {{ color: SKIP_COLOR_FILL }}
						/>
						<Text
							key         = "cinematic-skip-label"
							value       = {isMobile() ? 'Hold to skip' : `Hold ${SKIP_KEY_LABEL} to skip`}
							fontSize    = {fitFontSize(SKIP_FONT_SIZE)}
							fontColor   = {color}
							textAlign   = "middle-center"
							textWrap    = "nowrap"
							width       = "100%"
							height      = "100%"
							uiTransform = {{ pointerFilter: 'none' }}
						/>
					</ButtonHold>
				</UiEntity>
			</UiEntity>
		)
	}
}


/** Present the current unlock hint without covering the rest of the shot. */
export class UnlockHintLayer extends Layer {

	// MARK: constructor
	/** Centre the hint on the full canvas. */
	constructor() {
		super({ id: 'unlock-hint', zone: ZoneType.FullScreen, zIndex: 5300, uiTransform: { pointerFilter: 'none' } })
	}


	// MARK: body
	protected body() {
		const hint = Tanks.getBanner()
		if (!hint?.unlock || hint.unlock.cinematic !== ScreenStage.isCinematic()) return null
		if (!hint.unlock.cinematic && !PlayerAbilities.canShowAbilityHint()) return null

		const theme     = getTheme()
		const titleOnly = !hint.text
		return (
			<Row
				key             = "unlock-panel"
				width           = {720}
				padding         = {24}
				spacing         = {20}
				backgroundColor = {theme.colors.body}
				borderColor     = {hint.color}
				borderWidth     = {3}
				borderRadius    = {18}
				uiTransform     = {{ maxWidth: '90%', pointerFilter: 'none', ...(titleOnly ? { positionType: 'absolute' as const, position: { bottom: '11%' as const } } : {}) }}
			>
				<GameIcon icon={hint.unlock.icon} fontSize={76} fontColor={hint.color} />
				<Column spacing={8} uiTransform={{ width: 0, flexGrow: 1 }}>
					<H2 value={hint.unlock.title} textWrap="wrap" />
					{!titleOnly && <Text value={hint.text} textAlign="middle-left" textWrap="wrap" fontColor={theme.colors.light} />}
				</Column>
			</Row>
		)
	}
}
