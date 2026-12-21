import { Entity, MapComponentDefinition } from "@dcl/sdk/ecs"

import { BubbleSettings } from "src/shared/bubbles"
import { ClientData } from "src/shared/components/definitions/client.data"
import { ServerData } from "src/shared/components/definitions/server.data"
import { SharedBubbleField } from "src/shared/components/definitions/shared.bubbleField"
import { SharedGameData, SharedScoreBoard } from "src/shared/components/definitions/shared.gameData"
import { LeaderboardAllTime, LeaderboardAscensions, LeaderboardPops, LeaderboardWeekly } from "src/shared/components/definitions/shared.leaderboard"
import { PlayerBoosts, PlayerRewards } from "src/shared/components/definitions/shared.playerRewards"
import { PlayerActivity } from "src/shared/components/definitions/shared.playerActivity"
import { PlayerBubbleStats } from "src/shared/components/definitions/shared.playerBubbleStats"
import { PlayerIdentity } from "src/shared/components/definitions/shared.playerIdentity"
import { PlayerMilestones } from "src/shared/components/definitions/shared.playerMilestones"
import { PlayerPreferences } from "src/shared/components/definitions/shared.playerPreferences"
import { PlayerStatsAllTime, PlayerStatsPerGame, PlayerStatsPerSession } from "src/shared/components/definitions/shared.playerStats"
import { SharedRoombas } from "src/shared/components/definitions/shared.roombas"
import { SharedSpecialPops } from "src/shared/components/definitions/shared.specialPops"
import { SharedWeather } from "src/shared/components/definitions/shared.weather"
import { GameStatus } from "src/shared/enums"
import { PlayerStatsEnum, PlayerStatsRecord } from "src/shared/metrics/playerStats"
import { createDefaultPlayerActivity } from "src/shared/playerActivity"
import { createDefaultPlayerPreferences } from "src/shared/playerPreferences"


export type ComponentMode = 'client' | 'server' | 'synced'

/**
 * Entity bucket. `'main'` is the single scene-wide entity. Any other id is a
 * keyed group declared in `keyedEntityGroups`, with one entity per key.
 */
export type EntityGroupId = string

/**
 * Lookup key for a keyed entity. Strings are compared case-insensitively;
 * numbers compare by value. A string never matches a number.
 */
export type EntityKey = string | number

/**
 * Extra check for a client-sent change to a synced component. It runs after
 * the server-only sender check, so it can reject a change but never allow one.
 * `newValue` is undefined when the component is being deleted.
 */
export type ComponentChangeValidation<T = any> = (change: {
	entity       : Entity
	currentValue : T | undefined
	newValue     : T | undefined
	senderAddress: string
	createdBy    : string
}) => boolean

export type ComponentRegistration<T = any> = {
	component  : MapComponentDefinition<T>
	mode       : ComponentMode
	entityGroup: EntityGroupId
	defaults?  : () => T
	validate?  : ComponentChangeValidation<T>
}

/**
 * A keyed group: one entity per key, each carrying every component registered
 * with this group id. `keyField` is the field on `keyComponent` that holds the
 * key. `keyComponent` must be registered in the group with mode `synced`.
 */
export type KeyedEntityGroupConfig = {
	id          : EntityGroupId
	keyComponent: MapComponentDefinition<any>
	keyField    : string
}


/**
 * Group id of the single scene-wide entity.
 */
export const MAIN_GROUP_ID = 'main'


/**
 * Sync id for the single main gameplay entity.
 */
export const MAIN_ENTITY_SYNC_ID = 1001


/**
 * Component used by clients to discover the main entity after sync.
 */
export const MAIN_DISCOVERY_COMPONENT = SharedGameData


/**
 * Keyed group with one entity per player. The key is the player's `userId`.
 */
export const PLAYERS_GROUP_ID = 'players'


/**
 * PROJECT FILE — declare keyed groups here.
 *
 * To add a group (lanes, rooms, teams):
 * 1. Define a component with a key field, eg `laneIndex: Schemas.Int`
 * 2. Add `{ id: 'lanes', keyComponent: LaneData, keyField: 'laneIndex' }` below
 * 3. Register the group's components in `registry` with `entityGroup: 'lanes'`
 * 4. On the server, create each entity with `ComponentManager.createGroupEntity('lanes', 3)`
 *
 * A String key field takes string keys and an Int key field takes number keys.
 */
export const keyedEntityGroups: KeyedEntityGroupConfig[] = [
	{
		id          : PLAYERS_GROUP_ID,
		keyComponent: PlayerIdentity,
		keyField    : 'userId',
	},
]


// MARK: emptyPlayerStats
function emptyPlayerStats(): PlayerStatsRecord {
	return Object.fromEntries(
		Object.values(PlayerStatsEnum).map((stat) => [stat, 0])
	) as PlayerStatsRecord
}


/**
 * PROJECT FILE — register components here.
 *
 * 1. Create a schema in `definitions/`
 * 2. Add one entry (`mode`: `client` | `server` | `synced`, `entityGroup`: `'main'` or a keyed group id)
 * 3. Optional `defaults` to seed the entity
 * 4. Optional `validate` to add a check on client-sent changes to a synced component
 *
 * Do not edit `componentManager.ts` or `componentStore.ts` for new components.
 */
export const registry: ComponentRegistration[] = [
	{
		component  : SharedGameData,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			players    : [],
			startTime  : 0,
			phaseEndsAt: 0,
			status     : GameStatus.LOBBY,
		}),
	},
	{
		component  : SharedScoreBoard,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			scores: [],
		}),
	},
	{
		component  : LeaderboardAllTime,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			scores: [],
		}),
	},
	{
		component  : LeaderboardWeekly,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			scores: [],
		}),
	},
	{
		component  : LeaderboardPops,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			rows: [],
		}),
	},
	{
		component  : LeaderboardAscensions,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			rows: [],
		}),
	},
	{
		component  : SharedBubbleField,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			epoch         : 0,
			spawnRate     : BubbleSettings.DEFAULT_SPAWN_RATE,
			maxBubbles    : BubbleSettings.DEFAULT_MAX_BUBBLES,
			liveCount     : 0,
			rateScale     : 1,
			totalSpawned  : 0,
			totalCollected: 0,
		}),
	},
	{
		component  : SharedRoombas,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			roombas: [],
		}),
	},
	{
		component  : SharedSpecialPops,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			pops: [],
		}),
	},
	{
		component  : SharedWeather,
		mode       : 'synced',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			boostUntil   : 0,
			cooldownUntil: 0,
			extraUntil   : [],
			burstUntil   : 0,
			stormUntil   : 0,
		}),
	},
	{
		component  : ClientData,
		mode       : 'client',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			lastInteractionAt: 0,
		}),
	},
	{
		component  : ServerData,
		mode       : 'server',
		entityGroup: MAIN_GROUP_ID,
		defaults   : () => ({
			internalCounter: 0,
		}),
	},
	{
		component  : PlayerIdentity,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
	},
	{
		component  : PlayerActivity,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => createDefaultPlayerActivity(),
	},
	{
		component  : PlayerBubbleStats,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => ({
			reachBonus        : 0,
			reachRank         : 0,
			speedRank         : 0,
			pulseRadiusRank   : 0,
			pulseCooldownRank : 0,
			zoopCooldownRank  : 0,
			backpackRank      : 0,
			depositRangeRank  : 0,
			ownsPulse         : false,
			ownsMortar        : false,
			mortarCooldownRank: 0,
			roombaSpeedRank   : 0,
			roombaLights      : false,
			popsByColor       : [],
			carried           : [],
			tankFill          : [],
			tanksLaunched     : 0,
			unlockedColors    : 1,
			launchesByColor   : [],
		}),
	},
	{
		component  : PlayerPreferences,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => createDefaultPlayerPreferences(),
	},
	{
		component  : PlayerMilestones,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => ({
			ids       : [],
			unlockedAt: [],
		}),
	},
	{
		component  : PlayerRewards,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => ({
			pending    : [],
			nextGiftAt : 0,
			restLeaveBy: 0,
		}),
	},
	{
		component  : PlayerBoosts,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => ({
			xpUntil  : 0,
			popsUntil: 0,
		}),
	},
	{
		component  : PlayerStatsPerGame,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => emptyPlayerStats(),
	},
	{
		component  : PlayerStatsPerSession,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => emptyPlayerStats(),
	},
	{
		component  : PlayerStatsAllTime,
		mode       : 'synced',
		entityGroup: PLAYERS_GROUP_ID,
		defaults   : () => emptyPlayerStats(),
	},
]
