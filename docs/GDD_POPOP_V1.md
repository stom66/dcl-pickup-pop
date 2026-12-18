# Game Design Document - Popop (V1)

> Pitch for V1, the refinement of [GDD_POPOP_V0.md](GDD_POPOP_V0.md). V1 keeps the V0 game and loop, and refines and expands its systems.

## 1. High Concept

- A cosy, drop-in multiplayer collecting game inside a giant sci-fi factory in Decentraland.
- Coloured clouds rain "pops" across the factory floor. Players vacuum them up, bank them in giant colour tanks, and launch full tanks up through the roof to unlock new colours.
- An incremental game with minor idle elements: it can support a degree of idle play: numbers always grow, and automation gradually takes over the collecting.
- V1 takes the basic V0 systems and makes them feel good (celebration feedback, refined UI, balanced progression, Roomba upgrades and clearer shop zones) and deepens ascension.

## 2. Core Gameplay Loop

Unchanged from V0: **collect** pops, **bank** them in the matching tank, **launch** full tanks, **level up**, **spend** pops in the shop, and **unlock** the next colour. V1 tunes the pace of each step from V0 playtests and makes every step's payoff louder.

## 3. Player Experience

- Every success is celebrated: level-ups, unlocks and purchases each have their own sound and on-screen effect.
- Collection reads at a glance: each pop visibly streams into the backpack bar.
- Roombas become something players invest in and show off, with their own upgrades per colour.
- The shop explains itself: each zone is obvious from the doorway.
- Ascension has more to aim for: a fuller perk tree makes each run feel different, not just faster.

## 4. Game Systems

### 4.1 Feedback and Celebration

- **Level up:** a victory sound and an on-screen party-popper fanfare.
- **Colour unlock:** a victory sound added to the existing cloud reveal.
- **Purchases:** a positive confirmation sound and particle effect for every shop purchase, with a stronger "unlocked" moment for a new Roomba.
- **Pop streams:** each pickup sends a stream of particles from the pop's position on screen to the backpack bar. Pops off screen stream in from the nearest edge; very distant pickups show no stream.

### 4.2 Roomba Station

The Roomba computers become a station. Walking up to it opens a panel showing how many Roombas you own, a buy button, and the upgrades for each colour. Upgrade levels show as a stepper: dots for the current level and the levels to come, with their cost.

### 4.3 Roomba Upgrades

- Upgrades are per colour: upgrading red Roombas does not carry over to yellow.
- Speed ranks remain, alongside mostly cosmetic upgrades, such as an emissive light band around the base in the colour of the pops that Roomba collects.
- Real Roomba models replace the V0 placeholders, with visible variants for upgrade levels.

### 4.4 Shop Zones

Every shop area, especially weather control, is clearly delineated, and shows what it is and what it does before the player reaches it.

### 4.5 UI Refinement

Fine-tuning of the HUD, upgrade cards, objective panel and menus from V0 playtest feedback.

### 4.6 Progression Balance

Rebalanced level curve, tank and backpack sizes, shop prices and colour unlock pace, based on V0 playtests.

### 4.7 Ascension

- V0's basic ascension (launch three purple tanks, reset, gain a perk) stays.
- The tree grows to at least 20 perks across branches, such as XP, pickup range and bonus pops, rain rate, Roomba speed and cap, and ability cooldowns.
- Run length and perk strength are balanced from V0 playtests, so each run is faster than the last without trivialising it.

### 4.8 Prototype Features

Features prototyped and switched off in V0 are refined and switched on.

## 5. User Interface

V0's HUD, upgrade cards, objective panel and menus, refined, plus the Roomba station panel, a refined ascension perk tree and on-screen celebration effects, built with the DCL UI component kit.

## 6. Controls

As V0. The Roomba station opens by walking up to it.

## 7. Art & Style

The full factory set dressing returns. Real Roomba models with upgrade variants and emissive bands. Clear floor and wall marking for each shop zone.

## Audience and Community

To be set by community-oriented design research with the Creator Program. V1 is the point to add community references once the audience is known.

## 8. Technical Notes

As V0. New on-screen effects and pop streams have a cap and a distance cutoff so they stay cheap on mobile; the fuller set dressing is checked against the triangle budget.

## 9. Roadmap

### V1

- **Scope:** a fuller ascension perk tree and run balance; celebration sounds and effects; pop streams to the backpack bar; the Roomba station panel; per-colour Roomba upgrades including emissive lights; real Roomba models; clearly delineated shop zones; UI refinement; progression balance; full set dressing; V0 prototype features switched on.
- **Tests:** whether celebrations make milestones feel bigger without becoming noisy; whether players invest in Roomba upgrades; whether new players understand the shop zones unaided; the balance of time to each colour unlock; and how quickly second and later runs go.

### Later (undecided)

Leaderboards, uses for spare tanks, and touch and gamepad aiming for Zoop.
