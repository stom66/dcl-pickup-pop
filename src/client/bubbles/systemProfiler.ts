import { engine, Entity, Tween } from '@dcl/sdk/ecs'


// MARK: Vars
const WINDOW_MS = 1000
const TOP_COUNT = 5


/** Average cost of one system over the last window, in ms per tick. */
export type SystemTiming = {
	name: string
	ms  : number
}


/** One window of scene tick timings. */
export type ProfileSample = {
	/** Whole `engine.update`: our systems, the SDK's systems and the CRDT send/receive. */
	tickMs  : number
	/** Sum of the systems this scene added. */
	oursMs  : number
	/** `tickMs - oursMs`: the SDK's own systems (tween tracking among them) and CRDT. */
	sdkMs   : number
	/** Slowest of our systems, highest first. */
	top     : SystemTiming[]
}


type SystemFn = (dt: number) => void

type MutableEngine = {
	addSystem      : (fn: SystemFn, priority?: number, name?: string) => void
	removeSystem   : (selector: string | SystemFn) => boolean
	update         : (dt: number) => Promise<void>
	getEntitiesWith: (...components: any[]) => Iterable<any>
}


/**
 * Debug probe for the scene tick, local to this client.
 *
 * Times every system the scene adds after `install` (by wrapping
 * `engine.addSystem`) and the whole `engine.update`, so the stress readout can
 * show where tick time goes. The SDK registers its own systems before our code
 * runs, so those are reported together as `sdkMs`.
 *
 * Also holds the A/B switch for the SDK's tween bookkeeping system. That
 * system runs every tick over every entity with a Tween and serialises each
 * one into a new 10 KB buffer to spot changes. With the bypass on, its query
 * for Tween entities skips entities the `skip` filter names (the falling
 * pops), which never need `tweenSystem.tweenCompleted` or a TweenSequence.
 * The Tween component still reaches the renderer unchanged.
 */
export namespace SystemProfiler {

	const totals    = new Map<string, number>()
	const wrapped   = new Map<SystemFn, SystemFn>()
	// The scene runtime may not have `performance`; Date.now averages out over a window
	const perf      = (globalThis as { performance?: { now(): number } }).performance
	const clock     = perf && typeof perf.now === 'function' ? () => perf.now() : () => Date.now()

	let installed   = false
	let ticks       = 0
	let tickTotal   = 0
	let windowStart = 0
	let bypass      = false
	let skip        : (entity: Entity) => boolean = () => false
	let sample      : ProfileSample = { tickMs: 0, oursMs: 0, sdkMs: 0, top: [] }


	// MARK: install
	/**
	 * Wraps the engine. Call before any scene system is added.
	 */
	export function install(): void {
		if (installed) return
		installed = true

		const target          = engine as unknown as MutableEngine
		const addSystem       = target.addSystem
		const removeSystem    = target.removeSystem
		const update          = target.update
		const getEntitiesWith = target.getEntitiesWith
		const tweenId         = Tween.componentId

		target.addSystem = (fn, priority, name) => {
			const label = name ?? (fn.name || 'anonymous')
			const timed = (dt: number) => {
				const start = clock()
				fn(dt)
				totals.set(label, (totals.get(label) ?? 0) + clock() - start)
			}
			wrapped.set(fn, timed)
			// Keep the original name, so removeSystem by name still works
			addSystem(timed, priority, label)
		}

		target.removeSystem = (selector) => {
			if (typeof selector === 'string') return removeSystem(selector)
			const timed = wrapped.get(selector)
			wrapped.delete(selector)
			return removeSystem(timed ?? selector)
		}

		target.update = async (dt) => {
			const start = clock()
			await update(dt)
			tickTotal += clock() - start
			ticks     += 1
			closeWindow()
		}

		target.getEntitiesWith = (...components) => {
			const rows = getEntitiesWith(...components)
			if (!bypass || components.length !== 1 || components[0]?.componentId !== tweenId) return rows
			return filterRows(rows)
		}
	}


	// MARK: filterRows
	function* filterRows(rows: Iterable<[Entity, ...unknown[]]>): Iterable<[Entity, ...unknown[]]> {
		for (const row of rows) {
			if (!skip(row[0])) yield row
		}
	}


	// MARK: setSkipFilter
	/**
	 * Names the entities the SDK tween bookkeeping may skip.
	 */
	export function setSkipFilter(filter: (entity: Entity) => boolean): void {
		skip = filter
	}


	// MARK: setTweenBypass
	/**
	 * Turns the SDK tween bookkeeping bypass on or off for skipped entities.
	 */
	export function setTweenBypass(on: boolean): void {
		bypass = on
		console.log('SystemProfiler: setTweenBypass:', on)
	}


	// MARK: isTweenBypassed
	export function isTweenBypassed(): boolean {
		return bypass
	}


	// MARK: get
	/**
	 * The last full window's timings.
	 */
	export function get(): ProfileSample {
		return sample
	}


	// MARK: closeWindow
	function closeWindow(): void {
		const now = Date.now()
		if (windowStart === 0) windowStart = now
		if (now - windowStart < WINDOW_MS || ticks === 0) return

		let ours = 0
		const all: SystemTiming[] = []
		for (const [name, total] of totals) {
			const ms = total / ticks
			ours += ms
			all.push({ name, ms })
		}
		all.sort((a, b) => b.ms - a.ms)

		const tickMs = tickTotal / ticks
		sample = { tickMs, oursMs: ours, sdkMs: Math.max(0, tickMs - ours), top: all.slice(0, TOP_COUNT) }

		totals.clear()
		ticks       = 0
		tickTotal   = 0
		windowStart = now
	}
}
