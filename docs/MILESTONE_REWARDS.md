# Milestone rewards

Readable copy of the payouts. Edit the live amounts in `MILESTONE_REWARDS` in `src/shared/milestones.ts`. The **Reward** column here matches that table. Each amount is pops paid into the backpack.

**Now** is the old formula payout (`round(50 + 150 × log10(target))`), kept so a change is easy to spot. Collect pops 100 pays 50, and Collect pops 1,000 pays 200.

Pops go into the backpack in the player's newest unlocked colour. If the backpack cannot take the full amount, leftover pops are dropped today.

Ids match `MILESTONES` in `src/shared/milestones.ts`. Do not rename an id that has shipped.

## Collect pops

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `pops_100` | 100 Pops | 100 | 350 | 50 |
| `pops_1000` | 1K Pops | 1,000 | 500 | 200 |
| `pops_2500` | 2.5K Pops | 2,500 | 560 | 400 |
| `pops_5000` | 5K Pops | 5,000 | 605 | 600 |
| `pops_10000` | 10K Pops | 10,000 | 650 | 1,000 |
| `pops_25000` | 25K Pops | 25,000 | 710 | 2,000 |
| `pops_50000` | 50K Pops | 50,000 | 755 | 2,500 |
| `pops_100000` | 100K Pops | 100,000 | 800 | 5,000 |
| `pops_250000` | 250K Pops | 250,000 | 860 | 12,500 |
| `pops_500000` | 500K Pops | 500,000 | 905 | 20,000 |
| `pops_1000000` | 1M Pops | 1,000,000 | 950 | 50,000 |
| `pops_2500000` | 2.5M Pops | 2,500,000 | 1,010 | 75,000 |
| `pops_5000000` | 5M Pops | 5,000,000 | 1,055 | 100,000 |
| `pops_7500000` | 7.5M Pops | 7,500,000 | 1,081 | 110,000 |
| `pops_10000000` | 10M Pops | 10,000,000 | 1,100 | 125,000 |
| `pops_15000000` | 15M Pops | 15,000,000 | 1,126 | 140,000 |
| `pops_20000000` | 20M Pops | 20,000,000 | 1,145 | 150,000 |

## Rainbow pops

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `rainbow_1` | Over the Rainbow | 1 | 50 | 100 |
| `rainbow_10` | 10 Rainbow Pops | 10 | — | 1,000 |
| `rainbow_100` | 100 Rainbow Pops | 100 | 350 | 10,000 |
| `rainbow_1000` | 1K Rainbow Pops | 1,000 | 500 | 25,000 |
| `rainbow_10000` | 10K Rainbow Pops | 10,000 | 650 | 50,000 |

## Golden pops

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `golden_3` | 3 Golden Pops | 3 | 122 | 500 |
| `golden_5` | 5 Golden Pops | 5 | 155 | 1,000 |
| `golden_10` | 10 Golden Pops | 10 | 200 | 2,500 |
| `golden_25` | 25 Golden Pops | 25 | 260 | 5,000 |

## Lucky pops

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `lucky_3` | 3 Lucky Pops | 3 | 122 | 500 |
| `lucky_5` | 5 Lucky Pops | 5 | 155 | 1,000 |
| `lucky_10` | 10 Lucky Pops | 10 | 200 | 2,500 |
| `lucky_25` | 25 Lucky Pops | 25 | 260 | 5,000 |

## Colour tanks

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `tank_red` | Red Tank | 1 | 50 | 50 |
| `tank_orange` | Orange Tank | 1 | 50 | 50 |
| `tank_yellow` | Yellow Tank | 1 | 50 | 50 |
| `tank_green` | Green Tank | 1 | 50 | 50 |
| `tank_blue` | Blue Tank | 1 | 50 | 50 |
| `tank_purple` | Purple Tank | 1 | 50 | 50 |

## Tanks banked

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `tanks_10` | 10 Tanks | 10 | 200 | 500 |
| `tanks_50` | 50 Tanks | 50 | 305 | 5,000 |
| `tanks_100` | 100 Tanks | 100 | 350 | 10,000 |
| `tanks_500` | 500 Tanks | 500 | 455 | 25,000 |
| `tanks_1000` | 1K Tanks | 1,000 | 500 | 50,000 |

## Roombas

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `roombas_1` | Robot Helper | 1 | 50 | 100 |
| `roombas_10` | 10 Roombas | 10 | 200 | 1,000 |
| `roombas_50` | 50 Roombas | 50 | 305 | 25,000 |
| `roomba_sold_1` | Trade In | 1 | 50 | 1,000 |

## Kick Roombas

Counts kicks of other players' Roombas. A player cannot kick their own.

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `roomba_kick_1` | First Kick | 1 | 50 | 100 |
| `roomba_kick_10` | 10 Kicks | 10 | 200 | 500 |
| `roomba_kick_25` | 25 Kicks | 25 | 260 | 1,500 |
| `roomba_kick_100` | 100 Kicks | 100 | 350 | 5,000 |
| `roomba_kick_500` | 500 Kicks | 500 | 455 | 15,000 |

## Ascensions

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `ascend_1` | Ascended | 1 | 50 | 50 |
| `ascend_3` | 3 Ascensions | 3 | 122 | 122 |
| `ascend_5` | 5 Ascensions | 5 | 155 | 155 |
| `ascend_10` | 10 Ascensions | 10 | 200 | 200 |
| `ascend_25` | 25 Ascensions | 25 | 260 | 260 |

## Levels

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `level_5` | Level 5 | 5 | 155 | 155 |
| `level_10` | Level 10 | 10 | 200 | 200 |
| `level_25` | Level 25 | 25 | 260 | 260 |
| `level_50` | Level 50 | 50 | 305 | 305 |
| `level_100` | Level 100 | 100 | 350 | 350 |

## Play time

Hour targets are stored as seconds (`3,600`, `18,000`, `86,400`, `360,000`), which is why the current formula pays more than a plain hour count would.

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `hours_3600` | 1 Hour | 1 h | 583 | 583 |
| `hours_18000` | 5 Hours | 5 h | 688 | 688 |
| `hours_86400` | 24 Hours | 24 h | 790 | 790 |
| `hours_360000` | 100 Hours | 100 h | 883 | 883 |

## Visits

| Id | Milestone | Target | Now | Reward |
|---|---|---:|---:|---:|
| `visits_5` | 5 Visits | 5 | 155 | 155 |
| `visits_25` | 25 Visits | 25 | 260 | 260 |
| `visits_100` | 100 Visits | 100 | 350 | 350 |

## Totals

| | Now | Reward |
|---|---:|---:|
| All 66 milestones | 26,982 | 1,043,116 |

`rainbow_10` is in the rewards table, and there is no matching milestone on the wall yet.
