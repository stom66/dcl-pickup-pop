import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'

import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'


/**
 * Which full-screen moment may be up.
 *
 * The first-login letter comes first. A cinematic comes next: a
 * colour-unlock shot, a pipe or terminal shot, or the shop opening. A
 * reward popup comes after that. The rest prompt after the 60-minute gift
 * comes next. The level-up upgrade choice and milestone toasts share
 * the last place, so they may show together, and both wait while the
 * letter, a cinematic, a reward, or the rest prompt is up.
 *
 * A moment that cannot show yet stays with its owner (the reward queue,
 * unspent upgrade points, the milestone toast queue) and appears when
 * the higher moment ends.
 */
export namespace ScreenStage {

	let cinematic        = false
	let welcomeOccupies : () => boolean = () => false
	let rewardOccupies  : () => boolean = () => false
	let restOccupies    : () => boolean = () => false
	let feedbackOccupies: () => boolean = () => false


	// MARK: setWelcomeOccupier
	/**
	 * Registers the first-login letter. It reports true while that letter
	 * is on screen, so later prompts wait until the player closes it.
	 */
	export function setWelcomeOccupier(occupies: () => boolean): void {
		welcomeOccupies = occupies
	}


	// MARK: setRewardOccupier
	/**
	 * Registers the reward popup. It reports true while a reward is still
	 * waiting to be claimed, including the pause between claims, so notices
	 * wait until that queue is clear.
	 */
	export function setRewardOccupier(occupies: () => boolean): void {
		rewardOccupies = occupies
	}


	// MARK: setRestOccupier
	/**
	 * Registers the rest prompt. It reports true while the prompt is on
	 * screen, so notices wait until the player leaves or keeps playing.
	 */
	export function setRestOccupier(occupies: () => boolean): void {
		restOccupies = occupies
	}


	// MARK: setFeedbackOccupier
	/**
	 * Registers the feedback panel. It sits in the middle of the screen, so
	 * rewards, the rest prompt and notices wait until it closes.
	 */
	export function setFeedbackOccupier(occupies: () => boolean): void {
		feedbackOccupies = occupies
	}


	// MARK: updateCinematic
	/** Publish one transition for the whole sequence, including queued shots. */
	export function updateCinematic(): void {
		const active = isCinematic()
		if (active === cinematic) return
		cinematic = active
		eventBus.emit(active ? ClientEvents.CINEMATIC_ENTER : ClientEvents.CINEMATIC_EXIT, {})
	}


	// MARK: isCinematic
	/**
	 * True while a scripted camera holds the view, or is about to. Shop
	 * terminals ignore E meanwhile, since E is also the skip key.
	 */
	export function isCinematic(): boolean {
		return UnlockCamera.isPlaying() || ShopDoor.isCinematic()
	}


	// MARK: skipCinematic
	/**
	 * Ends the cinematic on screen. Another one waiting behind it still
	 * plays, and can be skipped in turn.
	 */
	export function skipCinematic(): void {
		// Clears the old message first, since a queued shot may start its own at once
		eventBus.emit(ClientEvents.CINEMATIC_SKIP, {})
		ShopDoor.skip()
		UnlockCamera.skip()
	}


	// MARK: allowsReward
	/** True when the reward popup may draw. The letter, a cinematic, or the feedback panel keeps it queued. */
	export function allowsReward(): boolean {
		return !welcomeOccupies() && !isCinematic() && !feedbackOccupies()
	}


	// MARK: allowsRest
	/**
	 * True when the rest prompt may draw. The letter, a cinematic, or a
	 * reward popup keeps it queued.
	 */
	export function allowsRest(): boolean {
		return !welcomeOccupies() && !isCinematic() && !rewardOccupies() && !feedbackOccupies()
	}


	// MARK: allowsNotices
	/**
	 * True when the upgrade choice and milestone toasts may draw. They
	 * wait through the letter, a cinematic, a reward popup, and the rest
	 * prompt.
	 */
	export function allowsNotices(): boolean {
		return !welcomeOccupies() && !isCinematic() && !rewardOccupies() && !restOccupies() && !feedbackOccupies()
	}
}
