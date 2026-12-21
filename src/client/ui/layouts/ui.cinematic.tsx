import { Color4 } from '@dcl/sdk/math'
import ReactEcs from '@dcl/sdk/react-ecs'
import { Column, GameIcon, H2, Layer, Row, Text, ZoneType, easingFunctions, getTheme, tweenValue } from '@stom66/dcl-ui-component-kit'

import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'

import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { Tanks } from 'src/client/bubbles/tanks'
import { ScreenStage } from 'src/client/ui/screenStage'


/** Keep the outer edges covered through the back easing overshoot. */
export class CinematicBarsLayer extends Layer {
	private amount = 0
	private motion = 0


	// MARK: constructor
	/** Slide both bars together on the template's cinematic events. */
	constructor() {
		super({ id: 'cinematic-bars', zone: ZoneType.FullScreen, zIndex: 5200, uiTransform: { pointerFilter: 'none' } })
		eventBus.on(ClientEvents.CINEMATIC_ENTER, () => this.slide(true))
		eventBus.on(ClientEvents.CINEMATIC_EXIT, () => this.slide(false))
	}


	// MARK: slide
	private slide(entering: boolean): void {
		const motion = ++this.motion
		tweenValue(this.amount, entering ? 1 : 0, 0.45, (value) => {
			if (motion === this.motion) this.amount = value
		}, undefined, entering ? easingFunctions.easeOutBack : easingFunctions.easeInBack)
	}


	// MARK: body
	protected body() {
		if (this.amount <= 0) return null

		// 10% visible at rest, with another 3% outside the frame.
		const offset = `${10 * this.amount - 13}%` as const
		return (['top', 'bottom'] as const).map((edge) => (
			<Row
				key             = {`cinematic-${edge}`}
				width           = "100%"
				height          = "13%"
				backgroundColor = {Color4.Black()}
				uiTransform     = {{ positionType: 'absolute', position: { [edge]: offset, left: 0 }, pointerFilter: 'none' }}
			/>
		))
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
