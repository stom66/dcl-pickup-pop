import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { getRealm } from '~system/Runtime'


// MARK: IS_DEBUG
// Preffered vs getRealm().isPreview because getRealm() is async and can be slow.
declare var process: { env: { NODE_ENV: string } }
const env           = process.env.NODE_ENV
export const IS_DEV = env == "development"

// Temporary Christmas sky. Set false after the event to restore clouds.
export const CHRISTMAS_REINDEER = true

let cachedIsPreview: boolean | undefined


// MARK: getIsPreview
/**
 * Returns whether the scene is running in DCL preview (SDK Play).
 * Caches the first successful `getRealm()` result; does not replace `IS_DEV`.
 */
export async function getIsPreview() {
	if (cachedIsPreview !== undefined) {
		return cachedIsPreview
	}

	const { realmInfo } = await getRealm({})
	if (!realmInfo) {
		console.error('Settings: getIsPreview: realmInfo missing')
		return false
	}

	cachedIsPreview = realmInfo.isPreview
	return cachedIsPreview
}


export const SceneSettings = {
	SCENE_TRANSFORM: {
		position: Vector3.create(0, 0, 0),
		rotation: Quaternion.fromEulerDegrees(0, 0, 0),
		scale   : Vector3.create(1, 1, 1),
	},

	SCENE_TRANSFORM_180: {
		position: Vector3.create(0, 0, 0),
		rotation: Quaternion.fromEulerDegrees(0, 180, 0),
		scale   : Vector3.create(1, 1, 1),
	},
} as const


export const GameSettings = {
	GAME_NAME              : "Game Template",
	LOADING_SCREEN_DELAY   : 1000,
	LOADING_STATUS_DELAY   : 1000 * 6,
	GAME_STARTING_DURATION : 1000 * 5,
	GAME_RUNNING_DURATION  : 1000 * 15,
	GAME_ENDING_DURATION   : 1000 * 5,
} as const

export const ServerSettings = {
	SERVER_TIME_UPDATE_INTERVAL: 1000 * 10,
}
