import { AssetLoad, AudioSource, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

import { getLocalPlayerPreferences } from 'src/client/playerPreferences'


type SoundKind = 'pop' | 'chime' | 'deposit' | 'unlock' | 'upgrade' | 'milestone' | 'golden' | 'lucky' | 'power' | 'kick' | 'zoopLaunch' | 'pulse' | 'zap'


type Sound = {
	clips       : string[]
	minInterval : number
	volume      : number
	pitchMin    : number
	pitchMax    : number
	lastPlay    : number
	lastClip    : number
}


// MARK: Vars
const POOL_SIZE     = 12
const ABILITY_SLOTS = 2
const SPATIAL_POOL  = 4
const SOUNDS: Record<SoundKind, Sound> = {
	pop: {
		clips      : [0, 1, 2, 3, 4, 5].map((i) => `assets/audio/pop_${i}.ogg`),
		minInterval: 20,
		volume     : 1,
		pitchMin   : 0.95,
		pitchMax   : 1.06,
		lastPlay   : 0,
		lastClip   : -1,
	},
	chime: {
		clips      : ['assets/audio/chime.ogg'],
		minInterval: 150,
		volume     : 0.9,
		pitchMin   : 1,
		pitchMax   : 1,
		lastPlay   : 0,
		lastClip   : -1,
	},
	deposit: {
		clips      : [0, 1, 2].map((i) => `assets/audio/deposit_${i}.ogg`),
		minInterval: 250,
		volume     : 0.9,
		pitchMin   : 0.95,
		pitchMax   : 1.05,
		lastPlay   : 0,
		lastClip   : -1,
	},
	unlock: {
		clips      : ['assets/audio/celebrate_unlock.ogg'],
		minInterval: 1500,
		volume     : 0.9,
		pitchMin   : 1,
		pitchMax   : 1,
		lastPlay   : 0,
		lastClip   : -1,
	},
	upgrade: {
		clips      : ['assets/audio/celebrate_upgrade.ogg'],
		minInterval: 400,
		volume     : 0.9,
		pitchMin   : 1,
		pitchMax   : 1,
		lastPlay   : 0,
		lastClip   : -1,
	},
	// Placeholder: the upgrade sparkle, pitched up, until a milestone clip is chosen
	milestone: {
		clips      : ['assets/audio/celebrate_upgrade.ogg'],
		minInterval: 400,
		volume     : 0.9,
		pitchMin   : 1.15,
		pitchMax   : 1.15,
		lastPlay   : 0,
		lastClip   : -1,
	},
	golden: {
		clips      : ['assets/audio/golden_pop.ogg'],
		minInterval: 400,
		volume     : 0.9,
		pitchMin   : 1,
		pitchMax   : 1,
		lastPlay   : 0,
		lastClip   : -1,
	},
	lucky: {
		clips      : ['assets/audio/lucky_pop.ogg'],
		minInterval: 400,
		volume     : 0.9,
		pitchMin   : 1,
		pitchMax   : 1,
		lastPlay   : 0,
		lastClip   : -1,
	},
	// Placeholder: the lucky pop sting, pitched up, until a clip is chosen for the
	// pops that start one boost (speed, range, ice, ink, cloud seed)
	power: {
		clips      : ['assets/audio/lucky_pop.ogg'],
		minInterval: 400,
		volume     : 0.9,
		pitchMin   : 1.3,
		pitchMax   : 1.3,
		lastPlay   : 0,
		lastClip   : -1,
	},
	// Droid barks from assets/audio/src/. Played by playKick, so not throttled.
	kick: {
		clips      : [
			'assets/audio/roomba_emote_01.ogg',
			'assets/audio/roomba_emote_01b.ogg',
			'assets/audio/roomba_emote_02.ogg',
			'assets/audio/roomba_emote_04.ogg',
			'assets/audio/roomba_emote_09.ogg',
			'assets/audio/roomba_emote_10.ogg',
		],
		minInterval: 0,
		volume     : 1,
		pitchMin   : 0.95,
		pitchMax   : 1.06,
		lastPlay   : 0,
		lastClip   : -1,
	},
	zoopLaunch: {
		clips      : ['assets/audio/swoosh_20.ogg'],
		minInterval: 0,
		volume     : 0.7,
		pitchMin   : 0.98,
		pitchMax   : 1.03,
		lastPlay   : 0,
		lastClip   : -1,
	},
	pulse: {
		clips      : ['assets/audio/kick_zapper.ogg'],
		minInterval: 0,
		volume     : 0.22,
		pitchMin   : 0.98,
		pitchMax   : 1.03,
		lastPlay   : 0,
		lastClip   : -1,
	},
	// Placeholder: the pulse zap, pitched down, until a lightning clip is chosen
	zap: {
		clips      : ['assets/audio/kick_zapper.ogg'],
		minInterval: 0,
		volume     : 1,
		pitchMin   : 0.6,
		pitchMax   : 0.7,
		lastPlay   : 0,
		lastClip   : -1,
	},
}


/**
 * Sound effects for the local player: pops on pickup (six variants), a chime
 * for small successes, underwater bubbles when pops go into a tank, a
 * fanfare when something unlocks (a colour, the shop, the Roomba counter,
 * Ascension), a sparkle when a chosen upgrade card bursts into confetti,
 * a success sting when a special pop is collected, a random
 * droid bark when a Roomba is kicked, and local Zoop and Auto Pulse cues.
 * One round-robin voice pool lets sounds overlap; each sound has a minimum
 * interval so a big sweep cannot stack dozens of plays in one frame, and a
 * variant is never picked twice in a row.
 *
 * Every voice entity carries a Transform: the Unity Explorer only creates an
 * audio source for entities that have one, global or not, and plays nothing
 * otherwise. Clips are preloaded with `AssetLoad` so the first play is not lost.
 */
export namespace PopAudio {

	const sources      : Entity[] = []
	const spatialVoices: Entity[] = []
	let nextIndex      = 0
	let spatialIndex   = 0


	// MARK: init
	/**
	 * Creates the voice pool and preloads every clip. Idempotent.
	 */
	export function init(): void {
		if (sources.length > 0) return

		const clips: string[] = []
		for (const kind of Object.keys(SOUNDS) as SoundKind[]) clips.push(...SOUNDS[kind].clips)

		const loader = engine.addEntity()
		AssetLoad.create(loader, { assets: clips })

		for (let i = 0; i < POOL_SIZE + ABILITY_SLOTS; i++) {
			const entity = engine.addEntity()
			Transform.create(entity)
			AudioSource.create(entity, { audioClipUrl: clips[0], playing: false, global: true, volume: 1 })
			sources.push(entity)
		}

		for (let i = 0; i < SPATIAL_POOL; i++) {
			const entity = engine.addEntity()
			Transform.create(entity)
			AudioSource.create(entity, { audioClipUrl: SOUNDS.kick.clips[0], playing: false, global: false, volume: 1 })
			spatialVoices.push(entity)
		}
	}


	// MARK: play
	/**
	 * Plays a pickup pop.
	 */
	export function play(): void {
		playSound(SOUNDS.pop)
	}


	// MARK: playChime
	/**
	 * Plays the vibraphone chime for a chosen upgrade.
	 */
	export function playChime(): void {
		playSound(SOUNDS.chime)
	}


	// MARK: playUnlock
	/**
	 * Plays the fanfare for something new unlocking.
	 */
	export function playUnlock(): void {
		playSound(SOUNDS.unlock)
	}


	// MARK: playMilestone
	/**
	 * Plays the celebration for a milestone toast.
	 */
	export function playMilestone(): void {
		playSound(SOUNDS.milestone)
	}


	// MARK: playUpgrade
	/**
	 * Plays the sparkle as a chosen upgrade card bursts into confetti.
	 */
	export function playUpgrade(): void {
		playSound(SOUNDS.upgrade)
	}


	// MARK: playGolden
	/**
	 * Plays the success sting for collecting a golden pop.
	 */
	export function playGolden(): void {
		playSound(SOUNDS.golden)
	}


	// MARK: playLucky
	/**
	 * Plays the success sting for collecting a lucky pop.
	 */
	export function playLucky(): void {
		playSound(SOUNDS.lucky)
	}


	// MARK: playPower
	/**
	 * Plays the success sting for collecting a speed, range, ice or ink pop, or a cloud seed.
	 */
	export function playPower(): void {
		playSound(SOUNDS.power)
	}


	// MARK: playDeposit
	/**
	 * Plays underwater bubbles for pops going into a tank.
	 */
	export function playDeposit(): void {
		playSound(SOUNDS.deposit)
	}


	// MARK: playKick
	/**
	 * Plays a random droid bark at a world position, so it comes from the
	 * Roomba. The same bark is not picked twice in a row.
	 */
	export function playKick(
		x: number,
		y: number,
		z: number
	): void {
		playSpatial(SOUNDS.kick, x, y, z)
	}


	// MARK: playZoopLaunch
	/** Play the swoosh once per local Zoop launch. */
	export function playZoopLaunch(): void {
		playSound(SOUNDS.zoopLaunch)
	}


	// MARK: playPulse
	/** Play the zap once per Auto Pulse. */
	export function playPulse(): void {
		playSound(SOUNDS.pulse)
	}


	// MARK: playZap
	/** Plays a lightning zap at a world position. */
	export function playZap(
		x: number,
		y: number,
		z: number
	): void {
		playSpatial(SOUNDS.zap, x, y, z)
	}


	// MARK: playSpatial
	/**
	 * Plays a sound at a world position.
	 */
	function playSpatial(
		sound: Sound,
		x    : number,
		y    : number,
		z    : number
	): void {
		const preferences = getLocalPlayerPreferences()
		if (!preferences.sfxEnabled || preferences.sfxVolume <= 0) return

		init()
		const entity = spatialVoices[spatialIndex % spatialVoices.length]
		spatialIndex += 1

		Transform.getMutable(entity).position = Vector3.create(x, y, z)
		const source  = AudioSource.getMutable(entity)
		source.volume = preferences.sfxVolume * sound.volume
		source.pitch  = sound.pitchMin + Math.random() * (sound.pitchMax - sound.pitchMin)
		AudioSource.playSound(entity, pickClip(sound))
	}


	// MARK: pickClip
	/**
	 * Picks a clip, skipping the one that just played when there is a choice.
	 */
	function pickClip(sound: Sound): string {
		let clip = Math.floor(Math.random() * sound.clips.length)
		if (sound.clips.length > 1 && clip === sound.lastClip) clip = (clip + 1) % sound.clips.length
		sound.lastClip = clip
		return sound.clips[clip]
	}


	// MARK: playSound
	/**
	 * Plays a random variant of a sound with a slight pitch change, unless it
	 * played too recently. Respects the Settings menu's sound-effects toggle
	 * and volume.
	 */
	function playSound(sound: Sound): void {
		const now = Date.now()
		if (now - sound.lastPlay < sound.minInterval) return

		const preferences = getLocalPlayerPreferences()
		if (!preferences.sfxEnabled || preferences.sfxVolume <= 0) return

		init()
		sound.lastPlay = now

		// A rapid string of pickups must not cut off either ability cue.
		const entity = sound === SOUNDS.zoopLaunch ? sources[POOL_SIZE]
			: sound === SOUNDS.pulse ? sources[POOL_SIZE + 1]
			: sources[nextIndex++ % POOL_SIZE]

		const source  = AudioSource.getMutable(entity)
		source.volume = preferences.sfxVolume * sound.volume
		source.pitch  = sound.pitchMin + Math.random() * (sound.pitchMax - sound.pitchMin)
		AudioSource.playSound(entity, pickClip(sound))
	}
}
