# Backport decisions

Decisions taken on the items in `backport-review-bowling-sky-chaser.md`. Nothing here is implemented yet.

## B1. Keyed entity groups: restore them (decided 2026-11-15)

The template will restore generic keyed entity groups, so any group (players, lanes, rooms, teams) can have one entity per key with the same set of components on each.

Scope:
- Generic groups declared in the registry: each group names its key component and key field. `players` becomes one group among others, not a special case.
- Keys are native `string | number`. No stringified keys and no integer-detecting regex as in bowling's `toIdentityFieldValue`.
- `ComponentStore` resolves the group from the component's registry entry, so callers pass only the key: `getOrNull(LaneScores, 3)`, `getOrNull(PlayerActivity, userId)`.
- `getRegistration()` throws for a component that is not in the registry.
- Optional per-entry `validate` hook, run inside `validateBeforeChange`.
- `createGroupEntity` does not overwrite components that already have values.

Rejected: staying players-only and removing the numeric-key example and `number` from `EntityKey`.

## Scope of the backport (decided 2026-11-15)

### In
- **All of section A**: leaderboard on `ServerBackedState`, player stats on `PlayerBackedState`, queued `onChange` subscriptions, case-folded user ids, `userProfileCache` fixes, `legacyKey`, sync only when an entity is new.
  - The profile URL stays the template's `/lambdas/profiles/`.
- **B2**: one manager owns the player entity lifecycle.
- **B3**: no persist after a failed storage read.
- **Checkpoint persistence**: player stores use `writeOnUpdate: false` and persist at checkpoints (game complete, leave), as in bowling.
- **`sentAt` on every server-to-client message**, fed to `clockSync` in each client handler.
- **Message payload size helper**, present but not enabled by default.
- **Admin list** (`isAdmin`), with the owner's wallet on it.

### Out
- Example of a send targeted at one player.
- Playtest feedback module.
- Everything in section D of the review.

### Open
- Discord play link in webhook messages.
- The "state on components, messages for events" paragraph in the components README.
