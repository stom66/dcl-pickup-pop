# Metrics

## Config

- Sign up for a PostHog account
- Create `/.env` with `POSTHOG_API_KEY="..."`
- Add the same `POSTHOG_API_KEY` at <https://decentraland.org/storage/env>
- Do **not** add a PostHog host or URL environment variable. The EU host is hardcoded in `posthog.ts`

## What to edit per project

- [`metricEvents.ts`](metricEvents.ts) — event name constants
- [`gameMetrics.ts`](gameMetrics.ts) — game-specific capture calls
- [`../../shared/metrics/playerStats.ts`](../../shared/metrics/playerStats.ts) — stat keys

Do not edit [`posthog.ts`](posthog.ts) to add events or change the host.

## What stays stable

- `posthog.ts` — transport, `POSTHOG_API_KEY` only
- `helpers.ts` — distinct ids and stat payload prefixes
- `client.ts` — scene join/leave, identify, person properties
- `playerStats.ts` — per-game, per-session, and all-time stats. All-time stats are saved
  by [`PlayerSessionManager`](../managers/playerSessionManager.ts) when a game completes
  and when the player leaves

## Adding a call

```ts
Metrics.trackGameCreated(userId, ComponentStore.getOrNull(SharedGameData)?.startTime ?? 0)
```
