// MARK: ParticleLevel
/** How many particles the local player wants to see. */
export enum ParticleLevel {
	DISABLED = 'disabled',
	REDUCED  = 'reduced',
	FULL     = 'full',
}


/**
 * PROJECT FILE — per-player settings shown in the Settings menu.
 * Add a field here, to the component schema, the net message schema and
 * `normalizePlayerPreferences`, then add a row in `ui.playerSettings.tsx`.
 */
export type PlayerPreferencesState = {
	tooltipsEnabled       : boolean
	sfxEnabled            : boolean
	sfxVolume             : number    // 0 - 1
	musicEnabled          : boolean
	musicVolume           : number    // 0 - 1
	particles             : ParticleLevel
	screenShakeEnabled    : boolean
	reducedFlashingEnabled: boolean
	feedbackPromptEnabled : boolean   // false once asked; not in the Settings menu
}


// MARK: createDefaultPlayerPreferences
/**
 * Default settings for a player with nothing saved.
 */
export function createDefaultPlayerPreferences(): PlayerPreferencesState {
	return {
		tooltipsEnabled       : true,
		sfxEnabled            : true,
		sfxVolume             : 1,
		musicEnabled          : true,
		musicVolume           : 1,
		particles             : ParticleLevel.FULL,
		screenShakeEnabled    : true,
		reducedFlashingEnabled: false,
		feedbackPromptEnabled : true,
	}
}


// MARK: normalizePlayerPreferences
/**
 * Restores defaults for missing or invalid fields. The server runs every
 * client request and every stored value through this.
 */
export function normalizePlayerPreferences(raw: unknown): PlayerPreferencesState {
	const defaults = createDefaultPlayerPreferences()
	if (!raw || typeof raw !== 'object') return defaults

	const value = raw as Partial<PlayerPreferencesState>
	return {
		tooltipsEnabled       : normalizeBoolean(value.tooltipsEnabled,        defaults.tooltipsEnabled),
		sfxEnabled            : normalizeBoolean(value.sfxEnabled,             defaults.sfxEnabled),
		sfxVolume             : normalizeVolume(value.sfxVolume,               defaults.sfxVolume),
		musicEnabled          : normalizeBoolean(value.musicEnabled,           defaults.musicEnabled),
		musicVolume           : normalizeVolume(value.musicVolume,             defaults.musicVolume),
		particles             : normalizeParticleLevel(value.particles,        defaults.particles),
		screenShakeEnabled    : normalizeBoolean(value.screenShakeEnabled,     defaults.screenShakeEnabled),
		reducedFlashingEnabled: normalizeBoolean(value.reducedFlashingEnabled, defaults.reducedFlashingEnabled),
		feedbackPromptEnabled : normalizeBoolean(value.feedbackPromptEnabled,  defaults.feedbackPromptEnabled),
	}
}


// MARK: normalizeBoolean
function normalizeBoolean(
	value   : unknown,
	fallback: boolean,
): boolean {
	return typeof value === 'boolean' ? value : fallback
}


// MARK: normalizeVolume
/** Clamps a volume to 0 - 1, or returns the fallback when it is not a number. */
function normalizeVolume(
	value   : unknown,
	fallback: number,
): number {
	return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback
}


// MARK: normalizeParticleLevel
function normalizeParticleLevel(
	value   : unknown,
	fallback: ParticleLevel,
): ParticleLevel {
	return Object.values(ParticleLevel).includes(value as ParticleLevel) ? value as ParticleLevel : fallback
}
