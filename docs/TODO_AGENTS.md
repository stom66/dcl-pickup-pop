# To-do: agents

Work for an agent. During feature development, add items here when an agent should do them: code, documentation, and follow-up implementation.

- [ ] Add a "low-poly bubbles" debug toggle (box instead of sphere) to separate the cost of entity count from triangle count in the stress test.
- [ ] Remove the unused `assets/gltf/example_model.*` once the scene has its own ground art.
- [ ] Launch effect polish: a launch sound (only the pop sound plays now) and a particle burst at the tank mouth.
- [ ] Gamepad and mobile Zoop (mortar) controls: aiming uses F and left click only.
- [ ] Consider throttling `NOTIFY_ROOMBAS_COLLECT` (batch over a second) if many Roombas run at a high spawn rate.
- [ ] Add debug-menu buttons to unlock the next colour and to set tanks sent, so the colour progression can be tested without filling tanks.
- [ ] Give the colour unlock its own sound and a particle puff at the vent when the new cloud appears.

## v0 / v1 pitch prep

v0 ships basic versions of every feature; v1 refines them. Prototype v1 work can live in the v0 branch but must be disabled (behind a flag) until it is refined.

- [x] Check the package list and update the DCL UI component kit to the latest version (0.7).
- [ ] Level up: play a victory sound from the sound effects library and an on-screen party-popper fanfare particle effect (see the UI kit examples).
- [ ] Colour/container unlock: keep the existing cloud reveal animation and add a victory sound.
- [ ] Roomba purchase: play a positive "unlocked" confirmation sound and a suitable particle effect.
- [ ] Every shop purchase: play a positive confirmation sound and a suitable particle effect.
- [ ] Pickup particle streams: when a pop is picked up, draw a UI particle stream from the pop's on-screen position to the backpack bar at the bottom of the screen. Work out the screen position of the world object and of the UI element. If the pop is off screen, start from the nearest screen edge; past a distance cutoff, skip the effect.
- [ ] Roomba station UI: replace the click-to-buy computer with a UI kit panel that opens when the player walks near the station. It shows how many Roombas they own, a buy button, and upgrades.
- [ ] Roomba upgrades are per colour: upgrading red Roombas does not carry over to yellow, etc. Show upgrade levels with the UI kit stepper (dots for current and upcoming levels and their costs). Decide between preview icons of each Roomba level (would need rendered icons) or just numbers, since icons may spoil the surprise.
- [ ] Roomba emissive upgrade (mostly cosmetic): an emissive band around the base, or the bottom third of the body, in the colour of the pops that Roomba collects.
- [x] (v0) Shop zones: add clear floor markings for each zone in the shop room (abilities, Roombas, weather) that invite players to step in.
- [ ] (v1) Make all shop zones, especially weather control, more clearly delineated and obvious about what they are and what they do.
- [ ] (v1) Further UI refinements and fine-tuning of UI systems.
- [ ] (v1) Further balancing of progression rates.
