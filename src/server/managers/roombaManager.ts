import { engine, PlayerIdentityData, Transform } from "@dcl/sdk/ecs"

import { BubbleSettings as BS } from "src/shared/bubbles"
import { ComponentStore } from "src/shared/components/componentStore"
import { SharedRoombas } from "src/shared/components/definitions/shared.roombas"
import { getRoombaCost, isNearShop, RoombaSettings as RS } from "src/shared/gadgets"
import { avoidTanks } from "src/shared/tanks"
import { isSameUserId, normalizeUserId } from "src/shared/utils/userId"

import { BubbleManager } from "src/server/managers/bubbleManager"


type Roomba = {
	id        : number
	owner     : string
	x         : number
	z         : number
	heading   : number
	targetX   : number
	targetZ   : number
	retargetAt: number
}


/**
 * Server owner of `SharedRoombas`. Players buy Roombas at the shop kiosk
 * with pops from their backpack. Each Roomba drifts toward the nearest pop
 * (or a random spot when none are near), takes every pop it passes over, and
 * banks them straight into its owner's tanks through `BubbleManager`.
 * Positions are written to the synced component a few times a second.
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
	 * Buys a Roomba for a player standing at the shop: takes its price
	 * (`getRoombaCost`, doubling with each one owned) from their backpack and
	 * spawns it beside the kiosk. Rejected when they are too far away, already
	 * own the maximum, or carry too few pops.
	 */
	export function buy(userId: string): void {
		const position = findPlayerPosition(userId)
		if (position !== null && !isNearShop(position.x, position.z, RS.SHOP_TOLERANCE)) {
			console.log('RoombaManager: buy: rejected, too far from the shop', userId)
			return
		}

		const owned = roombas.filter((roomba) => isSameUserId(roomba.owner, userId)).length
		if (owned >= RS.MAX_PER_PLAYER) {
			console.log('RoombaManager: buy: rejected, already owns', owned, userId)
			return
		}

		const cost = getRoombaCost(owned)
		if (!BubbleManager.spendCarried(userId, cost)) {
			console.log('RoombaManager: buy: rejected, not enough pops', userId, cost)
			return
		}

		const x = RS.SHOP_X + RS.SHOP_SIZE + 0.5
		const z = RS.SHOP_Z + (Math.random() - 0.5) * 2
		roombas.push({ id: nextId++, owner: userId, x, z, heading: 0, targetX: x, targetZ: z, retargetAt: 0 })
		dirty = true
		console.log('RoombaManager: buy:', userId, 'now owns', owned + 1, 'paid', cost)
	}


	// MARK: forgetPlayer
	/**
	 * Removes a departed player's Roombas.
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
			const step = simElapsed / 1000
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
			const move   = Math.min(dist, RS.SPEED * step)
			roomba.x    += (dx / dist) * move
			roomba.z    += (dz / dist) * move
			roomba.heading = Math.atan2(dx, dz)
			dirty = true
		}

		BubbleManager.collectForRoomba(roomba.id, roomba.owner, roomba.x, roomba.z, RS.PICKUP_RADIUS)
	}


	// MARK: pickTarget
	/** Heads for the nearest pop, or a random spot when none are in reach. */
	function pickTarget(
		roomba: Roomba,
		now   : number
	): void {
		roomba.retargetAt = now + RS.RETARGET_MS

		const nearest = BubbleManager.findNearestLanded(roomba.x, roomba.z, RS.SEEK_RADIUS)
		if (nearest !== null) {
			roomba.targetX = nearest.x
			roomba.targetZ = nearest.z
			return
		}

		const span  = BS.SCENE_SIZE - RS.EDGE_MARGIN * 2
		const point = avoidTanks(RS.EDGE_MARGIN + Math.random() * span, RS.EDGE_MARGIN + Math.random() * span)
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
				x      : Math.round(roomba.x * 100) / 100,
				z      : Math.round(roomba.z * 100) / 100,
				heading: Math.round(roomba.heading * 100) / 100,
			})),
		})
	}


	// MARK: findPlayerPosition
	function findPlayerPosition(userId: string): { x: number, z: number } | null {
		for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
			if (!isSameUserId(identity.address, userId)) continue
			const transform = Transform.getOrNull(entity)
			return transform ? { x: transform.position.x, z: transform.position.z } : null
		}
		return null
	}
}
