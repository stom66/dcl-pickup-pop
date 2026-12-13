import { engine } from '@dcl/sdk/ecs'


// MARK: Vars
const SAMPLE_WINDOW_S = 0.5


/**
 * Scene-side frame rate, sampled over half a second, for the stress-test
 * readout. It measures how often the scene's systems run, which drops when
 * the renderer or the scene runtime falls behind.
 */
export namespace FrameRate {

	let frames  = 0
	let elapsed = 0
	let fps     = 0
	let worstMs = 0
	let peakMs  = 0


	// MARK: init
	/**
	 * Starts sampling.
	 */
	export function init(): void {
		engine.addSystem(sample, undefined, 'FrameRate.sample')
	}


	// MARK: get
	/**
	 * Average frames per second and the slowest frame in the last window.
	 */
	export function get(): { fps: number, worstMs: number } {
		return { fps, worstMs }
	}


	// MARK: sample
	function sample(dt: number): void {
		frames  += 1
		elapsed += dt
		peakMs   = Math.max(peakMs, dt * 1000)
		if (elapsed < SAMPLE_WINDOW_S) return

		fps     = Math.round(frames / elapsed)
		worstMs = Math.round(peakMs)
		frames  = 0
		elapsed = 0
		peakMs  = 0
	}
}
