import { engine } from "@dcl/sdk/ecs"

import { BubbleSettings as BS, POP_COLORS } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { SharedRoombas } from "src/shared/components/definitions/shared.roombas"
import { getRoombaCap, getRoombaCost, getRoombaRefund, getRoombaSpeed, roombaKickLanding, RoombaSettings as RS } from "src/shared/gadgets"
import { PlayerStatsEnum } from "src/shared/metrics/playerStats"
import { getRoombaSpot, isNearShopSpot, SHOP_DOOR, ShopSettings } from "src/shared/shop"
import { avoidTanks, getTankPosition, getTankScale, TankSettings } from "src/shared/tanks"
import { isSameUserId, normalizeUserId } from "src/shared/utils/userId"

import { BubbleManager } from "src/server/managers/bubbleManager"
import { PlayerProgressManager } from "src/server/managers/playerProgressManager"
import { PlayerStatsTracker } from "src/server/metrics/playerStats"
import { findPlayerPosition } from "src/server/utils/playerPosition"


type Roomba = {
	id         : number
	owner      : string
	color      : number
	x          : number
	z          : number
	heading    : number
	targetX    : number
	targetZ    : number
	retargetAt : number
	kickReadyAt: number
	/** Accepted kicks so far, synced so clients know a jump is a punt. */
	kicks      : number
}


// MARK: Vars
/** Bought Roombas appear at least this far west of the shop door, in the hall. */
const DOOR_SPAWN_GAP = 4


/**
 * Server owner of `SharedRoombas`. Players buy Roombas of a colour at that
 * colour's computer in the shop, with pops from their backpack. Each Roomba
 * drifts toward the nearest pop of its colour (or a random spot when none
 * are near, or its owner's backpack is full), takes those it passes over,
 * and sends them to its owner's backpack through `BubbleManager`. Positions
 * are written to the synced component a few times a second. A Roomba sells
 * back at its colour's computer for `getRoombaRefund` pops of its colour.
 * Another player can kick one: `kick` punts it `KICK_DISTANCE` metres and
 * publishes at once.
 */
export namespace RoombaManager {

	const roombas    : Roomba[] = []
	let nextId       = 1
	let simElapsed   = 0
	let syncElapsed  = 0
	let dirty        = false
	let didInit      = false


	// MARK: init
	/**
	 * Starts the simulation system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(tick, undefined, 'RoombaManager.tick')
	}


	// MARK: buy
	/**
	 * Buys a Roomba of `color` for a player standing at that colour's shop computer:
	 * takes its price (`getRoombaCost`, climbing with each one owned of that
	 * colour) from their backpack and spawns it just outside the shop door, where
	 * the buyer's intro has it dash to. Rejected
	 * for a bad or locked colour, when they are too far away, already own the
	 * maximum, or carry too few pops.
	 */
	export function buy(
		userId: string,
		color : number
	): void {
		if (!PlayerProgressManager.isReady(userId)) {
			console.log('RoombaManager: buy: rejected, progress not loaded', userId)
			return
		}
		if (!Number.isInteger(color) || color < 0 || color >= POP_COLORS.length) {
			console.error('RoombaManager: buy: bad colour', color)
			return
		}
		if (color >= BubbleManager.getUnlockedColors(userId)) {
			console.log('RoombaManager: buy: rejected, colour locked', userId, color)
			return
		}

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(getRoombaSpot(color), position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('RoombaManager: buy: rejected, too far from the shop', userId, color)
			return
		}

		const owned = ownedCount(userId)
		if (owned >= getCap(userId)) {
			console.log('RoombaManager: buy: rejected, already owns', owned, userId)
			return
		}

		const cost = getRoombaCost(ownedByColor(userId)[color], color)
		if (!BubbleManager.spendCarried(userId, cost)) {
			console.log('RoombaManager: buy: rejected, not enough pops', userId, cost)
			return
		}

		spawn(userId, color, true)
		PlayerStatsTracker.increment(userId, PlayerStatsEnum.ROOMBAS_BOUGHT)
		console.log('RoombaManager: buy:', userId, 'colour', color, 'now owns', owned + 1, 'paid', cost)
	}


	// MARK: sell
	/**
	 * Sells one of a player's Roombas of `color`, for a player standing at
	 * that colour's shop computer: removes their newest one of that colour
	 * and puts `getRoombaRefund` pops of the colour in their backpack.
	 * Rejected for a bad colour, when they are too far away, own none of
	 * that colour, or have too little room in the backpack for the refund.
	 */
	export function sell(
		userId: string,
		color : number
	): void {
		if (!PlayerProgressManager.isReady(userId)) {
			console.log('RoombaManager: sell: rejected, progress not loaded', userId)
			return
		}
		if (!Number.isInteger(color) || color < 0 || color >= POP_COLORS.length) {
			console.error('RoombaManager: sell: bad colour', color)
			return
		}

		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShopSpot(getRoombaSpot(color), position.x, position.z, ShopSettings.TOLERANCE)) {
			console.log('RoombaManager: sell: rejected, too far from the shop', userId, color)
			return
		}

		let index = -1
		for (let i = roombas.length - 1; i >= 0; i--) {
			if (roombas[i].color === color && isSameUserId(roombas[i].owner, userId)) {
				index = i
				break
			}
		}
		if (index === -1) {
			console.log('RoombaManager: sell: rejected, owns none of colour', userId, color)
			return
		}

		const refund = getRoombaRefund(ownedByColor(userId)[color], color)
		if (!BubbleManager.refundCarried(userId, color, refund)) {
			console.log('RoombaManager: sell: rejected, no room for the refund', userId, refund)
			return
		}

		roombas.splice(index, 1)
		dirty = true
		PlayerStatsTracker.increment(userId, PlayerStatsEnum.ROOMBAS_SOLD)
		console.log('RoombaManager: sell:', userId, 'colour', color, 'now owns', ownedCount(userId), 'refunded', refund)
	}


	// MARK: getCap
	/** Roombas a player may own at once, with their Roomba perks. */
	function getCap(userId: string): number {
		return getRoombaCap(ComponentStore.getOrNull(PlayerBubbleStats, userId)?.perks ?? 0)
	}


	// MARK: ownedCount
	/**
	 * How many Roombas this player currently has in the scene.
	 */
	export function ownedCount(userId: string): number {
		let count = 0
		for (const roomba of roombas) if (isSameUserId(roomba.owner, userId)) count += 1
		return count
	}


	// MARK: ownedByColor
	/**
	 * How many Roombas of each colour this player has in the scene, by
	 * `POP_COLORS` index.
	 */
	export function ownedByColor(userId: string): number[] {
		const counts = new Array<number>(POP_COLORS.length).fill(0)
		for (const roomba of roombas) {
			if (isSameUserId(roomba.owner, userId)) counts[roomba.color] += 1
		}
		return counts
	}


	// MARK: ensureOwned
	/**
	 * Spawns Roombas until the player has `counts[c]` of each colour, without
	 * charging them, up to the player's cap (`getRoombaCap`) in all. Used to restore Roombas
	 * saved from a previous visit. No-ops when they already have them.
	 */
	export function ensureOwned(
		userId: string,
		counts: readonly number[]
	): void {
		const owned = ownedByColor(userId)
		let total   = ownedCount(userId)
		let added   = 0
		const cap   = getCap(userId)
		for (let color = 0; color < owned.length; color++) {
			const target = Math.max(0, Math.floor(counts[color] ?? 0) || 0)
			while (owned[color] < target && total < cap) {
				spawn(userId, color)
				owned[color] += 1
				total        += 1
				added        += 1
			}
		}
		if (added > 0) console.log('RoombaManager: ensureOwned:', userId, 'restored', owned)
	}


	// MARK: spawn
	/**
	 * Puts one Roomba of `color` for `userId`: just outside the shop door
	 * when bought there (`atDoor`), else in front of that colour's tank.
	 */
	function spawn(
		userId: string,
		color : number,
		atDoor: boolean = false
	): void {
		const tank = getTankPosition(color)
		const x    = atDoor
			? SHOP_DOOR.x - DOOR_SPAWN_GAP - Math.random() * 2
			: tank.x + (Math.random() - 0.5) * 2
		const z    = atDoor
			? SHOP_DOOR.z + (Math.random() - 0.5) * 3
			: tank.z - TankSettings.BASE_RADIUS * getTankScale(color) - 1.5
		roombas.push({ id: nextId++, owner: userId, color, x, z, heading: 0, targetX: x, targetZ: z, retargetAt: 0, kickReadyAt: 0, kicks: 0 })
		dirty = true
	}


	// MARK: kick
	/**
	 * Punts another player's Roomba `KICK_DISTANCE` metres along a horizontal
	 * look direction. Rejected when the Roomba is missing, belongs to the
	 * sender, was kicked a moment ago, the direction has no length, or the
	 * sender is further than `KICK_RANGE` from it (skipped when the server
	 * has no transform for them, the same local-preview case as the shop).
	 * Publishes immediately so every client lands on the checked spot.
	 */
	export function kick(
		userId: string,
		id    : number,
		dirX  : number,
		dirZ  : number
	): void {
		const roomba = findById(id)
		if (!roomba) {
			console.log('RoombaManager: kick: rejected, no such Roomba', userId, id)
			return
		}
		if (isSameUserId(roomba.owner, userId)) {
			console.log('RoombaManager: kick: rejected, own Roomba', userId, id)
			return
		}

		const now = Date.now()
		if (now < roomba.kickReadyAt) {
			console.log('RoombaManager: kick: rejected, cooling down', userId, id)
			return
		}

		const position = findPlayerPosition(userId)
		if (position !== null) {
			const dx    = position.x - roomba.x
			const dz    = position.z - roomba.z
			const reach = RS.KICK_RANGE + 1.5
			if (dx * dx + dz * dz > reach * reach) {
				console.log('RoombaManager: kick: rejected, too far', userId, id)
				return
			}
		}

		const landing = roombaKickLanding(roomba.x, roomba.z, dirX, dirZ)
		if (landing === null) {
			console.log('RoombaManager: kick: rejected, bad direction', userId, id)
			return
		}

		roomba.x           = landing.x
		roomba.z           = landing.z
		roomba.heading     = landing.heading
		roomba.targetX     = landing.x
		roomba.targetZ     = landing.z
		roomba.retargetAt  = now
		roomba.kickReadyAt = now + RS.KICK_COOLDOWN_MS
		roomba.kicks      += 1
		dirty = true
		publish()
		PlayerStatsTracker.increment(userId, PlayerStatsEnum.ROOMBAS_KICKED)
		console.log('RoombaManager: kick:', userId, 'roomba', id, 'to', landing.x, landing.z)
	}


	// MARK: findById
	function findById(id: number): Roomba | null {
		for (const roomba of roombas) if (roomba.id === id) return roomba
		return null
	}


	// MARK: forgetPlayer
	/**
	 * Removes a player's Roombas, when they leave or ascend.
	 */
	export function forgetPlayer(userId: string): void {
		const key = normalizeUserId(userId)
		for (let i = roombas.length - 1; i >= 0; i--) {
			if (normalizeUserId(roombas[i].owner) === key) {
				roombas.splice(i, 1)
				dirty = true
			}
		}
	}


	// MARK: tick
	function tick(dt: number): void {
		if (roombas.length === 0 && !dirty) return
		const dtMs = dt * 1000

		simElapsed += dtMs
		if (simElapsed >= RS.SIM_INTERVAL_MS) {
			const step = Math.min(simElapsed, RS.SIM_MAX_STEP_MS) / 1000
			simElapsed = 0
			for (const roomba of roombas) simulate(roomba, step)
		}

		syncElapsed += dtMs
		if (syncElapsed >= RS.SYNC_INTERVAL_MS) {
			syncElapsed = 0
			publish()
		}
	}


	// MARK: simulate
	/** Steers one Roomba, moves it, and takes the pops under it. */
	function simulate(
		roomba: Roomba,
		step  : number
	): void {
		const now = Date.now()
		let dx    = roomba.targetX - roomba.x
		let dz    = roomba.targetZ - roomba.z
		let dist  = Math.sqrt(dx * dx + dz * dz)

		if (dist < 0.3 || now >= roomba.retargetAt) {
			pickTarget(roomba, now)
			dx   = roomba.targetX - roomba.x
			dz   = roomba.targetZ - roomba.z
			dist = Math.sqrt(dx * dx + dz * dz)
		}

		if (dist > 0.01) {
			const stats  = ComponentStore.getOrNull(PlayerBubbleStats, roomba.owner)
			const move   = Math.min(dist, getRoombaSpeed(stats?.roombaSpeedRank ?? 0, stats?.perks ?? 0) * step)
			roomba.x    += (dx / dist) * move
			roomba.z    += (dz / dist) * move
			roomba.heading = Math.atan2(dx, dz)
			dirty = true
		}

		BubbleManager.collectForRoomba(roomba.id, roomba.owner, roomba.color, roomba.x, roomba.z, RS.PICKUP_RADIUS)
	}


	// MARK: pickTarget
	/**
	 * Heads for the nearest pop of its colour, or a random spot when none
	 * are in reach or its owner's backpack is full.
	 */
	function pickTarget(
		roomba: Roomba,
		now   : number
	): void {
		roomba.retargetAt = now + RS.RETARGET_MS

		const room    = BubbleManager.getBackpackRoom(roomba.owner)
		const nearest = room > 0 ? BubbleManager.findNearestLanded(roomba.owner, roomba.color, roomba.x, roomba.z, RS.SEEK_RADIUS) : null
		if (nearest !== null) {
			roomba.targetX = nearest.x
			roomba.targetZ = nearest.z
			return
		}

		const spanX = BS.ARENA_SIZE_X - RS.EDGE_MARGIN * 2
		const spanZ = BS.ARENA_SIZE_Z - RS.EDGE_MARGIN * 2
		const point = avoidTanks(BS.ARENA_OFFSET + RS.EDGE_MARGIN + Math.random() * spanX, BS.ARENA_OFFSET + RS.EDGE_MARGIN + Math.random() * spanZ)
		roomba.targetX = point.x
		roomba.targetZ = point.z
	}


	// MARK: publish
	/** Writes Roomba positions to the synced component when they changed. */
	function publish(): void {
		if (!dirty) return
		dirty = false

		ComponentStore.createOrReplace(SharedRoombas, {
			roombas: roombas.map((roomba) => ({
				id     : roomba.id,
				owner  : roomba.owner,
				color  : roomba.color,
				x      : Math.round(roomba.x * 100) / 100,
				z      : Math.round(roomba.z * 100) / 100,
				heading: Math.round(roomba.heading * 100) / 100,
				kicks  : roomba.kicks,
			})),
		})
	}
}
