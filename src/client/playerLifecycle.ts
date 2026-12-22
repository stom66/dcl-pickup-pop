import { getPlayer, onEnterScene, onLeaveScene } from '@dcl/sdk/players'

import { ClientEvents, eventBus } from 'src/shared/utils/eventBus'
import { isSameUserId, normalizeUserId } from 'src/shared/utils/userId'

import { getLocalUserId } from 'src/client/localPlayer'


type ScenePlayer = NonNullable<ReturnType<typeof getPlayer>>

export type ClientPlayerSceneEventPayload = {
	player       : ScenePlayer | undefined
	userId       : string
	isLocalPlayer: boolean
}


// MARK: isLocalPlayerId
/**
 * Compares wallet/guest ids, never ECS entity references.
 */
function isLocalPlayerId(userId: string): boolean {
	return isSameUserId(getLocalUserId(), userId)
}


// MARK: initPlayerLifecycle
/**
 * Adapts SDK enter/leave callbacks into runtime-local client events.
 */
export function initPlayerLifecycle(): void {
	const players = new Map<string, ScenePlayer>()

	onEnterScene((player) => {
		if (!player?.userId) return

		players.set(normalizeUserId(player.userId), player)

		const payload: ClientPlayerSceneEventPayload = {
			player,
			userId       : player.userId,
			isLocalPlayer: isLocalPlayerId(player.userId),
		}
		eventBus.emit(ClientEvents.PLAYER_SCENE_ENTER, payload)
	})

	onLeaveScene((userId) => {
		const cached = players.get(normalizeUserId(userId))
		players.delete(normalizeUserId(userId))

		const payload: ClientPlayerSceneEventPayload = {
			player       : cached,
			userId,
			isLocalPlayer: isLocalPlayerId(userId),
		}
		eventBus.emit(ClientEvents.PLAYER_SCENE_LEAVE, payload)
	})
}
