import { ColliderLayer, EasingFunction, engine, Entity, GltfContainer, GltfNodeModifiers, PlayerIdentityData, Transform, Tween, VisibilityComponent } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'

import { BoostKind, getBoostedStats, getBoostUntil } from 'src/shared/boosts'
import { BubbleSettings as BS, canCollectColor, CARRY_SLOTS, getLevelInfo, getSpawnStaggerMs, POP_COLORS, RAIN_COLORS, unpackColor, unpackX, unpackZ, WHITE_POP } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { PlayerBoosts } from 'src/shared/components/definitions/shared.playerRewards'
import { SharedScoreBoard } from 'src/shared/components/definitions/shared.gameData'
import { AbilityId } from 'src/shared/gadgets'
import { LightningSettings } from 'src/shared/lightning'
import { clampUnlocked } from 'src/shared/progression'
import { getRainFallDuration, ReindeerSettings } from 'src/shared/reindeer'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { SpecialPopSettings as SP } from 'src/shared/specialPops'
import { sumCounts } from 'src/shared/tanks'
import { getPlayerStats, getUnspentPoints, PlayerStats, readRanks, UpgradeRanks } from 'src/shared/upgrades'
import type { NotifyBubblesClearPayload, NotifyBubblesCollectPayload, NotifyBubblesSnapshotPayload, NotifyBubblesSpawnPayload, NotifyBubblesZapPayload, NotifyRoombasCollectPayload } from 'src/shared/types/shared-types'
import { clockSync } from 'src/shared/utils/clockSync'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { PopAudio } from 'src/client/bubbles/popAudio'
import { SystemProfiler } from 'src/client/bubbles/systemProfiler'
import { ClientMessaging } from 'src/client/clientMessaging'
import { getLocalUserId } from 'src/client/localPlayer'


type BubbleView = {
	id         : number
	color      : number
	x          : number
	z          : number
	entity     : Entity | null
	landed     : boolean
	fallStartAt: number
	/** The fall group carrying this pop's entity while it falls, or null. */
	group      : FallGroup | null
}

/**
 * One tweened parent for every pop due in the same `FALL_SLOT_MS` slot. The
 * Explorer echoes each playing Tween's Transform back to the scene every
 * renderer frame, so one Tween per pop (hundreds at a time) flooded the
 * scene tick. Children sit at their ground position; the parent falls from
 * its lane's cloud height to zero.
 */
type FallGroup = {
	lane   : RainLane
	entity : Entity
	slot   : number
	startAt: number
	members: number
}

type QueuedFall = {
	view : BubbleView
	dueAt: number
}

/**
 * Rain that shares a cloud height and fall time. Each lane has its own
 * queues, because both are read in time order from the front.
 */
type RainLane = {
	top      : number
	fallMs   : number
	fallQueue: QueuedFall[]
	landQueue: { view: BubbleView, landAt: number }[]
	fallHead : number
	landHead : number
	/** Falls in progress, by `FALL_SLOT_MS` slot. */
	groups   : Map<number, FallGroup>
}

type Zoomer = {
	entity   : Entity
	startX   : number
	startY   : number
	startZ   : number
	startedAt: number
	duration : number
	target   : Entity | null
	lastX    : number
	lastY    : number
	lastZ    : number
	isLocal  : boolean
	preview? : { dropAt: number, dropTop: number, fallMs: number, hold: boolean, onPickup: () => void }
}

/** A pop waiting to change colour in a zap, then to shrink back from its swell. */
type Recolor = {
	view   : BubbleView
	at     : number
	swollen: boolean
}

type Pending = {
	color : number
	x     : number
	z     : number
	sentAt: number
}


// MARK: Vars
const GRID_CELL          = 2
const GRID_COLS          = Math.ceil((BS.ARENA_OFFSET + BS.ARENA_SIZE_X) / GRID_CELL)
const GRID_ROWS          = Math.ceil((BS.ARENA_OFFSET + BS.ARENA_SIZE_Z) / GRID_CELL)
const BUBBLE_Y           = BS.FLOOR_Y + BS.BUBBLE_DIAMETER / 2
// Pops start at the cloud's centre, so they appear out of the cloud
const FALL_TOP           = (CHRISTMAS_REINDEER ? ReindeerSettings.HEIGHT + ReindeerSettings.TAIL_LIFT : BS.FLOOR_Y + BS.CLOUD_HEIGHT)
const BUBBLE_SCALE       = Vector3.create(BS.BUBBLE_DIAMETER, BS.BUBBLE_DIAMETER, BS.BUBBLE_DIAMETER)
const ZOOM_FALLBACK_RISE = 3.0
const PENDING_CHECK_MS   = 500
const ROOMBA_ZOOM_MS     = 350
// A zapped pop jumps to this size as it changes colour, then back
const ZAP_SWELL          = 1.7
const ZAP_SWELL_MS       = 140
// Pops due within one slot share a fall Tween; 50 ms apart is too little to read as bands
const FALL_SLOT_MS       = 50
// Cache key for the local player's predicted stats; user ids never look like this
const LOCAL_STATS_KEY    = '#local'

// Entity pool. Each colour is pre-built to POOL_WARM_PER_COLOR over the first
// frames, then grows on demand until the total reaches POOL_LIMIT. Entities
// are never destroyed; pooled ones are hidden with VisibilityComponent.
// POOL_LIMIT covers the default pop cap (all of one colour, since a new
// player only has red) plus room for flights.
const POOL_LIMIT          = BS.DEFAULT_MAX_BUBBLES + 1500
const POOL_WARM_PER_COLOR = 500
const POOL_BATCH          = 500
const POP_GLTF_PREFIX    = 'assets/gltf/pops/pop_'


// MARK: createLane
function createLane(
	top   : number,
	fallMs: number
): RainLane {
	return { top, fallMs, fallQueue: [], landQueue: [], fallHead: 0, landHead: 0, groups: new Map() }
}


/**
 * Client view of the bubble rain. Each drawn pop is one pooled entity: a
 * Transform plus the low-poly glTF for its colour (`scripts/gen-pop-mesh.js`
 * bakes the `RAIN_COLORS` values into those files). Falling pops ride
 * a shared, tweened parent per 50 ms slot (`FallGroup`) and leave it on landing. The grid
 * tracks landed pops for pickups. The entity pool is pre-warmed over the
 * first frames after init and grows on demand up to `POOL_LIMIT`; pooled
 * entities are hidden with VisibilityComponent (scaling 25k entities to zero
 * still cost the renderer). Pops beyond the limit are not drawn.
 *
 * Pickups are predicted locally: a bubble inside the local player's circle
 * zooms to them at once, and its id goes to the server in a batch. If the
 * server has not confirmed it after `COLLECT_PENDING_MS`, it is put back.
 */
export namespace BubbleField {

	const views        = new Map<number, BubbleView>()
	const grid         : number[][] = []
	const pools        : Entity[][] = RAIN_COLORS.map(() => [])
	const entityColor  = new Map<Entity, number>()
	const skyLane      = createLane(FALL_TOP, getRainFallDuration())
	const seedLane     = createLane(BS.FLOOR_Y + SP.SEED_CLOUD_HEIGHT, SP.SEED_FALL_MS)
	const lanes        = [skyLane, seedLane]
	const zoomers      : Zoomer[] = []
	const recolors     : Recolor[] = []
	const pending      = new Map<number, Pending>()
	const groupPool    : Entity[] = []
	const fallParents  = new Set<Entity>()
	const scores       = new Map<string, number>()
	const statsCache   = new Map<string, { source: unknown, level: number, range: boolean, ice: boolean, stats: PlayerStats }>()

	let epoch          = 0
	let entityCount    = 0
	let collectBuffer  : number[] = []
	let lastFlushAt    = 0
	let lastPendingAt  = 0
	let didInit        = false
	let shownColors    = 0
	let poolBuilt      = 0
	let poolWarned     = false


	// MARK: init
	/**
	 * Builds the grid, follows the field epoch and the scoreboard, and starts
	 * the per-frame system.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (let i = 0; i < GRID_COLS * GRID_ROWS; i++) {
			grid.push([])
		}

		ComponentStore.onChange(SharedBubbleField, (field) => {
			if (!field || field.epoch === 0 || field.epoch === epoch) return
			console.log('BubbleField: init: new epoch', field.epoch)
			clearAll()
			epoch = field.epoch
			ClientMessaging.requestBubblesSnapshot()
		})

		ComponentStore.onChange(SharedScoreBoard, (board) => {
			scores.clear()
			for (const entry of board?.scores ?? []) {
				scores.set(normalizeUserId(entry.userId), entry.score)
			}
		})

		// Pop Tweens never need the SDK's completion tracking (debug A/B switch)
		SystemProfiler.setSkipFilter((entity) => entityColor.has(entity) || fallParents.has(entity))

		engine.addSystem(update, undefined, 'BubbleField.update')
	}


	// MARK: getLocalUnlocked
	/**
	 * Colours the local player has unlocked. Pops of other colours are not
	 * shown to them and cannot be collected.
	 */
	export function getLocalUnlocked(): number {
		const userId = getLocalUserId()
		return clampUnlocked(userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.unlockedColors : 1)
	}


	// MARK: getScore
	/**
	 * Confirmed pickup total for a player, from the shared scoreboard.
	 */
	export function getScore(userId: string | undefined): number {
		if (!userId) return 0
		return scores.get(normalizeUserId(userId)) ?? 0
	}


	// MARK: getLocalTotal
	/**
	 * Local player's total including pickups still waiting for the server,
	 * so the progress meter moves the moment a bubble is picked up.
	 */
	export function getLocalTotal(): number {
		return getScore(getLocalUserId()) + pending.size
	}


	// MARK: getCarried
	/**
	 * Pops a player has in their backpack, per `RAIN_COLORS` index
	 * (confirmed): one entry per colour, then white.
	 */
	export function getCarried(userId: string | undefined): number[] {
		const carried = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.carried : undefined
		const counts  : number[] = []
		for (let i = 0; i < CARRY_SLOTS; i++) counts.push(carried?.[i] ?? 0)
		return counts
	}


	// MARK: getTankFill
	/**
	 * Pops a player has banked in each tank toward its next launch.
	 */
	export function getTankFill(userId: string | undefined): number[] {
		const fill = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.tankFill : undefined
		return POP_COLORS.map((_, index) => fill?.[index] ?? 0)
	}


	// MARK: getLocalCarriedTotal
	/**
	 * Pops in the local backpack, counting predicted pickups not yet confirmed.
	 * Used to stop collecting early. The HUD full warning uses
	 * `isLocalPackFull`, which does not, so a rejected pickup cannot report
	 * a full pack while the bar is empty.
	 */
	export function getLocalCarriedTotal(): number {
		return sumCounts(getCarried(getLocalUserId())) + pending.size
	}


	// MARK: isLocalPackFull
	/**
	 * True when the server-confirmed backpack has no free space. Pickups
	 * still waiting on the server are not counted.
	 */
	export function isLocalPackFull(): boolean {
		const capacity = getLocalStats().backpackCapacity
		if (capacity <= 0) return false
		return sumCounts(getCarried(getLocalUserId())) >= capacity
	}


	// MARK: getLocalRoom
	/**
	 * Free space in the local backpack.
	 */
	export function getLocalRoom(): number {
		return Math.max(0, getLocalStats().backpackCapacity - getLocalCarriedTotal())
	}


	// MARK: previewDrop
	/**
	 * Drop a display-only red pop that stays on the floor until
	 * `previewCollectHeld` flies it to the pack. It never enters the
	 * collectable grid.
	 */
	export function previewDrop(
		ground  : Vector3,
		delayMs : number,
		dropTop : number
	): void {
		const entity = acquireEntity(0)
		if (entity === null) return
		const dropAt = Date.now() + delayMs
		const fallMs = getRainFallDuration()
		zoomers.push({
			entity,
			startX   : ground.x,
			startY   : BUBBLE_Y,
			startZ   : ground.z,
			startedAt: Number.POSITIVE_INFINITY,
			duration : BS.ZOOM_DURATION_MS * 2,
			target   : null,
			lastX    : ground.x,
			lastY    : BUBBLE_Y,
			lastZ    : ground.z,
			isLocal  : true,
			preview  : { dropAt, dropTop, fallMs, hold: true, onPickup: () => {} },
		})
	}


	// MARK: previewCollectHeld
	/** Fly every held tutorial pop into `pack`, staggered, and report each pickup. */
	export function previewCollectHeld(
		pack    : Vector3,
		onPickup: () => void
	): void {
		let index = 0
		const now = Date.now()
		for (const zoomer of zoomers) {
			if (!zoomer.preview?.hold) continue
			zoomer.preview.hold     = false
			zoomer.preview.onPickup = onPickup
			zoomer.startedAt        = now + 350 + index * 580
			zoomer.lastX            = pack.x
			zoomer.lastY            = pack.y
			zoomer.lastZ            = pack.z
			index++
		}
	}


	// MARK: clearPreviewPops
	/** Remove leftover tutorial pops from the flight pool. */
	export function clearPreviewPops(): void {
		for (let i = zoomers.length - 1; i >= 0; i--) {
			const zoomer = zoomers[i]
			if (!zoomer.preview) continue
			releaseEntity(zoomer.entity)
			zoomers.splice(i, 1)
		}
	}


	// MARK: launchFlights
	/**
	 * Flies `count` pops of a colour from a point to a target entity, staggered
	 * over `spreadMs`, using the pickup flight (hop, wobble, zip). Used for
	 * banking into a tank and for tank launches. They pop on arrival, with the
	 * sound when `withSound` is set. Pops are skipped if the pool runs dry.
	 */
	export function launchFlights(
		colorIndex: number,
		fromX     : number,
		fromY     : number,
		fromZ     : number,
		target    : Entity,
		count     : number,
		spreadMs  : number,
		duration  : number,
		withSound : boolean,
		scatter   : number = 0.6
	): void {
		const now = Date.now()
		for (let i = 0; i < count; i++) {
			const entity = acquireEntity(colorIndex)
			if (entity === null) return

			const x = fromX + (Math.random() - 0.5) * scatter
			const y = fromY + Math.random() * scatter * 0.5
			const z = fromZ + (Math.random() - 0.5) * scatter
			const transform = Transform.getMutable(entity)
			transform.position = Vector3.create(x, y, z)

			zoomers.push({
				entity,
				startX   : x,
				startY   : y,
				startZ   : z,
				startedAt: now + (count > 1 ? (i / (count - 1)) * spreadMs : 0),
				duration,
				target,
				lastX    : x,
				lastY    : y + ZOOM_FALLBACK_RISE,
				lastZ    : z,
				isLocal  : withSound,
			})
		}
	}


	// MARK: getPerks
	/**
	 * A player's ascension perk mask, or 0 before their stats exist.
	 */
	export function getPerks(userId: string | undefined): number {
		return (userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.perks : 0) ?? 0
	}


	// MARK: getReachBonus
	/**
	 * A player's debug reach bonus in metres, from `PlayerBubbleStats`.
	 */
	export function getReachBonus(userId: string | undefined): number {
		if (!userId) return 0
		return ComponentStore.getOrNull(PlayerBubbleStats, userId)?.reachBonus ?? 0
	}


	// MARK: getPopsByColor
	/**
	 * A player's confirmed pops collected per `POP_COLORS` index.
	 */
	export function getPopsByColor(userId: string | undefined): number[] {
		const counts = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.popsByColor : undefined
		return POP_COLORS.map((_, index) => counts?.[index] ?? 0)
	}


	// MARK: localOwns
	/**
	 * True once the local player has bought an ability at the ability shop.
	 */
	export function localOwns(ability: AbilityId): boolean {
		const userId = getLocalUserId()
		const stats  = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		if (stats === null) return false
		return ability === 'pulse' ? stats.ownsPulse === true : stats.ownsMortar === true
	}


	// MARK: getRanks
	/**
	 * A player's upgrade ranks from `PlayerBubbleStats`.
	 */
	export function getRanks(userId: string | undefined): UpgradeRanks {
		return readRanks(userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null)
	}


	// MARK: getStatsFor
	/**
	 * A player's stats from their confirmed score, upgrades, reach bonus
	 * and running range or ice pop.
	 */
	export function getStatsFor(userId: string): PlayerStats {
		return getCachedStats(normalizeUserId(userId), userId, getScore(userId))
	}


	// MARK: getLocalStats
	/**
	 * The local player's stats. The level uses the predicted total so it
	 * changes the moment a level is reached.
	 */
	export function getLocalStats(): PlayerStats {
		return getCachedStats(LOCAL_STATS_KEY, getLocalUserId(), getLocalTotal())
	}


	// MARK: getCachedStats
	/**
	 * Stats are read by several systems every frame, for every player.
	 * They only change with the level, the player's synced stats and their
	 * range and ice pops, and a synced update replaces the stats object, so
	 * these make a cache key.
	 * Callers must treat the result as read-only.
	 */
	function getCachedStats(
		key   : string,
		userId: string | undefined,
		total : number
	): PlayerStats {
		const source = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		const level  = getLevelInfo(total).level
		const range  = hasBoost(userId, BoostKind.RANGE)
		const ice    = hasBoost(userId, BoostKind.ICE)
		const hit    = statsCache.get(key)
		if (hit !== undefined && hit.source === source && hit.level === level && hit.range === range && hit.ice === ice) return hit.stats

		const stats = getBoostedStats(getPlayerStats(level, readRanks(source), source?.reachBonus ?? 0, source?.perks ?? 0), range, ice)
		statsCache.set(key, { source, level, range, ice, stats })
		return stats
	}


	// MARK: hasBoost
	/** True while a player's boost from a special pop runs. */
	export function hasBoost(
		userId: string | undefined,
		kind  : BoostKind
	): boolean {
		if (!userId) return false
		return getBoostUntil(ComponentStore.getOrNull(PlayerBoosts, userId), kind) > Date.now() - clockSync.getOffset()
	}


	// MARK: getLocalUnspentPoints
	/**
	 * Upgrade points the local player can spend now. Uses the confirmed score,
	 * so the server agrees the points exist.
	 */
	export function getLocalUnspentPoints(): number {
		const userId = getLocalUserId()
		return getUnspentPoints(getLevelInfo(getScore(userId)).level, getRanks(userId))
	}


	// MARK: getStats
	/**
	 * Counts for the debug readout.
	 */
	export function getStats(): { views: number, entities: number, drawn: number, falling: number, zooming: number, pending: number } {
		return {
			views   : views.size,
			entities: entityCount,
			drawn   : entityCount - pools.reduce((sum, pool) => sum + pool.length, 0),
			falling : lanes.reduce((sum, lane) => sum + (lane.fallQueue.length - lane.fallHead) + (lane.landQueue.length - lane.landHead), 0),
			zooming : zoomers.length,
			pending : pending.size,
		}
	}


	// MARK: handleSpawn
	/**
	 * Queues a batch of new rain, staggered over the batch interval. Rain
	 * from a cloud seed falls in its own lane, without the reindeer's hold.
	 */
	export function handleSpawn(data: NotifyBubblesSpawnPayload): void {
		if (data.epoch !== epoch) return

		const sentAt   = Number(data.sentAt) + clockSync.getOffset()
		const lane     = data.seed ? seedLane : skyLane
		const now      = data.seed ? sentAt : CHRISTMAS_REINDEER ? sentAt + BS.SPAWN_BATCH_INTERVAL_MS : Date.now()
		const count    = data.positions.length
		const unlocked = getLocalUnlocked()
		for (let i = 0; i < count; i++) {
			const packed = data.positions[i]
			const color  = unpackColor(packed)
			if (!canCollectColor(color, unlocked)) continue

			const view   : BubbleView = {
				id         : data.firstId + i,
				color,
				x          : unpackX(packed),
				z          : unpackZ(packed),
				entity     : null,
				landed     : false,
				fallStartAt: 0,
				group      : null,
			}
			views.set(view.id, view)
			lane.fallQueue.push({ view, dueAt: now + getSpawnStaggerMs(i, count) })
		}
	}


	// MARK: handleSnapshot
	/**
	 * Places bubbles that were already on the ground when this player arrived.
	 */
	export function handleSnapshot(data: NotifyBubblesSnapshotPayload): void {
		if (data.epoch !== epoch) return

		const unlocked = getLocalUnlocked()
		for (let i = 0; i < data.ids.length; i++) {
			const id = data.ids[i]
			if (pending.has(id)) continue

			const packed = data.positions[i]
			const color  = unpackColor(packed)
			if (!canCollectColor(color, unlocked)) continue

			const view = views.get(id)
			if (view) {
				// Zapped to a colour that was locked for this player until now
				if (view.color !== color) {
					view.color = color
					swapEntityColor(view)
				}
				continue
			}
			placeLanded(id, color, unpackX(packed), unpackZ(packed))
		}
	}


	// MARK: handleZap
	/**
	 * Lightning turned some pops another colour. Their colour changes at
	 * once; their models change in a wave outward from the strike. Pops that
	 * were a colour this player cannot see appear. The caller checks the
	 * local player has unlocked the new colour. Returns false for an old field.
	 */
	export function handleZap(data: NotifyBubblesZapPayload): boolean {
		if (data.epoch !== epoch) return false

		const now    = Date.now()
		const radius = LightningSettings.DIAMETER / 2
		for (let i = 0; i < data.ids.length; i++) {
			const id    = data.ids[i]
			const taken = pending.get(id)
			if (taken) {
				taken.color = data.color
				continue
			}

			const x    = unpackX(data.positions[i])
			const z    = unpackZ(data.positions[i])
			const view = views.get(id)
			if (!view) {
				placeLanded(id, data.color, x, z)
				continue
			}
			view.color = data.color
			const share = Math.min(1, Math.hypot(x - data.x, z - data.z) / radius)
			recolors.push({ view, at: now + share * LightningSettings.SPREAD_MS, swollen: false })
		}
		return true
	}


	// MARK: handleCollect
	/**
	 * Server-confirmed pickups. The local player's were already predicted;
	 * other players' bubbles zoom to that player's avatar.
	 */
	export function handleCollect(data: NotifyBubblesCollectPayload): void {
		if (data.epoch !== epoch) return

		const isLocal = isSameUserId(data.userId, getLocalUserId())
		// A collector we cannot see still gets a visible flight, up and away
		const target  = isLocal ? engine.PlayerEntity : findPlayerEntity(data.userId)
		const now     = Date.now()

		for (const id of data.ids) {
			if (pending.delete(id)) continue

			const view = views.get(id)
			if (!view) continue

			startZoom(view, target, isLocal, now, BS.ZOOM_DURATION_MS)
		}
	}


	// MARK: handleClear
	/**
	 * Drops every bubble on the server's request.
	 */
	export function handleClear(data: NotifyBubblesClearPayload): void {
		if (data.epoch !== epoch) return
		clearAll()
	}


	// MARK: update
	function update(): void {
		const now = Date.now()

		checkUnlocked()

		if (poolBuilt < POOL_WARM_PER_COLOR * POP_COLORS.length) buildPoolBatch()

		for (const lane of lanes) {
			startDueFalls(lane, now)
			landDueBubbles(lane, now)
		}
		if (recolors.length > 0) stepRecolors(now)
		detectLocalPickups(now)
		updateZoomers(now)

		if (collectBuffer.length > 0 && now - lastFlushAt >= BS.COLLECT_FLUSH_MS) {
			flushCollects(now)
		}
		if (now - lastPendingAt >= PENDING_CHECK_MS) {
			lastPendingAt = now
			restoreExpiredPending(now)
		}
	}


	// MARK: stepRecolors
	/**
	 * Swaps zapped pops to their new colour as the wave reaches them, each
	 * with a brief swell. Two writes per pop, not one per frame. A pop picked
	 * up meanwhile is skipped.
	 */
	function stepRecolors(now: number): void {
		let kept = 0
		for (const entry of recolors) {
			const { view } = entry
			if (views.get(view.id) !== view) continue
			if (now < entry.at) {
				recolors[kept++] = entry
				continue
			}

			if (!entry.swollen) {
				swapEntityColor(view)
				setViewSize(view, BS.BUBBLE_DIAMETER * ZAP_SWELL)
				entry.swollen    = true
				entry.at         = now + ZAP_SWELL_MS
				recolors[kept++] = entry
				continue
			}
			setViewSize(view, BS.BUBBLE_DIAMETER)
		}
		recolors.length = kept
	}


	// MARK: setViewSize
	function setViewSize(
		view: BubbleView,
		size: number
	): void {
		if (view.entity === null) return
		Transform.getMutable(view.entity).scale = Vector3.create(size, size, size)
	}


	// MARK: swapEntityColor
	/**
	 * Gives a drawn pop an entity of its current colour in the same place, and
	 * returns the old one to its pool. Each colour is its own glTF, so this
	 * reuses loaded models. With the pool exhausted it keeps the old look.
	 */
	function swapEntityColor(view: BubbleView): void {
		const old = view.entity
		if (old === null || entityColor.get(old) === view.color) return
		const next = acquireEntity(view.color)
		if (next === null) return

		const from = Transform.getMutable(old)
		const to   = Transform.getMutable(next)
		to.parent   = from.parent
		to.position = Vector3.clone(from.position)
		to.scale    = BUBBLE_SCALE
		from.parent = undefined
		from.scale  = BUBBLE_SCALE
		setShown(next, true)
		releaseEntity(old)
		view.entity = next
	}


	// MARK: checkUnlocked
	/**
	 * When the local player unlocks a colour, asks for a snapshot so that
	 * colour's pops already on the ground appear. When they lose colours
	 * (an ascension), drops the pops they can no longer collect.
	 */
	function checkUnlocked(): void {
		const userId = getLocalUserId()
		const stats  = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId) : null
		// No stats yet is not "only red": wiping the field here would hide
		// colours that load a moment later
		if (stats === null) return

		const unlocked = clampUnlocked(stats.unlockedColors)
		if (unlocked === shownColors) return

		if (unlocked > shownColors) {
			const grew  = shownColors > 0
			shownColors = unlocked
			if (grew && epoch !== 0) ClientMessaging.requestBubblesSnapshot()
			return
		}

		shownColors = unlocked
		forgetUncollectable(unlocked)
	}


	// MARK: forgetUncollectable
	/**
	 * Removes pops of colours the local player can no longer collect, including
	 * ones already flying into them. The server rejects those pickups, so
	 * leaving them predicted only fills the backpack with nothing.
	 */
	function forgetUncollectable(unlocked: number): void {
		let removed = 0

		for (const view of Array.from(views.values())) {
			if (canCollectColor(view.color, unlocked)) continue
			removeView(view)
			removed += 1
		}

		for (const [id, entry] of Array.from(pending.entries())) {
			if (canCollectColor(entry.color, unlocked)) continue
			pending.delete(id)
			removed += 1
		}

		for (let i = zoomers.length - 1; i >= 0; i--) {
			const color = entityColor.get(zoomers[i].entity)
			if (color === undefined || canCollectColor(color, unlocked)) continue
			releaseEntity(zoomers[i].entity)
			zoomers.splice(i, 1)
			removed += 1
		}

		if (removed > 0) console.log('BubbleField: forgetUncollectable: hid', removed, 'pops, unlocked', unlocked)
	}


	// MARK: startDueFalls
	/**
	 * Starts each pop's fall from when it was due, not from this tick, as a
	 * child of its slot's fall group. A pop that came due during a slow tick
	 * joins part-way down, so a long tick does not release its pops together
	 * as one horizontal band. Landing still follows the pop's own due time,
	 * which is when the server counts it as landed.
	 */
	function startDueFalls(
		lane: RainLane,
		now : number
	): void {
		while (lane.fallHead < lane.fallQueue.length && lane.fallQueue[lane.fallHead].dueAt <= now) {
			const { view, dueAt } = lane.fallQueue[lane.fallHead]
			lane.fallHead += 1
			if (views.get(view.id) !== view) continue

			const entity     = acquireEntity(view.color)
			const group      = entity !== null ? joinFallGroup(lane, dueAt, now) : null
			view.entity      = entity
			view.group       = group
			view.fallStartAt = group?.startAt ?? dueAt
			lane.landQueue.push({ view, landAt: dueAt + lane.fallMs })
			if (entity === null) continue

			const transform = Transform.getMutable(entity)
			transform.scale = BUBBLE_SCALE
			if (group !== null) {
				transform.parent   = group.entity
				transform.position = Vector3.create(view.x, BUBBLE_Y, view.z)
			} else {
				// Already down: landDueBubbles settles it this tick
				transform.position = Vector3.create(view.x, BUBBLE_Y, view.z)
			}
			setShown(entity, true)
		}
		compactQueue(lane.fallQueue, lane.fallHead, (next) => { lane.fallHead = next })
	}


	// MARK: joinFallGroup
	/**
	 * The fall group for `dueAt`'s slot, started part-way if the slot began
	 * before this tick. Null when the slot's fall is already over.
	 */
	function joinFallGroup(
		lane : RainLane,
		dueAt: number,
		now  : number
	): FallGroup | null {
		const slot    = Math.floor(dueAt / FALL_SLOT_MS)
		let group     = lane.groups.get(slot)
		if (group === undefined) {
			const startAt  = slot * FALL_SLOT_MS
			const progress = (now - startAt) / lane.fallMs
			const drop     = lane.top - BUBBLE_Y
			if (progress >= 1) return null

			const entity   = groupPool.pop() ?? createGroupEntity()
			const transform = Transform.getMutable(entity)
			transform.position = Vector3.create(0, drop * (1 - progress * progress), 0)
			Tween.createOrReplace(entity, {
				mode          : Tween.Mode.Move({ start: Vector3.create(0, drop, 0), end: Vector3.Zero() }),
				duration      : lane.fallMs,
				easingFunction: EasingFunction.EF_EASEINQUAD,
				currentTime   : progress,
				playing       : true,
			})
			group = { lane, entity, slot, startAt, members: 0 }
			lane.groups.set(slot, group)
		}
		group.members += 1
		return group
	}


	// MARK: createGroupEntity
	function createGroupEntity(): Entity {
		const entity = engine.addEntity()
		Transform.create(entity)
		fallParents.add(entity)
		return entity
	}


	// MARK: leaveFallGroup
	/**
	 * Takes a pop's entity off its fall group, back to world space at
	 * `y`, and frees the group once its last pop has left.
	 */
	function leaveFallGroup(
		view: BubbleView,
		y   : number
	): void {
		const group = view.group
		if (group === null) return
		view.group = null

		if (view.entity !== null) {
			const transform = Transform.getMutable(view.entity)
			transform.parent   = undefined
			transform.position = Vector3.create(view.x, y, view.z)
		}

		group.members -= 1
		if (group.members > 0) return
		Tween.deleteFrom(group.entity)
		if (group.lane.groups.get(group.slot) === group) group.lane.groups.delete(group.slot)
		groupPool.push(group.entity)
	}


	// MARK: landDueBubbles
	function landDueBubbles(
		lane: RainLane,
		now : number
	): void {
		while (lane.landHead < lane.landQueue.length && lane.landQueue[lane.landHead].landAt <= now) {
			const { view } = lane.landQueue[lane.landHead]
			lane.landHead += 1
			if (views.get(view.id) !== view || view.landed) continue

			view.landed = true
			gridAdd(view)

			// Off its fall group, so the group's Tween can end once it is empty
			leaveFallGroup(view, BUBBLE_Y)
		}
		compactQueue(lane.landQueue, lane.landHead, (next) => { lane.landHead = next })
	}


	// MARK: compactQueue
	/** Drops consumed entries from the front once enough have built up. */
	function compactQueue<T>(
		queue  : T[],
		head   : number,
		setHead: (next: number) => void
	): void {
		if (head < 512 || head * 2 < queue.length) return
		queue.splice(0, head)
		setHead(0)
	}


	// MARK: detectLocalPickups
	function detectLocalPickups(now: number): void {
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player || epoch === 0) return

		const room = getLocalRoom()
		if (room <= 0) return

		const radius = getLocalStats().pickupDiameter / 2
		claimWithin(player.position.x, player.position.z, radius, now, collectBuffer, 0, BS.ZOOM_DURATION_MS, room)
	}


	// MARK: pulse
	/**
	 * Pulls in landed bubbles within `radius` of the local player, up to the
	 * free space in the backpack. Each bubble waits until the expanding wave
	 * reaches it, then flies in. The ids go to the server at once as a pulse
	 * request. Returns how many were caught.
	 */
	export function pulse(radius: number): number {
		const player = Transform.getOrNull(engine.PlayerEntity)
		const room   = getLocalRoom()
		if (!player || epoch === 0 || room <= 0) return 0

		const ids = claimWithin(player.position.x, player.position.z, radius, Date.now(), [], BS.PULSE_WAVE_SPEED, BS.PULSE_ZOOM_DURATION_MS, room)
		for (let start = 0; start < ids.length; start += BS.COLLECT_CHUNK_SIZE) {
			ClientMessaging.requestBubblesPulse(epoch, ids.slice(start, start + BS.COLLECT_CHUNK_SIZE))
		}
		return ids.length
	}


	// MARK: fireZoop
	/** Requests a Zoop in the current field once the snapshot is available. */
	export function fireZoop(
		direction: Vector3,
		origin   : Vector3
	): boolean {
		if (epoch === 0) return false
		ClientMessaging.requestBubblesMortar({
			epoch,
			x      : direction.x,
			z      : direction.z,
			originX: origin.x,
			originZ: origin.z,
		})
		return true
	}


	// MARK: handleRoombaCollect
	/**
	 * A Roomba took pops: each flies into the Roomba's model. With no model
	 * yet, they fly up and away.
	 */
	export function handleRoombaCollect(
		data  : NotifyRoombasCollectPayload,
		target: Entity | null
	): void {
		if (data.epoch !== epoch) return

		const now = Date.now()
		for (const id of data.ids) {
			// Already seen flying to the local player; never put it back
			if (pending.delete(id)) continue
			const view = views.get(id)
			if (view) startZoom(view, target, false, now, ROOMBA_ZOOM_MS)
		}
	}


	// MARK: anyLandedWithin
	/**
	 * True when at least one landed pop the local player can collect lies
	 * within `radius`. Used to auto-fire the pulse only when it would catch
	 * something.
	 */
	export function anyLandedWithin(radius: number): boolean {
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player || epoch === 0) return false

		const px       = player.position.x
		const pz       = player.position.z
		const unlocked = getLocalUnlocked()
		const r2       = radius * radius
		const minX     = Math.max(0, Math.floor((px - radius) / GRID_CELL))
		const maxX     = Math.min(GRID_COLS - 1, Math.floor((px + radius) / GRID_CELL))
		const minZ     = Math.max(0, Math.floor((pz - radius) / GRID_CELL))
		const maxZ     = Math.min(GRID_ROWS - 1, Math.floor((pz + radius) / GRID_CELL))

		for (let cz = minZ; cz <= maxZ; cz++) {
			for (let cx = minX; cx <= maxX; cx++) {
				for (const id of grid[cx + cz * GRID_COLS]) {
					const view = views.get(id)
					if (!view || !canCollectColor(view.color, unlocked)) continue
					const dx = view.x - px
					const dz = view.z - pz
					if (dx * dx + dz * dz <= r2) return true
				}
			}
		}
		return false
	}


	// MARK: claimWithin
	/**
	 * Predicts pickups of landed bubbles inside a circle: marks them pending,
	 * adds their ids to `out`, and starts their flight to the local player.
	 * With a `waveSpeed`, each flight waits for a wave travelling outward from
	 * the player. Claims at most `max`. Returns `out`.
	 */
	function claimWithin(
		px       : number,
		pz       : number,
		radius   : number,
		now      : number,
		out      : number[],
		waveSpeed: number,
		duration : number,
		max      : number
	): number[] {
		let left       = max
		const unlocked = getLocalUnlocked()
		const r2       = radius * radius
		const minX     = Math.max(0, Math.floor((px - radius) / GRID_CELL))
		const maxX     = Math.min(GRID_COLS - 1, Math.floor((px + radius) / GRID_CELL))
		const minZ     = Math.max(0, Math.floor((pz - radius) / GRID_CELL))
		const maxZ     = Math.min(GRID_ROWS - 1, Math.floor((pz + radius) / GRID_CELL))
		if (minX > maxX || minZ > maxZ) return out

		for (let cz = minZ; cz <= maxZ; cz++) {
			for (let cx = minX; cx <= maxX; cx++) {
				const cell = grid[cx + cz * GRID_COLS]
				for (let i = cell.length - 1; i >= 0; i--) {
					const view = views.get(cell[i])
					if (!view || !canCollectColor(view.color, unlocked)) continue

					const dx     = view.x - px
					const dz     = view.z - pz
					const distSq = dx * dx + dz * dz
					if (distSq > r2) continue

					const delay = waveSpeed > 0 ? (Math.sqrt(distSq) / waveSpeed) * 1000 : 0
					pending.set(view.id, { color: view.color, x: view.x, z: view.z, sentAt: now })
					out.push(view.id)
					startZoom(view, engine.PlayerEntity, true, now + delay, duration)
					left -= 1
					if (left <= 0) return out
				}
			}
		}
		return out
	}


	// MARK: flushCollects
	function flushCollects(now: number): void {
		lastFlushAt = now
		for (let start = 0; start < collectBuffer.length; start += BS.COLLECT_CHUNK_SIZE) {
			ClientMessaging.requestBubblesCollect(epoch, collectBuffer.slice(start, start + BS.COLLECT_CHUNK_SIZE))
		}
		collectBuffer = []
	}


	// MARK: restoreExpiredPending
	/** Puts back predicted pickups the server never confirmed. */
	function restoreExpiredPending(now: number): void {
		const unlocked = getLocalUnlocked()
		for (const [id, entry] of pending) {
			if (now - entry.sentAt < BS.COLLECT_PENDING_MS) continue
			pending.delete(id)
			// A colour locked since the pickup was predicted stays gone
			if (!canCollectColor(entry.color, unlocked)) continue
			placeLanded(id, entry.color, entry.x, entry.z)
		}
	}


	// MARK: startZoom
	/**
	 * Hands a bubble to a flight toward `target`. Every pickup goes through
	 * here: a bubble is never removed without being seen to fly in and pop.
	 * `startAt` may be in the future, and the bubble waits where it is until
	 * then. A bubble still falling flies from its current height; one that has
	 * not started falling gets an entity first. With no target entity, the
	 * bubble flies up and away from where it sits. While the local player's
	 * ink pop runs, their pickups turn into their newest colour as they fly.
	 */
	function startZoom(
		view    : BubbleView,
		target  : Entity | null,
		isLocal : boolean,
		startAt : number,
		duration: number
	): void {
		const startY = getCurrentHeight(view, Date.now())
		leaveFallGroup(view, startY)
		const entity = (isLocal ? takeInked(view) : null) ?? view.entity ?? acquireEntity(view.color)
		removeView(view, false)

		// Pool exhausted: nothing to fly, so the pop only sounds
		if (entity === null) {
			if (isLocal) PopAudio.play()
			return
		}

		Tween.deleteFrom(entity)
		const transform = Transform.getMutable(entity)
		transform.position = Vector3.create(view.x, startY, view.z)
		transform.scale    = BUBBLE_SCALE
		setShown(entity, true)

		zoomers.push({
			entity,
			startX   : view.x,
			startY,
			startZ   : view.z,
			startedAt: startAt,
			duration,
			target,
			lastX    : view.x,
			lastY    : startY + ZOOM_FALLBACK_RISE,
			lastZ    : view.z,
			isLocal,
		})
	}


	// MARK: takeInked
	/**
	 * An entity in the local player's newest colour to fly in place of
	 * `view`'s own, which goes back to the pool. Null when no ink pop is
	 * running, the pop is already that colour or white, or none is free.
	 */
	function takeInked(view: BubbleView): Entity | null {
		if (view.color === WHITE_POP || !hasBoost(getLocalUserId(), BoostKind.INK)) return null
		const newest = getLocalUnlocked() - 1
		if (view.color === newest) return null

		const inked = acquireEntity(newest)
		if (inked !== null && view.entity !== null) {
			releaseEntity(view.entity)
			view.entity = null
		}
		return inked
	}


	// MARK: getCurrentHeight
	/** Where a bubble is in its fall, matching the Tween's ease-in curve. */
	function getCurrentHeight(
		view: BubbleView,
		now : number
	): number {
		if (view.landed || view.fallStartAt === 0) return BUBBLE_Y

		// Only a falling pop has a group, and its lane says how it falls
		const lane = view.group?.lane ?? skyLane
		return fallHeight(lane.top, (now - view.fallStartAt) / lane.fallMs)
	}


	// MARK: fallHeight
	function fallHeight(
		top     : number,
		progress: number
	): number {
		const t = Math.min(1, progress)
		return top + (BUBBLE_Y - top) * t * t
	}


	// MARK: updateZoomers
	/**
	 * Moves each flight toward its target's current position, then pops it.
	 * If the target vanishes mid-flight, the bubble finishes at the last
	 * position seen, so it still completes its flight.
	 */
	function updateZoomers(now: number): void {
		for (let i = zoomers.length - 1; i >= 0; i--) {
			const zoomer = zoomers[i]
			if (now < zoomer.startedAt) {
				if (zoomer.preview && now >= zoomer.preview.dropAt) {
					const y         = fallHeight(zoomer.preview.dropTop, (now - zoomer.preview.dropAt) / zoomer.preview.fallMs)
					const transform = Transform.getMutable(zoomer.entity)
					transform.position = Vector3.create(zoomer.startX, y, zoomer.startZ)
					transform.scale    = BUBBLE_SCALE
					setShown(zoomer.entity, true)
				}
				continue
			}
			setShown(zoomer.entity, true)

			const t      = Math.min(1, (now - zoomer.startedAt) / zoomer.duration)
			const target = zoomer.target !== null ? worldPositionOf(zoomer.target) : null
			if (target) {
				zoomer.lastX = target.x
				zoomer.lastY = target.y + BS.ZOOM_TARGET_LIFT
				zoomer.lastZ = target.z
			}

			if (t >= 1) {
				releaseEntity(zoomer.entity)
				zoomers.splice(i, 1)
				zoomer.preview?.onPickup()
				if (zoomer.isLocal) PopAudio.play()
				continue
			}

			const point     = getFlightPoint(zoomer, t)
			const transform = Transform.getMutable(zoomer.entity)
			transform.position = point.position
			transform.scale    = Vector3.create(point.size, point.size, point.size)
		}
	}


	// MARK: worldPositionOf
	/**
	 * World position of `entity`, walking parents. Transform.position is local,
	 * and a Roomba intake sits under a moving root.
	 */
	function worldPositionOf(entity: Entity): Vector3 | null {
		const local = Transform.getOrNull(entity)
		if (!local) return null

		let x      = local.position.x
		let y      = local.position.y
		let z      = local.position.z
		let parent = local.parent
		let guard  = 0
		while (parent !== undefined && parent !== 0 && guard < 8) {
			const transform = Transform.getOrNull(parent)
			if (!transform) break
			const rotated = Vector3.rotate(
				Vector3.create(x * transform.scale.x, y * transform.scale.y, z * transform.scale.z),
				transform.rotation
			)
			x      = transform.position.x + rotated.x
			y      = transform.position.y + rotated.y
			z      = transform.position.z + rotated.z
			parent = transform.parent
			guard += 1
		}
		return Vector3.create(x, y, z)
	}


	// MARK: getFlightPoint
	/**
	 * Position and size along a pickup flight at `t` (0 - 1). The pop hops up
	 * to about head height, then curves down into the collector's chest,
	 * speeding up as it goes. A sideways wobble and a swell at the top of the
	 * hop make it look excited. The curve is a quadratic Bezier whose end
	 * follows the collector, so a moving player is still hit.
	 */
	function getFlightPoint(
		zoomer: Zoomer,
		t     : number
	): { position: Vector3, size: number } {
		// Time warp: an eager hop, a brief hang, then a fast zip
		const u  = t < 0.35 ? (t / 0.35) * 0.45 : 0.45 + Math.pow((t - 0.35) / 0.65, 1.8) * 0.55
		const iu = 1 - u

		const sx = zoomer.startX
		const sy = zoomer.startY
		const sz = zoomer.startZ
		const ex = zoomer.lastX
		const ey = zoomer.lastY
		const ez = zoomer.lastZ

		// Control point sits above the start, a little toward the collector.
		// A quadratic Bezier's midpoint is (P0 + 2C + P2) / 4, so this puts the
		// top of the hop about ZOOM_HOP_HEIGHT above the pop's own height.
		const peak = Math.max(sy + BS.ZOOM_HOP_HEIGHT, ey + 0.3)
		const cx   = sx + (ex - sx) * 0.15
		const cz   = sz + (ez - sz) * 0.15
		const cy   = 2 * peak - (sy + ey) / 2

		let x = iu * iu * sx + 2 * iu * u * cx + u * u * ex
		let z = iu * iu * sz + 2 * iu * u * cz + u * u * ez
		const y = iu * iu * sy + 2 * iu * u * cy + u * u * ey

		// Wobble sideways to the flight direction, fading out on arrival
		const dx     = ex - sx
		const dz     = ez - sz
		const length = Math.sqrt(dx * dx + dz * dz) || 1
		const wobble = Math.sin(t * Math.PI * 5) * BS.ZOOM_WOBBLE * (1 - t)
		x += (-dz / length) * wobble
		z += ( dx / length) * wobble

		// Swell at the top of the hop, shrink into the body
		const swell = 1 + 0.45 * Math.sin(Math.min(1, t / 0.5) * Math.PI)
		const size  = BS.BUBBLE_DIAMETER * swell * (t > 0.7 ? 1 - (t - 0.7) / 0.3 * 0.7 : 1)

		return { position: Vector3.create(x, y, z), size }
	}


	// MARK: placeLanded
	function placeLanded(
		id   : number,
		color: number,
		x    : number,
		z    : number
	): void {
		const view: BubbleView = { id, color, x, z, entity: null, landed: true, fallStartAt: 0, group: null }
		views.set(id, view)
		gridAdd(view)
		showView(view)
	}


	// MARK: showView
	/** Gives a landed pop an entity on the ground. */
	function showView(view: BubbleView): void {
		if (view.entity !== null) return
		const entity    = acquireEntity(view.color)
		if (entity === null) return
		const transform = Transform.getMutable(entity)
		transform.position = Vector3.create(view.x, BUBBLE_Y, view.z)
		transform.scale    = BUBBLE_SCALE
		setShown(entity, true)
		view.entity = entity
	}


	// MARK: removeView
	/** Forgets a bubble. Its entity returns to the pool unless the caller keeps it. */
	function removeView(
		view     : BubbleView,
		releaseIt: boolean = true
	): void {
		views.delete(view.id)
		leaveFallGroup(view, BUBBLE_Y)
		if (view.landed) gridRemove(view)
		if (releaseIt && view.entity !== null) releaseEntity(view.entity)
		view.entity = null
		view.landed = false
	}


	// MARK: clearAll
	function clearAll(): void {
		for (const view of views.values()) {
			leaveFallGroup(view, BUBBLE_Y)
			if (view.entity !== null) releaseEntity(view.entity)
		}
		for (const zoomer of zoomers) releaseEntity(zoomer.entity)

		views.clear()
		pending.clear()
		for (const cell of grid) cell.length = 0
		for (const lane of lanes) {
			lane.fallQueue.length = 0
			lane.landQueue.length = 0
			lane.fallHead         = 0
			lane.landHead         = 0
		}
		zoomers.length   = 0
		recolors.length  = 0
		collectBuffer    = []
	}


	// MARK: gridIndex
	function gridIndex(view: BubbleView): number {
		const cx = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(view.x / GRID_CELL)))
		const cz = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(view.z / GRID_CELL)))
		return cx + cz * GRID_COLS
	}


	// MARK: gridAdd
	function gridAdd(view: BubbleView): void {
		grid[gridIndex(view)].push(view.id)
	}


	// MARK: gridRemove
	function gridRemove(view: BubbleView): void {
		const cell  = grid[gridIndex(view)]
		const index = cell.indexOf(view.id)
		if (index === -1) return
		cell[index] = cell[cell.length - 1]
		cell.pop()
	}


	// MARK: buildPoolBatch
	/**
	 * Creates the next `POOL_BATCH` warm pool entities, spread evenly over the
	 * colours, so pre-warming does not land in one frame.
	 */
	function buildPoolBatch(): void {
		const total = POOL_WARM_PER_COLOR * POP_COLORS.length
		const end   = Math.min(total, poolBuilt + POOL_BATCH)
		for (; poolBuilt < end; poolBuilt++) {
			const colorIndex = poolBuilt % POP_COLORS.length
			if (entityCount >= POOL_LIMIT) { poolBuilt = total; break }
			pools[colorIndex].push(createPoolEntity(colorIndex))
		}
		if (poolBuilt === total) console.log('BubbleField: buildPoolBatch: pool warm,', entityCount, 'entities')
	}


	// MARK: createPoolEntity
	/** Creates a hidden pop entity of a colour. The caller pools or uses it. */
	function createPoolEntity(colorIndex: number): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, { position: Vector3.Zero(), rotation: Quaternion.Identity(), scale: BUBBLE_SCALE })
		VisibilityComponent.create(entity, { visible: false })
		GltfContainer.create(entity, {
			src                         : `${POP_GLTF_PREFIX}${colorIndex}.gltf`,
			visibleMeshesCollisionMask  : ColliderLayer.CL_NONE,
			invisibleMeshesCollisionMask: ColliderLayer.CL_NONE,
		})
		GltfNodeModifiers.create(entity, { modifiers: [{ path: '', castShadows: false }] })
		entityColor.set(entity, colorIndex)
		entityCount += 1
		return entity
	}


	// MARK: acquireEntity
	/**
	 * Takes a hidden pooled entity of a colour, creating one when the colour's
	 * pool is empty. Once `POOL_LIMIT` entities exist this returns null and the
	 * pop is not drawn (pickups still work). The caller shows it.
	 */
	function acquireEntity(colorIndex: number): Entity | null {
		const pooled = pools[colorIndex].pop()
		if (pooled !== undefined) return pooled
		if (entityCount < POOL_LIMIT) return createPoolEntity(colorIndex)

		if (!poolWarned) {
			poolWarned = true
			console.log('BubbleField: acquireEntity: pool limit', POOL_LIMIT, 'reached for colour', colorIndex, '- extra pops are not drawn')
		}
		return null
	}


	// MARK: releaseEntity
	/** Hides an entity and returns it to its colour's pool. Pooled entities never hold a Tween. */
	function releaseEntity(entity: Entity): void {
		Tween.deleteFrom(entity)
		setShown(entity, false)
		pools[entityColor.get(entity) ?? 0].push(entity)
	}


	// MARK: setShown
	/** Shows or hides a pop entity, writing the component only when it changes. */
	function setShown(
		entity: Entity,
		shown : boolean
	): void {
		if (VisibilityComponent.getOrNull(entity)?.visible === shown) return
		VisibilityComponent.createOrReplace(entity, { visible: shown })
	}


	// MARK: findPlayerEntity
	function findPlayerEntity(userId: string): Entity | null {
		for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			if (isSameUserId(identity.address, userId)) return entity
		}
		return null
	}
}
