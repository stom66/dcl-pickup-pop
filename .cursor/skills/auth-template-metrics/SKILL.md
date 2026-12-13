---
name: auth-template-metrics
description: Adds PostHog events, person properties, and player stats in this authoritative-server template. Use when instrumenting metrics, changing player stats, or configuring PostHog.
---

# Template metrics

## Configuration

- The only PostHog environment variable is `POSTHOG_API_KEY`.
- Do not add `POSTHOG_HOST`, `POSTHOG_URL`, or any host override. The EU host is hardcoded in `src/server/metrics/posthog.ts`.
- Set the key in `.env` locally and at https://decentraland.org/storage/env in production.

## Where to edit

| File | Role | Edit per project? |
|------|------|-------------------|
| `posthog.ts` | Transport | No |
| `helpers.ts` | Distinct ids / stat prefixes | No |
| `client.ts` | Scene join/leave, identify | Rarely |
| `metricEvents.ts` | Event name constants | Yes |
| `gameMetrics.ts` | Game capture calls | Yes |
| `shared/metrics/playerStats.ts` | Stat keys | Yes |

Add calls from server game code via `Metrics.trackGameCreated(...)` (or add a function in `gameMetrics.ts` and re-export from `Metrics`).

## Player stats

`Metrics.incrementPlayerStat` updates the per-game, per-session, and all-time components at once, for a player who is in the scene. All-time stats are written to storage by `PlayerSessionManager` when a game completes and when the player leaves, not on every increment. `PlayerStatsTracker` does not create or remove the player entity.

## Person properties

Identify with `$set_once` for first-play identity (`walletAddress`, `firstPlayedAt`) and `$set` for last play, streaks, session/day counts, version, and all-time stats.
