# To-do: humans

Work a person does. During feature development, add items here when a human has to do them: playtests, art, deploys, accounts, and decisions.

- [ ] Playtest the Settings menu: each toggle, both volume sliders and the particles control save, and survive leaving and rejoining.
- [ ] Playtest the Debug menu as an admin wallet and a non-admin wallet in a deployed (non-development) build: only the admin sees it, and the server ignores game-state requests from the non-admin.
- [ ] Listen in-world to the new sounds (`assets/audio/pop_0-5.ogg`, `chime.ogg`, `deposit_0-2.ogg`, converted from `assets/audio/src/`) and confirm their licences allow use in a deployed scene.
- [ ] Stress test the bubble rain: raise the spawn rate and cap from the Debug menu and note the live bubble count at which FPS drops, on desktop and on mobile.
- [ ] Playtest pickups with two players: rings show around both, other players' pickups fly to them, and the progress meter levels up at 100, 250, 475 total (each level needs 1.5x the last).
- [ ] Decide whether the bubble count should persist or whether scores reset, and whether the Lobby/Running match cycle is needed for this game (the rain currently ignores it).
- [ ] Playtest the pulse (E): wave and pull-in read clearly, the hotbar ring fills over the 8 s cooldown, and the run speed increase per level feels right.
- [ ] Playtest level-up upgrades: are the four choices and their per-rank amounts (`UpgradeSettings`) fun? Should ranks persist between sessions (they reset today)?
- [ ] Check the hop-and-zip pickup flight feels "excited" enough; tune `ZOOM_HOP_HEIGHT`, `ZOOM_WOBBLE`, `ZOOM_DURATION_MS` in `src/shared/bubbles.ts`.
- [ ] Playtest the backpack and tanks loop: base pack 50 (doubles per rank), tank capacity 150, launch bonus 400 XP (`src/shared/tanks.ts`, `UpgradeSettings`). Is the launch "amazing" enough, and do the tanks along the north edge read from across the map?
- [ ] Decide whether backpack, tank fill and upgrade ranks should persist between sessions (they reset on leave today).
- [ ] Playtest the mortar (F to aim, left click to fire): does the crosshair follow the camera well in first and third person, and do 20 s cooldown, 30 m range and 6 m blast feel right (`MortarSettings`)?
- [ ] Playtest the Roomba shop (west edge, E, 150 pops): is the Roomba readable, is its speed and pickup radius worth the price, and is 3 per player the right cap (`RoombaSettings`)?
- [ ] Replace the box kiosk and cube Roombas with real models if the loop sticks.
- [ ] Playtest the new level pace (1.5x per level, `LEVEL_GROWTH` in `src/shared/bubbles.ts`) and the Deposit range upgrade (+1.5 m per rank from 2.5 m, `UpgradeSettings`).
