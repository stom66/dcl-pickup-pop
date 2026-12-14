# To-do: agents

Work for an agent. During feature development, add items here when an agent should do them: code, documentation, and follow-up implementation.

- [ ] Add a "low-poly bubbles" debug toggle (box instead of sphere) to separate the cost of entity count from triangle count in the stress test.
- [ ] Remove the unused `assets/gltf/example_model.*` once the scene has its own ground art.
- [ ] Launch effect polish: a launch sound (only the pop sound plays now) and a particle burst at the tank mouth.
- [ ] Gamepad and mobile Zoop (mortar) controls: aiming uses F and left click only.
- [ ] Consider throttling `NOTIFY_ROOMBAS_COLLECT` (batch over a second) if many Roombas run at a high spawn rate.
- [ ] Add debug-menu buttons to unlock the next colour and to set tanks sent, so the colour progression can be tested without filling tanks.
- [ ] Give the colour unlock its own sound and a particle puff at the vent when the new cloud appears.
- [ ] Double the factory hall westward (owner decisions, 2026-12-14): move the scene base to `-4,0` and add parcels `-4..-1, 0..3` (10x4). Shift the factory entities to x +64. Extend `popop-scene.blend` by 64 m: move the west wall, west gantry, west fans and tank feed pipes; fill the north and south walls, floor, roof, gantry, pipe rings and collider. Move the `cloud-vent` to the new centre. Spread the gameplay: west tanks and Roomba shop on the new west wall, other positions +64, vent at (64, 32), weather stands along the south wall, cloud paths over the whole hall at least 12 m from the walls, and the spawn point near the centre. Split `SCENE_SIZE` into X and Z sizes (clamp, mortar, spatial grids, Roomba wander). Widen `PACK_COLOR` to 8192 * 16384 so x can reach 128.
- [ ] Factory floor: the tile panels sink to -0.095, so the Decentraland ground shows through. Lift or flatten `shell-floor` so the lowest top face is about 0.02. Raise the collider floor to the tile tops, and move ground decals (mortar `GROUND_Y`, `RING_Y`, `WAVE_Y`, tank pad) above the new floor.
