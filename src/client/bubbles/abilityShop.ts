import { engine, InputAction, pointerEventsSystem, TextShape } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'

import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { AbilityId, getAbilityCost, getMortarDurationMs, getMortarUpgradeCost, getZoopDistance, MortarSettings as MS } from 'src/shared/gadgets'
import { ABILITY_SPOTS, ShopSettings } from 'src/shared/shop'
import { sumCounts } from 'src/shared/tanks'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { createShopComputer, getComputerScreenPosition, setComputerScreenColor, setShopComputerVisible, ShopComputer } from 'src/client/bubbles/computerScreen'
import { Mortar } from 'src/client/bubbles/mortar'
import { PlayerAbilities } from 'src/client/bubbles/playerAbilities'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


type ShopView = {
	id      : AbilityId
	computer: ShopComputer
	shown   : string
}


// MARK: Vars
const HINT_COLOR   = Color4.fromHexString('#ff4d4dff')
const OK_COLOR     = Color4.fromHexString('#ffd257ff')
const OWNED_GLOW   = 0.4
const FOR_SALE     = 1.2
const COLORS: Record<AbilityId, Color4> = {
	pulse : Color4.fromHexString('#7fe7ffff'),
	mortar: Color4.fromHexString('#ff7a3dff'),
}
const NAMES: Record<AbilityId, string> = {
	pulse : 'Auto pulse',
	mortar: 'Zoop',
}


/**
 * The ability computers on the shop's north wall: one sells Auto pulse,
 * the other Zoop and then its distance ranks (each lengthens the ring's life). Prices come from the
 * backpack; the server checks the distance, ownership and the cost.
 */
export namespace AbilityShop {

	const views: ShopView[] = []
	let visible = true
	let didInit = false


	// MARK: init
	/**
	 * Builds the computers and starts the label system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		views.push(createShop('pulse'))
		views.push(createShop('mortar'))
		setVisible(false)
		engine.addSystem(update, undefined, 'AbilityShop.update')
	}


	// MARK: setVisible
	/**
	 * Shows or hides both ability computers for the local player.
	 */
	export function setVisible(shown: boolean): void {
		if (visible === shown) return
		visible = shown
		for (const view of views) setShopComputerVisible(view.computer, shown)
	}


	// MARK: update
	function update(): void {
		if (!visible) return
		for (const view of views) {
			const text = labelFor(view.id)
			if (text === view.shown) continue
			view.shown = text
			TextShape.getMutable(view.computer.label).text = text
			const owned = BubbleField.localOwns(view.id)
			setComputerScreenColor(view.computer, COLORS[view.id], owned && view.id === 'pulse' ? OWNED_GLOW : FOR_SALE)
			bind(view, text.replace(/\n/g, '  ·  '))
		}
	}


	// MARK: createShop
	function createShop(id: AbilityId): ShopView {
		const icon = id === 'pulse' ? PlayerAbilities.PULSE_ICON : Mortar.ICON
		return { id, computer: createShopComputer(ABILITY_SPOTS[id], COLORS[id], icon), shown: '' }
	}


	// MARK: bind
	function bind(
		view : ShopView,
		hover: string
	): void {
		pointerEventsSystem.onPointerDown(
			{
				entity: view.computer.model,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : hover,
					maxDistance : ShopSettings.RANGE,
					showFeedback: true,
				},
			},
			() => { if (!ScreenStage.isCinematic()) use(view.id) }
		)
	}


	// MARK: use
	function use(id: AbilityId): void {
		if (id === 'mortar' && BubbleField.localOwns('mortar')) tryMortar()
		else tryAbility(id)
	}


	// MARK: tryAbility
	function tryAbility(id: AbilityId): void {
		const name = NAMES[id]
		if (BubbleField.localOwns(id)) {
			Tanks.showHint(`You already have ${name}`, HINT_COLOR)
			return
		}

		const cost    = getAbilityCost(id)
		const carried = carriedPops()
		if (carried < cost) {
			Tanks.showHint(`${name} costs ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestAbilitiesBuy(id)
		spendAt(id, cost)
		Tanks.showHint(id === 'pulse' ? 'Auto pulse bought! It pulls in nearby pops by itself' : 'Zoop bought! Press F to fire straight ahead', OK_COLOR)
	}


	// MARK: tryMortar
	function tryMortar(): void {
		const rank = mortarRank()
		if (rank >= MS.MAX_DURATION_RANK) {
			Tanks.showHint('Zoop distance is maxed', HINT_COLOR)
			return
		}

		const cost    = getMortarUpgradeCost(rank)
		const carried = carriedPops()
		if (carried < cost) {
			Tanks.showHint(`That upgrade costs ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestMortarUpgrade()
		spendAt('mortar', cost)
		Tanks.showHint(`Zoop now reaches ${metres(rank + 1)}`, OK_COLOR)
	}


	// MARK: labelFor
	function labelFor(id: AbilityId): string {
		if (id === 'pulse') return BubbleField.localOwns('pulse') ? 'AUTO PULSE\nowned' : `AUTO PULSE\n${formatNumber(getAbilityCost('pulse'))} pops`
		if (!BubbleField.localOwns('mortar')) return `ZOOP\n${formatNumber(getAbilityCost('mortar'))} pops`

		const rank = mortarRank()
		const now  = metres(rank)
		if (rank >= MS.MAX_DURATION_RANK) return `ZOOP DISTANCE\n${now}\nmaxed`
		const next = metres(rank + 1)
		return `ZOOP DISTANCE\n${now} > ${next}\n${formatNumber(getMortarUpgradeCost(rank))} pops`
	}


	// MARK: mortarRank
	function mortarRank(): number {
		const userId = getLocalUserId()
		if (!userId) return 0
		return ComponentStore.getOrNull(PlayerBubbleStats, userId)?.mortarCooldownRank ?? 0
	}


	// MARK: spendAt
	/** Pops fly from the backpack bar into the computer that sells `id`. */
	function spendAt(
		id  : AbilityId,
		cost: number
	): void {
		const view = views.find((entry) => entry.id === id)
		if (view) ScreenParticles.spendTo(getComputerScreenPosition(view.computer), cost)
	}


	// MARK: carriedPops
	function carriedPops(): number {
		return sumCounts(BubbleField.getCarried(getLocalUserId()))
	}


	// MARK: seconds
	/** How far a Zoop travels at distance rank `rank` and the local run speed. */
	function metres(rank: number): string {
		const speed = BubbleField.getLocalStats().runSpeed * MS.SPEED_MULTIPLIER
		return `${Math.round(getZoopDistance(speed, getMortarDurationMs(rank), Infinity))}m`
	}
}
