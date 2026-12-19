import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'


/**
 * Which full-screen moment may be up.
 *
 * A cinematic comes first: a colour-unlock shot, a pipe or terminal shot,
 * or the shop opening. A reward popup comes second. The rest prompt after
 * the 60-minute gift comes third. The level-up upgrade choice and
 * achievement toasts share fourth place, so they may show together, and
 * both wait while a cinematic, a reward, or the rest prompt is up.
 *
 * A moment that cannot show yet stays with its owner (the reward queue,
 * unspent upgrade points, the achievement toast queue) and appears when
 * the higher moment ends.
 */
export namespace ScreenStage {

	let rewardOccupies: () => boolean = () => false
	let restOccupies  : () => boolean = () => false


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


	// MARK: isCinematic
	/** True while a scripted camera holds the view, or is about to. */
	export function isCinematic(): boolean {
		return UnlockCamera.isPlaying() || ShopDoor.isCinematic()
	}


	// MARK: allowsReward
	/** True when the reward popup may draw. A cinematic keeps it queued. */
	export function allowsReward(): boolean {
		return !isCinematic()
	}


	// MARK: allowsRest
	/**
	 * True when the rest prompt may draw. A cinematic or a reward popup
	 * keeps it queued.
	 */
	export function allowsRest(): boolean {
		return !isCinematic() && !rewardOccupies()
	}


	// MARK: allowsNotices
	/**
	 * True when the upgrade choice and achievement toasts may draw. They
	 * wait through a cinematic, a reward popup, and the rest prompt.
	 */
	export function allowsNotices(): boolean {
		return !isCinematic() && !rewardOccupies() && !restOccupies()
	}
}
