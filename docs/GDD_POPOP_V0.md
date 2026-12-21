# Game Design Document - Popop (V0)

> Pitch for V0. Read alongside [GDD_POPOP_V1.md](GDD_POPOP_V1.md), which describes the refinements that follow.

## 1. High Concept

- A cosy, drop-in multiplayer collecting game inside a giant sci-fi factory in Decentraland.
- Coloured clouds rain "pops" across the factory floor. Players vacuum them up, bank them in giant colour tanks, and launch full tanks up through the roof.
- Launches unlock new colours of rain, and pops buy abilities, helper Roombas and better weather.
- An incremental game with minor idle elements: it can support a degree of idle play: numbers always grow, and Auto pulse and Roombas collect for you while you stand back.
- V0 builds a basic, playable version of every feature, to test the complete loop with a pared-back factory and placeholder models.

## 2. Core Gameplay Loop

- **Collect:** Run through the rain. Pops inside your pickup ring zip into your hip vacuum.
- **Bank:** When your backpack is full, walk onto the matching colour's tank pad to empty it into the tank.
- **Launch:** A full tank (500 pops for red, doubling each colour up to 16,000 for purple) launches for bonus XP that doubles each colour (400 for red). If the next tank is unlocked, those pops then feed it at 3 to 1.
- **Level up:** Each level gives one upgrade point, spent on one of three offered upgrades.
- **Spend:** Spend pops in the shop on abilities, Roombas and weather.
- **Unlock:** Launching three tanks of your newest colour unlocks the next colour, which arrives as a new cloud from the ceiling vent.
- **Ascend:** Launching three purple tanks unlocks the Ascension terminal. Ascending resets everything for a permanent ascension perk, and starts a faster run.

## 3. Player Experience

- Always-on, drop-in play with no rounds: the rain never stops, so a visit can last two minutes or an hour.
- Satisfying, tactile collection: lots of small pickups, each one flying to you with a pop.
- Short goals stacked on a long one: fill the pack, fill the tank, unlock the next colour, through six colours from red to purple.
- Visible growth: a bigger ring, a bigger pack, faster legs and Roombas working for you.
- Progress is saved, so returning players pick up where they left off.
- Finishing is a beginning: each ascension makes the next run faster.

## 4. Game Systems

### 4.1 Rain and Clouds

One cloud per unlocked colour drifts through the hall on a fixed path, changing pace as it goes, and rains pops that stay on the floor until collected. The rain drifts heavier and lighter, and every few minutes a short rain burst pours down. Each player sees and collects only the colours they have unlocked.

### 4.2 Pickup

Each player has a pickup ring. Landed pops inside it hop up and zip into the player's hip vacuum. Other players' pickups fly to them, so the hall is always busy.

### 4.3 Levels and Upgrades

Pops and tank launches give XP. Each level offers three upgrade cards: reach, speed, backpack size, and pulse radius and cooldown once Auto pulse is owned.

### 4.4 Backpack and Tanks

The backpack holds 50 pops at first and doubles with each Backpack upgrade. Six giant glass tanks, one per colour, stand along the north wall. Banking fills the tank's glass column; red launches at 500 pops and each colour after holds twice as many.

### 4.5 Colour Progression

Players start with red. Three launches of the newest colour unlock the next, with a short camera shot of the new cloud dropping out of the ceiling vent. Converter pipes between the tanks turn on when the next tank is unlocked. Banked pops still fill their own tank; when that tank launches it pays its XP and sends its pops to the next colour at 3 to 1, with leftovers kept in a small holding tank for the next launch.

### 4.6 The Shop

A side room off the main hall. Every item is a computer on the wall, grouped under headings, with clear floor markings for each zone. Prices are paid in pops from the backpack. Pop upgrades such as tank range are sold here too.

### 4.7 Abilities

**Auto pulse** pulls in nearby pops by itself on a cooldown. **Zoop** fires a shell at a point you aim at; it lands in 0.6 s with a launch sound, a dust trail, and a dust ring and impact sound, and every pop in the blast flies back to you. Floor arrows lead players to each ability the first time they can afford it.

### 4.8 Roombas

Helper robots of one colour each, which collect their colour's pops and send them to their owner. Up to six per player, with a basic speed upgrade; they can be sold back for pops. Each shows its owner's face. Another player can kick one: left-click near it punts it 16 m the way you are looking on a 2.5 m arc, and everyone sees it jump, with a dust ring facing them, a few dust clouds left in the air, an exclamation mark and a random droid bark. You cannot kick your own. Placeholder models in V0.

### 4.9 Weather

A shared sky. Any player can buy a 30-second rain boost or an extra cloud for five minutes, and everyone in the hall benefits.

### 4.10 Ascension

Launching three purple tanks unlocks the Ascension terminal. Ascending resets all the player's progress and gives one ascension perk, spent in an ascension tree of permanent bonuses that unlock in order, such as more XP, a bigger pickup range, faster Roombas or heavier rain. A star badge over the player's name shows how many times they have ascended. V0 ships a basic version with a small starter tree.

## 5. User Interface

Show level progress, backpack count, an ability hotbar with cooldowns, a weather icon, the Roomba tally beside it, and the current colour goal. Upgrade cards appear on level-up. Menus hold Stats and Settings. In the world, tanks show their fill and the next unlock, and floor arrows guide new players to the tank and the shop. V0 uses functional UI built with the DCL UI component kit.

## 6. Controls

Standard movement; walk over pops to collect and onto a tank pad to bank. Keys 1-3 or a click pick an upgrade. E buys at a shop computer. Zoop: hold F to aim, left click to fire. Left-click another player's Roomba to kick it.

## 7. Art & Style

A bright sci-fi factory hall with a glass ceiling, giant pod tanks and saturated pop colours. V0 pares back the extra set dressing for performance and readability. Roombas are placeholder models.

## Audience and Community

To be set by community-oriented design research with the Creator Program, identifying an online community the game is built to appeal to.

## 8. Technical Notes

Decentraland SDK 7 with an authoritative multiplayer server, deployed to a Decentraland World. The server owns the rain, pickups, banking, purchases, Roombas, weather and saved progress; clients predict pickups and draw pops from a fixed pool. Performance with thousands of pops on screen is tested on desktop and mobile.

## 9. Roadmap

### V0

- **Scope:** basic versions of every system, so the whole loop runs end to end: rain and clouds; pickup; levels and upgrades; backpack and tanks; six-colour progression with doubling tanks and converter pipes; the shop with marked zones; Auto pulse and Zoop; Roombas with a speed upgrade; shared weather; saved progress; ascension with a starter perk tree.
- **Prototype features:** some V1 features may already be prototyped in the V0 build, but stay switched off until they are refined and working properly.
- **Tests:** whether collecting feels satisfying minute to minute; whether the colour unlock pace keeps players going; whether new players find the tanks and shop; whether players choose to ascend; and performance with many pops on desktop and mobile.

UI polish, progression balancing, Roomba upgrades and final Roomba models, fuller celebration effects and a fuller ascension perk tree are V1.
