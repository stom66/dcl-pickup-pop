import { Color4 } from '@dcl/sdk/math'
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
const SKIP_EASE_POWER  = 1.4
const SKIP_COLOR_DULL  = Color4.create(0.6, 0.6, 0.6, 0.45)
const SKIP_COLOR_LIGHT = Color4.create(1, 1, 1, 0.95)
const SKIP_COLOR_FILL  = Color4.create(1, 1, 1, 0.15)


/**
 * The black bars, with a hold-to-skip button at the right of the bottom one.
 * The outer edges stay covered through the back easing overshoot.
 */
export class CinematicBarsLayer extends Layer {
	private amount      = 0
	private motion      = 0
	private skipHovered = false


	// MARK: constructor
	/** Slide both bars together on the template's cinematic events. */
	constructor() {
		super({ id: 'cinematic-bars', zone: ZoneType.FullScreen, zIndex: 5200, uiTransform: { pointerFilter: 'none' } })
		eventBus.on(ClientEvents.CINEMATIC_ENTER, () => this.slide(true))
		eventBus.on(ClientEvents.CINEMATIC_EXIT, () => this.slide(false))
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
		const progress = getButtonHoldProgress(SKIP_ID)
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
							value       = "Hold to skip"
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
