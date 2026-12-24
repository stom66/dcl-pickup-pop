import { engine, InputAction, pointerEventsSystem, TextShape } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'

import { ShopSettings, TANK_RANGE_SPOT } from 'src/shared/shop'
import { sumCounts } from 'src/shared/tanks'
import { canUpgrade, getDepositRangeCost, getUpgrade, getUpgradedStats, UpgradeId } from 'src/shared/upgrades'
import { formatNumber } from 'src/shared/utils/formatNumber'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { createShopComputer, getComputerScreenPosition, setComputerScreenColor, setShopComputerVisible, ShopComputer } from 'src/client/bubbles/computerScreen'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenParticles } from 'src/client/ui/screenParticles'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


// MARK: Vars
const SCREEN_COLOR = Color4.fromHexString('#5cffb0ff')
const HINT_COLOR   = Color4.fromHexString('#ff4d4dff')
const SCREEN_GLOW  = 1.2


/**
 * The tank range computer in the shop's UPGRADES bay. Each rank widens how
 * far from a tank's wall walking onto its pad banks pops; ranks cost pops
 * from the backpack, and the server checks the distance, cap and cost.
 */
export namespace TankRangeShop {

	let computer: ShopComputer | null = null
	let shown   = ''
	let visible = true
	let didInit = false


	// MARK: init
	/**
	 * Builds the computer and starts the label system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		computer = createShopComputer(TANK_RANGE_SPOT, SCREEN_COLOR)
		setComputerScreenColor(computer, SCREEN_COLOR, SCREEN_GLOW)
		setVisible(false)
		engine.addSystem(update, undefined, 'TankRangeShop.update')
	}


	// MARK: setVisible
	/**
	 * Shows or hides the tank-range computer for the local player.
	 */
	export function setVisible(shown: boolean): void {
		if (computer === null || visible === shown) return
		visible = shown
		setShopComputerVisible(computer, shown)
	}


	// MARK: update
	/** Shows the local player's next rank and price. Writes only on change. */
	function update(): void {
		if (computer === null || !visible) return

		const text = labelText()
		if (text === shown) return
		shown = text
		TextShape.getMutable(computer.label).text = text
		pointerEventsSystem.onPointerDown(
			{
				entity: computer.model,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : text.replace(/\n/g, '  ·  '),
					maxDistance : ShopSettings.RANGE,
					showFeedback: true,
				},
			},
			() => { if (!ScreenStage.isCinematic()) tryUpgrade() }
		)
	}


	// MARK: labelText
	function labelText(): string {
		const upgrade = getUpgrade(UpgradeId.DEPOSIT_RANGE)
		const ranks   = BubbleField.getRanks(getLocalUserId())
		const rank    = ranks[UpgradeId.DEPOSIT_RANGE]
		const max     = upgrade?.maxRank ?? 0
		const stats   = BubbleField.getLocalStats()

		if (!canUpgrade(ranks, UpgradeId.DEPOSIT_RANGE)) return `TANK RANGE\n${formatNumber(stats.depositRange, 1)}m\nmaxed`

		const next = getUpgradedStats(stats.level, ranks, stats.reachBonus, UpgradeId.DEPOSIT_RANGE)
		return `TANK RANGE ${formatNumber(rank + 1)} / ${formatNumber(max)}\n${formatNumber(stats.depositRange, 1)}m > ${formatNumber(next.depositRange, 1)}m\n${formatNumber(getDepositRangeCost(rank))} pops`
	}


	// MARK: tryUpgrade
	/** Asks the server for the next tank range rank, or explains why not. */
	function tryUpgrade(): void {
		if (computer === null) return

		const ranks = BubbleField.getRanks(getLocalUserId())
		if (!canUpgrade(ranks, UpgradeId.DEPOSIT_RANGE)) {
			Tanks.showHint('Your tank range is as long as it gets', HINT_COLOR)
			return
		}

		const rank    = ranks[UpgradeId.DEPOSIT_RANGE]
		const cost    = getDepositRangeCost(rank)
		const carried = sumCounts(BubbleField.getCarried(getLocalUserId()))
		if (carried < cost) {
			Tanks.showHint(`That upgrade costs ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		const stats = BubbleField.getLocalStats()
		const next  = getUpgradedStats(stats.level, ranks, stats.reachBonus, UpgradeId.DEPOSIT_RANGE)
		ClientMessaging.requestTanksRangeUpgrade()
		ScreenParticles.spendTo(getComputerScreenPosition(computer), cost)
		Tanks.showHint(`Tank range is now ${formatNumber(next.depositRange, 1)}m`, SCREEN_COLOR)
	}
}
