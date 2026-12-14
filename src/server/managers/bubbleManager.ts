import { engine } from "@dcl/sdk/ecs"

import { BubbleSettings as BS, clampToPlayArea, getCloudPosition, getExtraCloudPosition, getLevelInfo, getSpawnStaggerMs, packPosition, POP_COLORS, unpackColor, unpackX, unpackZ } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { SharedBubbleField } from "src/shared/components/definitions/shared.bubbleField"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { SharedWeather } from "src/shared/components/definitions/shared.weather"
import { getMortarCooldownMs, getMortarUpgradeCost, MortarSettings } from "src/shared/gadgets"
import { MessageType, net, stampSentAt } from "src/shared/net"
import { clampUnlocked, getColorSpawnRate, getObjective, ProgressionSettings } from "src/shared/progression"
import { avoidTanks, getTankPosition, isNearTank, sumCounts, TankSettings } from "src/shared/tanks"
import { canUpgrade, getPlayerStats, getUnspentPoints, getUpgrade, PlayerStats, RANK_FIELDS, readRanks, UpgradeId, UpgradeSettings } from "src/shared/upgrades"
import { normalizeUserId } from "src/shared/utils/userId"
import { activeExtraUntil, getEffectiveSpawnRate, isNearStand, perCloudRate, WeatherSettings } from "src/shared/weather"

import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { findPlayerPosition } from "src/server/utils/playerPosition"


type Bubble = {
	packed: number
	landAt: number
}


type PendingCollect = {
	userId: string
	ids   : number[]
	colors: number[]
}


/** How a pickup request was made; decides its reach and cooldown. */
export type CollectKind = 'pickup' | 'pulse' | 'mortar'


/**
 * Owns the bubble rain. Bubbles live only in server memory (one small object
 * each) and reach clients as batched messages, so the bubble count never adds
 * synced entities or components. Scores go to the shared scoreboard; the
 * player's level and pickup radius are derived from that score.
 */
export namespace BubbleManager {

	const bubbles          = new Map<number, Bubble>()
	const pendingSpawn     : number[] = []
	const pendingCollect   = new Map<string, PendingCollect>()
	const missingTransform = new Set<string>()
	const lastPulseAt      = new Map<string, number>()
	const lastMortarAt     = new Map<string, number>()
	// Last upgrade click applied, so a retried request does not spend twice.
	const choiceTokens     = new Map<string, number>()
	// Players whose leave has started. New pickups are dropped so they cannot
	// land in the queue after the leave has already copied progress out.
	const departed         = new Set<string>()
	const waitingLogged    = new Set<string>()
	// Spatial grid of bubble ids, for Roomba searches
	const GRID_CELL        = 4
	const GRID_COLS        = Math.ceil(BS.SCENE_SIZE / GRID_CELL)
	const grid             : Set<number>[] = []
	// When each active colour's cloud started dropping out of the vent
	const colorSince       : number[] = [0]
	const ACTIVE_CHECK_MS  = 1000

	let epoch           = 0
	let nextId          = 1
	let spawnAccum      = 0
	let batchElapsedMs  = 0
	let statsElapsedMs  = 0
	let totalSpawned    = 0
	let totalCollected  = 0
	let spawnRate       : number = BS.DEFAULT_SPAWN_RATE
	let maxBubbles      : number = BS.DEFAULT_MAX_BUBBLES
	let activeColors    = 1
	let activeCheckMs   = 0
	let didInit         = false


	// MARK: init
	/**
	 * Starts a new bubble field and the spawn tick. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (let i = 0; i < GRID_COLS * GRID_COLS; i++) grid.push(new Set<number>())

		epoch = 1 + Math.floor(Math.random() * 1000000000)

		const field = ComponentStore.getOrNull(SharedBubbleField)
		if (field !== null) {
			spawnRate  = field.spawnRate
			maxBubbles = field.maxBubbles
		}
		publishStats()

		engine.addSystem(tick, undefined, 'BubbleManager.tick')
		console.log('BubbleManager: init: epoch', epoch, 'rate', spawnRate, 'max', maxBubbles)
	}


	// MARK: tick
	function tick(dt: number): void {
		const dtMs = dt * 1000

		activeCheckMs += dtMs
		if (activeCheckMs >= ACTIVE_CHECK_MS) {
			activeCheckMs = 0
			refreshActiveColors()
		}

		accumulateSpawns(dt)

		batchElapsedMs += dtMs
		if (batchElapsedMs >= BS.SPAWN_BATCH_INTERVAL_MS) {
			batchElapsedMs = 0
			flushSpawns()
			flushCollects()
		}

		statsElapsedMs += dtMs
		if (statsElapsedMs >= BS.STATS_INTERVAL_MS) {
			statsElapsedMs = 0
			publishStats()
		}
	}


	// MARK: refreshActiveColors
	/**
	 * The rain covers every colour that a present player has unlocked. A
	 * newly active colour waits while its cloud drops out of the vent.
	 * Reads every player's stats straight from the engine, since the store
	 * has no way to list a keyed group.
	 */
	function refreshActiveColors(): void {
		let most = 1
		for (const [, stats] of engine.getEntitiesWith(PlayerBubbleStats)) {
			most = Math.max(most, clampUnlocked(stats.unlockedColors))
		}
		if (most === activeColors) return

		const now = Date.now()
		for (let c = activeColors; c < most; c++) colorSince[c] = now
		colorSince.length = most
		console.log('BubbleManager: refreshActiveColors:', activeColors, '->', most)
		activeColors = most
	}


	// MARK: pickRainColor
	/**
	 * A random active colour whose cloud has finished emerging.
	 */
	function pickRainColor(now: number): number {
		const ready: number[] = []
		for (let c = 0; c < activeColors; c++) {
			if (c === 0 || now - colorSince[c] >= ProgressionSettings.CLOUD_EMERGE_MS) ready.push(c)
		}
		return ready[Math.floor(Math.random() * ready.length)]
	}


	// MARK: accumulateSpawns
	/**
	 * Picks drop points and colours under the clouds at the current spawn
	 * rate, up to the cap. Each active colour has its own cloud; the total
	 * rate grows with the number of colours.
	 */
	function accumulateSpawns(dt: number): void {
		const now     = Date.now()
		const weather = ComponentStore.getOrNull(SharedWeather)
		const extras  = activeExtraUntil(weather?.extraUntil, now)
		const boosted = (weather?.boostUntil ?? 0) > now
		const rate    = getEffectiveSpawnRate(getColorSpawnRate(spawnRate, activeColors), extras.length, boosted)

		if (rate <= 0) {
			spawnAccum = 0
			return
		}

		spawnAccum += rate * dt
		const room  = maxBubbles - bubbles.size - pendingSpawn.length
		const count = Math.min(Math.floor(spawnAccum), Math.max(0, room))
		spawnAccum -= Math.floor(spawnAccum)
		if (count <= 0) return

		for (let i = 0; i < count; i++) {
			const color  = pickRainColor(now)
			const cloud  = pickCloudPosition(color, extras, now)
			const angle  = Math.random() * Math.PI * 2
			const radius = Math.sqrt(Math.random()) * BS.CLOUD_DROP_RADIUS
			const point  = avoidTanks(
				clampToPlayArea(cloud.x + Math.cos(angle) * radius),
				clampToPlayArea(cloud.z + Math.sin(angle) * radius)
			)
			pendingSpawn.push(packPosition(point.x, point.z, color))
		}
	}


	// MARK: pickCloudPosition
	/**
	 * A drop point's cloud. Extra clouds take their share of the spawns;
	 * the rest fall from the cloud of the pop's colour.
	 */
	function pickCloudPosition(
		color : number,
		extras: number[],
		now   : number
	): { x: number, z: number } {
		const extraRate = extras.length * perCloudRate(spawnRate)
		const total     = spawnRate + extraRate
		if (extras.length > 0 && total > 0 && Math.random() < extraRate / total) {
			const seed = extras[Math.floor(Math.random() * extras.length)]
			return getExtraCloudPosition(seed, now)
		}
		return getCloudPosition(color, now)
	}


	// MARK: flushSpawns
	/**
	 * Registers the batch and broadcasts it in chunks under the message size limit.
	 */
	function flushSpawns(): void {
		if (pendingSpawn.length === 0) return

		const now   = Date.now()
		const count = pendingSpawn.length

		for (let start = 0; start < count; start += BS.SPAWN_CHUNK_SIZE) {
			const positions = pendingSpawn.slice(start, start + BS.SPAWN_CHUNK_SIZE)
			const firstId   = nextId

			for (let i = 0; i < positions.length; i++) {
				const landAt = now + getSpawnStaggerMs(start + i, count) + BS.FALL_DURATION_MS
				bubbles.set(nextId, { packed: positions[i], landAt })
				gridCell(positions[i]).add(nextId)
				nextId += 1
			}

			void net.send(MessageType.NOTIFY_BUBBLES_SPAWN, stampSentAt({ epoch, firstId, positions }))
		}

		totalSpawned       += count
		pendingSpawn.length = 0
	}


	// MARK: flushCollects
	/**
	 * Adds accepted pickups to each collector's score and backpack, then
	 * broadcasts them, one message per collector. The backpack is written
	 * first so a client never sees its prediction confirmed before the count.
	 */
	function flushCollects(): void {
		if (pendingCollect.size === 0) return

		for (const { userId, ids, colors } of pendingCollect.values()) {
			ScoreBoard.applyDelta(userId, ids.length)
			countColors(userId, colors)
			for (let start = 0; start < ids.length; start += BS.COLLECT_CHUNK_SIZE) {
				const chunk = ids.slice(start, start + BS.COLLECT_CHUNK_SIZE)
				void net.send(MessageType.NOTIFY_BUBBLES_COLLECT, stampSentAt({ epoch, userId, ids: chunk }))
			}
		}

		pendingCollect.clear()
	}


	// MARK: countColors
	/** Adds collected pops, given by colour, to the player's backpack and per-colour tally. */
	function countColors(
		userId: string,
		colors: number[]
	): void {
		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		const counts  = readCounts(stats.popsByColor)
		const carried = readCounts(stats.carried)
		for (const color of colors) {
			counts[color]  += 1
			carried[color] += 1
		}
		stats.popsByColor = counts
		stats.carried     = carried
	}


	// MARK: readCounts
	/** A per-colour count array copied out of a component, padded with zeros. */
	function readCounts(source: readonly number[] | undefined): number[] {
		const counts = new Array<number>(POP_COLORS.length).fill(0)
		for (let i = 0; i < counts.length; i++) counts[i] = source?.[i] ?? 0
		return counts
	}


	// MARK: progressReady
	/**
	 * True when this player's saved progress is loaded, so an action cannot
	 * change state that a late load would overwrite. Logs once per player
	 * while they are waiting.
	 */
	function progressReady(userId: string): boolean {
		const key = normalizeUserId(userId)
		if (!key || departed.has(key)) return false
		if (PlayerProgressManager.isReady(userId)) {
			waitingLogged.delete(key)
			return true
		}
		if (!waitingLogged.has(key)) {
			waitingLogged.add(key)
			console.log('BubbleManager: progressReady: waiting for saved progress', userId)
		}
		return false
	}


	// MARK: bank
	/**
	 * Empties a player's pops of one colour into that colour's tank, when they
	 * stand on its pad (with a latency tolerance; the range check is skipped
	 * if the server has no transform for them). Every
	 * `CAPACITY` banked launches the tank: bonus XP, and a broadcast so every
	 * client plays the launch. Extra pops roll over into the next tankful.
	 * At the next locked colour's tank it pays toward that unlock instead
	 * (`payUnlock`); tanks further along are refused.
	 */
	export function bank(
		userId: string,
		color : number
	): void {
		if (!Number.isInteger(color) || color < 0 || color >= POP_COLORS.length) {
			console.error('BubbleManager: bank: bad colour', color)
			return
		}
		if (!progressReady(userId)) return

		const unlocked = getUnlocked(userId)
		if (color > unlocked) {
			console.log('BubbleManager: bank: rejected, colour locked', userId, color)
			return
		}

		const position = findPlayerPosition(userId)
		const range    = getStatsFor(userId).depositRange
		if (position !== null && !isNearTank(color, position.x, position.z, range, TankSettings.BANK_TOLERANCE)) {
			const tank = getTankPosition(color)
			const dx   = position.x - tank.x
			const dz   = position.z - tank.z
			const dist = Math.sqrt(dx * dx + dz * dz)
			console.log(
				'BubbleManager: bank: rejected, too far from tank',
				userId,
				color,
				'server', position.x.toFixed(1), position.z.toFixed(1),
				'dist', dist.toFixed(1),
				'allow', (TankSettings.RADIUS + range + TankSettings.BANK_TOLERANCE).toFixed(1)
			)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) {
			console.log('BubbleManager: bank: rejected, no player stats', userId)
			return
		}

		if (color === unlocked) {
			payUnlock(userId, stats, color)
			return
		}

		const carried = readCounts(stats.carried)
		const amount  = carried[color]
		if (amount <= 0) {
			console.log('BubbleManager: bank: nothing of that colour to deposit', userId, color)
			return
		}

		carried[color] = 0
		stats.carried  = carried
		depositToTank(userId, stats, color, amount)
		console.log('BubbleManager: bank:', userId, 'colour', color, 'banked', amount)
	}


	// MARK: depositToTank
	/**
	 * Adds pops to a player's tank of one colour. Every `CAPACITY` launches
	 * the tank: bonus XP and a broadcast for the launch effect. Extra pops
	 * roll over into the next tankful.
	 */
	function depositToTank(
		userId: string,
		stats : { tankFill: number[], tanksLaunched: number, launchesByColor: number[] },
		color : number,
		amount: number
	): void {
		const fill = readCounts(stats.tankFill)
		fill[color] += amount

		let launches = 0
		while (fill[color] >= TankSettings.CAPACITY) {
			fill[color] -= TankSettings.CAPACITY
			launches    += 1
		}
		stats.tankFill = fill

		if (launches === 0) return
		const byColor = readCounts(stats.launchesByColor)
		byColor[color]       += launches
		stats.launchesByColor = byColor
		stats.tanksLaunched  += launches
		const xp = launches * TankSettings.LAUNCH_XP
		ScoreBoard.applyDelta(userId, xp)
		void net.send(MessageType.NOTIFY_BUBBLES_TANK_LAUNCH, stampSentAt({ userId, color, xp }))
		console.log('BubbleManager: depositToTank: tank launched', userId, 'colour', color, 'xp', xp)
	}


	// MARK: payUnlock
	/**
	 * Pays backpack pops, of any colour, into the next locked colour's tank.
	 * Only once the current objective is done. When the price is met the
	 * colour unlocks and its cloud starts dropping out of the vent.
	 */
	function payUnlock(
		userId: string,
		stats : { carried: number[], unlockedColors: number, unlockPaid: number, launchesByColor: number[] },
		color : number
	): void {
		const objective = getObjective(stats)
		if (objective.kind !== 'unlock' || objective.color !== color) {
			console.log('BubbleManager: payUnlock: rejected, objective not done', userId, color)
			return
		}

		const owed   = objective.cost - objective.paid
		const amount = Math.min(owed, sumCounts(stats.carried))
		if (amount <= 0 || !spendCarried(userId, amount)) {
			console.log('BubbleManager: payUnlock: nothing to pay', userId, color)
			return
		}

		if (objective.paid + amount < objective.cost) {
			stats.unlockPaid = objective.paid + amount
			console.log('BubbleManager: payUnlock:', userId, 'colour', color, 'paid', stats.unlockPaid, 'of', objective.cost)
			return
		}

		stats.unlockPaid     = 0
		stats.unlockedColors = color + 1
		refreshActiveColors()
		console.log('BubbleManager: payUnlock:', userId, 'unlocked colour', color)
	}


	// MARK: getUnlocked
	/** How many colours a player has unlocked; one before their stats exist. */
	function getUnlocked(userId: string): number {
		return clampUnlocked(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.unlockedColors)
	}


	// MARK: publishStats
	function publishStats(): void {
		const current = ComponentStore.getOrNull(SharedBubbleField)
		if (current !== null
			&& current.epoch === epoch
			&& current.spawnRate === spawnRate
			&& current.maxBubbles === maxBubbles
			&& current.liveCount === bubbles.size
			&& current.totalSpawned === totalSpawned
			&& current.totalCollected === totalCollected) {
			return
		}

		ComponentStore.createOrReplace(SharedBubbleField, {
			epoch,
			spawnRate,
			maxBubbles,
			liveCount: bubbles.size,
			totalSpawned,
			totalCollected,
		})
	}


	// MARK: collect
	/**
	 * Validates a player's pickup request and queues the accepted bubbles,
	 * up to the free space in their backpack. A bubble is accepted once it has
	 * landed and lies inside the reach plus a latency tolerance:
	 * - `pickup`: the pickup circle around the player.
	 * - `pulse`: the pulse radius around the player; once per cooldown, with
	 *   follow-up chunks within `PULSE_WINDOW_MS`.
	 * - `mortar`: the blast circle around `blast`, which must lie within the
	 *   mortar's range of the player; once per cooldown, chunks likewise.
	 * When the server has no transform for the player, the checks against the
	 * player's position are skipped and logged once.
	 */
	export function collect(
		userId     : string,
		clientEpoch: number,
		ids        : number[],
		kind       : CollectKind,
		blast?     : { x: number, z: number }
	): void {
		if (clientEpoch !== epoch) return
		if (!Array.isArray(ids) || ids.length === 0) return
		if (!progressReady(userId)) return

		const key   = normalizeUserId(userId)
		const now   = Date.now()
		const stats = getStatsFor(userId)
		const mortarCooldown = getMortarCooldownMs(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.mortarCooldownRank ?? 0)
		if (kind === 'pulse' && !acceptAbility(lastPulseAt, key, now, stats.pulseCooldownMs, BS.PULSE_EARLY_MS, BS.PULSE_WINDOW_MS)) return
		if (kind === 'mortar' && !acceptAbility(lastMortarAt, key, now, mortarCooldown, MortarSettings.EARLY_MS, MortarSettings.WINDOW_MS)) return

		const position = findPlayerPosition(userId)
		if (position === null && !missingTransform.has(key)) {
			missingTransform.add(key)
			console.log('BubbleManager: collect: no server transform for player, skipping range check', userId)
		}

		// The blast must land within range of the shooter
		if (kind === 'mortar') {
			if (!blast || !Number.isFinite(blast.x) || !Number.isFinite(blast.z)) return
			if (position !== null) {
				const reach = MortarSettings.RANGE + MortarSettings.RANGE_TOLERANCE
				const dx    = blast.x - position.x
				const dz    = blast.z - position.z
				if (dx * dx + dz * dz > reach * reach) {
					console.log('BubbleManager: collect: mortar rejected, out of range', userId)
					return
				}
			}
		}

		// A full backpack takes nothing until it is banked
		const queued   = pendingCollect.get(key)?.ids.length ?? 0
		const carried  = sumCounts(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.carried ?? [])
		let room       = stats.backpackCapacity - carried - queued
		if (room <= 0) return

		const origin   = kind === 'mortar' ? blast ?? null : position
		const reach    = kind === 'mortar'
			? MortarSettings.BLAST_RADIUS + MortarSettings.BLAST_TOLERANCE
			: (kind === 'pulse' ? stats.pulseRadius : stats.pickupDiameter / 2) + BS.COLLECT_TOLERANCE
		const reachSq  = reach * reach
		const unlocked = getUnlocked(userId)
		const accepted : number[] = []
		const colors   : number[] = []

		const limit = Math.min(ids.length, BS.COLLECT_CHUNK_SIZE)
		for (let i = 0; i < limit && room > 0; i++) {
			const id     = ids[i]
			const bubble = bubbles.get(id)
			if (!bubble) continue
			if (now < bubble.landAt - BS.LAND_TOLERANCE_MS) continue
			const color = unpackColor(bubble.packed)
			if (color >= unlocked) continue

			if (origin !== null) {
				const dx = unpackX(bubble.packed) - origin.x
				const dz = unpackZ(bubble.packed) - origin.z
				if (dx * dx + dz * dz > reachSq) continue
			}

			removeBubble(id)
			accepted.push(id)
			colors.push(color)
			room -= 1
		}

		if (accepted.length === 0) return

		totalCollected += accepted.length
		const entry = pendingCollect.get(key)
		if (entry) {
			entry.ids.push(...accepted)
			entry.colors.push(...colors)
		} else {
			pendingCollect.set(key, { userId, ids: accepted, colors })
		}
	}


	// MARK: acceptAbility
	/**
	 * True when an ability may fire now (allowing `earlyMs` of clock slack),
	 * or this request is a follow-up chunk of a use within `windowMs`.
	 */
	function acceptAbility(
		lastUse   : Map<string, number>,
		key       : string,
		now       : number,
		cooldownMs: number,
		earlyMs   : number,
		windowMs  : number
	): boolean {
		const last = lastUse.get(key) ?? 0
		if (now - last <= windowMs) return true
		if (now - last < cooldownMs - earlyMs) {
			console.log('BubbleManager: acceptAbility: rejected, on cooldown', key)
			return false
		}
		lastUse.set(key, now)
		return true
	}


	// MARK: gridCell
	/** The grid cell holding a packed position. */
	function gridCell(packed: number): Set<number> {
		const cx = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(unpackX(packed) / GRID_CELL)))
		const cz = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(unpackZ(packed) / GRID_CELL)))
		return grid[cx + cz * GRID_COLS]
	}


	// MARK: removeBubble
	/** Forgets a bubble and drops it from the grid. */
	function removeBubble(id: number): void {
		const bubble = bubbles.get(id)
		if (!bubble) return
		gridCell(bubble.packed).delete(id)
		bubbles.delete(id)
	}


	// MARK: forEachLandedNear
	/**
	 * Calls `visit` for every landed bubble within `radius` of (x, z) whose
	 * colour is below `colors`, until it returns false.
	 */
	function forEachLandedNear(
		x     : number,
		z     : number,
		radius: number,
		colors: number,
		visit : (id: number, bx: number, bz: number, distSq: number) => boolean
	): void {
		const now  = Date.now()
		const r2   = radius * radius
		const minX = Math.max(0, Math.floor((x - radius) / GRID_CELL))
		const maxX = Math.min(GRID_COLS - 1, Math.floor((x + radius) / GRID_CELL))
		const minZ = Math.max(0, Math.floor((z - radius) / GRID_CELL))
		const maxZ = Math.min(GRID_COLS - 1, Math.floor((z + radius) / GRID_CELL))

		for (let cz = minZ; cz <= maxZ; cz++) {
			for (let cx = minX; cx <= maxX; cx++) {
				for (const id of grid[cx + cz * GRID_COLS]) {
					const bubble = bubbles.get(id)
					if (!bubble || now < bubble.landAt) continue
					if (unpackColor(bubble.packed) >= colors) continue
					const bx = unpackX(bubble.packed)
					const bz = unpackZ(bubble.packed)
					const dx = bx - x
					const dz = bz - z
					const d2 = dx * dx + dz * dz
					if (d2 > r2) continue
					if (!visit(id, bx, bz, d2)) return
				}
			}
		}
	}


	// MARK: findNearestLanded
	/**
	 * The nearest landed bubble within `radius` of (x, z) that `owner` has
	 * unlocked, or null.
	 */
	export function findNearestLanded(
		owner : string,
		x     : number,
		z     : number,
		radius: number
	): { x: number, z: number } | null {
		let best  : { x: number, z: number } | null = null
		let bestD2 = Infinity
		forEachLandedNear(x, z, radius, getUnlocked(owner), (_id, bx, bz, d2) => {
			if (d2 < bestD2) {
				bestD2 = d2
				best   = { x: bx, z: bz }
			}
			return true
		})
		return best
	}


	// MARK: collectForRoomba
	/**
	 * Takes every landed bubble of a colour its owner has unlocked within
	 * `radius` of a Roomba for its owner:
	 * score, colour tally, and straight into their tanks (which may launch).
	 * Broadcasts the pickups so clients fly them into the Roomba.
	 */
	export function collectForRoomba(
		roombaId: number,
		owner   : string,
		x       : number,
		z       : number,
		radius  : number
	): void {
		const ids      : number[] = []
		const perColor = new Array<number>(POP_COLORS.length).fill(0)
		forEachLandedNear(x, z, radius, getUnlocked(owner), (id) => {
			ids.push(id)
			return ids.length < BS.COLLECT_CHUNK_SIZE
		})
		if (ids.length === 0) return

		for (const id of ids) {
			perColor[unpackColor(bubbles.get(id)!.packed)] += 1
			removeBubble(id)
		}
		totalCollected += ids.length

		ScoreBoard.applyDelta(owner, ids.length)
		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, owner)
		if (stats !== null) {
			const counts = readCounts(stats.popsByColor)
			for (let c = 0; c < perColor.length; c++) counts[c] += perColor[c]
			stats.popsByColor = counts
			for (let c = 0; c < perColor.length; c++) {
				if (perColor[c] > 0) depositToTank(owner, stats, c, perColor[c])
			}
		}

		void net.send(MessageType.NOTIFY_ROOMBAS_COLLECT, stampSentAt({ epoch, roombaId, ids }))
	}


	// MARK: spendCarried
	/**
	 * Takes `amount` pops out of a player's backpack, from their fullest
	 * colours first. Returns false, changing nothing, if they carry fewer.
	 */
	export function spendCarried(
		userId: string,
		amount: number
	): boolean {
		if (!progressReady(userId)) return false

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return false

		const carried = readCounts(stats.carried)
		if (sumCounts(carried) < amount) return false

		let left = amount
		while (left > 0) {
			let fullest = 0
			for (let c = 1; c < carried.length; c++) if (carried[c] > carried[fullest]) fullest = c
			const take = Math.min(left, carried[fullest])
			carried[fullest] -= take
			left             -= take
		}
		stats.carried = carried
		return true
	}


	// MARK: upgradeMortar
	/**
	 * Buys the next Zoop (mortar) cooldown rank with pops from the backpack,
	 * for a player at the Zoop stand. The range check is skipped when the
	 * server has no transform for them. Rejected when the rank is maxed or the
	 * backpack is short.
	 */
	export function upgradeMortar(userId: string): void {
		if (!progressReady(userId)) return

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearStand('mortar', position.x, position.z, WeatherSettings.STAND_TOLERANCE)) {
			console.log('BubbleManager: upgradeMortar: rejected, too far from the stand', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		const rank = stats.mortarCooldownRank ?? 0
		if (rank >= MortarSettings.MAX_COOLDOWN_RANK) {
			console.log('BubbleManager: upgradeMortar: rejected, at max rank', userId)
			return
		}
		if (!spendCarried(userId, getMortarUpgradeCost(rank))) {
			console.log('BubbleManager: upgradeMortar: rejected, not enough pops', userId)
			return
		}

		stats.mortarCooldownRank = rank + 1
		console.log('BubbleManager: upgradeMortar:', userId, 'rank', rank + 1, 'cooldown', getMortarCooldownMs(rank + 1))
	}


	// MARK: getSpawnRate
	/**
	 * The configured base spawn rate, before boosts and extra clouds.
	 */
	export function getSpawnRate(): number {
		return spawnRate
	}


	// MARK: sendSnapshot
	/**
	 * Sends every live bubble to one player, in chunks.
	 */
	export function sendSnapshot(userId: string): void {
		let ids      : number[] = []
		let positions: number[] = []
		let sent     = 0

		const send = () => {
			void net.send(MessageType.NOTIFY_BUBBLES_SNAPSHOT, stampSentAt({ epoch, ids, positions }), { to: [userId] })
			sent     += ids.length
			ids       = []
			positions = []
		}

		for (const [id, bubble] of bubbles) {
			ids.push(id)
			positions.push(bubble.packed)
			if (ids.length >= BS.SNAPSHOT_CHUNK_SIZE) send()
		}
		if (ids.length > 0) send()

		console.log('BubbleManager: sendSnapshot:', userId, 'bubbles', sent)
	}


	// MARK: setSettings
	/**
	 * Changes the spawn rate and cap. Values are clamped to safe ranges.
	 */
	export function setSettings(
		rate: number,
		max : number
	): void {
		if (typeof rate === 'number' && Number.isFinite(rate)) {
			spawnRate = Math.max(0, Math.min(BS.MAX_SPAWN_RATE, rate))
		}
		if (typeof max === 'number' && Number.isFinite(max)) {
			maxBubbles = Math.max(0, Math.min(BS.MAX_BUBBLES_LIMIT, Math.floor(max)))
		}
		publishStats()
		console.log('BubbleManager: setSettings: rate', spawnRate, 'max', maxBubbles)
	}


	// MARK: getStatsFor
	/**
	 * A player's stats from their confirmed score, upgrade ranks and reach bonus.
	 */
	function getStatsFor(userId: string): PlayerStats {
		const value = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		const level = getLevelInfo(ScoreBoard.getScore(userId)).level
		return getPlayerStats(level, readRanks(value), value?.reachBonus ?? 0)
	}


	// MARK: chooseUpgrade
	/**
	 * Spends one of the player's upgrade points on `id`. Rejects an unknown
	 * id, a player with no points left, and an upgrade at its maximum rank.
	 */
	export function chooseUpgrade(
		userId: string,
		id    : UpgradeId,
		token : number
	): void {
		const upgrade = getUpgrade(id)
		if (!upgrade) {
			console.error('BubbleManager: chooseUpgrade: unknown upgrade', id)
			return
		}

		const key = normalizeUserId(userId)
		if (token > 0 && choiceTokens.get(key) === token) return
		if (!progressReady(userId)) return

		const value = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (value === null) {
			console.error('BubbleManager: chooseUpgrade: no player entity for', userId)
			return
		}

		const ranks = readRanks(value)
		const level = getLevelInfo(ScoreBoard.getScore(userId)).level
		if (getUnspentPoints(level, ranks) <= 0) {
			console.log('BubbleManager: chooseUpgrade: rejected, no points', userId, id)
			return
		}
		if (!canUpgrade(ranks, id)) {
			console.log('BubbleManager: chooseUpgrade: rejected, at max rank', userId, id)
			return
		}

		value[RANK_FIELDS[id]] = ranks[id] + 1
		if (token > 0) choiceTokens.set(key, token)
		console.log('BubbleManager: chooseUpgrade:', userId, id, 'rank', ranks[id] + 1)
	}


	// MARK: setReachBonus
	/**
	 * Sets a player's pickup reach bonus, clamped to `0 - MAX_REACH_BONUS`
	 * (`UpgradeSettings`).
	 * Debug-only; the caller checks the sender.
	 */
	export function setReachBonus(
		userId    : string,
		reachBonus: number
	): void {
		if (typeof reachBonus !== 'number' || !Number.isFinite(reachBonus)) return

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) {
			console.error('BubbleManager: setReachBonus: no player entity for', userId)
			return
		}
		stats.reachBonus = Math.max(0, Math.min(UpgradeSettings.MAX_REACH_BONUS, reachBonus))
		console.log('BubbleManager: setReachBonus:', userId, stats.reachBonus)
	}


	// MARK: noteJoined
	/**
	 * Lets a player who has come back (including a reconnect that the server
	 * treated as a leave) pick up pops again.
	 */
	export function noteJoined(userId: string): void {
		departed.delete(normalizeUserId(userId))
	}


	// MARK: forgetPlayer
	/**
	 * Applies a leaving player's accepted pickups, then ignores further
	 * pickup requests so they cannot queue score after progress is saved.
	 */
	export function forgetPlayer(userId: string): void {
		const key   = normalizeUserId(userId)
		const entry = pendingCollect.get(key)
		if (entry) {
			pendingCollect.delete(key)
			ScoreBoard.applyDelta(entry.userId, entry.ids.length)
			countColors(entry.userId, entry.colors)
		}

		departed.add(key)
		waitingLogged.delete(key)
		missingTransform.delete(key)
		lastPulseAt.delete(key)
		lastMortarAt.delete(key)
	}


	// MARK: clear
	/**
	 * Removes every bubble and tells clients to drop theirs.
	 */
	export function clear(): void {
		bubbles.clear()
		for (const cell of grid) cell.clear()
		pendingSpawn.length = 0
		pendingCollect.clear()
		spawnAccum = 0
		void net.send(MessageType.NOTIFY_BUBBLES_CLEAR, stampSentAt({ epoch }))
		publishStats()
		console.log('BubbleManager: clear')
	}
}
