---
name: auth-template-components
description: Adds or extends registered ECS components in this authoritative-server template. Use when creating component schemas, registry entries, storage-backed state, or player activity.
---

# Template components

## Add a component

1. Define the schema in `src/shared/components/definitions/`.
2. Register it in `src/shared/components/registry.ts` with `mode` (`client` | `server` | `synced`) and `entityGroup` (`main`, or a keyed group id such as `players`).
3. Read/write through `ComponentStore`. Pass a `string` or `number` key for keyed (non-main) data. Do not edit `componentManager.ts` or `componentStore.ts`.

`ComponentStore` throws for a component that is not in the registry. `ComponentStore.onChange` returns an unsubscribe function and may be called before the entity exists.

## Add a keyed group

A keyed group has one entity per key (`players` is keyed by `userId`). To add one, such as lanes:

1. Define a component with a key field (`laneIndex: Schemas.Int`).
2. Add `{ id: 'lanes', keyComponent: LaneData, keyField: 'laneIndex' }` to `keyedEntityGroups` in `registry.ts`.
3. Register the group's components with `entityGroup: 'lanes'`. The key component must be `synced`.
4. On the server, call `ComponentManager.createGroupEntity('lanes', 3)` once per key. Calling it again returns the same entity and does not overwrite components that already have a value.

Keys keep their type: a String field takes string keys, an Int field takes number keys. String keys match ignoring case.

## Persistence

- Scene-wide: `ServerBackedState` (one storage key per concern).
- Per player: `PlayerBackedState` (one storage key per component/concern) with `writeOnUpdate: false`.
- The synced component is the live state and storage is a checkpoint. Load and mutate on the server, publish through a synced component, and call `persist()` at checkpoints.
- `PlayerSessionManager` (`src/server/managers/`) is the only owner of the player entity. It creates the entity and loads the stores on enter, writes them when a game completes and on leave, then removes the entity. Add a new per-player store to its `sessionStart`, `persistStores`, and `sessionEnd`.
- After a failed storage read, `StorageBackedState` drops updates and writes nothing until a read succeeds. Check `isLoaded()` if the caller needs to know.
- Put the server owner of a synced component in `src/server/managers/`. Keep `serverHandler.ts` as the net-message router.
- Compare player ids with `isSameUserId` and key maps with `normalizeUserId` from `src/shared/utils/userId.ts`.

Keep components small. The SDK resends the entire component on every change.

## Modes

- `client` — local only (e.g. last interaction time)
- `server` — server only, never synced
- `synced` — server writes, clients receive
