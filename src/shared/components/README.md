# Components

## Where do I add my own component?

1. **Define** it in [`definitions/`](definitions/) — one file, `engine.defineComponent(...)`
2. **Register** it in [`registry.ts`](registry.ts) with:
   - `mode`: `client` | `server` | `synced`
   - `entityGroup`: `main` (scene-wide) or a keyed group id such as `players`
   - `defaults` (optional seed value)
   - `validate` (optional, see [Validation](#validation))
3. Read and write through `ComponentStore`

Do **not** edit `componentManager.ts` or `componentStore.ts` to add a component or a group.
`ComponentStore` throws for a component that is not in the registry.

## What is what

| File / folder | Edit per project? | Role |
|---------------|-------------------|------|
| `definitions/` | Yes | Component schemas |
| `registry.ts` | Yes | List of components and keyed groups |
| `componentManager.ts` | No | Create, `syncEntity`, lookup |
| `componentStore.ts` | No | Read, write, and SDK `onChange` |

## Components or messages?

There are two ways to get data to clients. Pick by what the data is:

- **Synced components are for state**: anything that is true right now, such as the
  scores, whose turn it is, or the current phase. A player who joins late or
  reconnects receives it automatically.
- **Net messages are for one-off events and oversized data**, such as "this just
  happened" or a large replay payload. A player who was not connected at that
  moment never receives it.

If a client needs to know it after joining late, it is state. Put it on a component
and have clients react to the component changing, rather than sending a
"game started" message. Messages are covered in
[Messaging](../../../docs/template/PROJECT_STRUCTURE.md#messaging).

## Usage

```ts
import { ComponentStore } from "src/shared/components/componentStore"
import { SharedScoreBoard } from "src/shared/components/definitions/shared.gameData"
import { PlayerActivity } from "src/shared/components/definitions/shared.playerActivity"

ComponentStore.getOrNull(SharedScoreBoard)
ComponentStore.createOrReplace(SharedScoreBoard, { scores: [] })

const board = ComponentStore.getMutableOrNull(SharedScoreBoard)
if (board !== null) {
	board.scores = [...(board.scores ?? []), { userId: "0x1", score: 1 }]
}

const stop = ComponentStore.onChange(SharedScoreBoard, (data) => { ... })
stop()

// A component in a keyed group takes the entity key last:
ComponentStore.getOrNull(PlayerActivity, userId)
ComponentStore.onChange(PlayerActivity, (data) => { ... }, userId)
```

Boot with `ComponentManager.init()`. On the client, wait for `onClientReady()` before
reading. `onChange` can be called earlier: it calls the listener with the current
value as soon as the entity exists, then on every change, and returns an unsubscribe
function.

## Keyed groups

A keyed group has one entity per key, and every component registered with the group's
id lives on each of those entities. `players` ships with the template, keyed by
`userId`. Add your own (lanes, rooms, teams) in `keyedEntityGroups` in `registry.ts`:

```ts
// definitions/shared.lane.ts
export const LaneData = engine.defineComponent('LaneData', {
	laneIndex: Schemas.Int,
	occupant : Schemas.String,
})

// registry.ts
export const keyedEntityGroups = [
	{ id: 'players', keyComponent: PlayerIdentity, keyField: 'userId' },
	{ id: 'lanes',   keyComponent: LaneData,       keyField: 'laneIndex' },
]

// registry entry
{ component: LaneData, mode: 'synced', entityGroup: 'lanes' }
```

```ts
// Server: create the entity once. Calling it again returns the same entity and
// leaves components that already have a value alone.
ComponentManager.createGroupEntity('lanes', 3)
ComponentManager.removeGroupEntity('lanes', 3)

// Either runtime
ComponentStore.getOrNull(LaneData, 3)
ComponentManager.onKeyedEntity('lanes', (entity, key) => { ... })
```

- The key component must be registered in the group with mode `synced`. Clients find
  the group's entities by it.
- Keys are strings or numbers, stored as they are. A `Schemas.String` key field takes
  string keys and a `Schemas.Int` key field takes number keys. String keys match
  ignoring case, so a wallet address finds its entity however it is cased.
- The player entity is created and removed by
  [`PlayerSessionManager`](../../server/managers/playerSessionManager.ts). Do not
  create it anywhere else.

## Validation

Clients cannot change a `synced` component. Every change that does not come from the
server is rejected before it is applied. `validate` in a registry entry is an extra
check that runs after that rule, so it can reject a change but cannot allow one. With
the rule in place no client change reaches it, so it only matters if you relax the
rule in `componentManager.ts`. To let a client change state, send a `REQUEST_*`
message and have the server apply it.
