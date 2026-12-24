import { Billboard, BillboardMode, engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'

import { BubbleSettings as BS } from 'src/shared/bubbles'


type DustSprite = {
	entity : Entity
	frame  : number
	acc    : number
	active : boolean
	anchorX: number
	anchorY: number
	anchorZ: number
	size   : number
	/** Stays on the line from the anchor to the camera. Trail clouds do not. */
	follow : boolean
	/** Plane UVs for each picture on the sheet. */
	cells  : number[][]
	fps    : number
}


// MARK: Vars
const DUST_SHEET      = 'assets/images/ui-component-kit/sprites-kaiju-stomp-ring.png'
const DUST_COLS       = 8
const DUST_ROWS       = 8
/** The sheet is 8×8; the last three cells are empty. */
const DUST_FRAMES     = 61
const DUST_FPS        = 40
const DUST_SIZE       = 2.4
const DUST_POOL       = 8
/** Height of a dust ring above the floor, matching a Roomba's body centre. */
const RING_LIFT       = 0.11
/** A dust plane stays at least this far in front of the camera, in metres. */
const DUST_CAMERA_GAP = 1.2
const PUFF_SHEET      = 'assets/images/ui-component-kit/sprites-kaiju-dust-puff.png'
const PUFF_COLS       = 8
const PUFF_ROWS       = 8
/** The sheet is 8×8; the last four cells are empty. */
const PUFF_FRAMES     = 60
const PUFF_FPS        = 40
const PUFF_SIZE       = 0.7
const PUFF_POOL       = 18
const DUST_CELLS      = sheetCells(DUST_COLS, DUST_ROWS, DUST_FRAMES)
const PUFF_CELLS      = sheetCells(PUFF_COLS, PUFF_ROWS, PUFF_FRAMES)


// MARK: sheetCells
/**
 * Plane UVs for every picture on a sprite sheet, rows from the top of the
 * image. Each face lists bottom-left, top-left, top-right, bottom-right; the
 * back face is mirrored, as on the SDK's default plane.
 */
function sheetCells(
	cols  : number,
	rows  : number,
	frames: number
): number[][] {
	const cells: number[][] = []
	for (let frame = 0; frame < frames; frame++) {
		const left   = (frame % cols) / cols
		const right  = left + 1 / cols
		const bottom = 1 - (Math.floor(frame / cols) + 1) / rows
		const top    = bottom + 1 / rows
		cells.push([
			left, bottom, left, top, right, top, right, bottom,
			right, bottom, right, top, left, top, left, bottom,
		])
	}
	return cells
}


/**
 * Camera-facing dust sprites used by Roomba kicks, lightning and the Zoop: a stomp
 * ring on the floor (`sprites-kaiju-stomp-ring.png`) and small puff clouds
 * left in the air (`sprites-kaiju-dust-puff.png`). Both sheets come from
 * the UI component kit.
 */
export namespace DustSprites {

	/** Gap between trail clouds, in milliseconds. */
	export const PUFF_EVERY_MS = 20

	const rings: DustSprite[] = []
	const puffs: DustSprite[] = []
	let ringNext = 0
	let puffNext = 0
	let didInit  = false


	// MARK: init
	/**
	 * Starts the system that advances every playing dust sprite. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true
		engine.addSystem(step, undefined, 'DustSprites.step')
	}


	// MARK: playRing
	/**
	 * Plays the stomp dust ring on the floor at (x, z). The plane faces the
	 * camera and is slid toward it, so it still reads as coming from that
	 * spot and the ground does not cut it off. `size` is its width in metres.
	 */
	export function playRing(
		x   : number,
		z   : number,
		size: number = DUST_SIZE
	): void {
		init()
		const dust = borrowSprite(rings, ringNext, DUST_POOL, () => createSprite(DUST_SHEET, DUST_CELLS, DUST_FPS))
		ringNext += 1
		dust.follow  = true
		dust.size    = size
		dust.anchorX = x
		dust.anchorY = BS.FLOOR_Y + RING_LIFT
		dust.anchorZ = z
		placeDust(dust)
		showFrame(dust)
	}


	// MARK: playPuff
	/**
	 * Leaves one small dust cloud at a point in the air. It stays there, in
	 * world space, and faces the camera.
	 */
	export function playPuff(
		x: number,
		y: number,
		z: number
	): void {
		init()
		const dust = borrowSprite(puffs, puffNext, PUFF_POOL, () => createSprite(PUFF_SHEET, PUFF_CELLS, PUFF_FPS))
		puffNext += 1
		dust.follow  = false
		dust.size    = PUFF_SIZE * (0.85 + Math.random() * 0.4)
		dust.anchorX = x + (Math.random() - 0.5) * 0.3
		dust.anchorY = y
		dust.anchorZ = z + (Math.random() - 0.5) * 0.3
		placeDust(dust)
		showFrame(dust)
	}


	// MARK: step
	/** Advances every playing dust sprite by one sheet frame. */
	function step(dt: number): void {
		stepSprites(rings, dt)
		stepSprites(puffs, dt)
	}


	// MARK: stepSprites
	/**
	 * Advances one pool. A sprite that follows the camera is placed again
	 * each frame; a trail cloud keeps the spot it was given.
	 */
	function stepSprites(
		sprites: DustSprite[],
		dt     : number
	): void {
		for (const dust of sprites) {
			if (!dust.active) continue
			if (dust.follow) placeDust(dust)
			dust.acc += dt
			const before   = dust.frame
			const stepTime = 1 / dust.fps
			while (dust.acc >= stepTime) {
				dust.acc   -= stepTime
				dust.frame += 1
				if (dust.frame >= dust.cells.length) {
					dust.active = false
					Transform.getMutable(dust.entity).scale = Vector3.Zero()
					break
				}
			}
			if (dust.active && dust.frame !== before) showFrame(dust)
		}
	}


	// MARK: borrowSprite
	/** Takes the next sprite in a pool, creating the pool on first use. */
	function borrowSprite(
		pool : DustSprite[],
		index: number,
		count: number,
		make : () => DustSprite
	): DustSprite {
		if (pool.length === 0) {
			for (let n = 0; n < count; n++) pool.push(make())
		}
		const dust  = pool[index % pool.length]
		dust.frame  = 0
		dust.acc    = 0
		dust.active = true
		return dust
	}


	// MARK: createSprite
	/**
	 * A camera-facing plane for one cell of a sprite sheet. Hidden until played.
	 */
	function createSprite(
		sheet: string,
		cells: number[][],
		fps  : number
	): DustSprite {
		const entity = engine.addEntity()
		Transform.create(entity, { scale: Vector3.Zero() })
		// The material is set once. Playing the sheet only moves the plane's UVs.
		const texture = Material.Texture.Common({ src: sheet })
		Material.setPbrMaterial(entity, {
			texture,
			albedoColor      : Color4.White(),
			emissiveTexture  : texture,
			emissiveColor    : Color3.create(0.85, 0.8, 0.7),
			emissiveIntensity: 0.45,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			metallic         : 0,
			roughness        : 1,
			castShadows      : false,
		})
		Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
		const dust: DustSprite = {
			entity,
			frame  : 0,
			acc    : 0,
			active : false,
			anchorX: 0,
			anchorY: 0,
			anchorZ: 0,
			size   : 1,
			follow : false,
			cells,
			fps,
		}
		showFrame(dust)
		return dust
	}


	// MARK: placeDust
	/**
	 * Slides a billboard from its anchor toward the camera until the quad is
	 * above the floor, then shrinks it so it still looks `size` metres across
	 * at the anchor. Moving along the view keeps it over the landing spot.
	 */
	function placeDust(dust: DustSprite): void {
		const transform = Transform.getMutable(dust.entity)
		const camera    = Transform.getOrNull(engine.CameraEntity)
		if (!camera) {
			transform.position = Vector3.create(dust.anchorX, Math.max(dust.anchorY, BS.FLOOR_Y + dust.size * 0.5), dust.anchorZ)
			transform.scale    = Vector3.create(dust.size, dust.size, 1)
			return
		}

		const toCam = Vector3.subtract(camera.position, Vector3.create(dust.anchorX, dust.anchorY, dust.anchorZ))
		const dist  = Vector3.length(toCam)
		if (dist < 0.25) {
			transform.position = Vector3.create(dust.anchorX, dust.anchorY, dust.anchorZ)
			transform.scale    = Vector3.create(dust.size, dust.size, 1)
			return
		}

		const dirY  = toCam.y / dist
		const horiz = Math.sqrt(Math.max(0, 1 - dirY * dirY))
		const drop  = dust.size * 0.5 * horiz
		const need  = BS.FLOOR_Y + 0.04 - dust.anchorY + drop
		let slide   = 0
		if (need > 0 && dirY > 0.02) slide = need / (dirY + drop / dist)
		const room = dist - DUST_CAMERA_GAP
		if (slide > room) slide = Math.max(0, room)

		const along = slide / dist
		const shown = dust.size * (1 - along)
		transform.position = Vector3.create(dust.anchorX + toCam.x * along, dust.anchorY + toCam.y * along, dust.anchorZ + toCam.z * along)
		transform.scale    = Vector3.create(shown, shown, 1)
	}


	// MARK: showFrame
	/** Shows the sprite's current picture. */
	function showFrame(dust: DustSprite): void {
		MeshRenderer.setPlane(dust.entity, dust.cells[dust.frame])
	}
}
