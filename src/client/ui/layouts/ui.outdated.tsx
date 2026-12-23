import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Backdrop, ButtonText, Column, FontAwesome, H1, Layer, Text, ZoneType, getTheme } from '@stom66/dcl-ui-component-kit'

import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedServerVersion } from 'src/shared/components/definitions/shared.serverVersion'


// MARK: Vars
const PANEL_WIDTH   = 760
const PANEL_PADDING = 32
const WARNING       = Color4.fromHexString('#ff4d6dff')

let outdatedLayer: OutdatedLayer | null = null


// MARK: previewOutdated
/** Shows the warning on this client only. Debug > UI tests calls this. */
export function previewOutdated(): void {
	outdatedLayer?.preview()
}


/**
 * Full-screen warning that a newer version of the game is live and this
 * session no longer saves. Drawn over everything else, the loading screen
 * included. The player can close it and carry on without saving.
 */
export class OutdatedLayer extends Layer {

	private dismissed  = false
	private previewing = false


	// MARK: constructor
	constructor() {
		super({
			id         : 'outdated',
			zone       : ZoneType.FullScreen,
			zIndex     : 6000,
			uiTransform: { pointerFilter: 'none' },
		})
		outdatedLayer = this
	}


	// MARK: preview
	/** Shows the warning without an outdated server. */
	preview(): void {
		this.previewing = true
	}


	// MARK: isShowing
	private isShowing(): boolean {
		if (this.previewing) return true
		if (this.dismissed) return false
		return !!ComponentStore.getOrNull(SharedServerVersion)?.newerVersion
	}


	// MARK: body
	protected body() {
		if (!this.isShowing()) return []

		const theme = getTheme()

		return [
			<Backdrop key="outdated-backdrop" opacity={0.92} />,
			<UiEntity
				key         = "outdated-screen"
				uiTransform = {{ positionType: 'absolute', position: { top: 0, left: 0, right: 0, bottom: 0 }, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}
			>
				<Column
					key             = "outdated-panel"
					uiTransform     = {{ pointerFilter: 'block', alignItems: 'center' }}
					width           = {PANEL_WIDTH}
					padding         = {PANEL_PADDING}
					spacing         = {12}
					backgroundColor = {theme.colors.body}
					borderColor     = {WARNING}
					borderWidth     = {3}
					borderRadius    = {16}
				>
					<FontAwesome key="outdated-icon" icon="triangle-exclamation" fontSize={56} fontColor={WARNING} />
					<H1
						key         = "outdated-title"
						value       = "oPop! has been updated"
						fontSize    = {40}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						uiTransform = {{ width: '100%', height: 56 }}
					/>
					<Text
						key         = "outdated-warning"
						value       = "You are playing an old version. Your progress will not be saved if you keep playing."
						fontSize    = {24}
						fontColor   = {WARNING}
						textAlign   = "middle-center"
						textWrap    = "wrap"
						uiTransform = {{ width: '100%', height: 72 }}
					/>
					<Text
						key         = "outdated-how"
						value       = "To get the latest version, close Decentraland completely, then open it and come back."
						fontSize    = {20}
						fontColor   = {theme.colors.light}
						textAlign   = "middle-center"
						textWrap    = "wrap"
						uiTransform = {{ width: '100%', height: 64 }}
					/>
					<ButtonText
						key       = "outdated-continue"
						id        = "outdated-continue"
						textLabel = "PLAY WITHOUT SAVING"
						width     = {340}
						height    = {48}
						fontSize  = {theme.typography.size.default}
						callback  = {() => this.dismiss()}
					/>
				</Column>
			</UiEntity>,
		]
	}


	// MARK: dismiss
	/** Closes the warning. A real one stays closed for the rest of this visit. */
	private dismiss(): void {
		if (this.previewing) {
			this.previewing = false
			return
		}
		console.log('OutdatedLayer: dismiss')
		this.dismissed = true
	}
}
