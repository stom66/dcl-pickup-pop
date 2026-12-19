import { EasingFunction, engine, Entity, InputAction, inputSystem, Material, MeshRenderer, PointerEvents, PointerEventType, Transform, Tween } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { BubbleSettings as BS, clampX, clampZ } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { getMortarBlastRadius, getMortarCooldownMs, MortarSettings as MS } from 'src/shared/gadgets'
import { timers } from 'src/shared/utils/timers'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { DustSprites } from 'src/client/bubbles/dustSprites'
import { applyRingMaterial, RING_ROTATION } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'


type Shell = {
	fromX    : number
	fromY    : number
	fromZ    : number
	toX      : number
	toZ      : number
	startedAt: number
	/** When the next trail cloud may appear, in milliseconds. */
	nextPuff : number
}


export type MortarSlot = {
	readiness  : number
	secondsLeft: number
	aiming     : boolean
}


// MARK: Vars
const AIM_COLOR     = Color4.fromHexString('#ff7a3dff')
const BLAST_COLOR   = Color4.fromHexString('#ffd257ff')
const SHELL_COLOR   = Color4.fromHexString('#ff7a3dff')
const SHELL_SIZE    = 0.6
const GROUND_Y      = BS.FLOOR_Y + 0.07
const HIDDEN_SCALE  = Vector3.create(0, 0, 0)


/**
 * The mortar ability. F starts aiming: a blast circle follows the point on
 * the ground the camera looks at, up to `RANGE` from the player. Left click
 * fires; F again cancels. The shell arcs over, leaving dust puffs behind it,
 * and on landing a dust ring plays, an impact sound comes from the spot, and
 * every pop in the blast flies back to the player (`BubbleField.mortarBlast`).
 * The server checks the cooldown (shorter after a stand upgrade), the range
 * and the blast.
 */
export namespace Mortar {

	let aiming      = false
	let readyAt     = 0
	let firedAt     = 0
	let shell       : Shell | null = null
	let aimX        = 0
	let aimZ        = 0
	let crosshair   : Entity | null = null
	let shellEntity : Entity | null = null
	let blastEntity : Entity | null = null
	let didInit     = false


	// MARK: init
	/**
	 * Creates the crosshair, shell and blast entities and starts the system.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		DustSprites.init()

		crosshair = engine.addEntity()
		Transform.create(crosshair, { rotation: RING_ROTATION, scale: HIDDEN_SCALE })
		MeshRenderer.setPlane(crosshair)
		applyRingMaterial(crosshair, AIM_COLOR, 2)

		blastEntity = engine.addEntity()
		Transform.create(blastEntity, { rotation: RING_ROTATION, scale: HIDDEN_SCALE })
		MeshRenderer.setPlane(blastEntity)
		applyRingMaterial(blastEntity, BLAST_COLOR, 3)

		shellEntity = engine.addEntity()
		Transform.create(shellEntity, { scale: HIDDEN_SCALE })
		MeshRenderer.setSphere(shellEntity)
		Material.setPbrMaterial(shellEntity, {
			albedoColor      : SHELL_COLOR,
			emissiveColor    : Color3.create(SHELL_COLOR.r, SHELL_COLOR.g, SHELL_COLOR.b),
			emissiveIntensity: 1.5,
			castShadows      : false,
		})

		engine.addSystem(update, undefined, 'Mortar.update')
	}


	// MARK: getSlot
	/**
	 * Hotbar state: cooldown progress and whether the player is aiming.
	 */
	export function getSlot(): MortarSlot {
		const now      = Date.now()
		const left     = Math.max(0, readyAt - now)
		const duration = Math.max(1, readyAt - firedAt)
		return {
			readiness  : left === 0 ? 1 : 1 - left / duration,
			secondsLeft: Math.ceil(left / 1000),
			aiming,
		}
	}


	// MARK: update
	function update(): void {
		const now = Date.now()

		if (inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN) && !pressedOnSecondaryTarget()) {
			if (aiming) setAiming(false)
			else if (now >= readyAt && shell === null && BubbleField.localOwns('mortar')) setAiming(true)
		}

		if (aiming) {
			updateAim()
			if (inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)) fire(now)
		}

		if (shell !== null) updateShell(now)
	}


	// MARK: pressedOnSecondaryTarget
	/**
	 * True when this frame's F press landed on an entity that uses F itself
	 * (such as selling at the Roomba counter) within its reach, so the press
	 * belongs to that entity and does not aim the Zoop.
	 */
	function pressedOnSecondaryTarget(): boolean {
		const command = inputSystem.getInputCommand(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)
		const hit     = command?.hit
		if (!hit || hit.entityId === undefined) return false

		const events = PointerEvents.getOrNull(hit.entityId as Entity)?.pointerEvents ?? []
		return events.some((event) => {
			const info = event.eventInfo
			if (info?.button !== InputAction.IA_SECONDARY) return false
			return info.maxDistance === undefined || hit.length <= info.maxDistance
		})
	}


	// MARK: setAiming
	function setAiming(on: boolean): void {
		aiming = on
		if (!on && crosshair !== null) Transform.getMutable(crosshair).scale = HIDDEN_SCALE
	}


	// MARK: updateAim
	/**
	 * Puts the crosshair where the camera's view meets the ground, pulled in
	 * to the mortar's range and the play area. Looking at or above the
	 * horizon aims at full range straight ahead.
	 */
	function updateAim(): void {
		const camera = Transform.getOrNull(engine.CameraEntity)
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!camera || !player || crosshair === null) return

		const forward = Vector3.rotate(Vector3.Forward(), camera.rotation)
		let x: number
		let z: number
		if (forward.y < -0.02) {
			const t = (camera.position.y - GROUND_Y) / -forward.y
			x = camera.position.x + forward.x * t
			z = camera.position.z + forward.z * t
		} else {
			const flat = Math.hypot(forward.x, forward.z) || 1
			x = player.position.x + (forward.x / flat) * MS.RANGE
			z = player.position.z + (forward.z / flat) * MS.RANGE
		}

		// Clamp to range from the player, then to the play area
		const dx   = x - player.position.x
		const dz   = z - player.position.z
		const dist = Math.hypot(dx, dz)
		if (dist > MS.RANGE) {
			x = player.position.x + (dx / dist) * MS.RANGE
			z = player.position.z + (dz / dist) * MS.RANGE
		}
		aimX = clampX(x)
		aimZ = clampZ(z)

		const diameter  = getMortarBlastRadius(BubbleField.getLocalStats().pickupDiameter) * 2
		const transform = Transform.getMutable(crosshair)
		transform.position = Vector3.create(aimX, GROUND_Y, aimZ)
		transform.scale    = Vector3.create(diameter, diameter, 1)
	}


	// MARK: cooldownMs
	/** The local player's mortar cooldown, including stand upgrades. */
	function cooldownMs(): number {
		const userId = getPlayer()?.userId
		const rank   = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.mortarCooldownRank ?? 0 : 0
		return getMortarCooldownMs(rank, BubbleField.getPerks(userId))
	}


	// MARK: fire
	function fire(now: number): void {
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!player) return

		setAiming(false)
		firedAt = now
		readyAt = now + cooldownMs()
		shell   = {
			fromX    : player.position.x,
			fromY    : player.position.y + 1.5,
			fromZ    : player.position.z,
			toX      : aimX,
			toZ      : aimZ,
			startedAt: now,
			nextPuff : now,
		}
		PopAudio.playZoopLaunch(shell.fromX, shell.fromY, shell.fromZ)
		console.log('Mortar: fire: at', aimX.toFixed(1), aimZ.toFixed(1))
	}


	// MARK: updateShell
	/** Moves the shell along its arc, leaving dust puffs; on landing, sets off the blast. */
	function updateShell(now: number): void {
		if (shell === null || shellEntity === null) return

		const t = Math.min(1, (now - shell.startedAt) / MS.FLIGHT_MS)
		if (t >= 1) {
			Transform.getMutable(shellEntity).scale = HIDDEN_SCALE
			DustSprites.playRing(shell.toX, shell.toZ)
			PopAudio.playZoopImpact(shell.toX, GROUND_Y, shell.toZ)
			const caught = BubbleField.mortarBlast(shell.toX, shell.toZ)
			showBlast(shell.toX, shell.toZ)
			console.log('Mortar: updateShell: blast caught', caught)
			shell = null
			return
		}

		const x = shell.fromX + (shell.toX - shell.fromX) * t
		const z = shell.fromZ + (shell.toZ - shell.fromZ) * t
		const y = shell.fromY + (GROUND_Y - shell.fromY) * t + MS.ARC_HEIGHT * 4 * t * (1 - t)

		const transform = Transform.getMutable(shellEntity)
		transform.position = Vector3.create(x, y, z)
		transform.scale    = Vector3.create(SHELL_SIZE, SHELL_SIZE, SHELL_SIZE)

		if (now >= shell.nextPuff) {
			shell.nextPuff = now + DustSprites.PUFF_EVERY_MS
			DustSprites.playPuff(x, y, z)
		}
	}


	// MARK: showBlast
	/** Blast ring that expands at the speed the pops start flying. */
	function showBlast(
		x: number,
		z: number
	): void {
		if (blastEntity === null) return

		const radius   = getMortarBlastRadius(BubbleField.getLocalStats().pickupDiameter)
		const diameter = radius * 2
		const duration = (radius / MS.BLAST_WAVE_SPEED) * 1000 + 150

		Transform.getMutable(blastEntity).position = Vector3.create(x, GROUND_Y + 0.01, z)
		Tween.createOrReplace(blastEntity, {
			mode          : Tween.Mode.Scale({ start: Vector3.create(1, 1, 1), end: Vector3.create(diameter, diameter, 1) }),
			duration,
			easingFunction: EasingFunction.EF_EASEOUTQUAD,
			currentTime   : 0,
			playing       : true,
		})

		const entity = blastEntity
		timers.setTimeout(() => {
			Tween.deleteFrom(entity)
			Transform.getMutable(entity).scale = HIDDEN_SCALE
		}, duration + 250)
	}
}
