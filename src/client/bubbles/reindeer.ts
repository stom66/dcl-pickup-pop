import { Animator, ColliderLayer, EasingFunction, engine, Entity, GltfContainer, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, Transform, Tween, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS, POP_COLORS } from 'src/shared/bubbles'
import { ParticleLevel } from 'src/shared/playerPreferences'
import { ProgressionSettings } from 'src/shared/progression'
import { getBaseReindeerLeg, getBaseReindeerPose, getExtraReindeerLeg, getExtraReindeerPose, isReindeerOverHall, ReindeerLeg, ReindeerPose, ReindeerSettings } from 'src/shared/reindeer'
import { activeExtraUntil } from 'src/shared/weather'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { clockSync } from 'src/shared/utils/clockSync'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { UnlockCamera } from 'src/client/bubbles/unlockCamera'
import { getLocalPlayerPreferences } from 'src/client/playerPreferences'


type ReindeerView = {
	root     : Entity
	emitter  : Entity
	color    : number
	extra    : boolean
	shown    : boolean
	emergeAt : number
	entryX   : number
	entryZ   : number
	/** Position from the last pose, for trail picks (a Tween moves the model, not this). */
	x        : number
	z        : number
	scale    : number
	/** Pass whose straight crossing a Tween is playing, or -1. */
	tweenPass: number
}


const MODEL             = 'assets/gltf/factory/reindeer.gltf'
const MODEL_YAW_OFFSET  = 0
const ARRIVE_MS         = 10000
const EXTRA_TRAIL_COLOR = Color4.fromHexString('#eaf4ffff')
const MAX_TRAILS        = 3
const TRAIL_PICK_MS     = 250
// Trail particles per second at full particle level (halved on Reduced)
const TRAIL_RATE        = 16


/**
 * Client-only Christmas sky. Reindeer paths come from shared server-clock
 * functions, so their poses stay aligned with the server's drop points.
 */
export namespace Reindeer {

	const bases  : ReindeerView[][] = []
	const extras = new Map<number, ReindeerView[]>()
	let startedAt = 0
	let trailsAt  = 0


	// MARK: init
	/** Creates reindeer models and starts their shared-clock movement. */
	export function init(): void {
		if (bases.length > 0) return

		startedAt = Date.now()
		for (let color = 0; color < POP_COLORS.length; color++) {
			const lanes: ReindeerView[] = []
			for (let lane = 0; lane < ReindeerSettings.LANES_PER_SOURCE; lane++) lanes.push(createView(color, false))
			bases.push(lanes)
		}
		engine.addSystem(update, undefined, 'Reindeer.update')
	}


	// MARK: getBaseReindeer
	/** The leading reindeer for an unlock camera, or null before `init`. */
	export function getBaseReindeer(color: number): Entity | null {
		if (UnlockCamera.isPreviewing(color)) {
			for (const view of bases[color] ?? []) setShown(view, false)
		}
		return bases[color]?.[0]?.root ?? null
	}


	// MARK: update
	function update(): void {
		const now       = Date.now()
		const serverNow = now - clockSync.getOffset()
		const unlocked  = BubbleField.getLocalUnlocked()

		for (let color = 0; color < bases.length; color++) {
			for (let lane = 0; lane < bases[color].length; lane++) {
				updateBase(bases[color][lane], color, lane, color < unlocked || UnlockCamera.isPreviewing(color), serverNow, now)
			}
		}

		updateExtras(serverNow)
		// Which reindeer are nearest changes slowly; no need to re-pick every frame
		if (now - trailsAt >= TRAIL_PICK_MS) {
			trailsAt = now
			updateTrails()
		}
	}


	// MARK: updateBase
	function updateBase(
		view     : ReindeerView,
		color    : number,
		lane     : number,
		visible  : boolean,
		serverNow: number,
		now      : number
	): void {
		if (!visible) {
			stopTween(view)
			setShown(view, false)
			return
		}

		const pose = getBaseReindeerPose(color, lane, serverNow)
		if (!view.shown) {
			view.emergeAt = now - startedAt < ARRIVE_MS ? 0 : now
			const angle = pose.yaw * Math.PI / 180
			const dx    = Math.sin(angle)
			const dz    = Math.cos(angle)
			view.entryX = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 4 : BS.ARENA_SIZE_X + 60) : pose.x
			view.entryZ = Math.abs(dx) > Math.abs(dz) ? pose.z : (dz > 0 ? 4 : BS.ARENA_SIZE_Z + 60)
		}
		const t     = view.emergeAt === 0 ? 1 : Math.min(1, (now - view.emergeAt) / ProgressionSettings.CLOUD_EMERGE_MS)
		const scale = Math.min(1, t * 4)
		if (scale !== view.scale) {
			view.scale = scale
			Transform.getMutable(view.root).scale = Vector3.create(scale, scale, scale)
		}
		if (t < 1) {
			// Emerging from the edge: not on its path yet, so move it here
			stopTween(view)
			setPose(view, pose.x * t + view.entryX * (1 - t), pose.z * t + view.entryZ * (1 - t), pose.yaw)
		} else {
			movePose(view, pose, getBaseReindeerLeg(color, lane, serverNow))
		}
		setShown(view, true)
	}


	// MARK: movePose
	/**
	 * Puts a reindeer at its pose. A straight crossing is handed to one linear
	 * Tween for the whole pass, so the scene writes nothing while it flies
	 * straight; turns are curves and are written every frame.
	 */
	function movePose(
		view: ReindeerView,
		pose: ReindeerPose,
		leg : ReindeerLeg
	): void {
		if (!leg.straight) {
			stopTween(view)
			setPose(view, pose.x, pose.z, pose.yaw)
			return
		}

		view.x = pose.x
		view.z = pose.z
		if (view.tweenPass === leg.pass) return

		setPose(view, pose.x, pose.z, pose.yaw)
		view.tweenPass = leg.pass
		Tween.createOrReplace(view.root, {
			mode          : Tween.Mode.Move({
				start: Vector3.create(pose.x, ReindeerSettings.HEIGHT, pose.z),
				end  : Vector3.create(leg.endX, ReindeerSettings.HEIGHT, leg.endZ),
			}),
			duration      : leg.remainingMs,
			easingFunction: EasingFunction.EF_LINEAR,
			currentTime   : 0,
			playing       : true,
		})
	}


	// MARK: stopTween
	function stopTween(view: ReindeerView): void {
		if (view.tweenPass === -1) return
		view.tweenPass = -1
		Tween.deleteFrom(view.root)
	}


	// MARK: updateExtras
	function updateExtras(serverNow: number): void {
		const alive = activeExtraUntil(ComponentStore.getOrNull(SharedWeather)?.extraUntil, serverNow)
		const keep  = new Set(alive)
		for (const [seed, views] of extras) {
			if (keep.has(seed)) continue
			for (const view of views) destroyView(view)
			extras.delete(seed)
		}

		for (const seed of alive) {
			let views = extras.get(seed)
			if (!views) {
				views = []
				for (let lane = 0; lane < ReindeerSettings.LANES_PER_SOURCE; lane++) views.push(createView(0, true))
				extras.set(seed, views)
			}
			for (let lane = 0; lane < views.length; lane++) {
				movePose(views[lane], getExtraReindeerPose(seed, lane, serverNow), getExtraReindeerLeg(seed, lane, serverNow))
				setShown(views[lane], true)
			}
		}
	}


	// MARK: updateTrails
	function updateTrails(): void {
		const player = Transform.getOrNull(engine.PlayerEntity)?.position
		const candidates: { view: ReindeerView, distance: number }[] = []
		for (const lanes of bases) {
			for (const view of lanes) addTrailCandidate(candidates, view, player)
		}
		for (const lanes of extras.values()) {
			for (const view of lanes) addTrailCandidate(candidates, view, player)
		}
		candidates.sort((a, b) => a.distance - b.distance)
		const enabled = new Set(candidates.slice(0, MAX_TRAILS).map((entry) => entry.view.emitter))
		const level   = getLocalPlayerPreferences().particles
		for (const lanes of [...bases, ...extras.values()]) {
			for (const view of lanes) {
				if (level === ParticleLevel.DISABLED || !enabled.has(view.emitter)) {
					if (ParticleSystem.has(view.emitter)) ParticleSystem.deleteFrom(view.emitter)
					continue
				}
				if (!ParticleSystem.has(view.emitter)) startTrail(view)
				const rate = level === ParticleLevel.REDUCED ? TRAIL_RATE / 2 : TRAIL_RATE
				if (ParticleSystem.get(view.emitter).rate !== rate) ParticleSystem.getMutable(view.emitter).rate = rate
			}
		}
	}


	// MARK: addTrailCandidate
	function addTrailCandidate(
		out   : { view: ReindeerView, distance: number }[],
		view  : ReindeerView,
		player: Vector3 | undefined
	): void {
		if (!view.shown) return
		if (!isReindeerOverHall({ x: view.x, z: view.z, yaw: 0 })) return
		const dx = (player?.x ?? 96) - view.x
		const dz = (player?.z ?? 64) - view.z
		out.push({ view, distance: dx * dx + dz * dz })
	}


	// MARK: createView
	function createView(
		color: number,
		extra: boolean
	): ReindeerView {
		const root = engine.addEntity()
		Transform.create(root, { position: Vector3.create(96, ReindeerSettings.HEIGHT, 64), scale: Vector3.One() })
		VisibilityComponent.create(root, { visible: false })
		GltfContainer.create(root, { src: MODEL, visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })

		Animator.create(root, { states: [{ clip: 'idle', playing: true, loop: true }] })
		const emitter = engine.addEntity()
		// The model faces local +Z. This point sits one metre behind its origin
		// and 1.5 m above it. World simulation leaves particles behind in flight.
		Transform.create(emitter, { parent: root, position: Vector3.create(0, ReindeerSettings.TAIL_LIFT, -ReindeerSettings.TAIL_BACK), rotation: Quaternion.fromEulerDegrees(0, 180, 0) })
		return { root, emitter, color, extra, shown: false, emergeAt: 0, entryX: 0, entryZ: 0, x: 96, z: 64, scale: 1, tweenPass: -1 }
	}


	// MARK: startTrail
	function startTrail(view: ReindeerView): void {
		const colorValue = view.extra ? EXTRA_TRAIL_COLOR : Color4.fromHexString(`${POP_COLORS[view.color].hex}ff`)
		ParticleSystem.create(view.emitter, {
			active              : true,
			rate                : TRAIL_RATE,
			maxParticles        : 24,
			lifetime            : 1.4,
			initialSize         : { start: 0.25, end: 0.5 },
			sizeOverTime        : { start: 1, end: 0.1 },
			initialVelocitySpeed: { start: 0.15, end: 0.3 },
			initialColor        : { start: colorValue, end: colorValue },
			colorOverTime       : { start: colorValue, end: Color4.create(colorValue.r, colorValue.g, colorValue.b, 0) },
			blendMode           : PBParticleSystem_BlendMode.PSB_ADD,
			billboard           : true,
			gravity             : 0,
			simulationSpace     : PBParticleSystem_SimulationSpace.PSS_WORLD,
			shape               : ParticleSystem.Shape.Cone({ angle: 20, radius: 0.08 }),
		})
	}


	// MARK: setPose
	function setPose(
		view: ReindeerView,
		x   : number,
		z   : number,
		yaw : number
	): void {
		view.x = x
		view.z = z
		const transform = Transform.getMutable(view.root)
		transform.position = Vector3.create(x, ReindeerSettings.HEIGHT, z)
		transform.rotation = Quaternion.fromEulerDegrees(0, yaw + MODEL_YAW_OFFSET, 0)
	}


	// MARK: setShown
	function setShown(
		view : ReindeerView,
		shown: boolean
	): void {
		if (view.shown === shown) return
		view.shown = shown
		VisibilityComponent.getMutable(view.root).visible = shown
	}


	// MARK: destroyView
	function destroyView(view: ReindeerView): void {
		engine.removeEntity(view.emitter)
		engine.removeEntity(view.root)
	}
}
