import { engine, InputAction, pointerEventsSystem, TextShape } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'

import { ComponentStore } from 'src/shared/components/componentStore'
import { SharedWeather } from 'src/shared/components/definitions/shared.weather'
import { ShopSettings, WEATHER_SPOTS } from 'src/shared/shop'
import { CHRISTMAS_REINDEER } from 'src/shared/settings'
import { sumCounts } from 'src/shared/tanks'
import { clockSync } from 'src/shared/utils/clockSync'
import { formatNumber } from 'src/shared/utils/formatNumber'
import { activeExtraUntil, getExtraCloudCost, StandId, WeatherSettings as WS, WEATHER_STANDS } from 'src/shared/weather'

import { BubbleField } from 'src/client/bubbles/bubbleField'
import { CloudTimers } from 'src/client/bubbles/cloudTimers'
import { createShopComputer, setComputerScreenColor, setShopComputerVisible, ShopComputer } from 'src/client/bubbles/computerScreen'
import { PopAudio } from 'src/client/bubbles/popAudio'
import { Tanks } from 'src/client/bubbles/tanks'
import { ClientMessaging } from 'src/client/clientMessaging'
import { ScreenStage } from 'src/client/ui/screenStage'
import { getLocalUserId } from 'src/client/localPlayer'


type StandView = {
	id      : StandId
	computer: ShopComputer
	shown   : string
}


// MARK: Vars
const HINT_COLOR      = Color4.fromHexString('#ff4d4dff')
const BURST_COLOR     = Color4.fromHexString('#7fd8ffff')
const STORM_COLOR     = Color4.fromHexString('#ff7ad9ff')
const STORM_BANNER_MS = 5000
const OK_COLOR        = Color4.fromHexString('#ffd257ff')
const SCREEN_GLOW     = 1.2
const COLORS: Record<StandId, Color4> = {
	boost: Color4.fromHexString('#7fd8ffff'),
	cloud: Color4.fromHexString('#d5deeaff'),
}


/**
 * The weather computers on the shop's south wall. Clicking one asks the
 * server to boost the rain or summon a cloud. Labels follow the synced sky.
 */
export namespace WeatherStands {

	const views: StandView[] = []
	let visible   = true
	let didInit   = false
	let seenBurst = 0
	let seenStorm = 0


	// MARK: init
	/**
	 * Builds the computers and starts the label system. Idempotent.
	 */
	export function init(): void {
		if (didInit) return
		didInit = true

		for (const id of WEATHER_STANDS) views.push(createStand(id))
		CloudTimers.init()
		setVisible(false)
		engine.addSystem(update, undefined, 'WeatherStands.update')
	}


	// MARK: setVisible
	/**
	 * Shows or hides both weather computers, and the cloud timers beside
	 * them, for the local player.
	 */
	export function setVisible(shown: boolean): void {
		if (visible === shown) return
		visible = shown
		for (const view of views) setShopComputerVisible(view.computer, shown)
		CloudTimers.setVisible(shown)
	}


	// MARK: update
	function update(): void {
		announceBurst()
		announceStorm()
		if (!visible) return
		for (const view of views) {
			const text = labelFor(view.id)
			if (text === view.shown) continue
			view.shown = text
			TextShape.getMutable(view.computer.label).text = text
			bind(view, text.replace(/\n/g, '  ·  '))
		}
	}


	// MARK: createStand
	function createStand(id: StandId): StandView {
		const icon     = id === 'boost' ? 'raining' : CHRISTMAS_REINDEER ? 'stag-head' : 'fluffy-cloud'
		const computer = createShopComputer(WEATHER_SPOTS[id], COLORS[id], icon)
		setComputerScreenColor(computer, COLORS[id], SCREEN_GLOW)
		return { id, computer, shown: '' }
	}


	// MARK: bind
	function bind(
		view : StandView,
		hover: string
	): void {
		pointerEventsSystem.onPointerDown(
			{
				entity: view.computer.model,
				opts  : {
					button      : InputAction.IA_PRIMARY,
					hoverText   : hover,
					maxDistance : ShopSettings.RANGE,
					showFeedback: true,
				},
			},
			() => { if (!ScreenStage.isCinematic()) use(view.id) }
		)
	}


	// MARK: use
	function use(id: StandId): void {
		if (id === 'boost') tryBoost()
		else tryCloud()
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
			Tanks.showHint(`A boost costs ${formatNumber(WS.BOOST_COST)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestWeatherBoost()
		Tanks.showHint(CHRISTMAS_REINDEER ? 'Droppings doubled for 30s!' : 'Rain boosted for 30s!', OK_COLOR)
	}


	// MARK: tryCloud
	function tryCloud(): void {
		const now    = serverNow()
		const sky    = ComponentStore.getOrNull(SharedWeather)
		const extras = activeExtraUntil(sky?.extraUntil, now)
		if (extras.length >= WS.MAX_EXTRA_CLOUDS) {
			Tanks.showHint(`The sky is already full of ${CHRISTMAS_REINDEER ? 'reindeer' : 'clouds'}`, HINT_COLOR)
			return
		}

		const cost    = cloudCost()
		const carried = carriedPops()
		if (carried < cost) {
			Tanks.showHint(`A ${CHRISTMAS_REINDEER ? 'reindeer' : 'cloud'} costs ${formatNumber(cost)} pops - you carry ${formatNumber(carried)}`, HINT_COLOR)
			return
		}

		ClientMessaging.requestWeatherCloud()
		Tanks.showHint(`${CHRISTMAS_REINDEER ? 'Reindeer' : 'Cloud'} summoned for 5 minutes!`, OK_COLOR)
	}


	// MARK: labelFor
	function labelFor(id: StandId): string {
		if (id === 'boost') return boostLabel()
		return cloudLabel()
	}


	// MARK: boostLabel
	function boostLabel(): string {
		const now  = serverNow()
		const sky  = ComponentStore.getOrNull(SharedWeather)
		const left = Math.max(0, Number(sky?.cooldownUntil ?? 0) - now)
		if (left > 0) {
			const boostLeft = Math.max(0, Number(sky?.boostUntil ?? 0) - now)
			const line = boostLeft > 0 ? `2x for ${Math.ceil(boostLeft / 1000)}s` : `ready in ${Math.ceil(left / 1000)}s`
		return `BOOST ${CHRISTMAS_REINDEER ? 'DROPPINGS' : 'RAIN'}\n${line}`
		}
		return `BOOST ${CHRISTMAS_REINDEER ? 'DROPPINGS' : 'RAIN'}\n${formatNumber(WS.BOOST_COST)} pops\n2x for 30s`
	}


	// MARK: cloudLabel
	function cloudLabel(): string {
		const now    = serverNow()
		const sky    = ComponentStore.getOrNull(SharedWeather)
		const extras = activeExtraUntil(sky?.extraUntil, now).length
		const source = CHRISTMAS_REINDEER ? 'REINDEER' : 'CLOUD'
		if (extras >= WS.MAX_EXTRA_CLOUDS) return `EXTRA ${source}\nsky is full`
		return `EXTRA ${source}\n${formatNumber(cloudCost())} pops\n5 min`
	}


	// MARK: cloudCost
	function cloudCost(): number {
		const now = serverNow()
		const sky = ComponentStore.getOrNull(SharedWeather)
		return getExtraCloudCost(activeExtraUntil(sky?.extraUntil, now).length)
	}


	// MARK: announceBurst
	/**
	 * Shows a banner for a few seconds when a new rain burst starts.
	 */
	function announceBurst(): void {
		const until = Number(ComponentStore.getOrNull(SharedWeather)?.burstUntil ?? 0)
		if (until === seenBurst) return
		seenBurst = until

		const left = until - serverNow()
		if (left <= 0) return
		Tanks.showHint(`${CHRISTMAS_REINDEER ? 'DROPPINGS' : 'RAIN'} BURST!   ${WS.BURST_MULTIPLIER}x pops`, BURST_COLOR, Math.min(left, 5000))
	}


	// MARK: announceStorm
	/**
	 * Shows a banner and plays the chime when a rainbow storm starts.
	 */
	function announceStorm(): void {
		const until = Number(ComponentStore.getOrNull(SharedWeather)?.stormUntil ?? 0)
		if (until === seenStorm) return
		seenStorm = until

		const left = until - serverNow()
		if (left <= 0) return
		Tanks.showHint('RAINBOW STORM!   RAINBOW POPS FIT ANY TANK', STORM_COLOR, Math.min(left, STORM_BANNER_MS))
		PopAudio.playChime()
	}


	// MARK: carriedPops
	function carriedPops(): number {
		return sumCounts(BubbleField.getCarried(getLocalUserId()))
	}


	// MARK: serverNow
	function serverNow(): number {
		return Date.now() - clockSync.getOffset()
	}
}
