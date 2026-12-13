import ReactEcs from '@dcl/sdk/react-ecs'
import { atlasIconsFontAwesome, Background, Column, Icon, Label, Layer, PropsController, Spinner, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { GameSettings } from 'src/shared/settings'
import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { timers } from 'src/shared/utils/timers'

import { getLoadingNow } from 'src/client/loadingStatus'


// MARK: Vars
const SPINNER_SIZE = 48


// MARK: LoadingLayer
/**
 * Full-screen overlay shown until `ClientEvents.LOAD_COMPLETE`.
 * Status text appears after `GameSettings.LOADING_STATUS_DELAY`.
 */
export class LoadingLayer extends Layer {


	// MARK: constructor
	/**
	 * Starts the delayed status label and subscribes to load completion.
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
					true
				)
			},
			GameSettings.LOADING_STATUS_DELAY
		)

		eventBus.on(
			ClientEvents.LOAD_COMPLETE,
			() => {
				this.hide()
			}
		)
	}


	// MARK: body
	protected body() {
		if (!this.props) {
			console.error('LoadingLayer: body: props controller missing')
			return []
		}

		const theme         = getTheme()
		const statusVisible = this.props.get('statusVisible') as boolean

		return [
			<Background
				key          = "chrome"
				borderRadius = {0}
				borderWidth  = {0}
			/>,
			<Column
				key            = "loading-content"
				alignItems     = "center"
				justifyContent = "center"
			>
				<Spinner
					key           = "loading-spinner"
					id            = "loading-spinner"
					duration      = {1}
					degrees       = {360}
					burstInterval = {0}
					width         = {SPINNER_SIZE}
					height        = {SPINNER_SIZE}
				>
					<Icon
						uvs    = {atlasIconsFontAwesome.uv.dots}
						width  = {SPINNER_SIZE}
						height = {SPINNER_SIZE}
					/>
				</Spinner>
				<Label
					key             = "loading-status"
					value           = {`Waiting for ${getLoadingNow()}`}
					fontSize        = {theme.typography.size.small}
					backgroundColor = {theme.colors.warning}
					display         = {statusVisible ? 'flex' : 'none'}
					margin          = {{ top: 16 }}
				/>
			</Column>,
		]
	}
}

export const loadingLayer = new LoadingLayer()
