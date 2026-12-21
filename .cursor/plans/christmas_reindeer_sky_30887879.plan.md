---
name: Christmas reindeer sky
overview: Temporary Christmas overlay: keep the original cloud design in the GDD and code, and fly enough crisscrossing reindeer over the open hall to keep the same rain rate. Each reindeer drops a line of pops and sprays a colour trail. After Christmas, flip the flag and the clouds return.
todos:
  - id: flag-and-paths
    content: Add CHRISTMAS_REINDEER and shared crisscross reindeer paths used by server and client
    status: pending
  - id: spawn-trails
    content: Spawn pops in lines under reindeer, raise fall height, and lengthen the drop
    status: pending
  - id: reindeer-visuals
    content: Draw reindeer models, colour particle trails, and extra shop reindeer; keep clouds behind the flag
    status: pending
  - id: unlock-and-copy
    content: Point the unlock camera and Christmas copy at reindeer
    status: pending
  - id: docs-build
    content: Keep cloud behaviour in the GDDs, add a temporary Christmas section, update PROJECT_STRUCTURE.md and TODO_HUMANS.md, then run npm run build
    status: pending
isProject: false
---

# Christmas reindeer sky

Temporary Christmas overlay. The real game is still coloured clouds drifting through the hall. For Christmas, reindeer fly over the open hall (the roof is already gone in the working tree), crisscross the sky, drop lines of pops through the opening, and spray a colour trail.

Clouds, cloud paths, cloud pace, and the vent unlock shot stay in the repo and in the GDD. A shared flag turns Christmas on. After Christmas, turn the flag off and the original cloud behaviour returns.

## What stays the same

- Server still owns spawn rate, cap, colour unlocks, storms, boosts, and extra-cloud purchases.
- Rain rate stays the same as the clouds: base 10 pops/s, wander, bursts, boosts, extra colours, extra shop sources, player scale, and storms. Christmas changes where pops fall from, not how many fall.
- Clients still predict pickups; pops still fall, land, and get vacuumed.
- At least one reindeer per unlocked colour, plus neutral pale extras from the shop. An extra is a source, not a colour-specific reindeer: it drops whichever active colour the server selected for that pop.
- A player still sees and collects only their unlocked colours, so they see that colour's reindeer.

## Enough reindeer to keep the rain up

A single reindeer that leaves the hall at the end of a pass would leave a gap in that colour's rain. Christmas must not thin the rain.

- Each raining colour always has at least one reindeer over the play area, so that colour keeps dropping at its share of the current spawn rate.
- Use fixed, shared lanes, pass durations and stagger offsets. `getReindeerPose(sourceId, serverTimeMs)` returns a deterministic ground point and heading, while `isReindeerOverHall` uses the same path bounds. Add enough staggered lanes per source that one is over the hall while another turns outside it.
- Spawn still uses the existing total rate. Drops are shared across whichever reindeer for that source are over the hall, so the floor still fills at the cloud rate.
- Extra shop reindeer add the same extra rain share an extra cloud adds today. They stay pale and neutral because `SharedWeather.extraUntil` stores only expiry timestamps and does not assign a colour to each extra.

## Flag and model

Add `CHRISTMAS_REINDEER` in [`src/shared/settings.ts`](src/shared/settings.ts), on for this event.

Use the existing `assets/gltf/factory/reindeer.gltf` (and its exported files) as the reindeer model. Do not move, replace or make a stand-in for it as part of this temporary overlay.

Load it with `GltfContainer`, no colliders. If the glTF has a fly clip, play it with `Animator`. Face the model along the flight direction; keep a yaw offset constant for the export.

## Flight paths

Replace Lissajous cloud drift with deterministic straight crossings, shared by server and client from the server clock (same idea as [`getCloudPosition`](src/shared/bubbles.ts)).

- Reindeer fly a repeating crisscross over the hall: enter from one side, cross to the far side, turn outside the hall, then cross again on a new heading.
- Paths stay over the play area (`x 0-128`, `z 0-64`) so dropped pops land on the floor. Reindeer may overshoot the walls a little at the ends of a pass.
- Start every unlock entry sufficiently far beyond a side wall that it cannot pop into view. During `CLOUD_EMERGE_MS`, its reindeer flies in from that hidden point and blends into its normal staggered path.
- Stagger reindeer for the same source so one is always over the hall while another is turning or crossing back.
- Height sits above the old roof and the tank-pipe bends (`TankSettings.PIPE_BEND` is 19.6 m above the floor). Tune in-world; start near 22 m.
- Extra shop reindeer use the same kind of path, seeded from their expiry timestamp, as extra clouds do today.
- Drop [`cloudPace.ts`](src/shared/cloudPace.ts) for reindeer: they keep flying. Clouds can keep the old pace when the flag is off.

```mermaid
flowchart LR
  clock[Server clock] --> path[Crisscross path]
  path --> visual[Client reindeer pose]
  path --> spawn[Server drop point on the trail]
  spawn --> fall[Pop falls from reindeer height]
  visual --> trail[Colour particle trail]
```

## Spawn: lines of pops

In [`bubbleManager.ts`](src/server/managers/bubbleManager.ts) and [`specialPopManager.ts`](src/server/managers/specialPopManager.ts), when the flag is on:

- Keep the current spawn rate maths. Pick a colour source or an extra the same way clouds are picked now.
- If that colour has more than one reindeer, drop under one that is over the hall, so a turning reindeer does not pause the rain.
- Drop on that reindeer's current ground point, with a small along-track and sideways jitter so the line is readable and not a perfect laser.
- Keep `avoidTanks` and hall clamps.
- Rainbow storms still rain white from active reindeer, but retain the current fixed total storm rate. Split that rate across eligible sources instead of multiplying it by their count.

Raise the fall start in [`bubbleField.ts`](src/client/bubbles/bubbleField.ts) and [`specialPops.tsx`](src/client/bubbles/specialPops.tsx) from `CLOUD_HEIGHT` (10.2 m) to reindeer height, so pops appear under the reindeer and fall through the open roof. Lengthen `FALL_DURATION_MS` so the longer drop still reads. Update `SpecialPopSettings.FALL_MS`, the special-pop server `landAt`, and its client tween to the same fall timing and floor-relative height, so special pops never become collectible before they land. Pops will pass the gantry at 13.3 m; that is expected with the roof gone.

A newly unlocked colour still waits `CLOUD_EMERGE_MS` before it rains, while its reindeer flies in.

## Client visuals

Add [`src/client/bubbles/reindeer.ts`](src/client/bubbles/reindeer.ts). [`src/client/index.ts`](src/client/index.ts) starts `Reindeer` or `Clouds` from the flag.

- At least one model per unlocked colour, plus any extra same-source reindeer needed to keep that source raining without a gap.
- Extra shop reindeer follow `SharedWeather.extraUntil` and use a pale neutral model and trail. They must not imply a colour assignment that the synced weather data does not contain.
- Each frame: set position from the shared path, yaw along travel.

### Colour trails

Each visible reindeer gets a `ParticleSystem` parented behind it, world-space, tinted with that pop colour, fading out. Extra reindeer use a pale trail.

The scene already runs up to 7 emitters (6 Roomba-counter podiums + the local vacuum). Mobile hard-caps at 10 emitters. So:

- At most 3 reindeer trails emit at once: the nearest reindeer currently over the hall, with stable source-id tie-breaking. Disable and remove emitters as sources leave, expire or become locked.
- Small `maxParticles` (about 24) and a short lifetime.
- Honour Settings particles: off when disabled, thinner when reduced.

Do not add a second particle helper; follow the emitter setup already used in [`vacuums.ts`](src/client/bubbles/vacuums.ts) and [`roombaCounter.ts`](src/client/bubbles/roombaCounter.ts).

## Unlock shot and copy

[`unlockCamera.ts`](src/client/bubbles/unlockCamera.ts) follows the new colour's reindeer instead of a cloud leaving the vent. Place the camera so the open roof and the incoming reindeer read. Its entry begins sufficiently beyond a side wall to avoid a visible spawn, then reaches its normal crisscross route during `CLOUD_EMERGE_MS`.

When the flag is on, swap Christmas copy:

- Unlock banner in [`tanks.ts`](src/client/bubbles/tanks.ts): a new reindeer, not a cloud.
- Shop extra: "extra reindeer" in [`weatherStands.ts`](src/client/bubbles/weatherStands.ts) and [`ui.weather.tsx`](src/client/ui/layouts/ui.weather.tsx).
- Loading line in [`ui.loading.tsx`](src/client/ui/layouts/ui.loading.tsx).

Leave weather icon glyphs as they are; they track rain rate, not the models.

## Docs and todos

Keep the original cloud game as the documented default, and record Christmas as a temporary replacement.

- [`docs/GDD_POPOP.md`](docs/GDD_POPOP.md): leave section 4.1 Pop Rain and Clouds, the unlock vent shot, extra cloud, and cloud art notes as the return target. Add a clearly marked temporary Christmas section: open roof, crisscrossing reindeer overhead, at least one per colour, enough of them to keep the same rain rate, lines of pops, colour trails, extra reindeer in the shop, and that clouds come back when the flag is off.
- [`docs/GDD_POPOP_V0.md`](docs/GDD_POPOP_V0.md) and [`docs/GDD_POPOP_V1.md`](docs/GDD_POPOP_V1.md): keep the cloud pitch. Add a short note that Christmas temporarily swaps clouds for overhead reindeer.
- [`docs/template/PROJECT_STRUCTURE.md`](docs/template/PROJECT_STRUCTURE.md): document the flag, both sky modes, reindeer paths, trail spawn, and raised fall. Keep the cloud description.
- [`docs/TODO_HUMANS.md`](docs/TODO_HUMANS.md): playtest export path, flight height, crisscross coverage, rain rate vs clouds, pop lines, trails, unlock shot, extra reindeer purchase, and turning the flag off to restore clouds.

## Out of scope

- Rebuilding or re-exporting the factory roof (already changed in the working tree).
- Replacing the permanent cloud design in the GDD.
- Downloading a reindeer model.

## Verify

`npm run build` after the code change. In-world check is a human playtest: enough reindeer over the open hall to keep the old rain rate, lines of pops, colour trails, unlock follow-cam, extra purchase, and clouds restored with the flag off.
