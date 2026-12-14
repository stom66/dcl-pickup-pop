import { AvatarLocomotionSettings, EasingFunction, engine, Entity, InputAction, inputSystem, MeshRenderer, PointerEventType, Transform, Tween } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { getOfferedUpgrades, getUpgradedStats, PlayerStats, UpgradeDefinition, UpgradeId } from 'src/shared/upgrades'
import { timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Mortar } from 'src/client/bubbles/mortar'
import { applyRingMaterial, RING_ROTATION } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { ClientMessaging } from 'src/client/clientMessaging'


// MARK: Vars
const WAVE_COLOR       = Color4.fromHexString('#bff4ffff')
const WAVE_Y           = BS.FLOOR_Y + 0.06
const HIDDEN_SCALE     = Vector3.create(0, 0, 0)
const CHOICE_RETRY_MS   = 1000
const CHOICE_GIVE_UP_MS = 8000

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
		if (points <= 0) return { points: 0, options: [], waiting: false }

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
				after : upgrade.format(getUpgradedStats(stats.level, ranks, bonus, upgrade.id)),
			}))

		return { points, options, waiting: pendingChoice !== null }
	}


	// MARK: chooseUpgrade
	/**
	 * Asks the server to spend a point on `id`. The request is sent again
	 * until that rank increases, so a dropped message or a session that is
	 * still loading does not swallow the pick. Ignored while an earlier
	 * pick is still pending.
	 */
	export function chooseUpgrade(id: UpgradeId): void {
		if (pendingChoice !== null || BubbleField.getLocalUnspentPoints() <= 0) return

		const userId = getPlayer()?.userId
		pendingChoice   = id
		pendingRank     = BubbleField.getRanks(userId)[id] ?? 0
		choiceToken     = choiceToken >= 0x7ffffffe ? 1 : choiceToken + 1
		choiceStartedAt = Date.now()
		sendChoice()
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
			PopAudio.playChime()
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


	// MARK: update
	function update(): void {
		settleChoice()

		const stats = BubbleField.getLocalStats()
		if (stats.jogSpeed !== appliedJog) applySpeed(stats)

		// The pulse fires itself when ready, with room in the pack and a pop in reach
		if (BubbleField.localOwns('pulse') && Date.now() >= pulseReadyAt && BubbleField.getLocalRoom() > 0 && BubbleField.anyLandedWithin(stats.pulseRadius)) {
			tryPulse()
		}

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
		showWave(player.position.x, player.position.z, stats.pulseRadius)
		console.log('PlayerAbilities: tryPulse: caught', caught, 'radius', stats.pulseRadius)
	}


	// MARK: showWave
	/** Expanding ring that matches the speed bubbles are pulled at. */
	function showWave(
		x     : number,
		z     : number,
		radius: number
	): void {
		if (waveEntity === null) {
			waveEntity = engine.addEntity()
			Transform.create(waveEntity, { rotation: RING_ROTATION, scale: HIDDEN_SCALE })
			MeshRenderer.setPlane(waveEntity)
			applyRingMaterial(waveEntity, WAVE_COLOR, 2)
		}

		const diameter = radius * 2
		const duration = (radius / BS.PULSE_WAVE_SPEED) * 1000 + 120

		Transform.getMutable(waveEntity).position = Vector3.create(x, WAVE_Y, z)
		Tween.createOrReplace(waveEntity, {
			mode          : Tween.Mode.Scale({ start: Vector3.create(1, 1, 1), end: Vector3.create(diameter, diameter, 1) }),
			duration,
			easingFunction: EasingFunction.EF_LINEAR,
			currentTime   : 0,
			playing       : true,
		})

		// The cooldown is far longer than the wave, so waves never overlap
		const entity = waveEntity
		timers.setTimeout(() => {
			Tween.deleteFrom(entity)
			Transform.getMutable(entity).scale = HIDDEN_SCALE
		}, duration + 80)
	}
}
