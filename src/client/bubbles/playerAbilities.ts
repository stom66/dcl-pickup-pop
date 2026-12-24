import { AvatarLocomotionSettings, engine, InputAction, inputSystem, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { emitConfetti, getScreenCenter, ParticleHostLayer } from '@stom66/dcl-ui-component-kit'

import { BoostKind } from 'src/shared/boosts'
import { SpecialPopSettings } from 'src/shared/specialPops'
import { createEmptyRanks, getOfferedUpgrades, getPlayerStats, getUpgradedStats, PlayerStats, UpgradeDefinition, UpgradeId, UpgradeRanks } from 'src/shared/upgrades'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Mortar } from 'src/client/bubbles/mortar'
import { PickupRings } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


// MARK: Vars
const CHOICE_RETRY_MS   = 1000
const CHOICE_GIVE_UP_MS = 8000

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
}


/** The cards as they were when one was picked, while the pick animation plays. */
export type UpgradePick = {
	options  : UpgradeOption[]
	chosen   : UpgradeId
	elapsedMs: number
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
 * upgrade ranks (see `src/shared/upgrades.ts`); run speed, doubled while a
 * speed pop's boost runs, is applied with `AvatarLocomotionSettings`,
 * which only affects the local player inside the scene. The pulse fires by
 * itself when off cooldown and pulls in pops from a wider circle; the server
 * checks the same radius and cooldown. The mortar (F) lives in `Mortar`.
 */
export namespace PlayerAbilities {

	export const PULSE_ICON = 'echo-ripples'

	let appliedJog      = 0
	let pulseReadyAt    = 0
	let lastPulseAt     = 0
	let wasIced         = false
	let pendingChoice   : UpgradeId | null = null
	let pendingRank     = 0
	let choiceToken     = 0
	let choiceStartedAt = 0
	let choiceSentAt    = 0
	let pick            : { options: UpgradeOption[], chosen: UpgradeId, startedAt: number } | null = null
	let pickHeldAt      = 0
	/** Debug preview of the level-up cards; a pick is not sent. */
	let previewing      = false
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


	// MARK: canShowAbilityHint
	/** Keep shop hints clear of upgrade choices and the chosen card. */
	export function canShowAbilityHint(): boolean {
		return ScreenStage.allowsNotices() && BubbleField.getLocalUnspentPoints() === 0 && getUpgradePick() === null
	}


	// MARK: previewUpgradeOffer
	/**
	 * Shows the level-up cards without a point to spend. Picking one plays
	 * the pick animation and sends nothing. Does nothing when real cards
	 * are already up.
	 */
	export function previewUpgradeOffer(): void {
		previewing = !hasRealOffer()
	}


	// MARK: getOwnOptions
	/** The upgrades the local player's own ranks leave open. Empty once all are maxed. */
	function getOwnOptions(): UpgradeOption[] {
		const ranks = BubbleField.getRanks(getLocalUserId())
		return buildOptions(ranks, getOfferedUpgrades(ranks, BubbleField.localOwns('pulse'), BubbleField.localOwns('mortar')), getUnboostedStats(ranks))
	}


	// MARK: getPreviewOptions
	/** Cards for a preview: the player's own, or a new player's when theirs are all maxed. */
	function getPreviewOptions(): UpgradeOption[] {
		const own = getOwnOptions()
		if (own.length > 0) return own
		const ranks = createEmptyRanks()
		return buildOptions(ranks, getOfferedUpgrades(ranks, true, true), getUnboostedStats(ranks))
	}


	// MARK: getUnboostedStats
	/** The local player's stats at `ranks` without special pop boosts, so a card's before and after compare like with like. */
	function getUnboostedStats(ranks: UpgradeRanks): PlayerStats {
		const userId = getLocalUserId()
		return getPlayerStats(BubbleField.getLocalStats().level, ranks, BubbleField.getReachBonus(userId), BubbleField.getPerks(userId))
	}


	// MARK: buildOptions
	/** A card per upgrade, with its key and the stat before and after. */
	function buildOptions(
		ranks   : UpgradeRanks,
		upgrades: UpgradeDefinition[],
		stats   : PlayerStats
	): UpgradeOption[] {
		const userId = getLocalUserId()
		const bonus  = BubbleField.getReachBonus(userId)
		const perks  = BubbleField.getPerks(userId)
		return upgrades.map((upgrade, index) => ({
			upgrade,
			key   : CHOICE_KEYS[index] ?? '',
			rank  : ranks[upgrade.id],
			before: upgrade.format(stats),
			after : upgrade.format(getUpgradedStats(stats.level, ranks, bonus, upgrade.id, perks)),
		}))
	}


	// MARK: hasRealOffer
	/** True when the player has a point and an upgrade left to spend it on. */
	function hasRealOffer(): boolean {
		return BubbleField.getLocalUnspentPoints() > 0 && getOwnOptions().length > 0
	}


	// MARK: getUpgradeOffer
	/**
	 * Upgrades the local player can pick now, one per unmaxed upgrade, with
	 * the stat before and after. Empty when there are no points to spend.
	 */
	export function getUpgradeOffer(): UpgradeOffer {
		const points  = BubbleField.getLocalUnspentPoints()
		const waiting = pendingChoice !== null
		const options = points > 0 ? getOwnOptions() : []
		if (options.length > 0) return { points, options, waiting }
		if (previewing) return { points: 1, options: getPreviewOptions(), waiting }
		return { points, options, waiting }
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
		if (pendingChoice !== null || pick !== null) return

		const isReal = hasRealOffer()
		if (!isReal && !previewing) return

		const options = getUpgradeOffer().options
		const now     = Date.now()
		previewing = false
		pick = { options, chosen: id, startedAt: now }
		PopAudio.playUpgrade()
		emitConfetti(
			upgradeConfettiHost.sim,
			getScreenCenter(),
			{ count: PICK_CONFETTI, coneDeg: PICK_CONFETTI_CONE },
		)
		if (!isReal) return

		const userId = getLocalUserId()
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
		return { options: pick.options, chosen: pick.chosen, elapsedMs }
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

		const userId = getLocalUserId()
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
				icon       : PULSE_ICON,
				readiness  : left === 0 ? 1 : 1 - left / duration,
				secondsLeft: Math.ceil(left / 1000),
			})
		}
		if (BubbleField.localOwns('mortar')) {
			slots.push({
				id         : 'mortar',
				key        : 'F',
				label      : 'Zoop',
				icon       : Mortar.ICON,
				readiness  : mortar.readiness,
				secondsLeft: mortar.secondsLeft,
			})
		}
		return slots
	}


	// MARK: holdPresentation
	/** Pause the pick animation during cinematics and reward popups. */
	function holdPresentation(): void {
		const allowed = ScreenStage.allowsNotices()
		const now     = Date.now()

		if (pick !== null && !allowed) {
			if (pickHeldAt === 0) pickHeldAt = now
		} else if (pickHeldAt !== 0) {
			if (pick !== null) pick.startedAt += now - pickHeldAt
			pickHeldAt = 0
		}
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
		if (pick !== null && pickHeldAt === 0 && pickElapsed(Date.now()) >= PickTiming.END) pick = null

		const stats = BubbleField.getLocalStats()
		const boost = BubbleField.hasBoost(getLocalUserId(), BoostKind.SPEED) ? SpecialPopSettings.BOOST_MULTIPLIER : 1
		if (stats.jogSpeed * boost !== appliedJog) applySpeed(stats, boost)
		cutCooldowns()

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


	// MARK: cutCooldowns
	/**
	 * As an ice pop starts, shortens the cooldowns already running. Ones that
	 * begin while it runs are short from the start (`getBoostedStats`).
	 */
	function cutCooldowns(): void {
		const iced = BubbleField.hasBoost(getLocalUserId(), BoostKind.ICE)
		if (iced && !wasIced) {
			const now = Date.now()
			if (pulseReadyAt > now) pulseReadyAt = now + (pulseReadyAt - now) * SpecialPopSettings.ICE_COOLDOWN_SHARE
			Mortar.scaleCooldown(SpecialPopSettings.ICE_COOLDOWN_SHARE)
		}
		wasIced = iced
	}


	// MARK: applySpeed
	function applySpeed(
		stats: PlayerStats,
		boost: number
	): void {
		appliedJog = stats.jogSpeed * boost
		AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, {
			jogSpeed: stats.jogSpeed * boost,
			runSpeed: stats.runSpeed * boost,
		})
		console.log('PlayerAbilities: applySpeed: jog', stats.jogSpeed, 'run', stats.runSpeed, 'boost', boost)
	}


	// MARK: tryPulse
	function tryPulse(): void {
		const now = Date.now()
		if (now < pulseReadyAt) return

		if (!Transform.has(engine.PlayerEntity)) return

		const stats  = BubbleField.getLocalStats()
		lastPulseAt  = now
		pulseReadyAt = now + stats.pulseCooldownMs

		const caught = BubbleField.pulse(stats.pulseRadius)
		PickupRings.pulse(stats.pulseRadius)
		PopAudio.playPulse()
		console.log('PlayerAbilities: tryPulse: caught', caught, 'radius', stats.pulseRadius)
	}
}
