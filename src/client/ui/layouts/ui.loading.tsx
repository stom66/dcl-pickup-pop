import { Color4 } from '@dcl/sdk/math'
import { getPlatform } from '@dcl/sdk/platform'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Background, Column, H1, Label, Layer, ProgressBarRadial, PropsController, Text, UiParticles, ZoneType, atlasSpritesProgressRadialDots, getTheme, particleHostLayer } from '@stom66/dcl-ui-component-kit'

import { CHRISTMAS_REINDEER, GameSettings } from 'src/shared/settings'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { timers } from 'src/shared/utils/timers'

import { getLoadingNow } from 'src/client/loadingStatus'


// MARK: Vars
const TITLE_SIZE    = 72
const TITLE_HEIGHT  = 88
const STATUS_SIZE   = 18
const STATUS_HEIGHT = 28
const CONTENT_WIDTH = 560
const SPINNER_SIZE  = 80
const SPIN_TICK_MS  = 50
const SPIN_STEP     = 1 / 32
const LINE_INTERVAL = 1200
/** How long the welcome snowfall keeps emitting. */
const SNOW_SECONDS  = 20
/** How often to retry the snowfall until the particle host knows the platform. */
const SNOW_POLL_MS  = 100

const LOADING_LINES = [
	'Tuning pop frequency',
	CHRISTMAS_REINDEER ? 'Levitating reindeer' : 'Levitating clouds',
	'Preloading precipitation',
	'Removing silver linings',
	'Remembering Cirrus',
	'Building expectations',
]


// MARK: LoadingLayer
/**
 * Full-screen overlay shown until `ClientEvents.LOAD_COMPLETE`.
 * The title sits in the middle, with the dots spinner and a cycling line under it.
 * The line advances through `LOADING_LINES` and stays on the last one.
 * If loading is still going after `GameSettings.LOADING_STATUS_DELAY`, a label
 * names the stage `setLoadingNow` last reported.
 */
export class LoadingLayer extends Layer {

	private spinTimer = 0
	private lineTimer = 0
	private snowTimer = 0


	// MARK: constructor
	/**
	 * Starts the spinner, the loading lines, and the delayed status label,
	 * and hides when the scene is ready.
	 */
	constructor() {
		super({
			id         : 'loading',
			zone       : ZoneType.FullScreen,
			canBeHidden: true,
			startHidden: false,
			zIndex     : 2000,
			uiTransform: {
				justifyContent: 'center',
				alignItems    : 'center',
			},
		})

		this.props = new PropsController<Record<string, unknown>>({
			spin         : 0,
			line         : 0,
			statusVisible: false,
		})

		timers.setTimeout(
			() => {
				if (!this.props) {
					console.error('LoadingLayer: constructor: props controller missing')
					return
				}
				this.props.set(
					'statusVisible',
					true,
				)
			},
			GameSettings.LOADING_STATUS_DELAY,
		)

		this.spinTimer = timers.setInterval(
			() => {
				if (!this.props) {
					console.error('LoadingLayer: constructor: props controller missing')
					return
				}
				const spin = this.props.get('spin') as number
				this.props.set(
					'spin',
					(spin + SPIN_STEP) % 1,
				)
			},
			SPIN_TICK_MS,
		)

		this.lineTimer = timers.setInterval(
			() => {
				if (!this.props) {
					console.error('LoadingLayer: constructor: props controller missing')
					return
				}
				const line = this.props.get('line') as number
				if (line >= LOADING_LINES.length - 1) {
					timers.clearInterval(this.lineTimer)
					return
				}
				this.props.set(
					'line',
					line + 1,
				)
			},
			LINE_INTERVAL,
		)

		eventBus.on(
			ClientEvents.LOAD_COMPLETE,
			() => {
				timers.clearInterval(this.spinTimer)
				timers.clearInterval(this.lineTimer)
				this.hide()
			},
		)

		this.startWelcomeSnow()
	}


	// MARK: startWelcomeSnow
	/**
	 * Starts the kit's ambient snowfall as this screen appears, and keeps
	 * emitting for `SNOW_SECONDS`. A spawn before the host knows the platform
	 * is ignored, so this waits until that resolves.
	 */
	private startWelcomeSnow(): void {
		const tryStart = () => {
			if (particleHostLayer.isEnabled()) {
				timers.clearInterval(this.snowTimer)
				this.snowTimer = 0
				UiParticles.snow({ duration: SNOW_SECONDS })
				return
			}

			if (getPlatform() !== null) {
				timers.clearInterval(this.snowTimer)
				this.snowTimer = 0
			}
		}

		this.snowTimer = timers.setInterval(tryStart, SNOW_POLL_MS)
		tryStart()
	}


	// MARK: body
	protected body() {
		if (!this.props) {
			console.error('LoadingLayer: body: props controller missing')
			return []
		}

		const theme         = getTheme()
		const spin          = this.props.get('spin') as number
		const lineIndex     = this.props.get('line') as number
		const line          = LOADING_LINES[lineIndex] ?? LOADING_LINES[LOADING_LINES.length - 1]
		const statusVisible = this.props.get('statusVisible') as boolean

		return [
			<Background
				key          = "chrome"
				borderRadius = {0}
				borderWidth  = {0}
			/>,
			<UiEntity
				key         = "loading-screen"
				uiTransform = {{
					positionType  : 'absolute',
					position      : { top: 0, left: 0, right: 0, bottom: 0 },
					flexDirection : 'column',
					alignItems    : 'center',
					justifyContent: 'center',
					pointerFilter : 'none',
				}}
			>
				<Column
					key            = "loading-content"
					width          = {CONTENT_WIDTH}
					alignItems     = "center"
					justifyContent = "center"
					spacing        = {20}
				>
					<H1
						key         = "loading-title"
						value       = "oPop!"
						fontSize    = {TITLE_SIZE}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						uiTransform = {{ width: '100%', height: TITLE_HEIGHT, alignSelf: 'center' }}
					/>
					<ProgressBarRadial
						key             = "loading-spinner"
						progress        = {spin}
						width           = {SPINNER_SIZE}
						height          = {SPINNER_SIZE}
						atlas           = {atlasSpritesProgressRadialDots}
						fillColor       = {theme.colors.light}
						backgroundColor = {Color4.create(0, 0, 0, 0)}
						borderWidth     = {0}
						uiTransform     = {{ alignSelf: 'center' }}
					/>
					<Text
						key         = "loading-status"
						value       = {line}
						fontSize    = {STATUS_SIZE}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						textWrap    = "nowrap"
						uiTransform = {{ width: '100%', height: STATUS_HEIGHT, alignSelf: 'center' }}
					/>
					<Label
						key             = "loading-wait"
						value           = {`Waiting for ${getLoadingNow()}`}
						fontSize        = {theme.typography.size.small}
						backgroundColor = {theme.colors.warning}
						textAlign       = "middle-center"
						textWrap        = "nowrap"
						alignSelf       = "center"
						display         = {statusVisible ? 'flex' : 'none'}
					/>
				</Column>
			</UiEntity>,
		]
	}
}

export const loadingLayer = new LoadingLayer()
