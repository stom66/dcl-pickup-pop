# Agent Guide

This repository is a Decentraland SDK7 authoritative-server project template, not a
stock example scene. Preserve that distinction in code and documentation.

## Read first

Before making structural changes, read:

1. [`README.md`](README.md) for the repository overview.
2. [`docs/template/PROJECT_STRUCTURE.md`](docs/template/PROJECT_STRUCTURE.md) for runtime boundaries and
   extension points.
3. [`DEVNOTES.md`](DEVNOTES.md) for auth-server dependency constraints.
4. The nearest subsystem README, when one exists.

Inspect the relevant implementation before assuming the documentation is current. If a
change alters a documented boundary or extension point, update the documentation in the
same change.

## Runtime boundaries

- `src/client/` is client-only rendering, input, messaging, and UI.
- `src/server/` is trusted authoritative logic, persistence, and metrics.
- `src/shared/` contains schemas, contracts, synchronized state, and code safe for
  both runtimes.
- `src/index.ts` is the runtime switch; keep client and server boot paths separate.
- `scene.json` must keep `authoritativeMultiplayer` enabled.

Clients may request actions. The server must validate and apply trusted state changes.
Do not expose server-only APIs or secrets to client code.

## Project extension points

- Add component schemas under `src/shared/components/definitions/`.
- Register components and keyed groups in `src/shared/components/registry.ts`.
- Do not edit `componentManager.ts` or `componentStore.ts` merely to add a component
  or a keyed group.
- Use synced components for state and net messages for one-off events. See
  [`src/shared/components/README.md`](src/shared/components/README.md#components-or-messages).
- Use `ServerBackedState` for scene-wide persistence and `PlayerBackedState` for
  per-player persistence.
- `PlayerSessionManager` is the only code that creates or removes the player entity.
  Per-player stores use `writeOnUpdate: false` and are written by it when a game
  completes and when the player leaves.
- Compare player ids with `isSameUserId` and key maps with `normalizeUserId`
  (`src/shared/utils/userId.ts`), never with `===`.
- Put server owners of synced components in `src/server/managers/`.
- Put match lifecycle states in `src/server/gameStates/`. Extend `GameState`;
  keep durations in `GameSettings`. See
  [`docs/template/PROJECT_STRUCTURE.md`](docs/template/PROJECT_STRUCTURE.md#match-lifecycle).
- Treat the example model as replaceable. Keep the game state machine, the
  scoreboard, player activity, leaderboards, and metrics as the starting skeleton.
- Name net messages `REQUEST_*` / `NOTIFY_*`, broad-to-narrow, grouped by domain.
  Every `NOTIFY_*` uses `notifySchema`, is sent with `stampSentAt`, and its client
  handler calls `syncClock`.
- Debug requests are allowed in development, or from a wallet in
  `src/shared/data/admins.ts`.
- PostHog uses a hardcoded EU host. The only PostHog env var is `POSTHOG_API_KEY`.

## Use what the template already has

Before writing a helper, a store, a timer, a message surface, or UI, search for the
template's own mechanism and use it. If it cannot do the job, say so and ask, rather
than building a second one beside it.

- State: `ComponentStore` and `registry.ts`. Persistence: `ServerBackedState` or
  `PlayerBackedState`, wired through `PlayerSessionManager`. Delays: `timers`.
  Server time on the client: `clockSync`. Profiles and avatar images: `userProfileCache`.
- Do not copy a private helper into another module. If two managers need the same
  lookup (for example a player's server-side position), move it to one shared server
  helper and import it from both.
- A request goes to the manager that owns the state it changes. A stand or kiosk that
  sells a player upgrade calls the owner of that upgrade; it does not own the upgrade
  itself.

## Screen UI

Build screen UI with `@stom66/dcl-ui-component-kit`, which `src/client/ui-screen.tsx`
sets up. Read `node_modules/@stom66/dcl-ui-component-kit/README.md` before writing or
changing UI, and follow the existing kit-based layouts (`ui.playerSettings.tsx`,
`ui.playerStats.tsx`).

- Put each screen element in a kit `Layer` with a `ZoneType`. Lay it out with `Row`,
  `Column` and the other kit layout components.
- Write text with kit `Text`, `Label`, `H1`-`H6` or `ButtonText`. These apply the theme
  font and the mobile size scaling. Text in a raw `UiEntity` `uiText` gets neither, so
  it shows the wrong font and is too small on mobile. Do not add a font constant to
  spread into `uiText`.
- Set fonts, colours and sizes in the theme passed to `SetupUiComponentKit`, not per
  element.
- Use kit `FontAwesome` or `GameIcon` for icons. Never draw an icon from coloured boxes.
- Use kit components for progress bars, buttons, toasts, tooltips and animations before
  writing your own. A raw `UiEntity` is for a box the kit has no component for, such as
  an absolute positioner or a plain panel background.
- Show a short message through the surface that already exists (the HUD banner, or kit
  toasts) instead of adding another message layer.

## Stay in this project

If the API, effect, or version the user asked for is not in this repository or in its
installed `node_modules`, stop and tell them. Ask how they want to proceed.

Do not search other projects, folders, or checkouts on the machine, and do not open a
sibling repo or another copy of a library to finish the task. The installed package is
the one to use. A missing export is a reason to stop, not a reason to go looking
elsewhere.


## Dependencies and commands

Run scene commands from the repository root:

```sh
npm run build
npm run start
```

The auth-server versions of `@dcl/sdk` and `@dcl/js-runtime` are intentionally pinned.
Do not perform an automatic or broad dependency upgrade without checking compatibility.
Use `npm run upgrade-auth-server` for an intentional auth-server update.
Do not use `@dcl-sdk/utils`. Use `timers` from `src/shared/utils/timers` for delays
and intervals.

## Editing expectations

- Follow the existing project structure and local style.
- Use tabs for code indentation.
- Prefer absolute TypeScript imports rooted at `src/`.
- Preserve unrelated user changes in the working tree.
- When creating a Blender `.blend` file, start from `assets/blends/blank-model.blend`.
  See [`docs/template/ASSETS.md`](docs/template/ASSETS.md).
- For custom avatar emotes, append the official Decentraland `Avatar_File.blend` rig,
  work at 30 fps, use one action per emote, and export each clip as `*_emote.glb`.
- Keep deployed assets in `assets/gltf/`, `assets/audio/`, `assets/fonts/`, `assets/images/`, and `assets/scene/`.
- Export models as glTF (`.gltf` + `.bin`, textures in a `tex` folder beside it), never
  GLB, except where Decentraland requires GLB: avatar emotes (`*_emote.glb`) and wearables.
- Keep authoring files in `assets/blends/`, `assets/fbx/`, `assets/spp/`, `assets/tex/`, `assets/audio/src/`, and `assets/images/src/`.
- Keep documentation concise and link to one source of truth instead of duplicating it.

## To-do lists

Keep human work and agent work in separate files. During feature development, add each new item to the file for whoever should do it, so a person can see their own tasks and the tasks to hand to an agent.

- [`docs/TODO_HUMANS.md`](docs/TODO_HUMANS.md) holds work a person does: playtests, art, deploys, accounts, and decisions.
- [`docs/TODO_AGENTS.md`](docs/TODO_AGENTS.md) holds work for an agent: code, documentation, and follow-up implementation.

## Code Style Guide

### Indentation

- Use tabs for indentation
- Tab size is 4 spaces

### Annotations

- Don't use emojis in comments
- Functions and class methods should always have a comment above them prefixed with "MARK:" and then the function name, to make them visible in the outliner
- Exposed/exported functions/public methods should always have docstrings, which should appear above the function, after the MARK statement

### Alignment and whitespace

- Use vertical alignment where appropriate, eg in object properties
- Files should always have a trailing newline
- Consecutive rows of variable declarations should use vertical alignment
- When a new key or name is longer than the others in an aligned block, realign the whole block
- Functions with multiple input parameters should have each parameter appears on a new line and use vertical spacing for alignments
- Functions and class methods should have 2 line-breaks above their MARK comment to clearly separate them from the function before them

### File structure

- Always follow the existing project structure

### Import statements

- When adding imports, use absolute paths such as "src/client/foo.ts" instead of relative ones like "./foo.ts"
- Import order should be grouped into three sections:
  - External dependencies (e.g. npm packages)
  - Shared/internal modules (e.g. modules from common directories such as shared/ or replicated/)
  - Domain-specific modules (e.g. client/, server/, or other feature/domain folders)
- Import statements should not be split onto multiple lines
- Within each import section, imports must be sorted alphabetically by module specifier (file path), not by the names of the imported bindings.

### Builds and testing

- Always run `npm run build` after making changes to ensure the scene still builds

### Logging

- Logging statements should always be prefixed with the namespace/class/module name, and the current function, eg "SoundManager: PlaySound: an error occured..."

### Git commits

- Use conventional git commit prefixes such as feat, refactor, fix, chore, build, etc.
- Always use lowercase prefixes and prefer lower case messages except where this would change variable/functions/class/feature names
- When the user asks to commit changes, only commit changes from the current conversation related to the implemented feature.
- Always confirm the commits contents and proposed message with the user before making and pushing the commit
- If the user requests a large feature or significant refactor, encourage them to create and work in a new branch
