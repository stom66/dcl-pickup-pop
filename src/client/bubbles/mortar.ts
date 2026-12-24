import { engine, Entity, Font, InputAction, inputSystem, MeshRenderer, ParticleSystem, PBParticleSystem_SimulationSpace, PointerEvents, PointerEventType, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { resolveGameIcon } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { getMortarDurationMs, getZoopDistance, MortarSettings as MS } from 'src/shared/gadgets'
import { ParticleLevel } from 'src/shared/playerPreferences'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { DustSprites } from 'src/client/bubbles/dustSprites'
import { applyRingMaterial, RING_ROTATION } from 'src/client/bubbles/pickupRings'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { getLocalPlayerPreferences } from 'src/client/playerPreferences'
import { getLocalUserId } from 'src/client/localPlayer'


type Shot = {
	x        : number
	z        : number
	dx       : number
	dz       : number
	speed    : number
	duration : number
	nextPuff : number
	/** Ring diameter at launch; it shrinks from this to 0 after the run. */
	diameter : number
}


export type MortarSlot = {
	readiness  : number
	secondsLeft: number
}


const GROUND_Y     = BS.FLOOR_Y + 0.07
const HIDDEN_SCALE = Vector3.create(0, 0, 0)
const MINT         = Color4.fromHexString('#70ffe1ff')
/** How long the ring takes to shrink to nothing where its run ends. */
const SHRINK_MS    = 300


export namespace Mortar {

	export const ICON = 'upgrade'

	let root    : Entity | null = null
	let emitter : Entity
	let shot    : Shot | null   = null
	let readyAt = 0
	let firedAt = 0


	// MARK: init
	/** Creates a reusable floor ring for the local player's Zoop. */
	export function init(): void {
		if (root !== null) return
		root = engine.addEntity()
		Transform.create(root, { scale: HIDDEN_SCALE })

		const ring = engine.addEntity()
		Transform.create(ring, { parent: root, rotation: RING_ROTATION })
		MeshRenderer.setPlane(ring)
		applyRingMaterial(ring, MINT, 1.5)

		const icon  = resolveGameIcon(ICON)!
		const glyph = engine.addEntity()
		Transform.create(glyph, {
			parent  : root,
			position: Vector3.create(0, 0.01, 0),
			rotation: Quaternion.fromEulerDegrees(-90, 180, 0),
		})
		TextShape.create(glyph, {
			text        : icon.glyph,
			font        : Font.F_SANS_SERIF,
			fontSrc     : icon.fontSrc,
			fontSize    : 5,
			textColor   : MINT,
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
		})

		emitter = engine.addEntity()
		Transform.create(emitter, { parent: root, rotation: Quaternion.fromEulerDegrees(-90, 0, 0) })
		engine.addSystem(update, undefined, 'Mortar.update')
	}


	// MARK: scaleCooldown
	/** Cuts the wait left on a running cooldown to `share` of itself. */
	export function scaleCooldown(share: number): void {
		const now = Date.now()
		if (readyAt > now) readyAt = now + (readyAt - now) * share
	}


	// MARK: getSlot
	/**
	 * Returns the hotbar cooldown progress.
	 */
	export function getSlot(): MortarSlot {
		const now      = Date.now()
		const left     = Math.max(0, readyAt - now)
		const duration = Math.max(1, readyAt - firedAt)
		return {
			readiness  : left === 0 ? 1 : 1 - left / duration,
			secondsLeft: Math.ceil(left / 1000),
		}
	}


	// MARK: update
	function update(): void {
		const now = Date.now()

		if (root === null) return
		if (now >= readyAt && inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)
			&& !pressedOnSecondaryTarget() && BubbleField.localOwns('mortar')) fire(now, root)

		if (!shot) return
		const elapsed   = now - firedAt
		const transform = Transform.getMutable(root)
		if (elapsed >= shot.duration) {
			if (ParticleSystem.has(emitter) && ParticleSystem.get(emitter).active) ParticleSystem.getMutable(emitter).active = false
			const t = (elapsed - shot.duration) / SHRINK_MS
			if (t >= 1) {
				transform.scale = HIDDEN_SCALE
				shot = null
				return
			}
			// Ease in, so the ring lingers a moment then snaps shut
			const size = shot.diameter * (1 - t * t)
			transform.scale = Vector3.create(size, size, size)
			return
		}

		const distance = getZoopDistance(shot.speed, shot.duration, elapsed)
		const x        = shot.x + shot.dx * distance
		const z        = shot.z + shot.dz * distance
		transform.position = Vector3.create(x, GROUND_Y, z)
		if (now >= shot.nextPuff) {
			DustSprites.playPuff(x, GROUND_Y + 0.15, z)
			shot.nextPuff = now + 60
		}
	}


	// MARK: pressedOnSecondaryTarget
	/**
	 * True when this frame's F press landed on an entity that uses F itself
	 * (such as selling at the Roomba counter) within its reach, so the press
	 * belongs to that entity and does not fire the Zoop.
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


	// MARK: fire
	function fire(
		now   : number,
		entity: Entity
	): void {
		const camera = Transform.getOrNull(engine.CameraEntity)
		const player = Transform.getOrNull(engine.PlayerEntity)
		if (!camera || !player) return

		let forward = Vector3.rotate(Vector3.Forward(), camera.rotation)
		if (Math.hypot(forward.x, forward.z) < 0.0001) forward = Vector3.rotate(Vector3.Forward(), player.rotation)
		const length = Math.hypot(forward.x, forward.z)
		if (!length || !BubbleField.fireZoop(forward, player.position)) return

		const userId   = getLocalUserId()
		const rank     = userId ? ComponentStore.getOrNull(PlayerBubbleStats, userId)?.mortarCooldownRank ?? 0 : 0
		const stats    = BubbleField.getLocalStats()
		const heading  = Math.atan2(forward.x, forward.z) * 180 / Math.PI
		const diameter = stats.pickupDiameter
		firedAt = now
		readyAt = now + stats.zoopCooldownMs
		shot = {
			x       : player.position.x,
			z       : player.position.z,
			dx      : forward.x / length,
			dz      : forward.z / length,
			speed   : stats.runSpeed * MS.SPEED_MULTIPLIER,
			duration: getMortarDurationMs(rank),
			nextPuff: now,
			diameter,
		}
		const transform = Transform.getMutable(entity)
		transform.scale    = Vector3.create(diameter, diameter, diameter)
		transform.rotation = Quaternion.fromEulerDegrees(0, heading, 0)
		startSparks(diameter / 2)
		PopAudio.playZoopLaunch()
	}


	// MARK: startSparks
	/** Emit across the entire disk. World space lets the last sparks finish behind the ring. */
	function startSparks(radius: number): void {
		const level = getLocalPlayerPreferences().particles
		if (level === ParticleLevel.DISABLED) return

		ParticleSystem.createOrReplace(emitter, {
			active              : true,
			rate                : level === ParticleLevel.REDUCED ? 45 : 90,
			maxParticles        : 48,
			lifetime            : 0.5,
			initialSize         : { start: 0.06, end: 0.12 },
			sizeOverTime        : { start: 1, end: 0 },
			initialVelocitySpeed: { start: 2.5, end: 2.9 },
			initialColor        : { start: MINT, end: Color4.White() },
			gravity             : 0,
			simulationSpace     : PBParticleSystem_SimulationSpace.PSS_WORLD,
			shape               : ParticleSystem.Shape.Cone({ angle: 30, radius }),
		})
	}
}
