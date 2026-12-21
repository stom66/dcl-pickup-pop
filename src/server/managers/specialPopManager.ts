import { engine } from "@dcl/sdk/ecs"

import { AdminSettings } from "src/shared/admin"
import { BubbleSettings as BS, clampX, clampZ, getCloudPosition, getLevelInfo } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { SharedSpecialPops } from "src/shared/components/definitions/shared.specialPops"
import { PlayerStatsEnum } from "src/shared/metrics/playerStats"
import { MessageType, net, stampSentAt } from "src/shared/net"
import { clampUnlocked } from "src/shared/progression"
import { getRainFallDuration, getReindeerDropPose } from "src/shared/reindeer"
import { CHRISTMAS_REINDEER } from "src/shared/settings"
import { LUCKY_REWARDS, LuckyReward, SpecialPopKind, SpecialPopSettings as SP } from "src/shared/specialPops"
import { avoidTanks } from "src/shared/tanks"
import { normalizeUserId } from "src/shared/utils/userId"

import { BoostManager } from "src/server/managers/boostManager"
import { BubbleManager } from "src/server/managers/bubbleManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"
import { findPlayerPosition } from "src/server/utils/playerPosition"


type SpecialPop = {
	id        : number
	kind      : SpecialPopKind
	x         : number
	z         : number
	landAt    : number
	expiresAt : number
	collectors: Set<string>
}


/**
 * Golden and lucky pops (`src/shared/specialPops.ts`). Each kind falls on
 * its own random timer from a random raining cloud, while anyone is in
 * the scene. Every player can collect each one once, so they are worth
 * racing to but never taken from someone. The live list is on the synced
 * `SharedSpecialPops` component; who has collected what stays on the server.
 */
export namespace SpecialPopManager {

	const live   : SpecialPop[] = []
	const nextAt = new Map<SpecialPopKind, number>()
	/** Server time an admin rush of each kind ends. */
	const rushUntil = new Map<SpecialPopKind, number>()
	let nextId   = 1
	let elapsed  = 0


	// MARK: init
	export function init(): void {
		const now = Date.now()
		nextAt.set(SpecialPopKind.GOLDEN, now + randomGap(SP.GOLDEN_GAP_S))
		nextAt.set(SpecialPopKind.LUCKY, now + randomGap(SP.LUCKY_GAP_S))
		engine.addSystem(tick, undefined, 'SpecialPopManager.tick')
	}


	// MARK: randomGap
	function randomGap(range: readonly number[]): number {
		return (range[0] + Math.random() * (range[1] - range[0])) * 1000
	}


	// MARK: nextGap
	/** Wait before the next pop of `kind`, shorter while an admin rush runs. */
	function nextGap(
		kind: SpecialPopKind,
		now : number
	): number {
		const gap = randomGap(kind === SpecialPopKind.GOLDEN ? SP.GOLDEN_GAP_S : SP.LUCKY_GAP_S)
		return (rushUntil.get(kind) ?? 0) > now ? gap / AdminSettings.RUSH_MULTIPLIER : gap
	}


	// MARK: startRush
	/**
	 * Admin: `kind` pops fall `RUSH_MULTIPLIER` times as often for
	 * `RUSH_MS` (a running rush restarts). The next one is brought forward.
	 */
	export function startRush(kind: SpecialPopKind): void {
		const now = Date.now()
		rushUntil.set(kind, now + AdminSettings.RUSH_MS)
		nextAt.set(kind, Math.min(nextAt.get(kind) ?? now, now + nextGap(kind, now)))
		console.log('SpecialPopManager: startRush:', kind, 'until', now + AdminSettings.RUSH_MS)
	}


	// MARK: tick
	function tick(dt: number): void {
		elapsed += dt
		if (elapsed < 0.5) return
		elapsed = 0

		const now     = Date.now()
		const before  = live.length
		for (let i = live.length - 1; i >= 0; i--) {
			if (live[i].expiresAt <= now) live.splice(i, 1)
		}
		let changed = live.length !== before

		const anyone = engine.getEntitiesWith(PlayerBubbleStats)[Symbol.iterator]().next().done !== true
		for (const kind of [SpecialPopKind.GOLDEN, SpecialPopKind.LUCKY]) {
			if ((nextAt.get(kind) ?? 0) > now) continue
			nextAt.set(kind, now + nextGap(kind, now))
			if (!anyone || live.length >= SP.MAX_ACTIVE) continue
			spawn(kind, now)
			changed = true
		}

		if (changed) publish()
	}


	// MARK: spawn
	/**
	 * Drops one special pop under a random raining cloud.
	 */
	export function spawn(
		kind: SpecialPopKind,
		now : number = Date.now()
	): void {
		const color  = Math.floor(Math.random() * BubbleManager.getActiveColors())
		const cloud  = CHRISTMAS_REINDEER ? getReindeerDropPose(color, now) : getCloudPosition(color, now)
		const angle  = Math.random() * Math.PI * 2
		const radius = CHRISTMAS_REINDEER ? 0 : Math.sqrt(Math.random()) * BS.CLOUD_DROP_RADIUS
		const point  = avoidTanks(clampX(cloud.x + Math.cos(angle) * radius), clampZ(cloud.z + Math.sin(angle) * radius))
		const landAt = now + getRainFallDuration()

		live.push({ id: nextId++, kind, x: point.x, z: point.z, landAt, expiresAt: landAt + SP.LIFETIME_S * 1000, collectors: new Set() })
		console.log('SpecialPopManager: spawn:', kind, point.x.toFixed(1), point.z.toFixed(1))
		publish()
	}


	// MARK: publish
	function publish(): void {
		ComponentStore.createOrReplace(SharedSpecialPops, {
			pops: live.map(({ id, kind, x, z, landAt, expiresAt }) => ({ id, kind, x, z, landAt, expiresAt })),
		})
	}


	// MARK: collect
	/**
	 * A player reached a special pop: checks it has landed, is in reach
	 * (skipped when the server has no transform for them) and is not
	 * already theirs, then gives its reward.
	 */
	export function collect(
		userId: string,
		id    : number
	): void {
		const key = normalizeUserId(userId)
		const pop = live.find((entry) => entry.id === id)
		if (!key || !pop || pop.collectors.has(key)) return
		if (!BubbleManager.isProgressReady(userId)) return

		const now = Date.now()
		if (now < pop.landAt - 300 || now >= pop.expiresAt) return

		const position = findPlayerPosition(userId)
		if (position !== null) {
			const reach = BubbleManager.getPickupReach(userId) + SP.SIZE + SP.COLLECT_TOLERANCE
			const dx    = position.x - pop.x
			const dz    = position.z - pop.z
			if (dx * dx + dz * dz > reach * reach) {
				console.log('SpecialPopManager: collect: rejected, too far', userId, id)
				return
			}
		}

		pop.collectors.add(key)
		const target = getLevelInfo(ScoreBoard.getScore(userId)).levelTarget
		let reward   = ''
		let xp       = 0
		let pops     = 0

		if (pop.kind === SpecialPopKind.GOLDEN) {
			xp = Math.round(target * SP.GOLDEN_XP_SHARE)
			const newest = clampUnlocked(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.unlockedColors) - 1
			pops = BubbleManager.addCarried(userId, newest, SP.GOLDEN_POPS)
		} else {
			const lucky = LUCKY_REWARDS[Math.floor(Math.random() * LUCKY_REWARDS.length)]
			reward = lucky
			if (lucky === LuckyReward.DOUBLE_XP) BoostManager.start(userId, 'xp')
			if (lucky === LuckyReward.DOUBLE_POPS) BoostManager.start(userId, 'pops')
			if (lucky === LuckyReward.XP_BURST) xp = Math.round(target * SP.LUCKY_XP_SHARE)
		}
		if (xp > 0) BubbleManager.grantXp(userId, xp)

		PlayerStatsTracker.increment(userId, pop.kind === SpecialPopKind.GOLDEN ? PlayerStatsEnum.POPS_GOLDEN : PlayerStatsEnum.POPS_LUCKY)

		void net.send(MessageType.NOTIFY_SPECIAL_POP_COLLECTED, stampSentAt({ userId, id, kind: pop.kind, reward, xp, pops }))
		console.log('SpecialPopManager: collect:', userId, pop.kind, reward, 'xp', xp, 'pops', pops)
	}
}
