# Game Design Document - Popop

> Working GDD. Rebuilt from the code and to-do notes on 2026-12-14 and updated on 2026-12-16. Numbers are the values in code today, except in sections marked *(planned)*, which are design notes not yet built. The short pitch versions are [GDD_POPOP_V0.md](GDD_POPOP_V0.md) and [GDD_POPOP_V1.md](GDD_POPOP_V1.md). Technical detail lives in [PROJECT_STRUCTURE.md](template/PROJECT_STRUCTURE.md#bubble-rain-this-project); work lists are [TODO_HUMANS.md](TODO_HUMANS.md) and [TODO_AGENTS.md](TODO_AGENTS.md). Items marked *(guess)* were inferred from code and need confirming.

## 1. High Concept

- A cosy, multiplayer collect-and-upgrade game set inside a giant sci-fi factory in Decentraland.
- Coloured clouds drift through the hall raining "pops". Players vacuum them up, bank them in giant colour tanks, and launch full tanks up through the roof.
- Every launch earns XP; levels buy upgrades and, on a first run, open shop stalls; pops buy abilities, Roombas and weather from the shop. Launching enough tanks of a colour unlocks the next colour of rain.
- Six colours to unlock: red, orange, yellow, green, blue and purple.
- **Genre:** An incremental game with minor idle elements: it can support a degree of idle play. Every system makes numbers grow, and Auto pulse and Roombas collect for the player while they stand back.
- **Ascension:** the end of the full loop. After launching three purple tanks, a player can reset their progress for a permanent perk (section 4.12).

## 2. Core Gameplay Loop

- **Collect** - Walk or run through the rain. Pops that land inside your pickup ring hop up and zip into your hip vacuum. Each pop is 1 XP.
- **Fill the backpack** - Pops go into your backpack (50 at first). A full pack stops pickups and shows BACKPACK FULL, with floor arrows to the tank. Reward pops from milestones, login gifts and golden pops still go in, even past capacity, so none are wasted.
- **Bank** - Walk onto the pad of the matching colour's tank. Your pops fly into its glass column.
- **Launch** - Filling a tank (500 pops for red, doubling each colour) launches it: the column drains up its pipe, for bonus XP that doubles each colour (400 for red, 800 for orange, 1,600 for yellow, and so on). If the next tank is unlocked, those pops then feed it at 3 to 1.
- **Level up** - Each level gives one upgrade point; pick one of three offered upgrades (reach, speed, backpack, and pulse upgrades once you own Auto pulse).
- **Spend** - Once a stall is open, spend backpack pops in the shop on abilities, Roombas, Roomba speed, tank range and weather.
- **Unlock** - Launch three tanks of your newest colour to unlock the next. A new cloud of that colour drops out of the ceiling vent in a short camera shot.

---

## 3. Player Experience

- Drop-in, drop-out play. There are no rounds or win states; the rain never stops.
- Satisfying, tactile collection: lots of small pickups, each with a hop-and-zip flight, a pop sound and a rising count.
- Clear short goals stacked on a long one: fill the pack, fill the tank, unlock the next colour.
- Numbers go up visibly: a bigger ring, faster legs, a bigger pack, Roombas working for you. As an incremental game, the player's own effort gradually gives way to automation (Auto pulse, Roombas), which supports a degree of idle play.
- The rain has moods: it drifts heavier and lighter, clouds wander at different speeds, and sudden rain bursts reward whoever is in the hall.
- Other players are part of the scenery: their rings, their pickups flying to them, their Roombas wearing their face. Weather bought by one player falls for everyone.

---

## 4. Game Systems

### 4.1 Pop Rain and Clouds

- The hall is 128 x 64 m (8 x 4 parcels) with a side room (the shop) at the east end. Clouds float about 10 m up and follow fixed paths that sweep most of the hall's length and stay clear of the tank row. Each cloud changes pace every half-minute or so: it may stop, drift slowly, cruise or hurry.
- One cloud per unlocked colour. The server rains every colour that any player present has unlocked; each player sees and collects only their own colours.
- Base rain is 10 pops a second in total, drifting between 6 and 14 a second over 30-60 s swings. Each extra colour adds half the base rate, shared between colours, so each colour gets fewer pops as more open up.
- **Rain bursts:** every 3 to 6 minutes, the rain pours at 2.5 times its rate for 15-25 s. A brand new player gets a burst within 90 s of joining.
- Pops are tinted billboards (0.3 m) that fall for 1.4 s and stay on the floor until collected.

#### Temporary Christmas sky

`CHRISTMAS_REINDEER` temporarily swaps clouds for coloured reindeer crossing the open roof. They keep the same rain rate, drop readable pop lines and leave colour trails. Pale neutral extras replace extra clouds. Turn the flag off to restore clouds.

### 4.2 Pickup and the Hip Vacuum

- Each player has a pickup ring (2 m across at first). Landed pops inside it fly to the player: a hop to head height, then a zip into the chest.
- Every player wears a vacuum canister and nozzle on the hip. The local player's nozzle draws in suction particles while the count rises.
- Pickups are predicted on the client and confirmed by the server; other players' pickups fly to them too.

### 4.3 Levels and Upgrades

- XP comes from pops (1 each) and tank launches (400 for red, doubling each colour). Levels cost 100, 150, 225, 338, 507, 757 XP, then 250 more each level (level 30 takes 88,488 XP in total).
- Each level gives one upgrade point. Upgrade cards offer three choices, picked with keys 1-3 or a click. The first three offers always include Backpack.
- Upgrades and their caps:

| Upgrade | Per rank | Max rank |
|---|---|---|
| Reach | +1 m ring diameter (+0.5 m radius) from 1 m across (0.5 m radius), up to a 4 m radius (8 m across) from upgrades; perks are capped at a 7.5 m radius (15 m across) | 7 |
| Speed | +0.5 jog and run speed (from 8 and 10) | 12 |
| Backpack | Doubles capacity (from 50) | 10 |
| Pulse radius *(needs Auto pulse)* | +0.3 m (from 3 m to 6 m; 7.2 m with the perk) | 10 |
| Pulse cooldown *(needs Auto pulse)* | -0.75 s (from 8 s) | 8 |
| Zoop cooldown *(needs Zoop)* | -2 s (from 20 s) | 5 |

- Picking a card plays an animation with on-screen particles.
- **Tank range** is bought in the shop instead (section 4.7): +1.5 m banking range per rank from 2.5 m, 8 ranks, 100 pops doubling.

### 4.4 Backpack and Tanks

- One giant glass pod per colour stands along the north wall, 20 m apart. Walking onto its pad within deposit range banks every carried pop of that colour.
- Each colour's tank holds twice as many pops as the one before (table below). Filling it launches it: pops drain up the pipe, the tank empties, and the player gets launch XP that doubles each colour (400 for red) and one full tank of that colour to their name. If the next tank is unlocked, the launched pops then feed it at 3 to 1.
- Tank fill is per player. Each tank has a floating name, a fill label, and an unlock bar in front of the next locked tank.
- **Doubling tank sizes (built, V0):** each colour's tank holds twice as many pops as the one before, and each pod is 10% wider than the one before (purple 1.5x red). Only the width grows, so heights, pipes and the roof exits stay the same:

| Tank | Red | Orange | Yellow | Green | Blue | Purple |
|---|---|---|---|---|---|---|
| Pops to fill | 500 | 1,000 | 2,000 | 4,000 | 8,000 | 16,000 |

  - On its own this doubles the time between colour unlocks. Converter pipes (section 4.13) shorten it, because a launched lower tank feeds the next tank. Without pipes, the three launches per colour add up to 94,500 pops from red to the third purple launch.
  - Launch XP doubles with each colour, matching the doubling tank sizes: 400, 800, 1,600, 3,200, 6,400, 12,800.

### 4.5 Colour Progression

- A new player starts with red only. The objective panel asks them to launch three tanks of their newest colour.
- The third launch unlocks the next colour: a banner shows, the player's view cuts to a camera below the ceiling vent, and the new cloud drops out and drifts to its path over about 7 s while the player is frozen.
- Unlocks are per player and saved.

### 4.6 Tank Exchange *(switched off)*

- Switched off (`ExchangeSettings.ENABLED`): with doubling tank sizes, converter pipes (section 4.13) replace it. The code stays so it can return.
- A wide screen on the shop's west wall shows the player's full tanks of each colour. Trading three tanks of one colour gives one tank of the next, and counts toward that colour's unlock.
- Selling tanks for anything is undecided; only trades exist.

### 4.7 The Shop

- The side room through the door at the east end of the hall, under a SHOP & UPGRADES sign. Most things for sale are a small computer against a wall, with a glowing screen and a heading above it:
  - **ABILITIES and UPGRADES** (left wall): Auto pulse, Zoop and Tank range. The Ascension terminal sits in the northeast corner, turned 45 degrees so it faces into the room (section 4.12).
  - **ROOMBAS** (far end): a counter across the room with a podium per colour behind it, and the Roomba upgrade computer just north of the counter. On each podium a display Roomba hovers, bobbing and slowly turning, over a glowing ring, with sparks rising in a shallow cone. Players buy (E) or sell (F) by clicking the display over the counter. Only colours the player has unlocked are shown. The upgrade computer sells six speed ranks, then lights as the seventh (1,600 pops, once): every one of the player's Roombas gets a band round its base glowing in its pop colour (emissive only, no light sources).
  - **WEATHER** (right wall): Boost and Extra cloud.
  - **LEADERBOARDS and MILESTONES** (west wall, facing the main hall).
- Each wall's zone is marked on the floor: a softly lit, outlined area with its name (ABILITIES & UPGRADES, ASCENSION, ROOMBAS, WEATHER). A hidden stall also hides its heading and floor zone.
- On a first run the shop and Roomba counter open together at level 5. Later levels unlock abilities at 10, weather at 15, Roomba upgrades at 20, tank range at 25. The Ascension terminal appears after three purple launches. After the first ascension the door and every stall stay open.
- The camera watches the doors open, flies to the red Roomba, turns to the leaderboards, slides to milestones and returns through the doorway facing the player. Each later stall unlock plays a short camera shot of that stall with a "NEW SHOP UNLOCKED!" banner.
- Unlocks (a colour, the shop, a shop stall, Roomba lights, Ascension) play a fanfare. A chosen level-up card rises to the middle of the screen, holds for a second, pulses once and bursts into confetti with a sparkle sound, then flies off the top.
- All prices are paid in pops from the backpack, so bigger purchases also need Backpack ranks.

### 4.8 Abilities

- **Auto pulse** (800 pops, once): fires by itself when off cooldown, the pack has room and a pop is in range. An expanding ring pulls in every pop inside the pulse radius (6 m, 8 s cooldown at first).
- **Zoop** (3,200 pops, once). Press F to fire a mint ring straight along the floor in the camera direction. It trails dust and sweeps landed pops back to your backpack at your current pickup radius. It travels at twice your run speed for 2 s. The Zoop computer sells distance ranks: each adds 0.5 s of travel (5 ranks, 100 pops doubling), and its screen shows the reach in metres. Base cooldown is 20 s, cut 2 s per Zoop cooldown level-up card (5 ranks, down to 10 s).
- Floor arrows and a banner lead the player to each new unlock in the shop until they buy it, newest first: the first Roomba, Auto pulse, Zoop (once the pack can hold its price), the weather station, Roomba upgrades and tank range. The first time they reach one short of pops, their backpack is topped up with enough red pops to buy it, past capacity if need be. Once per unlock, first run only.
- When no boost or extra cloud has run for 5 minutes, a boost can be bought and no arrows are showing, a card under the objective reminds players who have unlocked the weather station. It stays until dismissed or until someone uses the weather.

### 4.9 Roombas

- Each Roomba has a colour and only collects pops of that colour, sending them to its owner's backpack while there is room. With a full pack it wanders.
- Bought at that colour's display once the Roomba counter and that colour are unlocked. Red starts at 100 pops. Each colour tier multiplies the base by 2.5, rounded to whole pops. Each Roomba owned doubles all prices, up to six Roombas in total.
- Roombas can be sold back at their colour's computer (F) for half the last price calculated using only Roombas of that colour. Selling halves all purchase prices.
- Each Roomba shows its owner's face on a billboard above its coloured lid.
- Another player's Roomba can be kicked. Walk up and left-click (a wide invisible target): it is punted 16 m along the way you are looking, arcing about 2.5 m up, with a dust ring at the kick and the landing (facing you, held up off the floor), a few dust clouds left in the air, an exclamation mark, and a random droid bark. Your own Roombas cannot be kicked. Everyone sees the same punt once the server agrees you were close enough.
- Roombas work only while their owner is in the scene.
- **Roomba upgrades** (built, in playtest): one computer beside the Roomba counter. Six speed ranks for all of a player's Roombas, from 200 pops doubling. Each rank adds 0.4 m/s (1.6 to 4 m/s) and a visible part: a stripe, a second stripe, a spoiler, an exhaust, twin exhausts, back wheels. The seventh upgrade is lights (1,600 pops, once).
- Roombas are placeholder cubes today.

### 4.10 Weather

- The shared sky. A weather icon at the top of the HUD follows the live fall rate (sun, cloud, dark cloud, dark clouds, lightning). Beside it, a Roomba tally shows a robot, the word Roombas, and a coloured square with a count for each colour the player owns.
- **Boost** (150 pops): doubles the rain for everyone for 30 s, then a shared 60 s cooldown.
- **Extra cloud**: one more cloud for 5 minutes, up to six. The first costs 200 pops, and each extra cloud already in the sky doubles the price of the next (400, 800, ...). When one expires the price drops with it.

### 4.11 Persistence

- Saved per player when they leave: XP, upgrade ranks, abilities, backpack, tank fill, tanks held, colours unlocked, Zoop and Roomba speed ranks, and Roombas per colour.
- All-time stats (pops by colour, tanks launched) are tracked for the stats panel.

### 4.12 Ascension *(built, V0)*

- **Unlock:** the **Ascension terminal** is a computer in the shop. On a first run it stays hidden until the player has launched three purple tanks; that launch plays a camera shot of the terminal with an *Ascension unlocked* banner. After the first ascension the terminal stays in the room and can always be opened; it shows how many of the three purple launches the current run has made.
- **Ascend:** at the terminal, the player can ascend (a second click confirms). Ascending reverts them to a new user: XP, levels, upgrades, backpack, tank fill, tanks held, colours, abilities, shop ranks, Roombas and pipes all reset. It keeps their perks, ascension count and all-time stats (pops by colour, tanks launched), and gives one perk point. Every further ascension needs three more purple launches.
- **Spend:** the terminal opens the **ascension panel**, which has two tabs: **Ascend** and **Skill tree**. It opens on Ascend when an ascension is available, and otherwise on the tree. Ascending moves to the tree to choose the new perk. Owned perks are solid green, and perks that can be taken are hollow buttons that light up on hover. A perk can only be taken once a perk it connects from is owned. A point can be spent at any time.
- **Badge:** each player's name tag gets a badge over their head, a star with the number of times they have ascended.
- **Pops vs perks:** every ability and stat can be upgraded with pops during a run; the tree raises their **base values**, so each new run starts stronger.
- **Length:** at least 20 ascension levels. One perk per ascension, so the proposed tree below takes 23 ascensions to complete.

#### Tree *(built as proposed, for stom to refine)*

One root perk, four branches that open from it, and a capstone. Each branch is a chain: each node needs the one before it. Every value comes from stom's list unless marked *(added)*.

| # | Branch | Perk | Needs |
|---|---|---|---|
| 1 | Root | +5% XP | - |
| 2 | Collector | +20% pickup range | 1 |
| 3 | Collector | Every 10 pops picked up gives 1 extra | 2 |
| 4 | Collector | +20% base backpack *(added)* | 3 |
| 5 | Collector | Every 15 pops picked up gives 2 extra | 4 |
| 6 | Collector | Every 5 pops picked up gives 1 extra | 5 |
| 7 | Weather | +5% cloud rain rate | 1 |
| 8 | Weather | +10% cloud rain rate | 7 |
| 9 | Weather | +15% cloud rain rate | 8 |
| 10 | Weather | +20% cloud rain rate | 9 |
| 11 | Weather | +25% cloud rain rate | 10 |
| 12 | Roombas | +20% Roomba speed | 1 |
| 13 | Roombas | +40% Roomba speed | 12 |
| 14 | Roombas | +1 Roomba cap *(added, from the earlier ascension notes)* | 13 |
| 15 | Roombas | +60% Roomba speed | 14 |
| 16 | Roombas | +80% Roomba speed | 15 |
| 17 | Roombas | +1 Roomba cap *(added)* | 16 |
| 18 | Roombas | +100% Roomba speed | 17 |
| 19 | Abilities | -20% Auto pulse cooldown | 1 |
| 20 | Abilities | -20% Zoop cooldown | 19 |
| 21 | Abilities | +20% Auto pulse radius *(added)* | 20 |
| 22 | Abilities | +20% Zoop blast radius *(added)* | 21 |
| 23 | Capstone | +10% XP | 6, 11, 18 and 22 |

Notes on the proposal:
- Tiered perks replace each other rather than stack (+40% Roomba speed replaces +20%), so the numbers read as the total. *(Open: replace or stack.)*
- The bonus-pop perks are ordered by strength: 1 per 10 is +10%, 2 per 15 is about +13%, and 1 per 5 is +20%. They also replace each other.
- Roomba speed perks are 20, 40, 60, 80 and 100% (confirmed by stom).
- Rain perks raise the shared rain, so the best rain perk among the players present counts.
- The root and capstone are the two XP perks, so the first ascension always does the same thing and the last one is a reward for finishing every branch.
- Players choose which branch to grow first, so two players at the same ascension count can have different builds.

### 4.13 Converter Pipes *(built, V0)*

- **What:** a pipe between each tank and the next colour up, at about 3.4 m, with a small clear **holding tank** in its middle. Five pipes in all.
- **Control:** a pipe turns on by itself when the next colour's tank is unlocked, and stays on for that run. There is no valve switch. Each pipe is per player.
- **First pipe:** unlocking the second colour plays a camera shot of the first holding tank, after the cloud shot, with a banner saying a full red tank now feeds the new colour.
- **Effect:** banked pops still fill their own tank, even while its pipe is on. When that tank launches, the player gets its launch XP, and if the next tank is unlocked the launched pops fly into the holding tank and on to the next tank, 3 to 1. A full red tank of 500 sends 166 orange pops, with 2 left in the holding tank.
- **Remainder:** pops that do not divide by 3 wait in the holding tank, shown one or two thirds full, and join the next launch of that tank. While a launch flows through, the holding tank shows full until the last pops pass, then shows what is left, so it never flickers.
- **Chaining:** each pipe whose next tank is unlocked is on. A launched red tank feeds orange; if that fills orange, orange launches, pays its own XP, and feeds yellow. Each tank still has to fill before it converts.
- **Why:** with doubling tank sizes, the climb to purple, and so to ascension, takes much longer, but pops of earlier colours stay useful instead of pointless, and every full tank still pays its launch XP.
- **Signal:** an enabled pipe glows in the next colour, launched pops fly along it, and the label over the holding tank reads "CONVERTING TO ORANGE" with its fill. The source tank keeps showing its own fill. The glow is part of the pipe being on, so it is there again when the player comes back.
- The tank exchange is switched off (section 4.6), since with doubling sizes it beat the pipe's rate.

---

## 5. User Interface

- **HUD:** level progress meter, on-screen particles for upgrade picks, stats line and backpack count; an ability hotbar with radial cooldowns (only owned abilities show); BACKPACK FULL warning; upgrade cards while points are unspent.
- **Objective panel:** the current colour goal ("launch 3 red tanks", with progress).
- **Weather icon:** top of the screen.
- **Menus** (top right): Stats (progress, properties and upgrade ranks), Settings (sound effects and music volume, particles, screen shake, reduce flashing, tutorial tips), and an admin-only Debug menu (rain rate, cap, clear, reach bonus, unlock ascension, stress readout).
- **Ascension panel:** opened at the Ascension terminal: an Ascend tab and a Skill tree tab with the perks as connected icons. Name tags get a star badge with the player's ascension count.
- **In world:** tank labels and unlock bars, shop wall headings, computer screens, floor chevrons for guidance, and announcement banners.
- UI uses the DCL UI component kit and the Dynapuff font on desktop.

## 6. Controls

- Standard Decentraland movement: WASD, run and jump.
- Walk over pops to collect; walk onto a tank pad to bank.
- 1, 2, 3 (or click) to pick an upgrade card.
- Point at a shop computer and press E to buy.
- Zoop: press F to fire straight ahead. *No touch or gamepad controls for Zoop yet.*
- Left-click another player's Roomba, when the Kick prompt shows, to punt it.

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

Basic, playable versions of every system above, so the whole loop runs end to end: rain and clouds, pickup, levels and upgrades, backpack and tanks with doubling sizes, colour progression to purple, converter pipes, the shop, Auto pulse and Zoop, Roombas, weather, saves, and ascension with a starter perk tree. Extra set dressing is pared back for performance and readability. Shop zones get clear floor markings. Some V1 features may be prototyped in the V0 build but stay switched off until they are refined.

### V1

- **Feedback and celebration:** level-up fanfare (sound and on-screen party-popper particles), victory sound on colour unlock, confirmation sound and particles for every purchase, and a particle stream from each pop to the backpack bar.
- **Roomba station:** a UI panel that opens when you walk up, showing how many Roombas you own, a buy button and upgrades, with a stepper showing current and upcoming levels.
- **Roomba upgrades per colour:** red upgrades do not carry over to yellow. Mostly cosmetic upgrades, including an emissive light band in the Roomba's pop colour.
- **Roomba models:** real models replacing the cubes, with variants for upgrade levels.
- **Clearer shop zones:** each area, especially weather, obviously delineated and self-explaining.
- **Ascension:** a fuller perk tree and balance of run length, from V0 playtests.
- **UI refinement** and **progression balance** from V0 playtests.
- Full set dressing back on.

### V2+ (Undecided)

- Weekly leaderboards.
- What selling a tank should give.
- Gamepad and touch controls for Zoop.
- Whether red-only players should see other players' colours.
- Music.

## 10. Open Questions

- Target audience: to be set by Bay's community-oriented design research.
- Is freezing movement during the unlock shot wanted?
- Should guidance arrows stop after a while if a player never buys an ability?
