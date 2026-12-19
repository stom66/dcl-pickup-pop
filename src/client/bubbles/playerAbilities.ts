import { AvatarLocomotionSettings, EasingFunction, engine, Entity, InputAction, inputSystem, MeshRenderer, PointerEventType, Transform, Tween } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { emitConfetti, getScreenCenter, ParticleHostLayer } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { getOfferedUpgrades, getUpgradedStats, PlayerStats, UpgradeDefinition, UpgradeId } from 'src/shared/upgrades'
import { timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Mortar } from 'src/client/bubbles/mortar'
import { applyRingMaterial, RING_ROTATION } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenStage } from 'src/client/ui/screenStage'
import { upgradeCardLift, upgradeCardRestCenter } from 'src/client/ui/upgradeCardPlace'


// MARK: Vars
const WAVE_COLOR        = Color4.fromHexString('#bff4ffff')
const WAVE_Y            = BS.FLOOR_Y + 0.06
const HIDDEN_SCALE      = Vector3.create(0, 0, 0)
const CHOICE_RETRY_MS   = 1000
const CHOICE_GIVE_UP_MS = 8000
const OFFER_NUDGE_MS    = 10000
const WAVE_SETTLE_MS    = 180

/**
 * The pick animation, in ms from the pick: the other cards drop away, the
 * picked card grows and rises to the middle of the screen. The rise eases
 * out past the middle and settles at `ARRIVE`. Confetti and the sparkle
 * fire on the click, from the card's place before it rises. The pulse
 * runs from `PULSE_START` to `PULSE_END`, and after a beat the card flies
 * off the top.
 */
export const PickTiming = {
	DROP_END   : 260,
	RISE_START : 60,
	ARRIVE     : 520,
	PULSE_START: 520,
	PULSE_END  : 900,
	EXIT_START : 1600,
	END        : 1950,
}

/** Confetti pieces in the chosen card's burst: three times the old count. */
const PICK_CONFETTI      = 288
/** Half-width of the upward confetti cone, in degrees. The kit default is 18. */
const PICK_CONFETTI_CONE = 40

/**
 * Kit confetti for a chosen upgrade, drawn over the card. The pool has one
 * slot per piece, so the whole burst is drawn.
 */
export const upgradeConfettiHost = new ParticleHostLayer({
	id      : 'upgrade-confetti',
	poolSize: PICK_CONFETTI,
	zIndex  : 4500,
})


// Number keys 1-3 pick the offered upgrade in that position
const CHOICE_ACTIONS = [
	InputAction.IA_ACTION_3,
	InputAction.IA_ACTION_4,
	InputAction.IA_ACTION_5,
]
const CHOICE_KEYS = ['1', '2', '3']


export type UpgradeOption = {
	upgrade: UpgradeDefinition
	key    : string
	rank   : number
	before : string
	after  : string
}


export type UpgradeOffer = {
	points : number
	options: UpgradeOption[]
	/** True while a pick is on its way to the server. */
	waiting: boolean
	/** True once the cards have gone unpicked for `OFFER_NUDGE_MS`; the HUD pulses them. */
	idle   : boolean
	/** Ms the cards have been on screen since this offer appeared. */
	shownMs: number
}


/** The cards as they were when one was picked, while the pick animation plays. */
export type UpgradePick = {
	options  : UpgradeOption[]
	chosen   : UpgradeId
	elapsedMs: number
	/** 0 in the HUD row, 1 at screen centre. Frozen when the card was clicked. */
	lift     : number
}


export type AbilitySlot = {
	id         : string
	/** Key that triggers it; empty for automatic abilities. */
	key        : string
	label      : string
	icon       : string
	/** 0 just used, 1 ready. */
	readiness  : number
	/** Seconds left on the cooldown, 0 when ready. */
	secondsLeft: number
}


/**
 * The local player's stats, abilities and upgrade picks. Stats come from
 * upgrade ranks (see `src/shared/upgrades.ts`); run speed is applied with
 * `AvatarLocomotionSettings`,
 * which only affects the local player inside the scene. The pulse fires by
 * itself when off cooldown and pulls in pops from a wider circle; the server
 * checks the same radius and cooldown. The mortar (F) lives in `Mortar`.
 */
export namespace PlayerAbilities {

	let appliedJog      = 0
	let pulseReadyAt    = 0
	let lastPulseAt     = 0
	let waveEntity      : Entity | null = null
	let pendingChoice   : UpgradeId | null = null
	let pendingRank     = 0
	let choiceToken     = 0
	let choiceStartedAt = 0
	let choiceSentAt    = 0
	let offerSince      = 0
	let offerPoints     = 0
	let pick            : { options: UpgradeOption[], chosen: UpgradeId, startedAt: number, lift: number } | null = null
	let pickHeldAt      = 0
	let offerHeldAt     = 0
	let didInit         = false


	// MARK: init
	/**
	 * Starts the stats and input system.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(update, undefined, 'PlayerAbilities.update')
	}


	// MARK: getStats
	/**
	 * The local player's current stats.
	 */
	export function getStats(): PlayerStats {
		return BubbleField.getLocalStats()
	}


	// MARK: getUpgradeOffer
	/**
	 * Upgrades the local player can pick now, one per unmaxed upgrade, with
	 * the stat before and after. Empty when there are no points to spend.
	 */
	export function getUpgradeOffer(): UpgradeOffer {
		const points = BubbleField.getLocalUnspentPoints()
		if (points <= 0) return { points: 0, options: [], waiting: false, idle: false, shownMs: 0 }

		const userId = getPlayer()?.userId
		const ranks  = BubbleField.getRanks(userId)
		const bonus  = BubbleField.getReachBonus(userId)
		const stats  = BubbleField.getLocalStats()

		const options = getOfferedUpgrades(ranks, BubbleField.localOwns('pulse'))
			.map((upgrade, index) => ({
				upgrade,
				key   : CHOICE_KEYS[index] ?? '',
				rank  : ranks[upgrade.id],
				before: upgrade.format(stats),
				after : upgrade.format(getUpgradedStats(stats.level, ranks, bonus, upgrade.id, BubbleField.getPerks(userId))),
			}))

		const now     = Date.now()
		const waiting = pendingChoice !== null
		const shownMs = offerShownMs(now)
		const idle    = !waiting && pick === null && shownMs >= OFFER_NUDGE_MS
		return { points, options, waiting, idle, shownMs }
	}


	// MARK: chooseUpgrade
	/**
	 * Asks the server to spend a point on `id`. The request is sent again
	 * until that rank increases, so a dropped message or a session that is
	 * still loading does not swallow the pick. Ignored while an earlier
	 * pick is still pending. Ignored while a cinematic or a reward popup
	 * has the screen, since the cards are hidden then.
	 */
	export function chooseUpgrade(id: UpgradeId): void {
		if (!ScreenStage.allowsNotices()) return
		if (pendingChoice !== null || pick !== null || BubbleField.getLocalUnspentPoints() <= 0) return

		const options = getUpgradeOffer().options
		const index   = options.findIndex((option) => option.upgrade.id === id)
		const now     = Date.now()
		const lift    = upgradeCardLift(offerShownMs(now))
		const banner  = Tanks.getBanner() !== null
		pick = { options, chosen: id, startedAt: now, lift }
		PopAudio.playUpgrade()
		emitConfetti(
			upgradeConfettiHost.sim,
			index < 0 ? getScreenCenter() : upgradeCardRestCenter(index, options.length, getSlots().length, lift, banner),
			{ count: PICK_CONFETTI, coneDeg: PICK_CONFETTI_CONE },
		)

		const userId = getPlayer()?.userId
		pendingChoice   = id
		pendingRank     = BubbleField.getRanks(userId)[id] ?? 0
		choiceToken     = choiceToken >= 0x7ffffffe ? 1 : choiceToken + 1
		choiceStartedAt = Date.now()
		sendChoice()
	}


	// MARK: getUpgradePick
	/**
	 * The pick animation in progress, or null once it has finished. The HUD
	 * draws it in place of the live offer.
	 */
	export function getUpgradePick(): UpgradePick | null {
		if (pick === null) return null

		const elapsedMs = pickElapsed(Date.now())
		if (pickHeldAt === 0 && elapsedMs >= PickTiming.END) {
			pick = null
			return null
		}
		return { options: pick.options, chosen: pick.chosen, elapsedMs, lift: pick.lift }
	}


	// MARK: sendChoice
	function sendChoice(): void {
		if (pendingChoice === null) return
		choiceSentAt = Date.now()
		ClientMessaging.requestPlayerUpgradeChoose(pendingChoice, choiceToken)
	}


	// MARK: settleChoice
	/**
	 * Confirms a pick once the synced rank goes up, and sends it again until
	 * then. Gives up when the server has not answered in time.
	 */
	function settleChoice(): void {
		if (pendingChoice === null) return

		const userId = getPlayer()?.userId
		const rank   = BubbleField.getRanks(userId)[pendingChoice] ?? 0
		if (rank > pendingRank) {
			pendingChoice = null
			return
		}

		const now = Date.now()
		if (now - choiceStartedAt > CHOICE_GIVE_UP_MS) {
			console.log('PlayerAbilities: settleChoice: server did not confirm', pendingChoice)
			pendingChoice = null
			return
		}
		if (now - choiceSentAt >= CHOICE_RETRY_MS) sendChoice()
	}


	// MARK: getSlots
	/**
	 * Hotbar entries, in display order: only the abilities the local
	 * player has bought.
	 */
	export function getSlots(): AbilitySlot[] {
		const now      = Date.now()
		const left     = Math.max(0, pulseReadyAt - now)
		const duration = Math.max(1, pulseReadyAt - lastPulseAt)
		const mortar   = Mortar.getSlot()
		const slots    : AbilitySlot[] = []
		if (BubbleField.localOwns('pulse')) {
			slots.push({
				id         : 'pulse',
				key        : '',
				label      : 'Auto pulse',
				icon       : 'echo-ripples',
				readiness  : left === 0 ? 1 : 1 - left / duration,
				secondsLeft: Math.ceil(left / 1000),
			})
		}
		if (BubbleField.localOwns('mortar')) {
			slots.push({
				id         : 'mortar',
				key        : 'F',
				label      : mortar.aiming ? 'Click to fire' : 'Zoop',
				icon       : 'mortar',
				readiness  : mortar.readiness,
				secondsLeft: mortar.secondsLeft,
			})
		}
		return slots
	}


	// MARK: trackOffer
	/**
	 * Notes when the upgrade cards appeared, and restarts that clock after
	 * each pick, so `getUpgradeOffer` can flag cards left unpicked.
	 */
	function trackOffer(): void {
		const points = BubbleField.getLocalUnspentPoints()
		if (points <= 0) {
			offerSince = 0
		} else if (offerSince === 0 || points < offerPoints || pendingChoice !== null || pick !== null) {
			offerSince = Date.now()
		}
		offerPoints = points
	}


	// MARK: holdPresentation
	/**
	 * Freezes the pick animation and the unpicked-card clock while a
	 * cinematic or a reward popup has the screen, then carries on from
	 * the same moment.
	 */
	function holdPresentation(): void {
		const allowed = ScreenStage.allowsNotices()
		const now     = Date.now()

		if (pick !== null && !allowed) {
			if (pickHeldAt === 0) pickHeldAt = now
		} else if (pickHeldAt !== 0) {
			if (pick !== null) pick.startedAt += now - pickHeldAt
			pickHeldAt = 0
		}

		const offering = offerSince > 0 && pick === null && pendingChoice === null
		if (offering && !allowed) {
			if (offerHeldAt === 0) offerHeldAt = now
		} else if (offerHeldAt !== 0) {
			if (offerSince > 0) offerSince += now - offerHeldAt
			offerHeldAt = 0
		}
	}


	// MARK: offerShownMs
	/** Ms the upgrade cards have been on screen, skipping time a cinematic or reward held the screen. */
	function offerShownMs(now: number): number {
		if (offerSince <= 0) return 0
		const held = offerHeldAt === 0 ? 0 : now - offerHeldAt
		return Math.max(0, now - offerSince - held)
	}


	// MARK: pickElapsed
	/** Ms the pick animation has been on screen, skipping time the screen was held. */
	function pickElapsed(now: number): number {
		if (pick === null) return 0
		const held = pickHeldAt === 0 ? 0 : now - pickHeldAt
		return now - pick.startedAt - held
	}


	// MARK: update
	function update(): void {
		settleChoice()
		holdPresentation()
		trackOffer()
		if (pick !== null && pickHeldAt === 0 && pickElapsed(Date.now()) >= PickTiming.END) pick = null

		const stats = BubbleField.getLocalStats()
		if (stats.jogSpeed !== appliedJog) applySpeed(stats)

		// The pulse fires itself when ready, with room in the pack and a pop in reach
		if (BubbleField.localOwns('pulse') && Date.now() >= pulseReadyAt && BubbleField.getLocalRoom() > 0 && BubbleField.anyLandedWithin(stats.pulseRadius)) {
			tryPulse()
		}

		if (!ScreenStage.allowsNotices()) return

		for (let i = 0; i < CHOICE_ACTIONS.length; i++) {
			if (!inputSystem.isTriggered(CHOICE_ACTIONS[i], PointerEventType.PET_DOWN)) continue
			const option = getUpgradeOffer().options[i]
			if (option) chooseUpgrade(option.upgrade.id)
		}
	}


	// MARK: applySpeed
	function applySpeed(stats: PlayerStats): void {
		appliedJog = stats.jogSpeed
		AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, {
			jogSpeed: stats.jogSpeed,
			runSpeed: stats.runSpeed,
		})
		console.log('PlayerAbilities: applySpeed: jog', stats.jogSpeed, 'run', stats.runSpeed)
	}


	// MARK: tryPulse
	function tryPulse(): void {
		const now = Date.now()
		if (now < pulseReadyAt) return

		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player) return

		const stats  = BubbleField.getLocalStats()
		lastPulseAt  = now
		pulseReadyAt = now + stats.pulseCooldownMs

		const caught = BubbleField.pulse(stats.pulseRadius)
		showWave(player.position.y, stats.pickupDiameter, stats.pulseRadius)
		console.log('PlayerAbilities: tryPulse: caught', caught, 'radius', stats.pulseRadius)
	}


	// MARK: showWave
	/**
	 * The pickup ring swelling out to the pulse radius at the speed pops are
	 * pulled at, then settling back. Parented to the player so it moves with
	 * them, like their own pickup ring.
	 */
	function showWave(
		playerY       : number,
		pickupDiameter: number,
		radius        : number
	): void {
		if (waveEntity === null) {
			waveEntity = engine.addEntity()
			Transform.create(waveEntity, { rotation: RING_ROTATION, scale: HIDDEN_SCALE })
			MeshRenderer.setPlane(waveEntity)
			applyRingMaterial(waveEntity, WAVE_COLOR, 2)
		}

		const start    = Math.max(0.1, Math.min(pickupDiameter, radius * 2))
		const diameter = radius * 2
		const duration = Math.max(1, ((radius - start / 2) / BS.PULSE_WAVE_SPEED) * 1000) + 120
		const entity   = waveEntity

		const transform = Transform.getMutable(entity)
		transform.parent   = engine.PlayerEntity
		transform.position = Vector3.create(0, WAVE_Y - playerY, 0)
		Tween.createOrReplace(entity, {
			mode          : Tween.Mode.Scale({ start: Vector3.create(start, start, 1), end: Vector3.create(diameter, diameter, 1) }),
			duration,
			easingFunction: EasingFunction.EF_LINEAR,
			currentTime   : 0,
			playing       : true,
		})

		// Settle back to the pickup ring, then hide. The cooldown is far longer, so waves never overlap
		timers.setTimeout(() => {
			Tween.createOrReplace(entity, {
				mode          : Tween.Mode.Scale({ start: Vector3.create(diameter, diameter, 1), end: Vector3.create(start, start, 1) }),
				duration      : WAVE_SETTLE_MS,
				easingFunction: EasingFunction.EF_EASEINQUAD,
				currentTime   : 0,
				playing       : true,
			})
		}, duration)
		timers.setTimeout(() => {
			Tween.deleteFrom(entity)
			Transform.getMutable(entity).scale = HIDDEN_SCALE
		}, duration + WAVE_SETTLE_MS + 40)
	}
}
