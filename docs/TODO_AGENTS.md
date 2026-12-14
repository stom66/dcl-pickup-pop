# To-do: agents

Work for an agent. During feature development, add items here when an agent should do them: code, documentation, and follow-up implementation.

- [ ] Add a "low-poly bubbles" debug toggle (box instead of sphere) to separate the cost of entity count from triangle count in the stress test.
- [ ] Remove the unused `assets/gltf/example_model.*` once the scene has its own ground art.
- [ ] Launch effect polish: a launch sound (only the pop sound plays now) and a particle burst at the tank mouth.
- [ ] Gamepad and mobile Zoop (mortar) controls: aiming uses F and left click only.
- [ ] Consider throttling `NOTIFY_ROOMBAS_COLLECT` (batch over a second) if many Roombas run at a high spawn rate.
- [ ] Add debug-menu buttons to unlock the next colour and to set tanks sent, so the colour progression can be tested without filling tanks.
- [ ] Give the colour unlock its own sound and a particle puff at the vent when the new cloud appears.
