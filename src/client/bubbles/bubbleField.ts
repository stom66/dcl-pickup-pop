import { Billboard, BillboardMode, ColliderLayer, EasingFunction, engine, Entity, GltfContainer, GltfNodeModifiers, Material, MaterialTransparencyMode, MeshRenderer, PlayerIdentityData, Transform, Tween, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, canCollectColor, CARRY_SLOTS, getLevelInfo, getSpawnStaggerMs, POP_COLORS, RAIN_COLORS, unpackColor, unpackX, unpackZ } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { SharedScoreBoard } from 'src/shared/components/definitions/shared.gameData'
import { AbilityId, getMortarBlastRadius, MortarSettings } from 'src/shared/gadgets'
import { clampUnlocked } from 'src/shared/progression'
import { getRainFallDuration, ReindeerSettings } from 'src/shared/reindeer'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { sumCounts } from 'src/shared/tanks'
import { getPlayerStats, getUnspentPoints, PlayerStats, readRanks, UpgradeRanks } from 'src/shared/upgrades'
import type { NotifyBubblesClearPayload, NotifyBubblesCollectPayload, NotifyBubblesSnapshotPayload, NotifyBubblesSpawnPayload, NotifyRoombasCollectPayload } from 'src/shared/types/shared-types'
import { clockSync } from 'src/shared/utils/clockSync'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { PopAudio } from 'src/client/bubbles/popAudio'
import { ClientMessaging } from 'src/client/clientMessaging'


type BubbleView = {
	id         : number
	color      : number
	x          : number
	z          : number
	entity     : Entity | null
	landed     : boolean
	fallStartAt: number
}

type QueuedFall = {
	view : BubbleView
	dueAt: number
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

type Pending = {
	color : number
	x     : number
	z     : number
	sentAt: number
}


/**
 * How each pop is drawn. `billboard` is a camera-facing quad with a shaded
 * ball sprite (2 triangles); `lowpoly` is an 80-triangle glTF icosphere;
 * `sphere` is the built-in primitive.
 */
export type PopMesh = 'billboard' | 'lowpoly' | 'sphere'


export type PopRenderSettings = {
	mesh        : PopMesh
	/** Landed pops further than this (metres) have no entity. 0 draws all. */
	drawDistance: number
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
const CULL_INTERVAL_MS   = 200
const ROOMBA_ZOOM_MS     = 350

// Entity pool. Each colour is pre-built to POOL_WARM_PER_COLOR over the first
// frames, then grows on demand until the total reaches POOL_LIMIT. Entities
// are never destroyed; pooled ones are hidden with VisibilityComponent.
// POOL_LIMIT covers the default pop cap (all of one colour, since a new
// player only has red) plus room for flights.
const POOL_LIMIT          = BS.DEFAULT_MAX_BUBBLES + 1500
const POOL_WARM_PER_COLOR = 500
const POOL_BATCH          = 500
const POP_GLTF_PREFIX    = 'assets/gltf/pops/pop_'
const POP_SPRITE         = 'assets/images/pop-sprite.png'

export const POP_MESHES          : PopMesh[] = ['billboard', 'lowpoly', 'sphere']
export const DRAW_DISTANCE_PRESETS: number[] = [0, 40, 28, 16]

/** Pop colours from the shared list, white included. The low-poly glTFs bake the same values. */
const BUBBLE_COLORS: Color4[] = RAIN_COLORS.map((color) => Color4.fromHexString(`${color.hex}ff`))
const EMISSIVE_INTENSITY      = 0.3


/**
 * Client view of the bubble rain. Each drawn pop is one pooled entity: a
 * Transform plus a camera-facing quad (MeshRenderer plane, Billboard, and an
 * alpha-tested sprite Material shared per colour). The Debug menu can switch
 * to a low-poly glTF or the sphere primitive for comparison. Falling uses a Tween, removed on landing so the renderer
 * stops evaluating it. Landed pops beyond the draw distance hold no entity
 * at all (debug option; the default draws every pop); the grid still tracks
 * them for pickups. The entity pool is pre-warmed over the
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
	const cellShown    : boolean[] = []
	const fallQueue    : QueuedFall[] = []
	const landQueue    : { view: BubbleView, landAt: number }[] = []
	const zoomers      : Zoomer[] = []
	const pending      = new Map<number, Pending>()
	const scores       = new Map<string, number>()

	let epoch          = 0
	let entityCount    = 0
	let fallHead       = 0
	let landHead       = 0
	let collectBuffer  : number[] = []
	let lastFlushAt    = 0
	let lastPendingAt  = 0
	let didInit        = false
	let shownColors    = 0
	let lastCullAt     = 0
	let lastCullCell   = -1
	let poolBuilt      = 0
	let poolWarned     = false
	let render         : PopRenderSettings = { mesh: 'lowpoly', drawDistance: 0 }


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
			cellShown.push(true)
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

		engine.addSystem(update, undefined, 'BubbleField.update')
	}


	// MARK: getLocalUnlocked
	/**
	 * Colours the local player has unlocked. Pops of other colours are not
	 * shown to them and cannot be collected.
	 */
	export function getLocalUnlocked(): number {
		const userId = getPlayer()?.userId
		return clampUnlocked(userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.unlockedColors : 1)
	}


	// MARK: getColorOf
	/**
	 * The colour of a pop this client holds, or -1.
	 */
	export function getColorOf(id: number): number {
		return views.get(id)?.color ?? -1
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
		return getScore(getPlayer()?.userId) + pending.size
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
		return sumCounts(getCarried(getPlayer()?.userId)) + pending.size
	}


	// MARK: isLocalPackFull
	/**
	 * True when the server-confirmed backpack has no free space. Pickups
	 * still waiting on the server are not counted.
	 */
	export function isLocalPackFull(): boolean {
		const capacity = getLocalStats().backpackCapacity
		if (capacity <= 0) return false
		return sumCounts(getCarried(getPlayer()?.userId)) >= capacity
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
		const userId = getPlayer()?.userId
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
	 * A player's stats from their confirmed score, upgrades and reach bonus.
	 */
	export function getStatsFor(userId: string): PlayerStats {
		return getPlayerStats(getLevelInfo(getScore(userId)).level, getRanks(userId), getReachBonus(userId), getPerks(userId))
	}


	// MARK: getLocalStats
	/**
	 * The local player's stats. The level uses the predicted total so it
	 * changes the moment a level is reached.
	 */
	export function getLocalStats(): PlayerStats {
		const userId = getPlayer()?.userId
		return getPlayerStats(getLevelInfo(getLocalTotal()).level, getRanks(userId), getReachBonus(userId), getPerks(userId))
	}


	// MARK: getLocalUnspentPoints
	/**
	 * Upgrade points the local player can spend now. Uses the confirmed score,
	 * so the server agrees the points exist.
	 */
	export function getLocalUnspentPoints(): number {
		const userId = getPlayer()?.userId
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
			falling : (fallQueue.length - fallHead) + (landQueue.length - landHead),
			zooming : zoomers.length,
			pending : pending.size,
		}
	}


	// MARK: handleSpawn
	/**
	 * Queues a batch of new rain, staggered over the batch interval.
	 */
	export function handleSpawn(data: NotifyBubblesSpawnPayload): void {
		if (data.epoch !== epoch) return

		const now      = CHRISTMAS_REINDEER ? Number(data.sentAt) + clockSync.getOffset() + BS.SPAWN_BATCH_INTERVAL_MS : Date.now()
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
			}
			views.set(view.id, view)
			fallQueue.push({ view, dueAt: now + getSpawnStaggerMs(i, count) })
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
			if (views.has(id) || pending.has(id)) continue

			const packed = data.positions[i]
			const color  = unpackColor(packed)
			if (!canCollectColor(color, unlocked)) continue
			placeLanded(id, color, unpackX(packed), unpackZ(packed))
		}
	}


	// MARK: handleCollect
	/**
	 * Server-confirmed pickups. The local player's were already predicted;
	 * other players' bubbles zoom to that player's avatar.
	 */
	export function handleCollect(data: NotifyBubblesCollectPayload): void {
		if (data.epoch !== epoch) return

		const isLocal = isSameUserId(data.userId, getPlayer()?.userId)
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

		startDueFalls(now)
		landDueBubbles(now)
		updateCulling(now)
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


	// MARK: checkUnlocked
	/**
	 * When the local player unlocks a colour, asks for a snapshot so that
	 * colour's pops already on the ground appear. When they lose colours
	 * (an ascension), drops the pops they can no longer collect.
	 */
	function checkUnlocked(): void {
		const userId = getPlayer()?.userId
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
	function startDueFalls(now: number): void {
		while (fallHead < fallQueue.length && fallQueue[fallHead].dueAt <= now) {
			const { view } = fallQueue[fallHead]
			fallHead += 1
			if (views.get(view.id) !== view) continue

			const entity     = acquireEntity(view.color)
			view.entity      = entity
			view.fallStartAt = now
			landQueue.push({ view, landAt: now + getRainFallDuration() })
			if (entity === null) continue

			const start = Vector3.create(view.x, FALL_TOP, view.z)
			const end   = Vector3.create(view.x, BUBBLE_Y, view.z)
			const transform = Transform.getMutable(entity)
			transform.position = start
			transform.scale    = BUBBLE_SCALE
			setShown(entity, true)

			Tween.createOrReplace(entity, {
				mode          : Tween.Mode.Move({ start, end }),
				duration      : getRainFallDuration(),
				easingFunction: EasingFunction.EF_EASEINQUAD,
				currentTime   : 0,
				playing       : true,
			})
		}
		compactQueue(fallQueue, fallHead, (next) => { fallHead = next })
	}


	// MARK: landDueBubbles
	function landDueBubbles(now: number): void {
		while (landHead < landQueue.length && landQueue[landHead].landAt <= now) {
			const { view } = landQueue[landHead]
			landHead += 1
			if (views.get(view.id) !== view || view.landed) continue

			view.landed = true
			gridAdd(view)

			// The fall Tween is finished; drop it so the renderer stops evaluating it
			if (view.entity !== null) {
				Tween.deleteFrom(view.entity)
				Transform.getMutable(view.entity).position = Vector3.create(view.x, BUBBLE_Y, view.z)
				if (!cellShown[gridIndex(view)]) {
					releaseEntity(view.entity)
					view.entity = null
				}
			}
		}
		compactQueue(landQueue, landHead, (next) => { landHead = next })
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


	// MARK: mortarBlast
	/**
	 * A mortar shell landed at (x, z): every landed pop in the blast flies to
	 * the local player, starting as the blast wave reaches it, up to the free
	 * space in the backpack. Reports the catch to the server. Returns how many.
	 */
	export function mortarBlast(
		x: number,
		z: number
	): number {
		const room = getLocalRoom()
		if (epoch === 0 || room <= 0) return 0

		const ids = claimWithin(x, z, getMortarBlastRadius(getLocalStats().pickupDiameter), Date.now(), [], MortarSettings.BLAST_WAVE_SPEED, MortarSettings.ZOOM_DURATION_MS, room)
		for (let start = 0; start < ids.length; start += BS.COLLECT_CHUNK_SIZE) {
			ClientMessaging.requestBubblesMortar(epoch, x, z, ids.slice(start, start + BS.COLLECT_CHUNK_SIZE))
		}
		return ids.length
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
	 * bubble flies up and away from where it sits.
	 */
	function startZoom(
		view    : BubbleView,
		target  : Entity | null,
		isLocal : boolean,
		startAt : number,
		duration: number
	): void {
		const startY = getCurrentHeight(view, Date.now())
		const entity = view.entity ?? acquireEntity(view.color)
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


	// MARK: getCurrentHeight
	/** Where a bubble is in its fall, matching the Tween's ease-in curve. */
	function getCurrentHeight(
		view: BubbleView,
		now : number
	): number {
		if (view.landed || view.fallStartAt === 0) return BUBBLE_Y

		const t   = Math.min(1, (now - view.fallStartAt) / getRainFallDuration())
		return FALL_TOP + (BUBBLE_Y - FALL_TOP) * t * t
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
					const t         = Math.min(1, (now - zoomer.preview.dropAt) / zoomer.preview.fallMs)
					const y         = zoomer.preview.dropTop + (BUBBLE_Y - zoomer.preview.dropTop) * t * t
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
		const view: BubbleView = { id, color, x, z, entity: null, landed: true, fallStartAt: 0 }
		views.set(id, view)
		gridAdd(view)
		if (cellShown[gridIndex(view)]) showView(view)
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


	// MARK: updateCulling
	/**
	 * Draw distance. When the player moves into another grid cell (or every
	 * `CULL_INTERVAL_MS` after a settings change), cells whose nearest point
	 * is beyond the distance release their pops' entities, and cells coming
	 * into range get them back. Pickups use the grid, not entities.
	 */
	function updateCulling(now: number): void {
		if (now - lastCullAt < CULL_INTERVAL_MS) return
		lastCullAt = now

		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player) return

		const px   = player.position.x
		const pz   = player.position.z
		const cell = Math.floor(px / GRID_CELL) + Math.floor(pz / GRID_CELL) * GRID_COLS
		if (cell === lastCullCell) return
		lastCullCell = cell

		const limit = render.drawDistance
		const limSq = limit * limit
		for (let cz = 0; cz < GRID_ROWS; cz++) {
			for (let cx = 0; cx < GRID_COLS; cx++) {
				const index = cx + cz * GRID_COLS
				const dx    = Math.max(cx * GRID_CELL - px, 0, px - (cx + 1) * GRID_CELL)
				const dz    = Math.max(cz * GRID_CELL - pz, 0, pz - (cz + 1) * GRID_CELL)
				const shown = limit <= 0 || dx * dx + dz * dz <= limSq
				if (shown === cellShown[index]) continue

				cellShown[index] = shown
				for (const id of grid[index]) {
					const view = views.get(id)
					if (!view) continue
					if (shown) {
						showView(view)
					} else if (view.entity !== null) {
						releaseEntity(view.entity)
						view.entity = null
					}
				}
			}
		}
	}


	// MARK: getRenderSettings
	/**
	 * Current pop mesh and draw distance (debug, this client only).
	 */
	export function getRenderSettings(): PopRenderSettings {
		return render
	}


	// MARK: setPopMesh
	/**
	 * Switches every pop entity, pooled ones included, to `mesh`.
	 */
	export function setPopMesh(mesh: PopMesh): void {
		if (render.mesh === mesh) return
		render = { ...render, mesh }
		for (const [entity, colorIndex] of entityColor) applyMesh(entity, colorIndex)
		console.log('BubbleField: setPopMesh:', mesh, 'entities', entityColor.size)
	}


	// MARK: setDrawDistance
	/**
	 * Sets the draw distance in metres; 0 draws every pop.
	 */
	export function setDrawDistance(metres: number): void {
		if (render.drawDistance === metres) return
		render       = { ...render, drawDistance: Math.max(0, metres) }
		lastCullCell = -1
		lastCullAt   = 0
		console.log('BubbleField: setDrawDistance:', metres)
	}


	// MARK: applyMesh
	/** Gives an entity the current pop mesh in its colour. */
	function applyMesh(
		entity    : Entity,
		colorIndex: number
	): void {
		const color = BUBBLE_COLORS[colorIndex]

		if (render.mesh === 'billboard') {
			GltfContainer.deleteFrom(entity)
			GltfNodeModifiers.deleteFrom(entity)
			MeshRenderer.setPlane(entity)
			Billboard.createOrReplace(entity, { billboardMode: BillboardMode.BM_ALL })
			Material.setPbrMaterial(entity, {
				texture          : Material.Texture.Common({ src: POP_SPRITE }),
				albedoColor      : color,
				emissiveColor    : Color3.create(color.r, color.g, color.b),
				emissiveIntensity: EMISSIVE_INTENSITY,
				emissiveTexture  : Material.Texture.Common({ src: POP_SPRITE }),
				transparencyMode : MaterialTransparencyMode.MTM_ALPHA_TEST,
				alphaTest        : 0.5,
				metallic         : 0,
				roughness        : 1,
				castShadows      : false,
			})
			return
		}

		Billboard.deleteFrom(entity)
		if (render.mesh === 'lowpoly') {
			MeshRenderer.deleteFrom(entity)
			Material.deleteFrom(entity)
			GltfContainer.createOrReplace(entity, {
				src                         : `${POP_GLTF_PREFIX}${colorIndex}.gltf`,
				visibleMeshesCollisionMask  : ColliderLayer.CL_NONE,
				invisibleMeshesCollisionMask: ColliderLayer.CL_NONE,
			})
			GltfNodeModifiers.createOrReplace(entity, { modifiers: [{ path: '', castShadows: false }] })
			return
		}

		GltfContainer.deleteFrom(entity)
		GltfNodeModifiers.deleteFrom(entity)
		MeshRenderer.setSphere(entity)
		Material.setPbrMaterial(entity, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: EMISSIVE_INTENSITY,
			roughness        : 0.3,
			metallic         : 0,
			castShadows      : false,
		})
	}


	// MARK: removeView
	/** Forgets a bubble. Its entity returns to the pool unless the caller keeps it. */
	function removeView(
		view     : BubbleView,
		releaseIt: boolean = true
	): void {
		views.delete(view.id)
		if (view.landed) gridRemove(view)
		if (releaseIt && view.entity !== null) releaseEntity(view.entity)
		view.entity = null
		view.landed = false
	}


	// MARK: clearAll
	function clearAll(): void {
		for (const view of views.values()) {
			if (view.entity !== null) releaseEntity(view.entity)
		}
		for (const zoomer of zoomers) releaseEntity(zoomer.entity)

		views.clear()
		pending.clear()
		for (const cell of grid) cell.length = 0
		fallQueue.length = 0
		landQueue.length = 0
		zoomers.length   = 0
		fallHead         = 0
		landHead         = 0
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
		applyMesh(entity, colorIndex)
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
