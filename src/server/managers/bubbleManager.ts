import { engine } from "@dcl/sdk/ecs"

import { getAscensionBonuses, PerkStat } from "src/shared/ascension"
import { BoostKind, getBoostedStats } from "src/shared/boosts"
import { BubbleSettings as BS, canCollectColor, CARRY_SLOTS, clampX, clampZ, getCloudPosition, getExtraCloudPosition, getLevelInfo, getSpawnStaggerMs, packPosition, POP_COLORS, repackColor, unpackColor, unpackX, unpackZ, WHITE_POP } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { SharedBubbleField } from "src/shared/components/definitions/shared.bubbleField"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { SharedRoombas } from "src/shared/components/definitions/shared.roombas"
import { SharedWeather } from "src/shared/components/definitions/shared.weather"
import { AbilityId, getAbilityCost, getMortarDurationMs, getMortarUpgradeCost, getRoombaSpeed, getRoombaSpeedCost, getZoopDistance, isAbilityId, MortarSettings, RoombaSettings } from "src/shared/gadgets"
import { PlayerStatsEnum, POPS_BY_COLOR_STATS, TANKS_BY_COLOR_STATS } from "src/shared/metrics/playerStats"
import { LightningSettings } from "src/shared/lightning"
import { MessageType, net, stampSentAt } from "src/shared/net"
import { clampUnlocked, getColorSpawnRate, getEarnedUnlocks, ProgressionSettings } from "src/shared/progression"
import { getExtraReindeerSource, getRainFallDuration, getReindeerDropPose } from "src/shared/reindeer"
import { CHRISTMAS_REINDEER } from "src/shared/settings"
import { ABILITY_SPOTS, isAscensionTerminalVisible, isNearShopSpot, isShopOpen, isShopStationOpen, ROOMBA_SPEED_SPOT, ShopSettings, ShopStation, TANK_RANGE_SPOT } from "src/shared/shop"
import { getSeedLead, SpecialPopSettings as SP } from "src/shared/specialPops"
import { avoidTanks, convertLaunch, ExchangeSettings, getTankCapacity, getTankLaunchXp, getTankPosition, getTankRadius, isNearExchange, isNearTank, isPipeOn, pipesOnForUnlocks, sumCounts, TankSettings } from "src/shared/tanks"
import type { RequestBubblesMortarPayload } from "src/shared/types/shared-types"
import { canUpgrade, getDepositRangeCost, getPlayerStats, getUnspentPoints, getUpgrade, isLevelUpUpgrade, isPulseUpgrade, isZoopUpgrade, PlayerStats, RANK_FIELDS, readRanks, UpgradeId, UpgradeSettings } from "src/shared/upgrades"
import { isSameUserId, normalizeUserId } from "src/shared/utils/userId"
import { activeExtraUntil, getEffectiveSpawnRate, getRainScale, getRateWander, getStormSpawnRate, perCloudRate } from "src/shared/weather"

import { BoostManager } from "src/server/managers/boostManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { ScoreBoard } from "src/server/managers/scoreBoard"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"
import { findPlayerPosition, forgetPlayerPosition } from "src/server/utils/playerPosition"


type Bubble = {
	packed: number
	landAt: number
	/** Lowest colour this pop has been, once lightning has changed it. See `colorFor`. */
	base? : number
}


type PendingCollect = {
	userId: string
	ids   : number[]
	colors: number[]
}

/** Pops a player's Roombas took since the last flush, by colour. */
type PendingRoomba = {
	userId: string
	colors: number[]
}


/** The tank fields a deposit, a launch, or an unlock reads and writes. */
type RunStats = {
	tankFill        : number[]
	tanksLaunched   : number
	launchesByColor : number[]
	unlockedColors  : number
	pipesOn         : number
	pipeHeld        : number[]
}


/** Launch stats stay fixed while the ring travels. */
type Zoop = {
	userId   : string
	x        : number
	z        : number
	dx       : number
	dz       : number
	speed    : number
	radius   : number
	startedAt: number
	duration : number
	distance : number
}


/** A cloud seed player's position and speed at the last batch, and the part of a pop owed. */
type SeedTrack = {
	x    : number
	z    : number
	vx   : number
	vz   : number
	at   : number
	accum: number
}


export type CollectKind = 'pickup' | 'pulse'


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
	// Roomba pickups are applied with the next collect flush, not one stats write per pickup
	const pendingRoomba    = new Map<string, PendingRoomba>()
	const missingTransform = new Set<string>()
	const lastPulseAt      = new Map<string, number>()
	const zoops            = new Map<string, Zoop>()
	const seedTracks       = new Map<string, SeedTrack>()
	const lastMortarAt     = new Map<string, number>()
	const lastSnapshotAt   = new Map<string, number>()
	// Players owed a snapshot once `SNAPSHOT_MIN_MS` has passed since their last
	const snapshotDue      = new Map<string, string>()
	// Fractions of XP owed from the XP perks, and pickups toward the next bonus pop
	const xpCarry          = new Map<string, number>()
	const bonusCount       = new Map<string, number>()
	// Last upgrade click applied, and the rank it reached, so a retried
	// request does not spend twice. A retry whose rank was since lost applies again.
	const choiceTokens     = new Map<string, { token: number, rank: number }>()
	// Players whose leave has started. New pickups are dropped so they cannot
	// land in the queue after the leave has already copied progress out.
	const departed         = new Set<string>()
	const waitingLogged    = new Set<string>()
	// Spatial grid of bubble ids, for Roomba searches
	const GRID_CELL        = 4
	const GRID_COLS        = Math.ceil((BS.ARENA_OFFSET + BS.ARENA_SIZE_X) / GRID_CELL)
	const GRID_ROWS        = Math.ceil((BS.ARENA_OFFSET + BS.ARENA_SIZE_Z) / GRID_CELL)
	const grid             : Set<number>[] = []
	// When each active colour's cloud started dropping out of the vent
	const colorSince       : number[] = [0]
	const ACTIVE_CHECK_MS  = 1000
	const SNAPSHOT_MIN_MS  = 3000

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
	let rainBonus       = 0
	let playerCount     = 1
	let activeCheckMs   = 0
	let didInit         = false


	// MARK: init
	/**
	 * Starts a new bubble field and the spawn tick. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (let i = 0; i < GRID_COLS * GRID_ROWS; i++) grid.push(new Set<number>())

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
		updateZoops()

		batchElapsedMs += dtMs
		if (batchElapsedMs >= BS.SPAWN_BATCH_INTERVAL_MS) {
			batchElapsedMs = 0
			flushSpawns()
			flushSeedRain()
			flushCollects()
			sendDueSnapshots()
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
	 * newly active colour waits while its cloud drops out of the vent. The
	 * best rain perk among present players raises the shared rain.
	 * Reads every player's stats straight from the engine, since the store
	 * has no way to list a keyed group.
	 */
	function refreshActiveColors(): void {
		let most    = 1
		let rain    = 0
		let players = 0
		for (const [, stats] of engine.getEntitiesWith(PlayerBubbleStats)) {
			most = Math.max(most, clampUnlocked(stats.unlockedColors))
			rain = Math.max(rain, getAscensionBonuses(stats.perks ?? 0)[PerkStat.RAIN])
			players += 1
		}
		rainBonus   = rain
		playerCount = Math.max(1, players)
		publishStats()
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
	 * rate grows with the number of colours. During a rainbow storm every
	 * cloud drops white pops at the storm rate instead.
	 */
	function accumulateSpawns(dt: number): void {
		const now     = Date.now()
		const weather = ComponentStore.getOrNull(SharedWeather)
		const extras  = activeExtraUntil(weather?.extraUntil, now)
		const boosted = Number(weather?.boostUntil ?? 0) > now
		const burst   = Number(weather?.burstUntil ?? 0) > now
		const storm   = Number(weather?.stormUntil ?? 0) > now
		// More players share the rain, so it scales with them (`getRainScale`)
		const scale   = getRainScale(playerCount, rainBonus)
		const rate    = (storm
			? getStormSpawnRate(boosted, burst)
			: getEffectiveSpawnRate(getColorSpawnRate(spawnRate, activeColors), extras.length, boosted, getRateWander(now), burst)) * scale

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
			// A rainbow storm rains white from every cloud
			const from   = pickRainColor(now)
			const color  = storm ? WHITE_POP : from
			if (CHRISTMAS_REINDEER) {
				// Keep the source colour until the batch has a release time.
				pendingSpawn.push(from + (storm ? WHITE_POP : 0))
				continue
			}
			const cloud  = pickCloudPosition(from, extras, now)
			const angle  = Math.random() * Math.PI * 2
			const radius = Math.sqrt(Math.random()) * BS.CLOUD_DROP_RADIUS
			const point  = avoidTanks(
				clampX(cloud.x + Math.cos(angle) * radius),
				clampZ(cloud.z + Math.sin(angle) * radius)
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
			if (CHRISTMAS_REINDEER) return getReindeerDropPose(getExtraReindeerSource(seed), now)
			return getExtraCloudPosition(seed, now)
		}
		if (CHRISTMAS_REINDEER) return getReindeerDropPose(color, now)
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
		const extras = activeExtraUntil(ComponentStore.getOrNull(SharedWeather)?.extraUntil, now + 2 * BS.SPAWN_BATCH_INTERVAL_MS)

		for (let start = 0; start < count; start += BS.SPAWN_CHUNK_SIZE) {
			const positions = pendingSpawn.slice(start, start + BS.SPAWN_CHUNK_SIZE)
			const firstId   = nextId

			for (let i = 0; i < positions.length; i++) {
				const release = now + BS.SPAWN_BATCH_INTERVAL_MS + getSpawnStaggerMs(i, positions.length)
				if (CHRISTMAS_REINDEER) {
					const source = positions[i]
					const point  = pickCloudPosition(source % WHITE_POP, extras, release)
					const x      = Number.isFinite(point?.x) ? point.x : BS.ARENA_OFFSET + BS.ARENA_SIZE_X / 2
					const z      = Number.isFinite(point?.z) ? point.z : BS.ARENA_OFFSET + BS.ARENA_SIZE_Z / 2
					if (x !== point?.x || z !== point?.z) {
						console.log('BubbleManager: flushSpawns: missing reindeer drop', source, release)
					}
					const drop   = avoidTanks(clampX(x), clampZ(z))
					positions[i] = packPosition(drop.x, drop.z, Math.min(source, WHITE_POP))
				}
				const landAt = (CHRISTMAS_REINDEER ? release : now + getSpawnStaggerMs(start + i, count)) + getRainFallDuration()
				bubbles.set(nextId, { packed: positions[i], landAt })
				gridCell(positions[i]).add(nextId)
				nextId += 1
			}

			void net.send(MessageType.NOTIFY_BUBBLES_SPAWN, stampSentAt({ epoch, firstId, positions, seed: false }))
		}

		totalSpawned       += count
		pendingSpawn.length = 0
	}


	// MARK: flushSeedRain
	/**
	 * Drops this batch's rain from every running cloud seed, in random colours
	 * its player has unlocked. Aimed ahead of a moving player (`getSeedLead`)
	 * so it lands on them. These are ordinary pops: anyone can take them.
	 * Skips a player who is out of the hall or has no server position.
	 */
	function flushSeedRain(): void {
		const seeded = BoostManager.listSeeded()
		if (seeded.length === 0) {
			if (seedTracks.size > 0) seedTracks.clear()
			return
		}

		const now       = Date.now()
		const rate      = Math.min(SP.SEED_RATE, SP.SEED_TOTAL_RATE / seeded.length)
		const positions : number[] = []

		for (const userId of seeded) {
			const position = findPlayerPosition(userId)
			if (position === null) continue

			const key   = normalizeUserId(userId)
			const prior = seedTracks.get(key)
			const track = prior ?? { x: position.x, z: position.z, vx: 0, vz: 0, at: now, accum: 0 }
			const dt    = (now - track.at) / 1000
			if (dt > 0) {
				track.vx += ((position.x - track.x) / dt - track.vx) / 2
				track.vz += ((position.z - track.z) / dt - track.vz) / 2
			}
			// A gap (they were out of the hall) must not come back as one big drop
			track.accum += rate * Math.min(dt, 2 * BS.SPAWN_BATCH_INTERVAL_MS / 1000)
			track.x      = position.x
			track.z      = position.z
			track.at     = now
			seedTracks.set(key, track)

			const count  = Math.floor(track.accum)
			track.accum -= count
			if (clampX(position.x) !== position.x || clampZ(position.z) !== position.z) continue

			const unlocked = getUnlockedColors(userId)
			const lead     = getSeedLead(track.vx, track.vz, SP.SEED_FALL_MS + BS.SPAWN_BATCH_INTERVAL_MS)
			for (let i = 0; i < count; i++) {
				const angle  = Math.random() * Math.PI * 2
				const radius = Math.sqrt(Math.random()) * SP.SEED_RADIUS
				const point  = avoidTanks(
					clampX(position.x + lead.x + Math.cos(angle) * radius),
					clampZ(position.z + lead.z + Math.sin(angle) * radius)
				)
				positions.push(packPosition(point.x, point.z, Math.floor(Math.random() * unlocked)))
			}
		}

		const count = Math.min(positions.length, Math.max(0, maxBubbles - bubbles.size - pendingSpawn.length))
		if (count <= 0) return
		positions.length = count

		const firstId = nextId
		for (let i = 0; i < count; i++) {
			bubbles.set(nextId, { packed: positions[i], landAt: now + getSpawnStaggerMs(i, count) + SP.SEED_FALL_MS })
			gridCell(positions[i]).add(nextId)
			nextId += 1
		}
		totalSpawned += count
		void net.send(MessageType.NOTIFY_BUBBLES_SPAWN, stampSentAt({ epoch, firstId, positions, seed: true }))
	}


	// MARK: flushCollects
	/**
	 * Adds accepted pickups to each collector's score and backpack, then
	 * broadcasts them, one message per collector. The backpack is written
	 * first so a client never sees its prediction confirmed before the count.
	 */
	function flushCollects(): void {
		flushRoombaAwards()
		if (pendingCollect.size === 0) return

		for (const { userId, ids, colors } of pendingCollect.values()) {
			awardXp(userId, ids.length)
			countColors(userId, colors)
			for (let start = 0; start < ids.length; start += BS.COLLECT_CHUNK_SIZE) {
				const chunk = ids.slice(start, start + BS.COLLECT_CHUNK_SIZE)
				void net.send(MessageType.NOTIFY_BUBBLES_COLLECT, stampSentAt({ epoch, userId, ids: chunk }))
			}
		}

		pendingCollect.clear()
	}


	// MARK: flushRoombaAwards
	/**
	 * Applies queued Roomba pickups to each owner's score and backpack. Each
	 * Roomba can pick up ten times a second, and every backpack write sends
	 * the owner's whole synced stats to every client, so they are batched
	 * into the collect flush.
	 */
	function flushRoombaAwards(): void {
		if (pendingRoomba.size === 0) return
		for (const { userId, colors } of pendingRoomba.values()) {
			awardXp(userId, colors.length)
			countColors(userId, colors)
		}
		pendingRoomba.clear()
	}


	// MARK: countColors
	/**
	 * Adds collected pops, given by colour, to the player's backpack and
	 * per-colour tally. A bonus pops perk adds its extra pops, of the last
	 * colour collected, while the backpack has room.
	 */
	function countColors(
		userId   : string,
		collected: number[]
	): void {
		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null || collected.length === 0) return

		// An ink pop turns every pop into the newest colour. White ones stay white: they bank anywhere.
		const newest = clampUnlocked(stats.unlockedColors) - 1
		const colors = BoostManager.isActive(userId, BoostKind.INK)
			? collected.map((color) => color === WHITE_POP ? color : newest)
			: collected

		const counts  = readCounts(stats.popsByColor)
		const carried = readCounts(stats.carried, CARRY_SLOTS)
		const gained  = new Array<number>(CARRY_SLOTS).fill(0)
		for (const color of colors) {
			if (color < counts.length) counts[color] += 1
			carried[color] += 1
			gained[color]  += 1
		}

		const bonus = getAscensionBonuses(stats.perks ?? 0)
		if (bonus.bonusEvery > 0) {
			const key   = normalizeUserId(userId)
			const total = (bonusCount.get(key) ?? 0) + colors.length
			const room  = Math.max(0, getStatsFor(userId).backpackCapacity - sumCounts(carried))
			const extra = Math.min(room, Math.floor(total / bonus.bonusEvery) * bonus.bonusAmount)
			const last  = colors[colors.length - 1]
			bonusCount.set(key, total % bonus.bonusEvery)
			if (last < counts.length) counts[last] += extra
			carried[last] += extra
			gained[last]  += extra
		}

		// A lucky double pops boost adds one more of each pop, while the backpack has room
		if (BoostManager.popsMultiplier(userId) > 1) {
			let room = Math.max(0, getStatsFor(userId).backpackCapacity - sumCounts(carried))
			for (const color of colors) {
				if (room <= 0) break
				if (color < counts.length) counts[color] += 1
				carried[color] += 1
				gained[color]  += 1
				room           -= 1
			}
		}

		stats.popsByColor = counts
		stats.carried     = carried
		countPopStats(userId, gained)
	}


	// MARK: countPopStats
	/**
	 * Adds pops gained, per backpack slot, to the player's stats: the total,
	 * each colour, and rainbow (white) pops.
	 */
	function countPopStats(
		userId: string,
		gained: number[]
	): void {
		let total = 0
		for (let slot = 0; slot < gained.length; slot++) {
			if (gained[slot] <= 0) continue
			total += gained[slot]
			const stat = slot === WHITE_POP ? PlayerStatsEnum.POPS_RAINBOW : POPS_BY_COLOR_STATS[slot]
			if (stat !== undefined) PlayerStatsTracker.increment(userId, stat, gained[slot])
		}
		if (total > 0) PlayerStatsTracker.increment(userId, PlayerStatsEnum.POPS_COLLECTED, total)
	}


	// MARK: awardXp
	/**
	 * Adds `amount` XP to a player's score, raised by their XP perks. The
	 * fraction a perk adds to each small award is kept until it makes a
	 * whole point.
	 */
	function awardXp(
		userId: string,
		amount: number
	): number {
		const share = getAscensionBonuses(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.perks ?? 0)[PerkStat.XP]
		const boost = BoostManager.xpMultiplier(userId)
		if (share <= 0) {
			ScoreBoard.applyDelta(userId, amount * boost)
			return amount * boost
		}

		const key   = normalizeUserId(userId)
		const total = amount * boost * (1 + share) + (xpCarry.get(key) ?? 0)
		const whole = Math.floor(total)
		xpCarry.set(key, total - whole)
		ScoreBoard.applyDelta(userId, whole)
		return whole
	}


	// MARK: readCounts
	/**
	 * A per-colour count array copied out of a component, padded with zeros.
	 * Backpacks pass `CARRY_SLOTS`, to keep the white slot.
	 */
	function readCounts(
		source: readonly number[] | undefined,
		length: number = POP_COLORS.length
	): number[] {
		const counts = new Array<number>(length).fill(0)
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
	 * Empties a player's pops of one colour, and any white pops, into that
	 * colour's tank, when they
	 * stand on its pad (with a latency tolerance; the range check is skipped
	 * if the server has no transform for them). Every
	 * `getTankCapacity` banked launches the tank: bonus XP, and a broadcast so every
	 * client plays the launch. Extra pops roll over into the next tankful.
	 * A launched tank whose next colour is unlocked then converts into that
	 * tank (`convertLaunch`). Tanks of locked colours are refused.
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

		if (color >= getUnlockedColors(userId)) {
			console.log('BubbleManager: bank: rejected, colour locked', userId, color)
			return
		}

		const position = findPlayerPosition(userId)
		const range    = getStatsFor(userId).depositRange
		if (position !== null && !isNearTank(color, position.x, position.z, range, TankSettings.BANK_TOLERANCE)) {
			const tank = getTankPosition(color)
			console.log(
				'BubbleManager: bank: rejected, too far from tank',
				userId,
				color,
				'server', position.x.toFixed(1), position.z.toFixed(1),
				'tank', tank.x.toFixed(1), tank.z.toFixed(1),
				'allow', (getTankRadius(color) + range + TankSettings.BANK_TOLERANCE).toFixed(1)
			)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) {
			console.log('BubbleManager: bank: rejected, no player stats', userId)
			return
		}

		// White pops from a rainbow storm bank into whichever tank this is
		const carried = readCounts(stats.carried, CARRY_SLOTS)
		const amount  = carried[color] + carried[WHITE_POP]
		if (amount <= 0) {
			console.log('BubbleManager: bank: nothing of that colour to deposit', userId, color)
			return
		}

		carried[color]     = 0
		carried[WHITE_POP] = 0
		stats.carried      = carried

		const unlocked = clampUnlocked(stats.unlockedColors)
		const pipesOn  = pipesOnForUnlocks(unlocked)
		if (stats.pipesOn !== pipesOn) stats.pipesOn = pipesOn
		depositToTank(userId, stats, color, amount)
		console.log('BubbleManager: bank:', userId, 'colour', color, 'banked', amount)
	}


	// MARK: depositToTank
	/**
	 * Adds pops to a player's tank of one colour. Every `getTankCapacity` launches
	 * the tank: bonus XP and a broadcast for the launch effect. Extra pops
	 * roll over into the next tankful. The launch that finishes a stage
	 * (`TANKS_PER_STAGE` of the newest colour) unlocks the next colour, and
	 * its cloud starts dropping out of the vent. If the next tank is then
	 * unlocked, the launched pops convert into it.
	 */
	function depositToTank(
		userId: string,
		stats : RunStats,
		color : number,
		amount: number
	): void {
		const fill = readCounts(stats.tankFill)
		fill[color] += amount

		const capacity = getTankCapacity(color)
		let launches   = 0
		while (fill[color] >= capacity) {
			fill[color] -= capacity
			launches    += 1
		}
		stats.tankFill = fill

		if (launches === 0) return
		const byColor = readCounts(stats.launchesByColor)
		byColor[color]       += launches
		stats.launchesByColor = byColor
		stats.tanksLaunched  += launches
		PlayerStatsTracker.increment(userId, PlayerStatsEnum.TANKS_BANKED, launches)
		PlayerStatsTracker.increment(userId, TANKS_BY_COLOR_STATS[color], launches)
		const xp = awardXp(userId, launches * getTankLaunchXp(color))
		void net.send(MessageType.NOTIFY_BUBBLES_TANK_LAUNCH, stampSentAt({ userId, color, xp }))
		console.log('BubbleManager: depositToTank: tank launched', userId, 'colour', color, 'xp', xp)

		applyEarnedUnlocks(userId, stats)
		feedNextTank(userId, stats, color, launches * capacity)
	}


	// MARK: feedNextTank
	/**
	 * Sends a launched tank's pops up its converter pipe, if the next tank
	 * is unlocked. The converted pops fill that next tank, which may launch
	 * in turn.
	 */
	function feedNextTank(
		userId: string,
		stats : RunStats,
		color : number,
		amount: number
	): void {
		const unlocked = clampUnlocked(stats.unlockedColors)
		if (!isPipeOn(color, unlocked) || amount <= 0) return

		const converted = convertLaunch(readCounts(stats.pipeHeld), color, amount, unlocked)
		stats.pipeHeld  = converted.held
		console.log('BubbleManager: feedNextTank:', userId, 'colour', color, 'sent', amount, 'as', converted.amount, 'held', converted.held)
		void net.send(MessageType.NOTIFY_BUBBLES_PIPE_DRAIN, stampSentAt({ userId, color, amount }))
		if (converted.amount > 0) depositToTank(userId, stats, color + 1, converted.amount)
	}


	// MARK: applyEarnedUnlocks
	/**
	 * Unlocks every colour whose stage the player's held tanks now finish,
	 * and starts those colours' clouds.
	 */
	function applyEarnedUnlocks(
		userId: string,
		stats : RunStats
	): void {
		const unlocked = clampUnlocked(stats.unlockedColors)
		const earned   = getEarnedUnlocks({ unlockedColors: unlocked, launchesByColor: readCounts(stats.launchesByColor) })
		if (earned <= unlocked) {
			const mask = pipesOnForUnlocks(unlocked)
			if (stats.pipesOn !== mask) stats.pipesOn = mask
			return
		}
		stats.unlockedColors = earned
		stats.pipesOn        = pipesOnForUnlocks(earned)
		refreshActiveColors()
		console.log('BubbleManager: applyEarnedUnlocks:', userId, 'unlocked colours', unlocked, '->', earned)
	}


	// MARK: tradeTanks
	/**
	 * Trades `TRADE_COST` full tanks of colour `from` for one tank of the
	 * next colour, for a player at the tank exchange. The next colour must
	 * be unlocked. The new tank counts toward the following unlock. Refused
	 * while the exchange is switched off (`ExchangeSettings.ENABLED`).
	 */
	export function tradeTanks(
		userId: string,
		from  : number
	): void {
		if (!ExchangeSettings.ENABLED) {
			console.log('BubbleManager: tradeTanks: rejected, the exchange is switched off', userId)
			return
		}
		if (!progressReady(userId)) return
		if (!Number.isInteger(from) || from < 0 || from >= POP_COLORS.length - 1) {
			console.log('BubbleManager: tradeTanks: rejected, bad colour', userId, from)
			return
		}

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearExchange(position.x, position.z, ExchangeSettings.TOLERANCE)) {
			console.log('BubbleManager: tradeTanks: rejected, too far from the exchange', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return
		if (from + 1 >= clampUnlocked(stats.unlockedColors)) {
			console.log('BubbleManager: tradeTanks: rejected, next colour locked', userId, from)
			return
		}

		const held = readCounts(stats.launchesByColor)
		if (held[from] < ExchangeSettings.TRADE_COST) {
			console.log('BubbleManager: tradeTanks: rejected, not enough tanks', userId, from, held[from])
			return
		}

		held[from]           -= ExchangeSettings.TRADE_COST
		held[from + 1]       += 1
		stats.launchesByColor = held
		console.log('BubbleManager: tradeTanks:', userId, 'colour', from, '->', from + 1, 'held', held)
		applyEarnedUnlocks(userId, stats)
	}


	// MARK: dropPending
	/**
	 * Forgets a player's queued pickups and cooldowns without applying them,
	 * for a player who has just ascended, so nothing from the old run lands
	 * in the new one.
	 */
	export function dropPending(userId: string): void {
		const key = normalizeUserId(userId)
		pendingCollect.delete(key)
		pendingRoomba.delete(key)
		lastPulseAt.delete(key)
		lastMortarAt.delete(key)
		zoops.delete(key)
		xpCarry.delete(key)
		bonusCount.delete(key)
	}


	// MARK: isShopOpenFor
	/**
	 * True once the shop is open to a player (`isShopOpen`). Until then its
	 * doors are shut and every shop request is refused.
	 */
	export function isShopOpenFor(userId: string): boolean {
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return false
		return isShopOpen(getLevelInfo(ScoreBoard.getScore(userId)).level, stats.ascensions ?? 0)
	}


	// MARK: isShopStationOpenFor
	/**
	 * True once `station` is available to a player (`isShopStationOpen`).
	 */
	export function isShopStationOpenFor(
		userId : string,
		station: ShopStation
	): boolean {
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return false
		return isShopStationOpen(station, getLevelInfo(ScoreBoard.getScore(userId)).level, stats.ascensions ?? 0)
	}


	// MARK: isAscensionTerminalVisibleFor
	/**
	 * True once the Ascension terminal is in the shop for a player.
	 */
	export function isAscensionTerminalVisibleFor(userId: string): boolean {
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return false
		return isAscensionTerminalVisible(stats.ascensions ?? 0, stats.launchesByColor ?? [])
	}


	// MARK: buyAbility
	/**
	 * Buys Auto pulse or Zoop with pops from the backpack, for a player at
	 * that ability's shop computer. Rejected when already owned or short of pops.
	 */
	export function buyAbility(
		userId : string,
		ability: unknown
	): void {
		if (!progressReady(userId)) return
		if (!isAbilityId(ability)) {
			console.log('BubbleManager: buyAbility: rejected, unknown ability', userId, ability)
			return
		}

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(ABILITY_SPOTS[ability], position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('BubbleManager: buyAbility: rejected, too far from the stand', userId, ability)
			return
		}

		if (ownsAbility(userId, ability)) {
			console.log('BubbleManager: buyAbility: rejected, already owned', userId, ability)
			return
		}
		if (!spendCarried(userId, getAbilityCost(ability))) {
			console.log('BubbleManager: buyAbility: rejected, not enough pops', userId, ability)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return
		if (ability === 'pulse') stats.ownsPulse = true
		else stats.ownsMortar = true
		console.log('BubbleManager: buyAbility:', userId, ability)
	}


	// MARK: ownsAbility
	/**
	 * True once a player has bought an ability at the ability shop.
	 */
	export function ownsAbility(
		userId : string,
		ability: AbilityId
	): boolean {
		const stats = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		if (stats === null) return false
		return ability === 'pulse' ? stats.ownsPulse === true : stats.ownsMortar === true
	}


	// MARK: getUnlockedColors
	/**
	 * How many colours a player has unlocked; one before their stats exist.
	 */
	export function getUnlockedColors(userId: string): number {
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
			&& current.rateScale === getRainScale(playerCount, rainBonus)
			&& current.totalSpawned === totalSpawned
			&& current.totalCollected === totalCollected) {
			return
		}

		ComponentStore.createOrReplace(SharedBubbleField, {
			epoch,
			spawnRate,
			maxBubbles,
			liveCount: bubbles.size,
			rateScale: getRainScale(playerCount, rainBonus),
			totalSpawned,
			totalCollected,
		})
	}


	// MARK: fireZoop
	/**
	 * Launches a ring from the sender's server position with their current
	 * stats, or from the position they sent when the server has none.
	 */
	export function fireZoop(
		userId: string,
		data  : RequestBubblesMortarPayload
	): void {
		if (data?.epoch !== epoch || !progressReady(userId) || !ownsAbility(userId, 'mortar')) return
		const { x, z } = data
		const length   = Math.hypot(x, z)
		const position = findPlayerPosition(userId) ?? { x: data.originX, z: data.originZ }
		if (!Number.isFinite(position.x) || !Number.isFinite(position.z)) return
		if (!Number.isFinite(length) || length <= 0) return

		const key      = normalizeUserId(userId)
		const now      = Date.now()
		const value    = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		const stats    = getStatsFor(userId)
		const lastUse  = lastMortarAt.get(key) ?? 0
		const cooldown = stats.zoopCooldownMs * BoostManager.cooldownMultiplier(userId, lastUse)
		if (now - lastUse < cooldown - MortarSettings.EARLY_MS) return

		lastMortarAt.set(key, now)
		zoops.set(key, {
			userId,
			x        : position.x,
			z        : position.z,
			dx       : x / length,
			dz       : z / length,
			speed    : stats.runSpeed * MortarSettings.SPEED_MULTIPLIER,
			radius   : stats.pickupDiameter / 2,
			startedAt: now,
			duration : getMortarDurationMs(value?.mortarCooldownRank ?? 0),
			distance : 0,
		})
	}


	// MARK: updateZoops
	function updateZoops(): void {
		const now = Date.now()
		for (const [key, shot] of zoops) {
			const age = Math.min(now - shot.startedAt, shot.duration)
			const end = getZoopDistance(shot.speed, shot.duration, age)
			if (end > shot.distance) sweepZoop(shot, end)
			shot.distance = end
			if (age >= shot.duration) zoops.delete(key)
		}
	}


	// MARK: sweepZoop
	/** Search around the segment midpoint, then test the closest point on the path. */
	function sweepZoop(
		shot: Zoop,
		end : number
	): void {
		const room = getBackpackRoom(shot.userId)
		if (room <= 0) return

		const mid      = (shot.distance + end) / 2
		const x        = shot.x + shot.dx * mid
		const z        = shot.z + shot.dz * mid
		const unlocked = getUnlockedColors(shot.userId)
		const ids      : number[] = []
		const colors   : number[] = []
		forEachLandedNear(x, z, shot.radius + end - mid, null, (id, bx, bz) => {
			const rx     = bx - shot.x
			const rz     = bz - shot.z
			const along  = Math.min(end, Math.max(shot.distance, rx * shot.dx + rz * shot.dz))
			const ox     = rx - along * shot.dx
			const oz     = rz - along * shot.dz
			if (ox * ox + oz * oz > shot.radius * shot.radius) return true

			const bubble = bubbles.get(id)
			if (!bubble) return true
			const color = colorFor(bubble, unlocked)
			if (!canCollectColor(color, unlocked)) return true
			removeBubble(id)
			ids.push(id)
			colors.push(color)
			return ids.length < room
		})
		queueCollect(shot.userId, ids, colors)
	}


	// MARK: collect
	/**
	 * Validates a player's pickup request and queues the accepted bubbles,
	 * up to the free space in their backpack. A bubble is accepted once it has
	 * landed and lies inside the reach plus a latency tolerance:
	 * - `pickup`: the pickup circle around the player.
	 * - `pulse`: the pulse radius around the player; once per cooldown, with
	 *   follow-up chunks within `PULSE_WINDOW_MS`.
	 * When the server has no transform for the player, the checks against the
	 * player's position are skipped and logged once.
	 */
	export function collect(
		userId     : string,
		clientEpoch: number,
		ids        : number[],
		kind       : CollectKind
	): void {
		if (clientEpoch !== epoch) return
		if (!Array.isArray(ids) || ids.length === 0) return
		if (!progressReady(userId)) return

		const key   = normalizeUserId(userId)
		const now   = Date.now()
		const stats = getStatsFor(userId)
		if (kind !== 'pickup' && !ownsAbility(userId, kind)) {
			console.log('BubbleManager: collect: rejected, ability not owned', userId, kind)
			return
		}
		if (kind === 'pulse' && !acceptAbility(lastPulseAt, key, now, stats.pulseCooldownMs * BoostManager.cooldownMultiplier(userId, lastPulseAt.get(key) ?? 0), BS.PULSE_EARLY_MS, BS.PULSE_WINDOW_MS)) return

		const position = findPlayerPosition(userId)
		if (position === null && !missingTransform.has(key)) {
			missingTransform.add(key)
			console.log('BubbleManager: collect: no server transform for player, skipping range check', userId)
		}

		let room = getBackpackRoom(userId)
		if (room <= 0) return

		const reach    = (kind === 'pulse' ? stats.pulseRadius : stats.pickupDiameter / 2) + BS.COLLECT_TOLERANCE * BoostManager.reachToleranceMultiplier(userId)
		const reachSq  = reach * reach
		const unlocked = getUnlockedColors(userId)
		const accepted : number[] = []
		const colors   : number[] = []

		const limit = Math.min(ids.length, BS.COLLECT_CHUNK_SIZE)
		for (let i = 0; i < limit && room > 0; i++) {
			const id     = ids[i]
			const bubble = bubbles.get(id)
			if (!bubble) continue
			if (now < bubble.landAt - BS.LAND_TOLERANCE_MS) continue
			const color = colorFor(bubble, unlocked)
			if (!canCollectColor(color, unlocked)) continue

			if (position !== null) {
				const dx = unpackX(bubble.packed) - position.x
				const dz = unpackZ(bubble.packed) - position.z
				if (dx * dx + dz * dz > reachSq) continue
			}

			removeBubble(id)
			accepted.push(id)
			colors.push(color)
			room -= 1
		}

		queueCollect(userId, accepted, colors)
	}


	// MARK: queueCollect
	function queueCollect(
		userId  : string,
		accepted: number[],
		colors  : number[]
	): void {
		if (accepted.length === 0) return

		const key = normalizeUserId(userId)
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


	// MARK: zap
	/**
	 * Lightning from a random colour's cloud strikes the ground near it and
	 * turns the landed pops within `LightningSettings.DIAMETER` that colour.
	 * It lands on the fullest of a few random spots, so it rarely misses.
	 * White pops keep their colour, since they already fit any tank.
	 */
	export function zap(): void {
		const now    = Date.now()
		const radius = LightningSettings.DIAMETER / 2
		const color  = pickRainColor(now)
		const from   = CHRISTMAS_REINDEER ? getReindeerDropPose(color, now) : getCloudPosition(color, now)

		let spot            = { x: from.x, z: from.z }
		let ids  : number[] = []
		for (let i = 0; i < LightningSettings.AIM_TRIES; i++) {
			const angle = Math.random() * Math.PI * 2
			const reach = Math.sqrt(Math.random()) * LightningSettings.REACH
			const tried = avoidTanks(clampX(from.x + Math.cos(angle) * reach), clampZ(from.z + Math.sin(angle) * reach))
			const found = findConvertible(tried.x, tried.z, radius, color)
			if (i > 0 && found.length <= ids.length) continue
			spot = tried
			ids  = found
		}

		const positions: number[] = []
		for (const id of ids) {
			const bubble = bubbles.get(id)
			if (!bubble) continue
			const before  = unpackColor(bubble.packed)
			bubble.base   = Math.min(bubble.base ?? before, before)
			bubble.packed = repackColor(bubble.packed, color)
			positions.push(bubble.packed)
		}

		void net.send(MessageType.NOTIFY_BUBBLES_ZAP, stampSentAt({ epoch, color, x: spot.x, z: spot.z, fromX: from.x, fromZ: from.z, ids, positions }))
		console.log('BubbleManager: zap: colour', color, 'at', spot.x.toFixed(1), spot.z.toFixed(1), 'converted', ids.length)
	}


	// MARK: findConvertible
	/** Landed pops within `radius` that a zap of `color` would change, up to `MAX_POPS`. */
	function findConvertible(
		x     : number,
		z     : number,
		radius: number,
		color : number
	): number[] {
		const ids: number[] = []
		forEachLandedNear(x, z, radius, null, (id) => {
			const bubble  = bubbles.get(id)
			const current = bubble ? unpackColor(bubble.packed) : color
			if (current !== color && current !== WHITE_POP) ids.push(id)
			return ids.length < LightningSettings.MAX_POPS
		})
		return ids
	}


	// MARK: colorFor
	/**
	 * A pop's colour for a player with `unlocked` colours. A pop that
	 * lightning turned a colour they have not unlocked stays its old colour
	 * for them, so another player's cloud never takes pops away.
	 */
	function colorFor(
		bubble  : Bubble,
		unlocked: number
	): number {
		const color = unpackColor(bubble.packed)
		if (bubble.base === undefined || canCollectColor(color, unlocked)) return color
		return bubble.base
	}


	// MARK: gridCell
	/** The grid cell holding a packed position. */
	function gridCell(packed: number): Set<number> {
		const cx = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(unpackX(packed) / GRID_CELL)))
		const cz = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(unpackZ(packed) / GRID_CELL)))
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
	 * Calls `visit` for every landed bubble of `color` (null matches all) within `radius` of
	 * (x, z), until it returns false. `color` is matched as a player with
	 * `unlocked` colours sees it (`colorFor`).
	 */
	function forEachLandedNear(
		x     : number,
		z     : number,
		radius: number,
		color : number | null,
		visit : (id: number, bx: number, bz: number, distSq: number) => boolean,
		unlocked: number = POP_COLORS.length
	): void {
		const now  = Date.now()
		const r2   = radius * radius
		const minX = Math.max(0, Math.floor((x - radius) / GRID_CELL))
		const maxX = Math.min(GRID_COLS - 1, Math.floor((x + radius) / GRID_CELL))
		const minZ = Math.max(0, Math.floor((z - radius) / GRID_CELL))
		const maxZ = Math.min(GRID_ROWS - 1, Math.floor((z + radius) / GRID_CELL))

		for (let cz = minZ; cz <= maxZ; cz++) {
			for (let cx = minX; cx <= maxX; cx++) {
				for (const id of grid[cx + cz * GRID_COLS]) {
					const bubble = bubbles.get(id)
					if (!bubble || now < bubble.landAt) continue
					if (color !== null && colorFor(bubble, unlocked) !== color) continue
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
	 * The nearest landed bubble of `color` within `radius` of (x, z), or
	 * null. Also null when `owner` has not unlocked that colour.
	 */
	export function findNearestLanded(
		owner : string,
		color : number,
		x     : number,
		z     : number,
		radius: number
	): { x: number, z: number } | null {
		const unlocked = getUnlockedColors(owner)
		if (color >= unlocked) return null

		let best  : { x: number, z: number } | null = null
		let bestD2 = Infinity
		forEachLandedNear(x, z, radius, color, (_id, bx, bz, d2) => {
			if (d2 < bestD2) {
				bestD2 = d2
				best   = { x: bx, z: bz }
			}
			return true
		}, unlocked)
		return best
	}


	// MARK: getBackpackRoom
	/**
	 * Free space in a player's backpack, counting pickups still queued.
	 */
	export function getBackpackRoom(userId: string): number {
		const key     = normalizeUserId(userId)
		const queued  = (pendingCollect.get(key)?.ids.length ?? 0) + (pendingRoomba.get(key)?.colors.length ?? 0)
		const carried = sumCounts(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.carried ?? [])
		return Math.max(0, getStatsFor(userId).backpackCapacity - carried - queued)
	}


	// MARK: collectForRoomba
	/**
	 * Takes the landed bubbles of a Roomba's colour within `radius` of it,
	 * up to the free space in its owner's backpack, and gives them to the
	 * owner: score, colour tally and backpack, as if they had picked them
	 * up. Broadcasts the pickups so clients fly them into the Roomba, and on
	 * to the owner.
	 */
	export function collectForRoomba(
		roombaId: number,
		owner   : string,
		color   : number,
		x       : number,
		z       : number,
		radius  : number
	): void {
		const unlocked = getUnlockedColors(owner)
		if (color >= unlocked) return
		const room = Math.min(getBackpackRoom(owner), BS.COLLECT_CHUNK_SIZE)
		if (room <= 0) return

		const ids: number[] = []
		forEachLandedNear(x, z, radius, color, (id) => {
			ids.push(id)
			return ids.length < room
		}, unlocked)
		if (ids.length === 0) return

		for (const id of ids) removeBubble(id)
		totalCollected += ids.length

		const key   = normalizeUserId(owner)
		const entry = pendingRoomba.get(key)
		if (entry) for (let i = 0; i < ids.length; i++) entry.colors.push(color)
		else pendingRoomba.set(key, { userId: owner, colors: ids.map(() => color) })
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

		const carried = readCounts(stats.carried, CARRY_SLOTS)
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


	// MARK: noteWeatherUsed
	/** Records that a player has bought from a weather computer, so nothing leads them there again. */
	export function noteWeatherUsed(userId: string): void {
		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats !== null) stats.weatherUsed = true
	}


	// MARK: refundCarried
	/**
	 * Puts `amount` pops of `color` into a player's backpack, as a shop
	 * refund. Returns false, changing nothing, when the backpack has too
	 * little room for all of them.
	 */
	export function refundCarried(
		userId: string,
		color : number,
		amount: number
	): boolean {
		if (!progressReady(userId)) return false
		if (!Number.isInteger(color) || color < 0 || color >= POP_COLORS.length) return false
		if (getBackpackRoom(userId) < amount) return false

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return false

		const carried = readCounts(stats.carried, CARRY_SLOTS)
		carried[color] += amount
		stats.carried  = carried
		return true
	}


	// MARK: addCarried
	/**
	 * Puts `amount` pops of `color` (a tank colour or white) in a player's
	 * backpack and counts them as collected. Reward pops may overflow the
	 * pack's capacity, so none are lost; pickups still stop at a full pack.
	 * Returns how many went in.
	 */
	export function addCarried(
		userId: string,
		color : number,
		amount: number
	): number {
		if (!progressReady(userId)) return 0
		if (!Number.isInteger(color) || color < 0 || color >= CARRY_SLOTS) return 0

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return 0

		const added = Math.max(0, Math.floor(amount))
		if (added <= 0) return 0

		const carried  = readCounts(stats.carried, CARRY_SLOTS)
		carried[color] += added
		stats.carried  = carried
		if (color < POP_COLORS.length) {
			const counts      = readCounts(stats.popsByColor)
			counts[color]    += added
			stats.popsByColor = counts
		}
		const gained = new Array<number>(CARRY_SLOTS).fill(0)
		gained[color] = added
		countPopStats(userId, gained)
		return added
	}


	// MARK: grantXp
	/**
	 * Adds a flat amount of XP to a player's score, with no perk or boost.
	 * For rewards that already say how much they give.
	 */
	export function grantXp(
		userId: string,
		amount: number
	): void {
		if (!progressReady(userId)) return
		ScoreBoard.applyDelta(userId, Math.max(0, Math.round(amount)))
	}


	// MARK: getPickupReach
	/** Radius of a player's pickup circle, in metres. */
	export function getPickupReach(userId: string): number {
		return getStatsFor(userId).pickupDiameter / 2
	}


	// MARK: getActiveColors
	/** Colours raining now: the most any present player has unlocked. */
	export function getActiveColors(): number {
		return activeColors
	}


	// MARK: isProgressReady
	/** True when the player's saved progress is loaded and they can act. */
	export function isProgressReady(userId: string): boolean {
		return progressReady(userId)
	}


	// MARK: upgradeMortar
	/**
	 * Buys the next Zoop duration rank with pops from the backpack,
	 * for a player at the Zoop shop computer. The range check is skipped when the
	 * server has no transform for them. Rejected when the rank is maxed or the
	 * backpack is short.
	 */
	export function upgradeMortar(userId: string): void {
		if (!progressReady(userId)) return

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(ABILITY_SPOTS.mortar, position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('BubbleManager: upgradeMortar: rejected, too far from the stand', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		if (stats.ownsMortar !== true) {
			console.log('BubbleManager: upgradeMortar: rejected, Zoop not owned', userId)
			return
		}
		const rank = stats.mortarCooldownRank ?? 0
		if (rank >= MortarSettings.MAX_DURATION_RANK) {
			console.log('BubbleManager: upgradeMortar: rejected, at max rank', userId)
			return
		}
		if (!spendCarried(userId, getMortarUpgradeCost(rank))) {
			console.log('BubbleManager: upgradeMortar: rejected, not enough pops', userId)
			return
		}

		stats.mortarCooldownRank = rank + 1
		console.log('BubbleManager: upgradeMortar:', userId, 'rank', rank + 1, 'duration', getMortarDurationMs(rank + 1))
	}


	// MARK: upgradeRoombaSpeed
	/**
	 * Buys the next Roomba speed rank with pops from the backpack, for a
	 * player at the Roomba upgrade computer who owns at least one Roomba. The
	 * rank covers all of their Roombas. The range check is skipped when the
	 * server has no transform for them. Rejected when the rank is maxed or
	 * the backpack is short.
	 */
	export function upgradeRoombaSpeed(userId: string): void {
		if (!progressReady(userId)) return

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(ROOMBA_SPEED_SPOT, position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('BubbleManager: upgradeRoombaSpeed: rejected, too far from the computer', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		const roombas = ComponentStore.getOrNull(SharedRoombas)?.roombas ?? []
		if (!roombas.some((roomba) => isSameUserId(roomba.owner, userId))) {
			console.log('BubbleManager: upgradeRoombaSpeed: rejected, owns no Roomba', userId)
			return
		}
		const rank = stats.roombaSpeedRank ?? 0
		if (rank >= RoombaSettings.MAX_SPEED_RANK) {
			console.log('BubbleManager: upgradeRoombaSpeed: rejected, at max rank', userId)
			return
		}
		if (!spendCarried(userId, getRoombaSpeedCost(rank))) {
			console.log('BubbleManager: upgradeRoombaSpeed: rejected, not enough pops', userId)
			return
		}

		stats.roombaSpeedRank = rank + 1
		console.log('BubbleManager: upgradeRoombaSpeed:', userId, 'rank', rank + 1, 'speed', getRoombaSpeed(rank + 1))
	}


	// MARK: buyRoombaLights
	/**
	 * Buys Roomba lights with pops from the backpack, the seventh Roomba
	 * upgrade, for a player at the Roomba upgrade computer who owns at
	 * least one Roomba and has finished the speed ranks. Bought once; it
	 * covers all of their Roombas. The range check is skipped when the
	 * server has no transform for them. Rejected when they have them
	 * already, the speed ranks are unfinished, or the backpack is short.
	 */
	export function buyRoombaLights(userId: string): void {
		if (!progressReady(userId)) return

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(ROOMBA_SPEED_SPOT, position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('BubbleManager: buyRoombaLights: rejected, too far from the computer', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return
		if (stats.roombaLights) {
			console.log('BubbleManager: buyRoombaLights: rejected, already owned', userId)
			return
		}

		const roombas = ComponentStore.getOrNull(SharedRoombas)?.roombas ?? []
		if (!roombas.some((roomba) => isSameUserId(roomba.owner, userId))) {
			console.log('BubbleManager: buyRoombaLights: rejected, owns no Roomba', userId)
			return
		}
		if ((stats.roombaSpeedRank ?? 0) < RoombaSettings.MAX_SPEED_RANK) {
			console.log('BubbleManager: buyRoombaLights: rejected, speed ranks come first', userId)
			return
		}
		if (!spendCarried(userId, RoombaSettings.LIGHTS_COST)) {
			console.log('BubbleManager: buyRoombaLights: rejected, not enough pops', userId)
			return
		}

		stats.roombaLights = true
		console.log('BubbleManager: buyRoombaLights:', userId)
	}


	// MARK: upgradeDepositRange
	/**
	 * Buys the next tank deposit range rank with pops from the backpack, for
	 * a player at the tank range shop computer. The range check is skipped
	 * when the server has no transform for them. Rejected when the rank is
	 * maxed or the backpack is short.
	 */
	export function upgradeDepositRange(userId: string): void {
		if (!progressReady(userId)) return

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(TANK_RANGE_SPOT, position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('BubbleManager: upgradeDepositRange: rejected, too far from the computer', userId)
			return
		}

		const stats = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (stats === null) return

		const ranks = readRanks(stats)
		const rank  = ranks[UpgradeId.DEPOSIT_RANGE]
		if (!canUpgrade(ranks, UpgradeId.DEPOSIT_RANGE)) {
			console.log('BubbleManager: upgradeDepositRange: rejected, at max rank', userId)
			return
		}
		if (!spendCarried(userId, getDepositRangeCost(rank))) {
			console.log('BubbleManager: upgradeDepositRange: rejected, not enough pops', userId)
			return
		}

		stats[RANK_FIELDS[UpgradeId.DEPOSIT_RANGE]] = rank + 1
		console.log('BubbleManager: upgradeDepositRange:', userId, 'rank', rank + 1)
	}


	// MARK: requestSnapshot
	/**
	 * Queues every live bubble for one player. Requests that come within
	 * `SNAPSHOT_MIN_MS` of their last snapshot share one, sent when that time
	 * is up, so repeated requests cost little and none are lost.
	 */
	export function requestSnapshot(userId: string): void {
		snapshotDue.set(normalizeUserId(userId), userId)
	}


	// MARK: sendDueSnapshots
	function sendDueSnapshots(): void {
		if (snapshotDue.size === 0) return

		const now = Date.now()
		for (const [key, userId] of snapshotDue) {
			if (now - (lastSnapshotAt.get(key) ?? -Infinity) < SNAPSHOT_MIN_MS) continue
			snapshotDue.delete(key)
			lastSnapshotAt.set(key, now)
			sendSnapshot(userId)
		}
	}


	// MARK: sendSnapshot
	/**
	 * Sends every live bubble to one player, in chunks.
	 */
	function sendSnapshot(userId: string): void {
		const unlocked = getUnlockedColors(userId)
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
			positions.push(repackColor(bubble.packed, colorFor(bubble, unlocked)))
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
	 * A player's stats from their confirmed score, upgrade ranks and reach
	 * bonus, with a running range pop applied. An ice pop is not: cooldown
	 * checks use `BoostManager.cooldownMultiplier`.
	 */
	function getStatsFor(userId: string): PlayerStats {
		const value = ComponentStore.getOrNull(PlayerBubbleStats, userId)
		const level = getLevelInfo(ScoreBoard.getScore(userId)).level
		const stats = getPlayerStats(level, readRanks(value), value?.reachBonus ?? 0, value?.perks ?? 0)
		return getBoostedStats(stats, BoostManager.isActive(userId, BoostKind.RANGE, SP.GRACE_MS), false)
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
		if (!progressReady(userId)) return

		const value = ComponentStore.getMutableOrNull(PlayerBubbleStats, userId)
		if (value === null) {
			console.error('BubbleManager: chooseUpgrade: no player entity for', userId)
			return
		}

		const ranks = readRanks(value)
		const prior = token > 0 ? choiceTokens.get(key) : undefined
		// Same click, and the rank it paid for is still there. A save used to
		// write an older copy back over this, so a retry with the rank gone
		// has to spend the point again.
		if (prior !== undefined && prior.token === token && (ranks[id] ?? 0) >= prior.rank) return

		const level = getLevelInfo(ScoreBoard.getScore(userId)).level
		if (getUnspentPoints(level, ranks) <= 0) {
			console.log('BubbleManager: chooseUpgrade: rejected, no points', userId, id)
			return
		}
		if (!isLevelUpUpgrade(id)) {
			console.log('BubbleManager: chooseUpgrade: rejected, bought in the shop', userId, id)
			return
		}
		if (!canUpgrade(ranks, id)) {
			console.log('BubbleManager: chooseUpgrade: rejected, at max rank', userId, id)
			return
		}
		if (isPulseUpgrade(id) && value.ownsPulse !== true) {
			console.log('BubbleManager: chooseUpgrade: rejected, Auto pulse not owned', userId, id)
			return
		}
		if (isZoopUpgrade(id) && value.ownsMortar !== true) {
			console.log('BubbleManager: chooseUpgrade: rejected, Zoop not owned', userId, id)
			return
		}

		const next = ranks[id] + 1
		value[RANK_FIELDS[id]] = next
		if (token > 0) choiceTokens.set(key, { token, rank: next })
		console.log('BubbleManager: chooseUpgrade:', userId, id, 'rank', next)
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
			awardXp(entry.userId, entry.ids.length)
			countColors(entry.userId, entry.colors)
		}
		const roomba = pendingRoomba.get(key)
		if (roomba) {
			pendingRoomba.delete(key)
			awardXp(roomba.userId, roomba.colors.length)
			countColors(roomba.userId, roomba.colors)
		}

		departed.add(key)
		choiceTokens.delete(key)
		waitingLogged.delete(key)
		missingTransform.delete(key)
		lastPulseAt.delete(key)
		lastMortarAt.delete(key)
		lastSnapshotAt.delete(key)
		snapshotDue.delete(key)
		forgetPlayerPosition(userId)
		zoops.delete(key)
		xpCarry.delete(key)
		bonusCount.delete(key)
	}


	// MARK: clear
	/**
	 * Removes every bubble and tells clients to drop theirs.
	 */
	export function clear(): void {
		bubbles.clear()
		for (const cell of grid) cell.clear()
		pendingSpawn.length = 0
		zoops.clear()
		pendingCollect.clear()
		// Already taken and shown flying into Roombas, so still awarded
		flushRoombaAwards()
		spawnAccum = 0
		void net.send(MessageType.NOTIFY_BUBBLES_CLEAR, stampSentAt({ epoch }))
		publishStats()
		console.log('BubbleManager: clear')
	}
}
