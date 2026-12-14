import { Billboard, BillboardMode, ColliderLayer, engine, Entity, Font, InputAction, Material, MeshCollider, MeshRenderer, pointerEventsSystem, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'

import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedBubbleField } from 'src/shared/components/definitions/shared.bubbleField'
import { PlayerBubbleStats } from 'src/shared/components/definitions/shared.playerBubbleStats'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { DYNAPUFF_FONT } from 'src/shared/fonts'
import { getMortarCooldownMs, getMortarUpgradeCost, MortarSettings as MS } from 'src/shared/gadgets'
import { sumCounts } from 'src/shared/tanks'
import { clockSync } from 'src/shared/utils/clockSync'
import { activeExtraUntil, getExtraCloudCost, getStand, StandId, WeatherSettings as WS, WEATHER_STANDS } from 'src/shared/weather'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'


type StandView = {
	id   : StandId
	box  : Entity
	label: Entity
	shown: string
}


// MARK: Vars
const HINT_COLOR = Color4.fromHexString('#ff4d4dff')
const OK_COLOR   = Color4.fromHexString('#ffd257ff')
const COLORS: Record<StandId, Color4> = {
	boost : Color4.fromHexString('#7fd8ffff'),
	cloud : Color4.fromHexString('#d5deeaff'),
	mortar: Color4.fromHexString('#ff7a3dff'),
}


/**
 * The three tall stands on the south edge, opposite the tanks. E on a
 * stand asks the server to boost the rain, summon a cloud, or shorten
 * the mortar cooldown. Labels follow the synced sky and the local rank.
 */
export namespace WeatherStands {

	const views: StandView[] = []
	let didInit = false


	// MARK: init
	/**
	 * Builds the stands and starts the label system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (const spot of WEATHER_STANDS) views.push(createStand(spot.id))
		engine.addSystem(update, undefined, 'WeatherStands.update')
	}


	// MARK: update
	function update(): void {
		for (const view of views) {
			const text = labelFor(view.id)
			if (text === view.shown) continue
			view.shown = text
			TextShape.getMutable(view.label).text = text
			bind(view, text.replace(/\n/g, '  ·  '))
		}
	}


	// MARK: createStand
	function createStand(id: StandId): StandView {
		const spot  = getStand(id)
		const color = COLORS[id]
		const w     = WS.STAND_WIDTH
		const d     = WS.STAND_DEPTH
		const h     = WS.STAND_HEIGHT

		const box = engine.addEntity()
		Transform.create(box, {
			position: Vector3.create(spot.x, h / 2, WS.STAND_Z),
			scale   : Vector3.create(w, h, d),
		})
		MeshRenderer.setBox(box)
		MeshCollider.setBox(box, [ColliderLayer.CL_PHYSICS, ColliderLayer.CL_POINTER])
		Material.setPbrMaterial(box, {
			albedoColor      : color,
			emissiveColor    : Color3.create(color.r, color.g, color.b),
			emissiveIntensity: 0.35,
			metallic         : 0.15,
			roughness        : 0.45,
		})

		const label = engine.addEntity()
		Transform.create(label, { position: Vector3.create(spot.x, h + 1.3, WS.STAND_Z) })
		TextShape.create(label, {
			text        : '',
			fontSize    : 3,
			textColor   : color,
			outlineWidth: 0.18,
			outlineColor: Color3.Black(),
			font        : Font.F_SANS_SERIF,
			fontSrc     : DYNAPUFF_FONT,
		})
		Billboard.create(label, { billboardMode: BillboardMode.BM_Y })

		return { id, box, label, shown: '' }
	}


	// MARK: bind
	function bind(
		view : StandView,
		hover: string
	): void {
		pointerEventsSystem.onPointerDown(
			{
				entity: view.box,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : hover,
					maxDistance : WS.STAND_RANGE,
					showFeedback: true,
				},
			},
			() => use(view.id)
		)
	}


	// MARK: use
	function use(id: StandId): void {
		if (id === 'boost') tryBoost()
		else if (id === 'cloud') tryCloud()
		else tryMortar()
	}


	// MARK: tryBoost
	function tryBoost(): void {
		const now  = serverNow()
		const sky  = ComponentStore.getOrNull(SharedWeather)
		const left = Math.max(0, Number(sky?.cooldownUntil ?? 0) - now)
		if (left > 0) {
			Tanks.showHint(`Boost is ready in ${Math.ceil(left / 1000)}s`, HINT_COLOR)
			return
		}

		const carried = carriedPops()
		if (carried < WS.BOOST_COST) {
			Tanks.showHint(`A boost costs ${WS.BOOST_COST} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestWeatherBoost()
		Tanks.showHint('Rain boosted for 30s!', OK_COLOR)
	}


	// MARK: tryCloud
	function tryCloud(): void {
		const now    = serverNow()
		const sky    = ComponentStore.getOrNull(SharedWeather)
		const extras = activeExtraUntil(sky?.extraUntil, now)
		if (extras.length >= WS.MAX_EXTRA_CLOUDS) {
			Tanks.showHint('The sky is already full of clouds', HINT_COLOR)
			return
		}

		const cost    = cloudCost()
		const carried = carriedPops()
		if (carried < cost) {
			Tanks.showHint(`A cloud costs ${cost} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestWeatherCloud()
		Tanks.showHint('Cloud summoned for 5 minutes!', OK_COLOR)
	}


	// MARK: tryMortar
	function tryMortar(): void {
		const rank = mortarRank()
		if (rank >= MS.MAX_COOLDOWN_RANK) {
			Tanks.showHint('Mortar cooldown is already as short as it gets', HINT_COLOR)
			return
		}

		const cost    = getMortarUpgradeCost(rank)
		const carried = carriedPops()
		if (carried < cost) {
			Tanks.showHint(`That upgrade costs ${cost} pops - you carry ${carried}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestMortarUpgrade()
		Tanks.showHint(`Mortar cooldown is now ${seconds(getMortarCooldownMs(rank + 1))}`, OK_COLOR)
	}


	// MARK: labelFor
	function labelFor(id: StandId): string {
		if (id === 'boost') return boostLabel()
		if (id === 'cloud') return cloudLabel()
		return mortarLabel()
	}


	// MARK: boostLabel
	function boostLabel(): string {
		const now  = serverNow()
		const sky  = ComponentStore.getOrNull(SharedWeather)
		const left = Math.max(0, Number(sky?.cooldownUntil ?? 0) - now)
		if (left > 0) {
			const boostLeft = Math.max(0, Number(sky?.boostUntil ?? 0) - now)
			const line = boostLeft > 0 ? `2x for ${Math.ceil(boostLeft / 1000)}s` : `ready in ${Math.ceil(left / 1000)}s`
			return `BOOST RAIN\n${line}`
		}
		return `BOOST RAIN\n${WS.BOOST_COST} pops\n2x for 30s`
	}


	// MARK: cloudLabel
	function cloudLabel(): string {
		const now    = serverNow()
		const sky    = ComponentStore.getOrNull(SharedWeather)
		const extras = activeExtraUntil(sky?.extraUntil, now).length
		if (extras >= WS.MAX_EXTRA_CLOUDS) return `EXTRA CLOUD\nsky is full`
		return `EXTRA CLOUD\n${cloudCost()} pops\n5 min`
	}


	// MARK: mortarLabel
	function mortarLabel(): string {
		const rank = mortarRank()
		const now  = seconds(getMortarCooldownMs(rank))
		if (rank >= MS.MAX_COOLDOWN_RANK) return `MORTAR\n${now}\nmaxed`
		const next = seconds(getMortarCooldownMs(rank + 1))
		return `MORTAR\n${now} > ${next}\n${getMortarUpgradeCost(rank)} pops`
	}


	// MARK: cloudCost
	function cloudCost(): number {
		const rate = ComponentStore.getOrNull(SharedBubbleField)?.spawnRate ?? 0
		return getExtraCloudCost(rate)
	}


	// MARK: mortarRank
	function mortarRank(): number {
		const userId = getPlayer()?.userId
		if (!userId) return 0
		return ComponentStore.getOrNull(PlayerBubbleStats, userId)?.mortarCooldownRank ?? 0
	}


	// MARK: carriedPops
	function carriedPops(): number {
		return sumCounts(BubbleField.getCarried(getPlayer()?.userId))
	}


	// MARK: serverNow
	function serverNow(): number {
		return Date.now() - clockSync.getOffset()
	}


	// MARK: seconds
	function seconds(ms: number): string {
		const value = ms / 1000
		return Number.isInteger(value) ? `${value}s` : `${value.toFixed(1)}s`
	}
}
