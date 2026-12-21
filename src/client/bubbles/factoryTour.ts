import { engine, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ReindeerSettings } from 'src/shared/reindeer'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { getTankPosition, TankSettings as TS } from 'src/shared/tanks'
import { TimerId, timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { GuideArrows } from 'src/client/bubbles/guideArrows'
import { PickupRings } from 'src/client/bubbles/pickupRings'
import { Tanks } from 'src/client/bubbles/tanks'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { Vacuums } from 'src/client/bubbles/vacuums'


// MARK: Vars
const HINT_COLOR = Color4.fromHexString('#ffd257ff')
const DROP_TOP   = CHRISTMAS_REINDEER
	? BS.FLOOR_Y + ReindeerSettings.HEIGHT
	: BS.FLOOR_Y + BS.CLOUD_HEIGHT
const DROP_SPOTS = [
	[-0.55,  0.32],
	[ 0.62,  0.24],
	[-0.28, -0.58],
	[ 0.48, -0.46],
	[ 0.08,  0.72],
]


// MARK: playFactoryTour
/**
 * Show the local avatar collecting and banking sample pops without touching
 * player state. The welcome letter and Debug > Replay tutorial both call this.
 */
export function playFactoryTour(): void {
	const player = Transform.getOrNull(engine.PlayerEntity)
	if (!player || UnlockCamera.isPlaying()) return

	const { position: origin, rotation } = player
	const tank    = getTankPosition(0)
	const floor   = BS.FLOOR_Y
	const target  = GuideArrows.getBankTarget()
	const pad     = Vector3.create(target.x, floor, target.z)
	const route   = Vector3.normalize(Vector3.create(pad.x - origin.x, 0, pad.z - origin.z))
	let collected = 0
	let bankTimer : TimerId | null = null


	// MARK: relative
	function relative(
		x: number,
		y: number,
		z: number
	): Vector3 {
		return Vector3.add(origin, Vector3.rotate(Vector3.create(x, y, z), rotation))
	}


	// MARK: shot
	function shot(
		from    : Vector3,
		lookAt  : Vector3,
		holdMs  : number,
		title   : string,
		text    : string,
		action? : () => void
	) {
		return {
			from, lookAt, holdMs,
			onStart: () => {
				Tanks.showHint(text, HINT_COLOR, holdMs, {
					title, icon: 'bubbles', cinematic: true,
				})
				action?.()
			},
		}
	}


	// MARK: dropRain
	/** Rain a handful of sample pops around the frozen player. */
	function dropRain(): void {
		DROP_SPOTS.forEach(([x, z], index) => {
			BubbleField.previewDrop(relative(x, 0, z), 200 + index * 380, DROP_TOP)
		})
	}


	// MARK: collectRain
	/** Fly the landed sample pops into the backpack and tick the counter. */
	function collectRain(): void {
		const pack = Vacuums.localTankCenter()
		if (!pack) return
		BubbleField.previewCollectHeld(pack, () => {
			Vacuums.previewRedPops(++collected)
		})
	}


	Vacuums.previewRedPops(0)
	UnlockCamera.playSequence([
		shot(relative(2.8, 1.7, 2.4), relative(0, 1.05, 0), 3800,
			'Welcome to the Pop Factory!',
			'Your job is to collect pops and bank them in the tanks'),
		shot(relative(-3.6, 4.4, -5.8), relative(0, 3.2, 0.2), 5400,
			'Pops are falling!',
			'They rain onto the factory floor. Collect them!',
			dropRain),
		shot(relative(0.7, 1.55, -2.15), relative(0, 1.22, -0.15), 4200,
			'You\'ve got a backpack!',
			'It sucks up any pops that are nearby',
			() => PickupRings.pulse(BubbleField.getLocalStats().pickupDiameter)),
		shot(relative(0.15, 1.85, -3.3), relative(0, 1.15, 0), 6400,
			'Watch the counter',
			'Walk near pops to collect them',
			collectRain),
		shot(Vector3.create(origin.x - route.x * 8, floor + 6.2, origin.z - route.z * 8),
			Vector3.create(origin.x + route.x * 12, floor + 0.4, origin.z + route.z * 12), 4600,
			'Backpack full?',
			'Deposit them in the correct tank - Red pops go in the red tank!',
			() => GuideArrows.previewBankRoute(true)),
		shot(Vector3.create(tank.x + 4.2, floor + 7.2, tank.z - 16.5),
			Vector3.create(tank.x, floor + TS.HEIGHT / 2, tank.z), 5000,
			'Bank your pops',
			'Step into the tank zone to bank your Pops. Then go collect more!',
			() => {
				bankTimer = timers.setTimeout(() => {
					if (collected > 0) Tanks.flyDeposit(0, collected, pad)
					Vacuums.previewRedPops(0)
				}, 1400)
			}),
	], () => {
		// A skip can land before the deposit, which would overwrite the restored counter
		if (bankTimer !== null) timers.clearTimeout(bankTimer)
		GuideArrows.previewBankRoute(false)
		BubbleField.clearPreviewPops()
		Vacuums.previewRedPops(null)
	})
}
