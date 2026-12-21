import { engine, Entity, PlayerIdentityData, Transform } from "@dcl/sdk/ecs"

import { normalizeUserId } from "src/shared/utils/userId"


export type GroundPosition = {
	x: number
	z: number
}


/** Avatar entity last found for each player, so a request does not scan the roster. */
const avatars = new Map<string, Entity>()


// MARK: findAvatar
/**
 * The player's avatar entity, preferring one with a transform: a dropped
 * connection can leave the old avatar behind for a moment.
 */
function findAvatar(key: string): Entity | null {
	let fallback: Entity | null = null
	for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
		if (normalizeUserId(identity.address) !== key) continue
		if (Transform.has(entity)) return entity
		fallback = entity
	}
	return fallback
}


// MARK: findPlayerPosition
/**
 * Server-read ground position of a player, or null when the server has no
 * transform for them (a known bug: the server can lose player positions).
 * Callers skip their range checks on null rather than reject the request, so
 * a server hiccup does not stop anyone playing.
 */
export function findPlayerPosition(userId: string): GroundPosition | null {
	const key = normalizeUserId(userId)
	if (!key) return null

	let entity = avatars.get(key) ?? null
	if (entity === null || !Transform.has(entity) || normalizeUserId(PlayerIdentityData.getOrNull(entity)?.address) !== key) {
		entity = findAvatar(key)
		if (entity === null) {
			avatars.delete(key)
			return null
		}
		avatars.set(key, entity)
	}

	const position = Transform.getOrNull(entity)?.position
	return position ? { x: position.x, z: position.z } : null
}


// MARK: forgetPlayerPosition
/** Drops a leaving player's cached avatar. */
export function forgetPlayerPosition(userId: string): void {
	avatars.delete(normalizeUserId(userId))
}
