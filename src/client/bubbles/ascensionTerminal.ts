import { engine, InputAction, PBTouchScreenControls, pointerEventsSystem, TextShape, TouchScreenControls, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'

import { AscensionSettings as AS, getPerkPoints, isAscensionUnlocked, isNearTerminal, isPerkOpen } from 'src/shared/ascension'
import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { createShopComputer, setComputerScreenColor, setShopComputerVisible, ShopComputer } from 'src/client/bubbles/computerScreen'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ShopSigns } from 'src/client/bubbles/shopSigns'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { ClientMessaging } from 'src/client/clientMessaging'
import { getLocalUserId } from 'src/client/localPlayer'


export type AscensionView = {
	ascensions: number
	perks     : number
	points    : number
	unlocked  : boolean
	launched  : number
}


// MARK: Vars
const GOLD          = Color4.fromHexString('#ffd257ff')
const LOCKED_COLOR  = Color4.fromHexString('#59616eff')
const HINT_COLOR    = Color4.fromHexString('#ff4d4dff')
const READY_GLOW    = 1.6
const LOCKED_GLOW   = 0.15
const SHOT_HOLD_MS  = 4500
const BANNER_MS     = 7000
const SETTLE_MS     = 4000
const CLOSE_EXTRA   = 2
// The heading turns with the terminal and sits just in front of it,
// far enough into the room that the board clears both walls.
const SIGN_YAW   = (AS.TERMINAL_YAW + 180) % 360
const SIGN_FRONT = 0.8
const signFacing = AS.TERMINAL_YAW * Math.PI / 180
const SIGN_X     = AS.TERMINAL_X + Math.sin(signFacing) * SIGN_FRONT
const SIGN_Y     = 5.6
const SIGN_Z     = AS.TERMINAL_Z + Math.cos(signFacing) * SIGN_FRONT
const SIGN_WIDTH = 5


/**
 * The Ascension terminal: a computer turned into the shop's northeast
 * corner (`AscensionSettings`). It reads "unavailable until ascension unlocked"
 * until the run has launched `UNLOCK_LAUNCHES` tanks of the last colour;
 * the launch that unlocks it plays a shot of the terminal with a banner.
 * Clicking it then opens the ascension panel (`ui.ascension.tsx`), which
 * ascends and spends perk points. A player with points left to spend can
 * open the panel even while it is locked, so the point from an ascension
 * can be spent straight after. The panel closes when they walk away.
 */
export namespace AscensionTerminal {

	let computer  : ShopComputer | null = null
	let shownKey  = ''
	let panelOpen = false
	/** Stand-in state while the panel is open from the debug menu, else null. */
	let preview   : AscensionView | null = null
	/** True while the panel has the mobile controls hidden, and what they were before. */
	let touchHidden = false
	let touchBefore : PBTouchScreenControls | null = null
	let seenReady : boolean | null = null
	let statsSeen = 0
	let visible   = true
	let didInit   = false


	// MARK: init
	/**
	 * Builds the terminal and starts its system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		computer = createShopComputer({ x: AS.TERMINAL_X, z: AS.TERMINAL_Z, yaw: AS.TERMINAL_YAW }, GOLD)
		ShopSigns.createSign({ text: 'ASCENSION', x: SIGN_X, y: SIGN_Y, z: SIGN_Z, yaw: SIGN_YAW, width: SIGN_WIDTH })
		setVisible(false)
		pointerEventsSystem.onPointerDown(
			{
				entity: computer.model,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : 'Ascension terminal',
					maxDistance : AS.RANGE,
					showFeedback: true,
				},
			},
			use
		)
		engine.addSystem(update, undefined, 'AscensionTerminal.update')
	}


	// MARK: setVisible
	/**
	 * Shows or hides the terminal and its heading for the local player.
	 */
	export function setVisible(shown: boolean): void {
		if (computer === null || visible === shown) return
		visible = shown
		setShopComputerVisible(computer, shown)
		ShopSigns.setVisible('ascension', shown)
		if (!shown && preview === null) panelOpen = false
	}


	// MARK: getView
	/**
	 * The local player's ascension state.
	 */
	function getView(): AscensionView {
		const userId     = getLocalUserId()
		const stats      = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		const ascensions = stats?.ascensions ?? 0
		const perks      = stats?.perks ?? 0
		const launches   = stats?.launchesByColor ?? []
		return {
			ascensions,
			perks,
			points  : getPerkPoints(ascensions, perks),
			unlocked: isAscensionUnlocked(launches),
			launched: launches[POP_COLORS.length - 1] ?? 0,
		}
	}


	// MARK: getPanelView
	/** What the panel shows: the stand-in state during a preview, else the player's own. */
	export function getPanelView(): AscensionView {
		return preview ?? getView()
	}


	// MARK: isPanelOpen
	/** True while the ascension panel is showing. */
	export function isPanelOpen(): boolean {
		return panelOpen
	}


	// MARK: previewPanel
	/**
	 * Opens the panel from anywhere with a stand-in player who is ready for
	 * a first ascension, for Debug > UI tests. Ascend and the perks work on
	 * that stand-in only: nothing is sent to the server.
	 */
	export function previewPanel(): void {
		preview   = { ascensions: 0, perks: 0, points: 0, unlocked: true, launched: AS.UNLOCK_LAUNCHES }
		panelOpen = true
	}


	// MARK: closePanel
	/** Hides the ascension panel. */
	export function closePanel(): void {
		panelOpen = false
		preview   = null
	}


	// MARK: ascend
	/** Asks the server to ascend the local player. A preview ascends its stand-in instead. */
	export function ascend(): void {
		if (!getPanelView().unlocked) return
		if (preview !== null) {
			const ascensions = preview.ascensions + 1
			preview = { ...preview, ascensions, points: getPerkPoints(ascensions, preview.perks), unlocked: false, launched: 0 }
		} else {
			ClientMessaging.requestAscensionAscend()
		}
		PopAudio.playDeposit()
		Tanks.showHint('ASCENDED!   CHOOSE YOUR PERK', GOLD, BANNER_MS)
	}


	// MARK: choosePerk
	/**
	 * Asks the server to spend a perk point on perk `id`. A preview gives it
	 * to its stand-in, then unlocks Ascend again so the whole tree can be tried.
	 */
	export function choosePerk(id: number): void {
		const view = getPanelView()
		if (view.points <= 0) return
		if (preview !== null) {
			if (!isPerkOpen(preview.perks, id)) return
			const perks = preview.perks | (1 << id)
			preview = { ...preview, perks, points: getPerkPoints(preview.ascensions, perks), unlocked: true, launched: AS.UNLOCK_LAUNCHES }
		} else {
			ClientMessaging.requestAscensionPerk(id)
		}
		PopAudio.playDeposit()
	}


	// MARK: use
	function use(): void {
		if (!visible) return
		const view = getView()
		if (!view.unlocked && view.points <= 0) {
			const name = POP_COLORS[POP_COLORS.length - 1].name.toLowerCase()
			Tanks.showHint(`Unavailable until ascension unlocked: send ${formatNumber(AS.UNLOCK_LAUNCHES)} ${name} tanks (${formatNumber(view.launched)} / ${formatNumber(AS.UNLOCK_LAUNCHES)})`, HINT_COLOR)
			return
		}
		preview   = null
		panelOpen = true
	}


	// MARK: update
	function update(): void {
		const view = getView()
		if (visible) updateLabel(view)
		announceUnlock(view)

		if (panelOpen && preview === null) {
			const player = Transform.getOrNull(engine.PlayerEntity)
			if (player && !isNearTerminal(player.position.x, player.position.z, CLOSE_EXTRA)) panelOpen = false
		}
		syncTouchControls()
	}


	// MARK: syncTouchControls
	/**
	 * Hides the mobile joystick, buttons and crosshair while the panel is
	 * open, since the panel covers most of a phone screen, and puts them
	 * back as they were once it closes. Desktop ignores this component.
	 */
	function syncTouchControls(): void {
		if (touchHidden === panelOpen) return
		touchHidden = panelOpen

		if (panelOpen) {
			touchBefore = TouchScreenControls.getMutableOrNull(engine.RootEntity)
			TouchScreenControls.hideAll()
			TouchScreenControls.hideJoystick()
			TouchScreenControls.hideCrosshair()
			return
		}
		if (touchBefore !== null) {
			TouchScreenControls.createOrReplace(engine.RootEntity, touchBefore)
			touchBefore = null
			return
		}
		TouchScreenControls.showDefault()
		TouchScreenControls.showJoystick()
		TouchScreenControls.showCrosshair()
	}


	// MARK: updateLabel
	/** The terminal's label and screen. Writes only on change. */
	function updateLabel(view: AscensionView): void {
		if (computer === null) return
		const text = view.unlocked
			? 'ASCENSION\nready'
			: view.points > 0
				? `ASCENSION\n${formatNumber(view.points)} perk point${view.points === 1 ? '' : 's'} to spend`
				: 'ASCENSION\nunavailable until\nascension unlocked'
		if (text === shownKey) return
		shownKey = text

		TextShape.getMutable(computer.label).text      = text
		TextShape.getMutable(computer.label).textColor = view.unlocked || view.points > 0 ? GOLD : LOCKED_COLOR
		setComputerScreenColor(computer, view.unlocked || view.points > 0 ? GOLD : LOCKED_COLOR, view.unlocked ? READY_GLOW : LOCKED_GLOW)
	}


	// MARK: announceUnlock
	/**
	 * When a launch unlocks the terminal, plays a shot of it with a banner.
	 * Saved progress that is already unlocked plays nothing.
	 */
	function announceUnlock(view: AscensionView): void {
		const userId = getLocalUserId()
		if (!userId || ComponentStore.getOrNull(PlayerBubbleStats, userId) === null) return
		const now = Date.now()
		if (statsSeen === 0) statsSeen = now
		if (now - statsSeen < SETTLE_MS) return

		if (seenReady === null || !view.unlocked) {
			seenReady = view.unlocked
			return
		}
		if (seenReady) return
		seenReady = true
		setVisible(true)
		playUnlock()
	}


	// MARK: playUnlock
	/** Show the terminal and its unlock message. */
	export function playUnlock(): void {
		const facing = AS.TERMINAL_YAW * Math.PI / 180
		const from   = Vector3.create(
			AS.TERMINAL_X + Math.sin(facing) * 8,
			BS.FLOOR_Y + 3,
			AS.TERMINAL_Z + Math.cos(facing) * 8,
		)
		const at     = Vector3.create(AS.TERMINAL_X, BS.FLOOR_Y + 1.6, AS.TERMINAL_Z)
		UnlockCamera.playShot(from, at, SHOT_HOLD_MS, () => {
			Tanks.showHint('Visit the terminal in the shop to ascend.', GOLD, SHOT_HOLD_MS, { title: 'ASCENSION UNLOCKED!', icon: 'stairs-goal', cinematic: true })
			PopAudio.playUnlock()
		})
	}
}
