# Game Design Document - Popop (V0)

> Pitch for V0. Read alongside [GDD_POPOP_V1.md](GDD_POPOP_V1.md), which describes the refinements that follow.

## 1. High Concept

- A cosy, drop-in multiplayer collecting game inside a giant sci-fi factory in Decentraland.
- Coloured clouds rain "pops" across the factory floor. Players vacuum them up, bank them in giant colour tanks, and launch full tanks up through the roof.
- Launches unlock new colours of rain, and pops buy abilities, helper Roombas and better weather.
- V0 builds a basic, playable version of every feature, to test the complete loop with a pared-back factory and placeholder models.

## 2. Core Gameplay Loop

- **Collect:** Run through the rain. Pops inside your pickup ring zip into your hip vacuum.
- **Bank:** When your backpack is full, walk onto the matching colour's tank pad to empty it into the tank.
- **Launch:** A full tank (500 pops) launches up its pipe and out through the roof for bonus XP.
- **Level up:** Each level gives one upgrade point, spent on one of three offered upgrades.
- **Spend:** Spend pops in the shop on abilities, Roombas and weather.
- **Unlock:** Launching three tanks of your newest colour unlocks the next colour, which arrives as a new cloud from the ceiling vent.

## 3. Player Experience

- Always-on, drop-in play with no rounds: the rain never stops, so a visit can last two minutes or an hour.
- Satisfying, tactile collection: lots of small pickups, each one flying to you with a pop.
- Short goals stacked on a long one: fill the pack, fill the tank, unlock the next colour, through six colours from red to purple.
- Visible growth: a bigger ring, a bigger pack, faster legs and Roombas working for you.
- Progress is saved, so returning players pick up where they left off.

## 4. Game Systems

### 4.1 Rain and Clouds

One cloud per unlocked colour drifts through the hall on a fixed path, raining pops that stay on the floor until collected. Each player sees and collects only the colours they have unlocked.

### 4.2 Pickup

Each player has a pickup ring. Landed pops inside it hop up and zip into the player's hip vacuum. Other players' pickups fly to them, so the hall is always busy.

### 4.3 Levels and Upgrades

Pops and tank launches give XP. Each level offers three upgrade cards: reach, speed, backpack size, deposit range, and pulse radius and cooldown once Auto pulse is owned.

### 4.4 Backpack and Tanks

The backpack holds 50 pops at first and doubles with each Backpack upgrade. Six giant glass tanks, one per colour, stand along the north wall. Banking fills the tank's glass column; 500 pops launches it.

### 4.5 Colour Progression

Players start with red. Three launches of the newest colour unlock the next, with a short camera shot of the new cloud dropping out of the ceiling vent. A tank exchange in the shop trades three tanks of one colour for one of the next.

### 4.6 The Shop

A side room off the main hall. Every item is a computer on the wall, grouped under headings, with clear floor markings for each zone. Prices are paid in pops from the backpack.

### 4.7 Abilities

**Auto pulse** pulls in nearby pops by itself on a cooldown. **Zoop** fires a shell at a point you aim at; every pop in the blast flies back to you. Floor arrows lead players to each ability the first time they can afford it.

### 4.8 Roombas

Helper robots of one colour each, which collect their colour's pops and send them to their owner. Up to six per player, with a basic speed upgrade. Each shows its owner's face. Placeholder models in V0.

### 4.9 Weather

A shared sky. Any player can buy a 30-second rain boost or an extra cloud for five minutes, and everyone in the hall benefits.

## 5. User Interface

Show level progress, backpack count, an ability hotbar with cooldowns, a weather icon and the current colour goal. Upgrade cards appear on level-up. Menus hold Stats and Settings. In the world, tanks show their fill and the next unlock, and floor arrows guide new players to the tank and the shop. V0 uses functional UI built with the DCL UI component kit.

## 6. Controls

Standard movement; walk over pops to collect and onto a tank pad to bank. Keys 1-3 or a click pick an upgrade. E buys at a shop computer. Zoop: hold F to aim, left click to fire.

## 7. Art & Style

A bright sci-fi factory hall with a glass ceiling, giant pod tanks and saturated pop colours. V0 pares back the extra set dressing for performance and readability. Roombas are placeholder models.

## Audience and Community

To be set by community-oriented design research with the Creator Program, identifying an online community the game is built to appeal to.

## 8. Technical Notes

Decentraland SDK 7 with an authoritative multiplayer server, deployed to a Decentraland World. The server owns the rain, pickups, banking, purchases, Roombas, weather and saved progress; clients predict pickups and draw pops from a fixed pool. Performance with thousands of pops on screen is tested on desktop and mobile.

## 9. Roadmap

### V0

- **Scope:** basic versions of every system: rain and clouds; pickup; levels and upgrades; backpack and tanks; six-colour progression and tank exchange; the shop with marked zones; Auto pulse and Zoop; Roombas with a speed upgrade; shared weather; saved progress.
- **Prototype features:** some V1 features may already be prototyped in the V0 build, but stay switched off until they are refined and working properly.
- **Tests:** whether collecting feels satisfying minute to minute; whether the colour unlock pace keeps players going; whether new players find the tanks and shop; and performance with many pops on desktop and mobile.

UI polish, progression balancing, Roomba upgrades and final Roomba models, and celebration effects are V1.
