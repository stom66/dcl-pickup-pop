# Using the template

## Copying the template

This repository is a template, which you can use as a starting point for your Decentraland SDK7 project.

1. Click the green "Use this template" button on the repo page.
1. Select "Create a new repository"
1. Name your project and click "Create repository"

![Use this template](/docs/template/github_use_template.png)

This will let you clone the repo and configure it for your new project.

## Configuring the template

1. Update `/README.md` with:

- [ ] new repo name
- [ ] project summary
- [ ] links to relevant resources

1. Update `/scene.json` with:

   - [ ] `title`
   - [ ] `description`
   - [ ] `parcels`
   - [ ] `spawnPoints`

1. Update `/package.json` with:

   - [ ] `name`
   - [ ] `description`

1. Update `/assets/blends/scene-bounds.blend`

   - [ ] modify the `ground` Dimensions to match scene size

1. Update `/src/shared/data/admins.ts`

   - [ ] add your own wallet below the template author's, which stays on the list. Wallets on this list see the Debug menu and can send debug requests in production

## Extending without deleting scaffolding

Start a new game by adding to the existing skeleton. Do not remove the shipped
scoreboard, player activity, leaderboards, or metrics unless the project truly
does not need them.

Typical first edits:

- Put round rules in `src/server/gameStates/` (`GameState` subclasses). Tune
  phase lengths in `GameSettings`. Do not advance the machine from client code.
- Add component schemas in `src/shared/components/definitions/` and register
  them in `registry.ts`. Pass a string or number key to `ComponentStore` for keyed data.
  Declare a new keyed group (lanes, rooms) in `keyedEntityGroups` in the same file.
- Add per-player saved data as a `PlayerBackedState` with `writeOnUpdate: false`, and
  load and save it from `PlayerSessionManager`.
- Add `REQUEST_*` / `NOTIFY_*` messages in `src/shared/net.ts`, send from
  `clientMessaging.ts`, validate in `serverHandler.ts`, and put component owners
  in `src/server/managers/`.
- Add player stats in `src/shared/metrics/playerStats.ts` and game events in
  `src/server/metrics/gameMetrics.ts` / `metricEvents.ts`.
- Set `POSTHOG_API_KEY` in `.env` and the scene storage env UI. Do not add a
  PostHog URL variable.

Stable files you should not edit just to add a feature:

- `componentManager.ts`, `componentStore.ts`, `storageBackedState.ts`
- `server/metrics/posthog.ts`
