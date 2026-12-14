# Devotes / Log

## auth-server

Implementing DCL's new authoritative server functionality:

```sh
npm i -E @dcl/sdk@auth-server @dcl/js-runtime@auth-server
```

- Note the `@dcl/js-runtime` and `@dcl/sdk"` **dependency version must NOT be prefixed with a ^ caret**, as this will upgrade them to the latest version when deployed which, as of this template date, doesn't include the auth-server features.

- Therefore, **don't let Creator hub update dependecies** with this template this

## Components

See [`src/shared/components/README.md`](src/shared/components/README.md).

**Add a component:** define in `definitions/` → register in `registry.ts`.
**Read/write:** `ComponentStore.getOrNull` / `getMutableOrNull` / `createOrReplace` / `onChange`.
**Lifecycle:** `ComponentManager.init()` (stable — don't edit for new components).

### Storage examples

- Scene `Storage` → leaderboards in `shared/classes/leaderboard*.ts`, on `ServerBackedState`
- Player `Storage` → `PlayerActivityManager` (`playerActivity`), `PlayerProgressManager` (`playerProgress`: score, upgrades, backpack, tanks, Roombas) and `PlayerStatsTracker` (`playerStats`, all-time stats) on the keyed `players` group
- `PlayerSessionManager` owns the player entity and decides when those two are written: when a game completes and when the player leaves. See [Persistence](docs/template/PROJECT_STRUCTURE.md#persistence).

### Storage reads can fail

`Storage.get` throws when the request fails and returns null only for a key that does not exist. `StorageBackedState` keeps the two apart: after a failed read it writes nothing, so a storage outage cannot replace a player's saved data with defaults.

### User id casing

The same wallet can arrive checksummed from one SDK call and lowercase from another, and `getPlayer({ userId })` is case-sensitive. Use `normalizeUserId` / `isSameUserId` from `src/shared/utils/userId.ts`. `userProfileCache` looks players up ignoring case.

## Typecheck / `@dcl/ecs` hoisting

Do not add `@dcl/asset-packs` as a direct dependency. It depends on an old
`@dcl/ecs` (`^7.15.2`). npm will hoist that copy to `node_modules/@dcl/ecs`, and
the typechecker then resolves `@dcl/js-runtime`'s `import('../ecs')` against it.
That produces false `AvatarMask` / `ExplorerUi` errors even though `@dcl/sdk` has
the matching auth-server `@dcl/ecs` nested underneath.

Creator Hub / `@dcl/inspector` already bundle asset-packs. `tsconfig.json` maps
`@dcl/asset-packs/*` to that nested copy.
