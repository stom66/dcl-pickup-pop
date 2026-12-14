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
- [ ] Playtest the Zoop (the mortar in code; F to aim, left click to fire): does the crosshair follow the camera well in first and third person, and do 20 s cooldown, 30 m range and 6 m blast feel right (`MortarSettings`)? The Zoop stand on the south edge shortens the cooldown by 3 s per rank (100 pops, then double, max 5).
- [ ] Playtest the Roomba shop (west edge, E, 100 pops, doubling, max 6): is the Roomba readable, is the face portrait above it clear, and is the price curve worth it (`RoombaSettings`)?
- [ ] Playtest the south-edge stands and the top weather icon: boost is 150 pops, 2x for 30 s, then a 60 s shared cooldown after the boost ends; an extra cloud lasts 5 minutes and costs about a quarter of what it drops. One summoned cloud should turn the icon dark; a boost with a few clouds should bring lightning. Does BACKPACK FULL sit above the level-up cards?
- [ ] Clouds now float at half height (`CLOUD_HEIGHT` 9 m). The tanks are 10 m tall, so clouds near the north edge will pass through their tops. Decide whether to lower the tanks, keep clouds off the tank row, or accept it.
- [ ] Check the hip vacuum in-world on a few avatars: canister and nozzle offsets assume the hip anchor's axes (`vacuums.ts`). Also check that the suction particles stream into the nozzle; negative particle speed is untested in Decentraland, and if it is ignored they will fly outward instead.
- [ ] Playtest the first three level-ups, which now always offer Backpack.
- [ ] Confirm Dynapuff shows on the desktop preview. It will not show on the mobile app, which keeps the built-in sans.
- [ ] Replace the box kiosk and cube Roombas with real models if the loop sticks.
- [ ] Playtest the new level pace (1.5x per level, `LEVEL_GROWTH` in `src/shared/bubbles.ts`) and the Deposit range upgrade (+1.5 m per rank from 2.5 m, `UpgradeSettings`).
