import { engine, PlayerIdentityData, Transform } from "@dcl/sdk/ecs"

import { isSameUserId } from "src/shared/utils/userId"


export type GroundPosition = {
	x: number
	z: number
}


// MARK: findPlayerPosition
/**
 * Server-read ground position of a player, or null when the server has no
 * transform for them (a known local-preview case; see the server skill).
 * Callers skip their range checks on null rather than reject the request.
 */
export function findPlayerPosition(userId: string): GroundPosition | null {
	for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
		if (!isSameUserId(identity.address, userId)) continue
		const transform = Transform.getOrNull(entity)
		return transform ? { x: transform.position.x, z: transform.position.z } : null
	}
	return null
}
