# Game Design Document - Popop

> Working GDD. Rebuilt from the code and to-do notes on 2026-12-14, so every number here is the value in code today. The short pitch versions are [GDD_POPOP_V0.md](GDD_POPOP_V0.md) and [GDD_POPOP_V1.md](GDD_POPOP_V1.md). Technical detail lives in [PROJECT_STRUCTURE.md](template/PROJECT_STRUCTURE.md#bubble-rain-this-project); work lists are [TODO_HUMANS.md](TODO_HUMANS.md) and [TODO_AGENTS.md](TODO_AGENTS.md). Items marked *(guess)* were inferred from code and need confirming.

## 1. High Concept

- A cosy, multiplayer collect-and-upgrade game set inside a giant sci-fi factory in Decentraland.
- Coloured clouds drift through the hall raining "pops". Players vacuum them up, bank them in giant colour tanks, and launch full tanks up through the roof.
- Every launch earns XP; levels buy upgrades; pops buy abilities, Roombas and weather from the shop. Launching enough tanks of a colour unlocks the next colour of rain.
- Six colours to unlock: red, orange, yellow, green, blue and purple.

## 2. Core Gameplay Loop

- **Collect** - Walk or run through the rain. Pops that land inside your pickup ring hop up and zip into your hip vacuum. Each pop is 1 XP.
- **Fill the backpack** - Pops go into your backpack (50 at first). A full pack stops pickups and shows BACKPACK FULL, with floor arrows to the tank.
- **Bank** - Walk onto the pad of the matching colour's tank. Your pops fly into its glass column.
- **Launch** - Every 500 pops banked launches the tank: the column drains up its pipe and out through the roof, for 400 bonus XP.
- **Level up** - Each level gives one upgrade point; pick one of three offered upgrades (reach, speed, backpack, deposit range, and pulse upgrades once you own Auto pulse).
- **Spend** - Spend backpack pops in the shop on abilities, Roombas, Roomba speed and weather.
- **Unlock** - Launch three tanks of your newest colour to unlock the next. A new cloud of that colour drops out of the ceiling vent in a short camera shot.

---

## 3. Player Experience

- Drop-in, drop-out play. There are no rounds or win states; the rain never stops. *(guess: the template's Lobby/Running match cycle is still present but the rain ignores it.)*
- Satisfying, tactile collection: lots of small pickups, each with a hop-and-zip flight, a pop sound and a rising count.
- Clear short goals stacked on a long one: fill the pack, fill the tank, unlock the next colour.
- Numbers go up visibly: a bigger ring, faster legs, a bigger pack, Roombas working for you.
- Other players are part of the scenery: their rings, their pickups flying to them, their Roombas wearing their face. Weather bought by one player falls for everyone.

---

## 4. Game Systems

### 4.1 Pop Rain and Clouds

- The hall is 128 x 64 m (8 x 4 parcels) with a side room (the shop) at the east end. Clouds float 9 m up and follow fixed paths that sweep most of the hall's length and stay clear of the tank row.
- One cloud per unlocked colour. The server rains every colour that any player present has unlocked; each player sees and collects only their own colours.
- Base rain is 10 pops a second in total. Each extra colour adds half the base rate, shared between colours, so each colour gets fewer pops as more open up.
- Pops are tinted billboards (0.3 m) that fall for 1.4 s and stay on the floor until collected.

### 4.2 Pickup and the Hip Vacuum

- Each player has a pickup ring (2 m across at first). Landed pops inside it fly to the player: a hop to head height, then a zip into the chest.
- Every player wears a vacuum canister and nozzle on the hip. The local player's nozzle draws in suction particles while the count rises.
- Pickups are predicted on the client and confirmed by the server; other players' pickups fly to them too.

### 4.3 Levels and Upgrades

- XP comes from pops (1 each) and tank launches (400 each). Levels cost 100, 150, 225, 338, 507, 757 XP, then 250 more each level (level 30 takes 88,488 XP in total).
- Each level gives one upgrade point. Upgrade cards offer three choices, picked with keys 1-3 or a click. The first three offers always include Backpack.
- Upgrades and their caps:

| Upgrade | Per rank | Max rank |
|---|---|---|
| Reach | +0.5 m ring diameter (from 2 m) | 20 |
| Speed | +0.5 jog and run speed (from 8 and 10) | 12 |
| Backpack | Doubles capacity (from 50) | 10 |
| Deposit range | +1.5 m banking range (from 2.5 m) | 8 |
| Pulse radius *(needs Auto pulse)* | +1 m (from 6 m) | 10 |
| Pulse cooldown *(needs Auto pulse)* | -0.5 s (from 8 s) | 8 |

### 4.4 Backpack and Tanks

- One giant glass pod per colour stands along the north wall, 20 m apart. Walking onto its pad within deposit range banks every carried pop of that colour.
- A tank holds 500 pops. Filling it launches it: pops drain up the pipe and over the roof, the tank empties, and the player gets 400 XP and one full tank of that colour to their name.
- Tank fill is per player. Each tank has a floating name, a fill label, and an unlock bar in front of the next locked tank.

### 4.5 Colour Progression

- A new player starts with red only. The objective panel asks them to launch three tanks of their newest colour.
- The third launch unlocks the next colour: a banner shows, the player's view cuts to a camera below the ceiling vent, and the new cloud drops out and drifts to its path over about 7 s while the player is frozen.
- Unlocks are per player and saved.

### 4.6 Tank Exchange

- A wide screen on the shop's west wall shows the player's full tanks of each colour. Trading three tanks of one colour gives one tank of the next, and counts toward that colour's unlock.
- Selling tanks for anything is undecided; only trades exist.

### 4.7 The Shop

- The side room through the door at the east end of the hall, under a SHOP sign. Everything for sale is a small computer against a wall, with a glowing screen and a heading above it:
  - **ABILITIES and UPGRADES** (left wall): Auto pulse, Zoop, and the Roomba speed upgrade.
  - **ROOMBAS** (far wall): one computer per colour.
  - **WEATHER** (right wall): Boost and Extra cloud.
  - **Tank exchange** (west wall, by the door).
- All prices are paid in pops from the backpack, so bigger purchases also need Backpack ranks.

### 4.8 Abilities

- **Auto pulse** (800 pops, once): fires by itself when off cooldown, the pack has room and a pop is in range. An expanding ring pulls in every pop inside the pulse radius (6 m, 8 s cooldown at first).
- **Zoop** (3,200 pops, once): hold F to aim a blast circle on the ground (up to 30 m away), left click to fire a shell. On landing, every pop within 6 m flies back to the player, up to the pack's free space. 20 s cooldown, reduced by 3 s per rank at the Zoop computer (5 ranks, 100 pops doubling).
- Floor arrows and a banner announce each ability the first time the player's pack can afford it, and lead them to its computer until they buy it.

### 4.9 Roombas

- Each Roomba has a colour and only collects pops of that colour, sending them to its owner's backpack while there is room. With a full pack it wanders.
- Bought at that colour's computer once the colour is unlocked. The first costs 100 pops, and each one after doubles, whatever its colour, up to six in total.
- Each Roomba shows its owner's face on a billboard above its coloured lid.
- **Roomba speed** (built, in playtest): six ranks for all of a player's Roombas, from 200 pops doubling. Each rank adds 0.4 m/s (1.6 to 4 m/s) and a visible part: a stripe, a second stripe, a spoiler, an exhaust, twin exhausts, back wheels.
- Roombas are placeholder cubes today.

### 4.10 Weather

- The shared sky. A weather icon at the top of the HUD follows the live fall rate (sun, cloud, dark cloud, dark clouds, lightning).
- **Boost** (150 pops): doubles the rain for everyone for 30 s, then a shared 60 s cooldown.
- **Extra cloud**: one more cloud for 5 minutes, up to six; it costs a quarter of the pops it will drop at the base rate.

### 4.11 Persistence

- Saved per player when they leave: XP, upgrade ranks, abilities, backpack, tank fill, tanks held, colours unlocked, Zoop and Roomba speed ranks, and Roombas per colour.
- All-time stats (pops by colour, tanks launched) are tracked for the stats panel.

---

## 5. User Interface

- **HUD:** level progress meter, stats line and backpack count; an ability hotbar with radial cooldowns (only owned abilities show); BACKPACK FULL warning; upgrade cards while points are unspent.
- **Objective panel:** the current colour goal ("launch 3 red tanks", with progress).
- **Weather icon:** top of the screen.
- **Menus** (top right): Stats (progress, properties and upgrade ranks), Settings (sound effects and music volume, particles, screen shake, reduce flashing, tutorial tips), and an admin-only Debug menu (rain rate, cap, clear, reach bonus, stress readout).
- **In world:** tank labels and unlock bars, shop wall headings, computer screens, floor chevrons for guidance, and announcement banners.
- UI uses the DCL UI component kit and the Dynapuff font on desktop.

## 6. Controls

- Standard Decentraland movement: WASD, run and jump.
- Walk over pops to collect; walk onto a tank pad to bank.
- 1, 2, 3 (or click) to pick an upgrade card.
- Point at a shop computer and press E to buy.
- Zoop: hold F to aim, left click to fire. *No touch or gamepad controls for Zoop yet.*

## 7. Art & Style

- A bright sci-fi factory: a long hall under a glass ceiling, an observation gantry at 13 m, fans, pipes and a central cloud vent, built from the Quaternius Ultimate Modular Sci-fi pack and MegaKit (CC0).
- Saturated, clearly different pop colours; clouds tinted strongly with their colour.
- Giant glass pod tanks along the north wall, with pipes running up through the roof.
- About 317k triangles for the factory against a 400k budget for 40 parcels.
- Placeholder: cube Roombas, simple primitive vacuum and Roomba parts.

## 8. Technical Notes

Decentraland SDK 7 with an authoritative server, deployed to the World `opop.dcl.eth`. The server owns the rain, pickups, banking, purchases, Roombas, weather and saves; clients draw pops from a fixed pool and predict pickups. Pops travel as batched messages, never as synced entities. See [PROJECT_STRUCTURE.md](template/PROJECT_STRUCTURE.md#bubble-rain-this-project).

Biggest performance risk: thousands of pops on screen at once, especially on mobile. The fixed pool of 25k pop entities is being moved to the visibility component for hidden pops, and the triangle budget is near its cap.

## 9. Roadmap

### V0

Basic, playable versions of every system above: rain and clouds, pickup, levels and upgrades, backpack and tanks, colour progression to purple, tank exchange, the shop, Auto pulse and Zoop, Roombas, weather and saves. Extra set dressing is pared back for performance and readability. Shop zones get clear floor markings. Some V1 features may be prototyped in the V0 build but stay switched off until they are refined.

### V1

- **Feedback and celebration:** level-up fanfare (sound and on-screen party-popper particles), victory sound on colour unlock, confirmation sound and particles for every purchase, and a particle stream from each pop to the backpack bar.
- **Roomba station:** a UI panel that opens when you walk up, showing how many Roombas you own, a buy button and upgrades, with a stepper showing current and upcoming levels.
- **Roomba upgrades per colour:** red upgrades do not carry over to yellow. Mostly cosmetic upgrades, including an emissive light band in the Roomba's pop colour.
- **Roomba models:** real models replacing the cubes, with variants for upgrade levels.
- **Clearer shop zones:** each area, especially weather, obviously delineated and self-explaining.
- **UI refinement** and **progression balance** from V0 playtests.
- Full set dressing back on.

### V2+ (Undecided)

- Leaderboards (the template's weekly boards are present but unused).
- What selling a tank should give.
- Gamepad and touch controls for Zoop.
- Whether red-only players should see other players' colours.
- Music.

## 10. Open Questions

- Is the Lobby/Running match cycle needed, or is the game always-on? *(guess: always-on)*
- Target audience: to be set by Bay's community-oriented design research.
- Is freezing movement during the unlock shot wanted?
- Should guidance arrows stop after a while if a player never buys an ability?
