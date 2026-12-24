import { engine, Entity, Font, Material, MaterialTransparencyMode, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { atlasSpritesProgressRadialPie, atlasSpritesProgressRadialThick, progressToRadialFrame, spriteFrameToUvCell, TextureAtlas } from '@stom66/dcl-ui-component-kit'

import { BubbleSettings as BS } from 'src/shared/bubbles'
import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { DYNAPUFF_FONT, TEXT_OUTLINE_WIDTH } from 'src/shared/fonts'
import { WEATHER_SPOTS } from 'src/shared/shop'
import { clockSync } from 'src/shared/utils/clockSync'
import { WeatherSettings as WS } from 'src/shared/weather'

import { setShopEntitiesVisible } from 'src/client/bubbles/computerScreen'
import { isLocalPlayerInShop, setTextIfChanged } from 'src/client/bubbles/shopBoardKit'


type TimerView = {
	disc    : Entity
	portrait: Entity
	ring    : Entity
	label   : Entity
	visible : boolean
	/** Whose face the portrait shows. */
	userId  : string
	/** Ring sheet frame on show, -1 before the first. */
	frame   : number
}

type ActiveCloud = {
	until : number
	userId: string
}


// MARK: Vars
const UPDATE_SECONDS = 0.25
const COLUMNS        = 3
const RING_SIZE      = 1
/** Just wider than the hole in the kit's thick ring, so the ring covers its edge. */
const PORTRAIT_SIZE  = 0.5
/** From the terminal to the nearest timer, and between timers, in metres. */
const FIRST_X        = 1.9
const GAP_X          = 1.15
const GAP_Y          = 1.45
/** Height of the top row above the floor. */
const TOP_Y          = 3.9
const LABEL_DROP     = 0.66
const LABEL_SIZE     = 2.2
/** Steps toward the viewer, so the disc, portrait and ring do not flicker. */
const LAYER_Z        = 0.02
const PORTRAIT_MASK  = 'assets/images/portrait-circle.png'
const DISC_COLOR     = Color4.create(0.06, 0.07, 0.09, 1)
const RING_COLOR     = Color4.fromHexString('#ffd257ff')


/**
 * A countdown for every summoned cloud, in the air to the left of the cloud
 * terminal: the kit's radial ring, the portrait of whoever summoned the
 * cloud, and the time it has left. The kit's `ProgressBarRadial` only draws
 * on screen, so this puts the same sprite sheet on a plane. The soonest to
 * expire is nearest the terminal.
 */
export namespace CloudTimers {

	const views: TimerView[] = []
	let shown   = false
	let elapsed = 0
	let didInit = false


	// MARK: init
	/** Builds the hidden timers and starts their system. Idempotent. */
	export function init(): void {
		if (didInit) return
		didInit = true

		// Faces north into the room, so local -x is to the player's left
		const spot = WEATHER_SPOTS.cloud
		const root = engine.addEntity()
		Transform.create(root, {
			position: Vector3.create(spot.x, BS.FLOOR_Y, spot.z),
			rotation: Quaternion.fromEulerDegrees(0, 180, 0),
		})
		for (let index = 0; index < WS.MAX_EXTRA_CLOUDS; index++) {
			const x = -(FIRST_X + (index % COLUMNS) * GAP_X)
			const y = TOP_Y - Math.floor(index / COLUMNS) * GAP_Y
			views.push(createTimer(root, x, y))
		}
		engine.addSystem(update, undefined, 'CloudTimers.update')
	}


	// MARK: setVisible
	/** Shows or hides the timers along with the weather terminals. */
	export function setVisible(visible: boolean): void {
		shown   = visible
		elapsed = UPDATE_SECONDS
	}


	// MARK: update
	/** Changes only what looks different: a ring frame lasts over a second. */
	function update(dt: number): void {
		elapsed += dt
		if (elapsed < UPDATE_SECONDS) return
		elapsed = 0

		const now    = Date.now() - clockSync.getOffset()
		const clouds = shown && isLocalPlayerInShop() ? getActiveClouds(now) : []
		views.forEach((view, index) => drawTimer(view, clouds[index], now))
	}


	// MARK: getActiveClouds
	function getActiveClouds(now: number): ActiveCloud[] {
		const sky = ComponentStore.getOrNull(SharedWeather)
		if (!sky) return []
		return sky.extraUntil
			.map((until, index) => ({ until: Number(until), userId: sky.extraBy[index] ?? '' }))
			.filter((cloud) => cloud.until > now)
			.sort((a, b) => a.until - b.until)
	}


	// MARK: drawTimer
	function drawTimer(
		view : TimerView,
		cloud: ActiveCloud | undefined,
		now  : number
	): void {
		if (!cloud) {
			setTimerVisible(view, false)
			return
		}

		const left  = cloud.until - now
		const atlas = atlasSpritesProgressRadialThick
		const frame = progressToRadialFrame(left / WS.CLOUD_MS, atlas.columns * atlas.rows)
		if (frame !== view.frame) {
			view.frame = frame
			MeshRenderer.setPlane(view.ring, planeUvs(atlas, frame))
		}
		if (cloud.userId !== view.userId) {
			view.userId = cloud.userId
			paintPortrait(view.portrait, cloud.userId)
		}
		setTextIfChanged(view.label, formatLeft(left))
		setTimerVisible(view, true)
	}


	// MARK: createTimer
	function createTimer(
		root: Entity,
		x   : number,
		y   : number
	): TimerView {
		const pie  = atlasSpritesProgressRadialPie
		const disc = createPlane(root, x, y, 0, RING_SIZE)
		MeshRenderer.setPlane(disc, planeUvs(pie, pie.columns * pie.rows - 1))
		Material.setPbrMaterial(disc, {
			texture         : Material.Texture.Common({ src: pie.source }),
			albedoColor     : DISC_COLOR,
			transparencyMode: MaterialTransparencyMode.MTM_ALPHA_TEST,
			metallic        : 0,
			roughness       : 1,
			castShadows     : false,
		})

		const portrait = createPlane(root, x, y, -LAYER_Z, PORTRAIT_SIZE)
		MeshRenderer.setPlane(portrait)
		paintPortrait(portrait, '')

		const ring    = createPlane(root, x, y, -LAYER_Z * 2, RING_SIZE)
		const texture = Material.Texture.Common({ src: atlasSpritesProgressRadialThick.source })
		Material.setPbrMaterial(ring, {
			texture,
			albedoColor      : RING_COLOR,
			emissiveTexture  : texture,
			emissiveColor    : Color3.create(RING_COLOR.r, RING_COLOR.g, RING_COLOR.b),
			emissiveIntensity: 0.8,
			transparencyMode : MaterialTransparencyMode.MTM_ALPHA_BLEND,
			metallic         : 0,
			roughness        : 1,
			castShadows      : false,
		})

		const label = engine.addEntity()
		Transform.create(label, { parent: root, position: Vector3.create(x, y - LABEL_DROP, -LAYER_Z * 2) })
		TextShape.create(label, {
			text        : '',
			fontSize    : LABEL_SIZE,
			textColor   : Color4.White(),
			outlineWidth: TEXT_OUTLINE_WIDTH,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})

		setShopEntitiesVisible([disc, portrait, ring, label], false)
		return { disc, portrait, ring, label, visible: false, userId: '', frame: -1 }
	}


	// MARK: createPlane
	function createPlane(
		root: Entity,
		x   : number,
		y   : number,
		z   : number,
		size: number
	): Entity {
		const entity = engine.addEntity()
		Transform.create(entity, {
			parent  : root,
			position: Vector3.create(x, y, z),
			scale   : Vector3.create(size, size, 1),
		})
		return entity
	}


	// MARK: paintPortrait
	/** A player's face cut to a circle, or a dark circle for an unknown player. */
	function paintPortrait(
		portrait: Entity,
		userId  : string
	): void {
		// Only unlit materials take an alpha texture
		Material.setBasicMaterial(portrait, {
			texture     : userId === '' ? undefined : Material.Texture.Avatar({ userId }),
			alphaTexture: Material.Texture.Common({ src: PORTRAIT_MASK }),
			diffuseColor: userId === '' ? DISC_COLOR : Color4.White(),
			castShadows : false,
		})
	}


	// MARK: setTimerVisible
	function setTimerVisible(
		view   : TimerView,
		visible: boolean
	): void {
		if (view.visible === visible) return
		view.visible = visible
		setShopEntitiesVisible([view.disc, view.portrait, view.ring, view.label], visible)
	}


	// MARK: planeUvs
	/** One sprite sheet frame as plane UVs: the front face, then the back. */
	function planeUvs(
		atlas: TextureAtlas,
		frame: number
	): number[] {
		const front = atlas.cell(spriteFrameToUvCell(frame, atlas.columns, atlas.rows))
		const back  = [6, 7, 4, 5, 2, 3, 0, 1].map((index) => front[index])
		return [...front, ...back]
	}


	// MARK: formatLeft
	/** Time left as minutes and seconds, such as 4:07. */
	function formatLeft(ms: number): string {
		const seconds = Math.ceil(ms / 1000)
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
	}
}
