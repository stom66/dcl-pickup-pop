import { engine, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

import { timers } from 'src/shared/utils/timers'

import { AscensionTerminal } from 'src/client/bubbles/ascensionTerminal'
import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { getLocalPlayerPreferences, setLocalPlayerPreference } from 'src/client/playerPreferences'
import { isAnyMenuPanelOpen } from 'src/client/ui/menus'
import { ScreenStage } from 'src/client/ui/screenStage'
import { feedback } from 'src/scene-feedback'


/**
 * When the local player is asked for feedback. After a few minutes of play
 * they are asked once whether they want to give any; the feedback button
 * opens the questions at any time. The panels, the questions' delivery and
 * the saved CSV belong to `src/scene-feedback`. See `docs/FEEDBACK.md`.
 */
export namespace PlayerFeedback {

	// MARK: Vars
	/** Seconds of active play before the prompt. */
	const PROMPT_AFTER_SECONDS = 5 * 60
	/** Standing still for longer than this stops the play timer. */
	const IDLE_AFTER_SECONDS   = 30
	/** Squared metres that count as having moved. */
	const MOVED_DISTANCE_SQ    = 0.25
	const QUESTION_IDS         = ['popLoop', 'nextStep', 'anythingElse'] as const

	let playedSeconds = 0
	let idleSeconds   = 0
	let lastPosition  = Vector3.Zero()
	let isPromptDone  = false
	let isOpen        = false


	// MARK: init
	/** Starts the play timer. Call once, when the player can start playing. */
	export function init(): void {
		ScreenStage.setFeedbackOccupier(() => isOpen)
		timers.setInterval(tick, 1000)
	}


	// MARK: tick
	/** Counts a second of play, and prompts once enough have passed and the screen is clear. */
	function tick(): void {
		if (isPromptDone) return

		countPlay()
		if (playedSeconds < PROMPT_AFTER_SECONDS || isOpen || !isScreenClear()) return

		isPromptDone = true
		if (getLocalPlayerPreferences().feedbackPromptEnabled) void prompt('played-5-min')
	}


	// MARK: countPlay
	function countPlay(): void {
		const position = Transform.getOrNull(engine.PlayerEntity)?.position
		if (!position) return

		if (Vector3.distanceSquared(position, lastPosition) > MOVED_DISTANCE_SQ) {
			lastPosition = Vector3.clone(position)
			idleSeconds  = 0
		} else {
			idleSeconds++
		}
		if (idleSeconds <= IDLE_AFTER_SECONDS) playedSeconds++
	}


	// MARK: isScreenClear
	/** True when nothing else is waiting for the player to press something. */
	function isScreenClear(): boolean {
		return ScreenStage.allowsNotices()
			&& PlayerAbilities.getUpgradePick() === null
			&& PlayerAbilities.getUpgradeOffer().options.length === 0
			&& !AscensionTerminal.isPanelOpen()
			&& !isAnyMenuPanelOpen()
	}


	// MARK: prompt
	/** Asks whether they want to give feedback, then shows the questions on a yes. */
	async function prompt(trigger: string): Promise<void> {
		isOpen = true
		// Queued behind the prompt, and dropped by the module on a no
		const answer  = feedback.intro(trigger)
		const results = feedback.ask(QUESTION_IDS, trigger)

		if (await answer !== 'not-shown' && trigger !== 'debug') stopPrompting()
		await results
		isOpen = false
	}


	// MARK: stopPrompting
	/** Saves that this player has dealt with the prompt, so no later visit shows it. */
	function stopPrompting(): void {
		isPromptDone = true
		if (getLocalPlayerPreferences().feedbackPromptEnabled) setLocalPlayerPreference('feedbackPromptEnabled', false)
	}


	// MARK: openForm
	/**
	 * Opens the questions because the player pressed the feedback button.
	 * Works after a no to the prompt. If the prompt is on screen, the press
	 * counts as a yes. Ignored while the questions are already open.
	 */
	export async function openForm(): Promise<void> {
		stopPrompting()
		feedback.enroll('feedback-button')
		if (isOpen) return

		isOpen = true
		await feedback.ask(QUESTION_IDS, 'feedback-button', { repeat: true })
		isOpen = false
	}


	// MARK: previewPrompt
	/**
	 * Shows the prompt now, without waiting or saving that it was shown. The
	 * module shows it once per visit, so reload the scene to see it again.
	 * Debug > UI tests calls this.
	 */
	export function previewPrompt(): void {
		if (!isOpen) void prompt('debug')
	}
}
