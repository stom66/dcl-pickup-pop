import { ShopDoor } from 'src/client/bubbles/shopDoor'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'


/**
 * Which full-screen moment may be up.
 *
 * A cinematic comes first: a colour-unlock shot, a pipe or terminal shot,
 * or the shop opening. A reward popup comes second. The level-up upgrade
 * choice and achievement toasts share third place, so they may show
 * together, and both wait while a cinematic or a reward is up.
 *
 * A moment that cannot show yet stays with its owner (the reward queue,
 * unspent upgrade points, the achievement toast queue) and appears when
 * the higher moment ends.
 */
export namespace ScreenStage {

	let rewardOccupies: () => boolean = () => false


	// MARK: setRewardOccupier
	/**
	 * Registers the reward popup. It reports true while a reward is still
	 * waiting to be claimed, including the pause between claims, so notices
	 * wait until that queue is clear.
	 */
	export function setRewardOccupier(occupies: () => boolean): void {
		rewardOccupies = occupies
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


	// MARK: allowsNotices
	/**
	 * True when the upgrade choice and achievement toasts may draw. They
	 * wait through a cinematic and through a reward popup.
	 */
	export function allowsNotices(): boolean {
		return !isCinematic() && !rewardOccupies()
	}
}
