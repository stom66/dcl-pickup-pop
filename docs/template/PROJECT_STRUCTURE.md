# Project Structure

This repository is a template for a Decentraland SDK7 scene backed by an authoritative
server. It separates deployable scene code from source assets and development tooling,
and separates runtime code by where it is allowed to execute.

## Repository layout

The repository root is the Decentraland scene. Creator Hub imports this folder.

- `src/` - runtime source. It is not deployed; the build in `bin/` is
- `assets/scene/` - Creator Hub composite
- `assets/gltf/` - deployed glTF and the textures exported with each model
- `assets/audio/`, `assets/fonts/`, `assets/images/` - deployed runtime assets
- `assets/blends/`, `assets/fbx/`, `assets/spp/`, `assets/tex/` - authoring files, excluded from deploy
- `assets/audio/src/`, `assets/images/src/` - Audacity, Reaper, and Affinity files. Committed, excluded from deploy
- `docs/`, `reference/`, `scripts/` - tooling and notes, excluded from deploy
- `reference/` is previs for this project. A checkout of another scene has to live outside this repository, because the build loads every `main.composite` under the scene root

## Runtime layout

The runtime starts in `src/index.ts`. It checks `isServer()` and invokes one entry
point:

- `src/client/index.ts` - client-only scene setup, rendering, input, and UI
- `src/server/index.ts` - authoritative state, player lifecycle, persistence, and metrics
- `src/server/gameStates/` - server-only match lifecycle (Lobby → Starting → Running → Ending)
- `src/server/managers/` - server owners of synced components (scoreboard, leaderboards, player activity, player session)
- `src/shared/` - code and data definitions that both runtimes may import

Keep server-only APIs and trusted game decisions under `server/`. Clients may request
actions, but the server should validate and apply authoritative changes.

`scene.json` must keep `authoritativeMultiplayer` enabled. Update its project
metadata, parcels, spawn points, and `logsPermissions` when creating a scene from the
template.

## Match lifecycle

Server-only. Clients read `SharedGameData.status`, `startTime`, and `phaseEndsAt`;
they must not advance the machine. The folder README is
[`src/server/gameStates/README.md`](../../src/server/gameStates/README.md).

Default flow: Lobby (untimed) → Starting (`GAME_STARTING_DURATION`, 5s) → Running
(`GAME_RUNNING_DURATION`, 15s) → Ending (`GAME_ENDING_DURATION`, 5s) → Lobby.
Each state declares the next phase with `getNextStatus()` and may branch. There is
no `CYCLE` array.

Entry points:

- [`gameStateManager.ts`](../../src/server/gameStates/gameStateManager.ts) —
  boot from `initServer()`, `nextState()` / `setState()`, publishes `SharedGameData.status`.
  `init()` is idempotent and registers one named tick system. Each tick calls
  `onUpdate(dt)`, then at most one deadline-driven `nextState()` if `isDue(Date.now())`.
  Do not call `setState` / `nextState` from `onEnter` or `onExit`; use
  `scheduleNextState(0)`. Calling from `onUpdate`, a net handler, or an event listener
  is fine.
- [`gameState.ts`](../../src/server/gameStates/gameState.ts) — abstract; extend this.
  Override `onEnter` / `onExit` (call `super`) and `onUpdate` for per-tick rules.
  Timed phases set a wall-clock deadline with `scheduleNextState(ms)` or
  `scheduleNextStateAt(timestampMs)`. Base `onExit` clears the deadline to `0`.
- `state.lobby.ts`, `state.starting.ts`, `state.running.ts`, `state.ending.ts` —
  put round rules in the phase that owns them
- [`GameSettings`](../../src/shared/settings.ts) — phase durations
- [`GameStatus`](../../src/shared/enums.ts) — the four phase values
- `SharedGameData.startTime` — `0` in Lobby; a **future** stamp when Starting begins
  (`Date.now() + GAME_STARTING_DURATION`). If Running is entered with `startTime` still
  `0` (debug jump), Running stamps `Date.now()`. Clients convert with `clockSync.toLocalTime`
- `SharedGameData.phaseEndsAt` — `0` when untimed; a future server timestamp when
  timed. Equals `startTime` during Starting.

To add a phase: add a `GameStatus` value, a `GameState` subclass, and a manager
`states` map entry. Do not put match flow in `server/managers/` (those own synced
components). Do not stamp Starting `startTime` as `Date.now()`.

## Shared components

Synchronized state is defined under `src/shared/components/`:

- `definitions/` contains component schemas
- `registry.ts` lists each component's mode (`client` | `server` | `synced`) and entity
  group (`main`, or a keyed group such as `players`), and declares the keyed groups
- `componentManager.ts` creates entities, calls `syncEntity`, and looks them up
- `componentStore.ts` provides the read, write, and change-listener API

To add project state:

1. Add a schema in `definitions/`.
2. Register it in `registry.ts`.
3. Read or update it through `ComponentStore` (pass the entity key, such as `userId`,
   for a component in a keyed group).

Do not modify `componentManager.ts` or `componentStore.ts` to register a component or
add a keyed group. Clients write client components. The server writes server-only and
synced components. See the [component guide](../../src/shared/components/README.md) for
examples, keyed groups, and when to use a component instead of a message.

Player ids can differ in case between `onEnterScene`, `getPlayer`, and a message's
`context.from`. Compare them with `isSameUserId` and key maps with `normalizeUserId`
from [`userId.ts`](../../src/shared/utils/userId.ts), never with `===`.

## Messaging

Request and notification payloads shared by both runtimes belong under `src/shared/`.
Client message handling belongs under `src/client/`; authoritative message handling
belongs under `src/server/`.

When adding a request:

1. Define its message type and payload in shared code.
2. Send the request from the client.
3. Validate the sender and payload on the server.
4. Update authoritative state on the server.
5. Publish the result through a synchronized component or server notification.

Name client-to-server messages `REQUEST_*` and server-to-client messages `NOTIFY_*`,
broad-to-narrow (`REQUEST_PLAYER_SCORE_CHANGE`). Group related names together in
`MessageType`. The score-change request is a debug request: the client asks, the
server accepts it in development or from an admin, and writes `SharedScoreBoard`.

Every `NOTIFY_*` message carries `sentAt`, the server clock at send time:

- declare its schema with `notifySchema({ ... })` in [`net.ts`](../../src/shared/net.ts)
- send it with `net.send(type, stampSentAt({ ... }))`
- start its client handler with `syncClock(data)`, which feeds `clockSync`

`getMessagePayloadSizeBytes(type, payload)` in `net.ts` returns a message's size on
the wire. Nothing calls it by default. Use it while developing to check a large payload.

Debug requests are accepted in development, and outside development only from wallets
in [`src/shared/data/admins.ts`](../../src/shared/data/admins.ts). The server checks the
sender (`context.from`) against that list for every debug request; the client reads the
list only to decide whether to show the Debug menu.

## Menus

The top-right menu buttons are built from [`src/client/ui/menus.tsx`](../../src/client/ui/menus.tsx).
`toggleMenuPanel` opens one panel and closes the others.

- **Settings** ([`ui.playerSettings.tsx`](../../src/client/ui/layouts/ui.playerSettings.tsx)) shows
  every player the preferences in [`src/shared/playerPreferences.ts`](../../src/shared/playerPreferences.ts):
  tutorial tips, sound effects and music (on/off and volume), particles (disabled / reduced /
  full), screen shake and reduced flashing. Changes go to the server as
  `REQUEST_PLAYER_PREFERENCES_UPDATE`; the server normalizes them into the per-player
  `PlayerPreferences` component. Client code reads them with `getLocalPlayerPreferences()`
  where a setting is used. The template has no sound, particle or camera-shake code, so
  nothing reads them yet.
- **Debug** ([`ui.debug.tsx`](../../src/client/ui/layouts/ui.debug.tsx)) shows in development
  or to an admin wallet. Outside development the server rejects every debug request
  unless the sender is in [`admins.ts`](../../src/shared/data/admins.ts). Server controls
  are spawn rate, pop cap, clear, pickup reach, game state and score. "Reset every
  player's progress" wipes saved progress for everyone in the scene now, and for
  anyone else the next time they join. "Show component data" opens the readout,
  which starts hidden.

## Persistence

`src/shared/storage/` wraps authoritative server storage. `StorageBackedState`
is the base class. The two transports extend it:

- `storageBackedState.ts` — `StorageBackedState`: normalization, queued writes, publishing, retries
- `server.storageBackedState.ts` — `ServerBackedState`: scene-wide JSON via `Storage`
- `player.storageBackedState.ts` — `PlayerBackedState`: per-player JSON via `Storage.player`

Persistent state should be loaded and changed on the server, normalized at the storage
boundary, and published to clients through synchronized components when clients need it.

The synced components are the live state. Storage is a checkpoint:

- Leaderboards use `ServerBackedState` and write on every accepted score.
- Per-player stores (`PlayerActivity`, `PlayerPreferences`, `PlayerProgress`, all-time stats) use `PlayerBackedState` with
  `writeOnUpdate: false`. An update changes memory and the component only.
  A checkpoint copies the live component into memory with `remember` and does not
  publish that copy, so a save cannot overwrite a newer upgrade, pickup or score.
- [`PlayerSessionManager`](../../src/server/managers/playerSessionManager.ts) is the one
  owner of the player entity. On enter it creates the entity and loads the stores. It
  writes them when a game completes (`EndingState.onEnter` calls `checkpoint()`) and
  when the player leaves, and removes the entity after that last write. Add a new
  per-player store to it rather than writing storage on every change.
- A missing key loads the defaults. If a read fails, the state stays unloaded: updates
  are dropped and nothing is written, so defaults never replace stored data. The read
  is tried again on the next operation. `isLoaded()` reports which case applies.
- `PlayerBackedState` takes an optional `legacyKey`, read when `key` has no value, for
  renaming a storage key without losing data.

## Bubble rain (this project)

The first-login letter starts the [factory tour](../../src/client/bubbles/factoryTour.ts).
Debug > UI tests > Tutorial runs it directly. The camera holds through six shots:
the player, sample pops raining down, the backpack and pickup ring, the backpack
counter ticking up, the arrows to the red tank, then banking at that tank.
Sample pops use the flight pool and a local backpack display override. They never
enter the pickup grid or send collect or bank requests.

The game for this scene. Rules and tuning live in
[`src/shared/bubbles.ts`](../../src/shared/bubbles.ts).

- Server: [`BubbleManager`](../../src/server/managers/bubbleManager.ts) keeps bubbles in
  memory only, spawns them under the clouds at the admin-set rate, validates pickup
  requests against the server-read player position, and adds pickups to
  `SharedScoreBoard`. Level is derived from that score; pickup reach comes from Reach upgrade ranks.
- Christmas mode (`CHRISTMAS_REINDEER` in `settings.ts`) retains cloud code as the default return path, but uses shared deterministic reindeer crossings from `src/shared/reindeer.ts`. Server drops and client visuals share those paths and the taller fall duration.
- Sync: one main-entity component, `SharedBubbleField` (settings, counters, `epoch`).
  Bubbles travel as batched `NOTIFY_BUBBLES_*` messages, never as synced entities.
  A new `epoch` makes clients drop their bubbles and request a snapshot.
- Client: [`src/client/bubbles/`](../../src/client/bubbles/). Each pop is a pooled
  entity drawn with the low-poly glTF for its colour (`assets/gltf/pops/`, regenerate
  with `scripts/gen-pop-mesh.js`). Pools are per colour, pre-warmed in batches after
  load, and grow on demand up to `POOL_LIMIT`; pops beyond it are not drawn. Pooled
  entities are hidden with `VisibilityComponent`. A pop's
  colour comes from its id (`getPopColorIndex`), so the server can tally
  `PlayerBubbleStats.popsByColor`. Pops due in the same 50 ms slot fall under one
  tweened parent (`FallGroup`) and leave it on landing. Pickup rings are
  parented to their player so they move in the same frame. Pickups are
  predicted locally and restored if the server does not confirm them. Every pickup,
  local or remote, flies to the collector before it pops (`startZoom` is the only way
  a bubble leaves the field, apart from Clear).
- Upgrades ([`src/shared/upgrades.ts`](../../src/shared/upgrades.ts)): each level
  gives one point, spent on reach, speed, pulse radius, pulse cooldown (offered only
  once Auto pulse is bought), backpack or deposit range (how far from a tank walking onto the pad banks; the server checks the same). Ranks live
  in `PlayerBubbleStats` (players group), written only by
  `BubbleManager.chooseUpgrade` after `REQUEST_PLAYER_UPGRADE_CHOOSE`, which checks
  unspent points and the rank cap. A retried click carries the same `token`, so it
  is applied once. Stats (`getPlayerStats`) come from the ranks plus
  the debug `reachBonus`; clients read them through `BubbleField.getLocalStats` /
  `getStatsFor`. The HUD shows upgrade cards while points are unspent; keys 1-3 or a
  click pick one. The cards pulse in sequence. The pick loses its key badge and
  shrinks to 60% height as it centres. The client retries until the rank changes, so a
  dropped message does not swallow it.
- Progress ([`src/shared/playerProgress.ts`](../../src/shared/playerProgress.ts)): score, upgrade ranks,
  abilities bought, backpack, tank fill, colour tallies, tanks held, mortar rank and
  Roombas per colour are saved per player (`PlayerProgressManager`, storage key `playerProgress`) when a
  round ends and when the player leaves, and restored on the next visit. The debug
  reach bonus is not saved. Pickups, deposits and upgrade picks wait until that
  load finishes, so a slow read cannot be saved back as a reset.
- Backpack and tanks ([`src/shared/tanks.ts`](../../src/shared/tanks.ts)): pickups go
  into a backpack (`PlayerBubbleStats.carried`; capacity 50, doubled by each Backpack
  rank).
  A full pack takes nothing; the server caps each collect at the free space. Reward
  pops from milestones, login gifts and golden pops may overflow that capacity, so
  none are lost. The HUD shows a backpack meter with colour segments and the
  carried count. The backpack also shows that count in the world, to the player's
  right. While the pack is full the HUD shows BACKPACK FULL at the top of
  its column, so it stays above the level-up cards and at least a third of the way
  up the screen.
  Every player wears a vacuum on the hip ([`vacuums.ts`](../../src/client/bubbles/vacuums.ts),
  `AvatarAttach`). Only the local player's has a particle emitter: a floor cone with
  negative speed, so particles converge on the nozzle while the pack count rises. Walking
  onto a colour's pad (one pod per colour, 20 m apart along the north wall; the
  model is `assets/gltf/factory/tank-pod.gltf`, Props_Pod without its glass plus the
  roof pipe, turned 180 degrees so its pipe leaves through the ceiling and runs north
  off the factory; code adds the tinted glass and fill column inside its window,
  `GLASS_*` in `TankSettings`, and an invisible collider) sends
  `REQUEST_BUBBLES_BANK`; `BubbleManager.bank` checks the distance and moves that
  colour into `tankFill`, and every `getTankCapacity` (500 for red, doubling
  each colour) banked launches the tank for `getTankLaunchXp` bonus score
  (400 for red, doubling each colour) and a `NOTIFY_BUBBLES_TANK_LAUNCH`.
  If the next tank is unlocked, the launched pops then convert into it at
  3 to 1 (`convertLaunch`). The client ([`tanks.ts`](../../src/client/bubbles/tanks.ts))
  shows the local fill, flies banked pops into the tank, and on launch drains the column
  up the pipe while pops fly to the pipe's bend above the roof, or sideways
  into the next tank when that pipe is on. Each tank's name and
  fill label floats in front of it, toward the middle of the hall. Tanks are built in code (not the
  composite) because the server uses their positions. Score is XP: one per pop plus
  launch bonuses. While a player has only red and a full backpack,
  [`guideArrows.ts`](../../src/client/bubbles/guideArrows.ts) draws a trail of Font Awesome
  chevrons on the floor to the red tank (the Kaiju scene's guidance trail) and the
  banner tells them to bank. Otherwise, once the ability stall is open, the backpack
  can hold an ability's price (Auto pulse 800, Zoop 3,200) and the player does not own
  it, a centred popup announces it once a session and the trail leads to its shop computer,
  through the shop door (`SHOP_DOOR`) when the player is in the hall.
- Tank exchange (`ExchangeSettings` in `tanks.ts`,
  [`tankExchange.ts`](../../src/client/bubbles/tankExchange.ts)): a screen on the
  shop's west wall, north of the door from the hall, shows the local player's full tanks per colour
  (`launchesByColor`, which counts tanks held: launches minus trades). A button between
  two colours sends `REQUEST_TANKS_TRADE`; `BubbleManager.tradeTanks` checks the
  distance, that the next colour is unlocked and that the player holds `TRADE_COST` (3),
  then swaps them for one tank of the next colour, which counts toward its unlock.
- Colour progression ([`src/shared/progression.ts`](../../src/shared/progression.ts)):
  a player starts with red only. The objective panel
  ([`ui.objectives.tsx`](../../src/client/ui/layouts/ui.objectives.tsx)) asks them to
  launch `TANKS_PER_STAGE` tanks of their newest colour; the launch that completes
  them unlocks the next colour (`getEarnedUnlocks`, applied by
  `BubbleManager.applyEarnedUnlocks` after a launch or trade, and on load). An unlock bar in front of the next locked
  tank shows the tanks sent. `PlayerBubbleStats` holds `unlockedColors` and
  `launchesByColor`, saved with the rest of the progress. The pop's
  colour is packed into its position (`packPosition`), and each colour rains from its own
  cloud. The server rains every colour that a present player has unlocked, at a total
  rate that grows by half the base per extra colour; a new colour waits
  `CLOUD_EMERGE_MS` while its cloud drops out of the ceiling vent. The unlocking player's
  view cuts to a `VirtualCamera` below the vent that follows the new cloud, with their
  movement frozen, and returns by itself
  ([`unlockCamera.ts`](../../src/client/bubbles/unlockCamera.ts)). Clouds are tinted
  strongly with their pop colour. Each client shows,
  and each player may collect (pickups, Zoop, pulse, Roombas), only their own unlocked
  colours.
- Mortar and Roombas ([`src/shared/gadgets.ts`](../../src/shared/gadgets.ts)). Mortar,
  called "Zoop" in everything players see
  ([`mortar.ts`](../../src/client/bubbles/mortar.ts)): F fires a mint floor ring along the camera heading.
  It uses the pickup radius and averages twice the player's run speed. The client and
  server share a sine ease-out (`getZoopDistance`). The ring carries the hotbar's
  `upgrade` glyph and leaves dust and shrinking sparks. Only the three nearest
  visible Roomba podiums emit sparks to keep the scene within eight emitters.
  `REQUEST_BUBBLES_MORTAR` sends the direction and a development-only fallback origin.
  `BubbleManager.fireZoop` checks ownership and cooldown (20 s before perks).
  The server sweeps between ticks and queues landed pops through the usual collection path.
  Roombas have a colour and collect only pops of it. Clicking a colour's computer on
  the shop's east wall (`getRoombaSpot`), whose screen glows in that colour, sends
  `REQUEST_ROOMBAS_BUY` with that colour, once it is unlocked; the Roomba starts in
  front of that colour's tank. `getRoombaCost` applies the colour tier and how many
  of that colour are owned (`COST_LADDER`), and `getRoombaRefund` counts only the colour sold.
  [`roombaManager.ts`](../../src/server/managers/roombaManager.ts) takes the cost from the
  backpack (`BubbleManager.spendCarried`), simulates each Roomba, writes positions to
  `SharedRoombas`, and has `BubbleManager.collectForRoomba` put its pickups in the
  owner's backpack, up to the free space (`NOTIFY_ROOMBAS_COLLECT`); with a full pack it
  wanders. The server keeps a grid of pops for these searches.
  [`roombas.ts`](../../src/client/bubbles/roombas.ts) draws the Roomba computers, the Roombas with
  a lid in their colour, each owner's face snapshot on a billboard above the lid, and
  flies the owner's pickups on from the Roomba to them.
  Another player's Roomba has an invisible click sphere (`KICK_HIT_DIAMETER`). Within
  `KICK_RANGE` a left click shows "Kick" and lands the Roomba `KICK_DISTANCE` metres
  along the camera's horizontal look on that client, then `REQUEST_ROOMBAS_KICK` asks
  the server to do the same from its own position. `RoombaManager.kick` rejects the
  sender's own Roomba, a kick still cooling down, a bad direction, or a sender standing
  too far away, and publishes `SharedRoombas` immediately. Every client plays that
  jump as an arc (`KICK_ARC_HEIGHT`) from where the Roomba already is, with the stomp dust ring
  (`sprites-kaiju-stomp-ring.png`) at the kick and at the landing. That plane faces the
  camera and is slid toward it so the ground does not cut it off. A few dust puffs
  (`sprites-kaiju-dust-puff.png`) stay in the air along the arc. Both sprites live in
  [`dustSprites.ts`](../../src/client/bubbles/dustSprites.ts), which the Zoop uses too. An exclamation
  mark sits above it, and a random droid bark plays from `assets/audio/roomba_emote_*.ogg`.
  A speed computer on the shop's east wall, just north of the Roomba counter
  (`ROOMBA_SPEED_SPOT`), sells six speed ranks (`REQUEST_ROOMBAS_UPGRADE`,
  `BubbleManager.upgradeRoombaSpeed`) for all of a player's Roombas, from 200 pops
  doubling, then Roomba lights as the seventh upgrade (`REQUEST_ROOMBAS_LIGHTS`,
  `BubbleManager.buyRoombaLights`, 1,600 pops, once). The rank is
  `PlayerBubbleStats.roombaSpeedRank` and lights are `roombaLights`, both saved
  with the player's progress, and `getRoombaSpeed` gives the speed the server moves
  them at. Each speed rank adds a part
  to the owner's Roombas, including ones already in the hall
  ([`roombaKit.ts`](../../src/client/bubbles/roombaKit.ts)): a
  go-faster stripe, a second stripe, a spoiler, an exhaust, twin exhausts, then back
  wheels on one axle. The kit sits on the Roomba's unscaled root, in metres.
- Weather ([`src/shared/weather.ts`](../../src/shared/weather.ts)): the top HUD icon follows
  the live fall rate. Beside it, the Roomba tally shows a count per owned colour.
  Each Roomba shop label puts that colour's owned count on its own first line. Two computers on the shop's south wall take pops from
  the backpack. Boost (`REQUEST_WEATHER_BOOST`) doubles the rain for 30 s and then waits
  out a shared 60 s cooldown that starts when the boost ends, for 150 pops. An extra cloud (`REQUEST_WEATHER_CLOUD`)
  lasts 5 minutes. The first costs 200 pops (`CLOUD_BASE_COST`), and each extra cloud already in the sky doubles the price of the next.
  The abilities are on the shop's north wall
  ([`abilityShop.ts`](../../src/client/bubbles/abilityShop.ts)): one computer each for Auto pulse (800 pops) and
  Zoop (3,200) once each through `REQUEST_ABILITIES_BUY`
  (`BubbleManager.buyAbility`, flags `ownsPulse` and `ownsMortar` on
  `PlayerBubbleStats`); a new player has neither, and the hotbar shows only what they
  own. Once Zoop is owned its computer (`REQUEST_MORTAR_UPGRADE`) adds 0.5 s per rank
  (2 s base, 5 ranks, 100 pops doubling). Saves retain `mortarCooldownRank`. [`weatherManager.ts`](../../src/server/managers/weatherManager.ts) owns
  `SharedWeather`. The Zoop computer goes to `BubbleManager.upgradeMortar`, which owns
  the mortar rank on `PlayerBubbleStats`. Server range checks share
  [`findPlayerPosition`](../../src/server/utils/playerPosition.ts).
- The shop ([`src/shared/shop.ts`](../../src/shared/shop.ts)) is the side room, through
  the door at the east end of the hall, under a "SHOP" sign. Everything for sale is a
  small computer against a wall. Walking in (facing east): abilities, tank range and
  the Ascension terminal are on the left (north) wall, the terminal turned 45 degrees
  into the northeast corner; the Roomba counter and its upgrade computer are on the
  far (east) wall; weather is on the right (south) wall; leaderboards and milestones
  are on the west wall, facing the main hall. `ABILITY_SPOTS`,
  `ROOMBA_SPOTS` and `WEATHER_SPOTS` place them between the wall columns; the server
  range checks use the same spots (`isNearShopSpot`). `SHOP_SIGNS` holds the door sign
  and a heading over each wall ([`shopSigns.ts`](../../src/client/bubbles/shopSigns.ts)).
  [`computerScreen.ts`](../../src/client/bubbles/computerScreen.ts) places
  `computer-screen.gltf` with a recolourable screen plate and a billboard label.
  On a first run the door and Roomba counter open at level 5 (`isShopOpen`) and each stall stays hidden
  until its level (`isShopStationOpen` in [`shop.ts`](../../src/shared/shop.ts)):
  abilities 10, weather 15, Roomba upgrades 20, tank range 25. The
  Ascension terminal appears after three purple launches. After the first ascension
  every stall stays visible. [`shopStations.ts`](../../src/client/bubbles/shopStations.ts)
  hides locked stalls for the local player and plays a camera shot for each later unlock.
  The server refuses a request made at a locked stall.
- Auto pulse, once bought, fires itself when off cooldown, with room in the pack and a pop in reach.
  Each level-up offers three upgrades (`getOfferedUpgrades`), picked with keys 1-3. The
  first three offers always include Backpack while it can still rank up.
- Pickup flight (`getFlightPoint` in `bubbleField.ts`): a pop hops to about head
  height, then zips into the collector's chest with a wobble.
- Stats panel ([`ui.playerStats.tsx`](../../src/client/ui/layouts/ui.playerStats.tsx)):
  top-right menu button beside Settings. The Debug button moved one slot left.
- Auto pulse expands the local pickup ring to the pulse radius and eases it back.
  Normal pickup reach stays unchanged. The server checks `REQUEST_BUBBLES_PULSE`
  against the pulse radius and cooldown.
- HUD ([`ui.hud.tsx`](../../src/client/ui/layouts/ui.hud.tsx)): ability hotbar with a
  radial cooldown (`ProgressBarRadial`), stats line, and level progress meter.
- During cutscenes, `ScreenStage` hides gameplay UI and publishes `CINEMATIC_ENTER`
  and `CINEMATIC_EXIT` on the template event bus. [Cinematic bars](../../src/client/ui/layouts/ui.cinematic.tsx)
  follow those events. Pass an unlock heading and GameIcon ID to `Tanks.showHint`
  when the shot starts. Debug > UI tests replays shots locally without
  changing progress, and shows the popups (toast, letter, reward, rest prompt, level-up cards). Auto Pulse and Zoop previews use the ability stall camera. The bottom bar has a hold-to-skip
  button. It calls `ScreenStage.skipCinematic`, so give any new cinematic owner a
  `skip()` and call it there.
- Debug menu: spawn rate, bubble cap, clear, the local player's reach bonus, and a
  bottom-right stress readout (FPS, slowest frame, server and client counts).
- Factory set ([`assets/gltf/factory/`](../../assets/gltf/factory)): static models placed in
  `main.composite`, built in `assets/blends/popop-scene.blend` from linked parts in
  `assets/blends/quaternius-scifi.blend` (Quaternius Ultimate Modular Sci-fi, CC0, at 2x
  scale). The scene is 14x8 parcels with base `-6,-2` and a 32 m border.
  The hall spans x 32-160, z 32-96. Packed positions subtract `ARENA_OFFSET`
  on both axes before encoding. The vent is at (96, 64).
  The side room (x 159-191, z 40-88) occupies two parcel columns and holds the stair tower, and the observation gantry rings the
  hall at 13.3 m, above the clouds, so pops never fall through it. In Blender the hall
  runs from x -64 to 64; the composite places every factory entity at (96, 0.5, 32) with
  a 180-degree turn, so scene x = Blender x + 96 and scene z = Blender y + 32. The 0.5 m lift
  keeps the floor above the landscape terrain, and everything on the ground in code
  sits on `BubbleSettings.FLOOR_Y`. Each colour's cloud sweeps most of the hall's
  length (`CLOUD_PATHS`). Walking collision comes from
  `factory-colliders.gltf` (simple boxes and ramps, hand-made in Blender: delete a
  prop's box there when you delete the prop); the visual models have no colliders.
  The exporter
  ([`export-merged-collections-to-gltf.py`](../../scripts/blender/export-merged-collections-to-gltf.py))
  writes every material single-sided, so walls must face into the rooms; only
  `tank-pod.gltf` stays double-sided.

## Included template systems

These stay in a new project unless the game genuinely does not need them:

- game state machine (Lobby → Starting → Running → Ending) and scoreboard components
- all-time / weekly leaderboards
- player activity (first/last play, streaks, sessions)
- per-game / per-session / all-time player stats
- PostHog scene metrics (`POSTHOG_API_KEY` only) and optional Discord webhooks
- Settings menu with per-player preferences (audio, particles, screen shake, flashing, tips)
- Debug menu (development or admin wallets) for game-state transitions, score requests,
  and a toggleable component data readout
- full-screen loading overlay (`LOAD_COMPLETE`, delayed status label)

## Expanding the template

- Put visual entities, controls, local effects, and screen UI in `src/client/`.
- Put validation, game rules, trusted timers, and persistent updates in `src/server/`.
- Put match phase logic in `src/server/gameStates/` and advance with
  `GameStateManager.nextState()` or `setState()`.
- Put serializable schemas, message contracts, constants, and runtime-safe utilities in
  `src/shared/`.
- Author models in `assets/blends/` and deploy the glTF from `assets/gltf/<model_name>/`.
- Update this document when introducing a new top-level subsystem or changing a runtime
  boundary.

## Related documentation

- [Using the template](USING_THE_TEMPLATE.md)
- [Automatic deployment](GITHUB_AUTOMATIC_DEPLOYMENT.md)
- [Updating DCL dependencies](UPDATE_DCL_DEPENDENCIES.md)
- [Asset pipeline](ASSETS.md)
- [Development notes](../../DEVNOTES.md)
