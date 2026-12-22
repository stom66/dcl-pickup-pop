import { engine, PlayerIdentityData } from '@dcl/sdk/ecs'


let cachedUserId: string | undefined


// MARK: getLocalUserId
/**
 * The local player's user id, or undefined before the Explorer reports it.
 * Use this instead of `getPlayer()?.userId`: `getPlayer()` builds a new
 * object and copies the wearable and emote lists on every call, and many
 * systems need the id every frame. The id never changes during a session,
 * so it is read once and kept.
 */
export function getLocalUserId(): string | undefined {
	if (cachedUserId) return cachedUserId
	const address = PlayerIdentityData.getOrNull(engine.PlayerEntity)?.address
	if (address) cachedUserId = address
	return cachedUserId
}
