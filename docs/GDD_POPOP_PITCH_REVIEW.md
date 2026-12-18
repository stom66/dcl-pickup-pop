# Popop pitch review (V0 and V1)

Review of [GDD_POPOP_V0.md](GDD_POPOP_V0.md) and [GDD_POPOP_V1.md](GDD_POPOP_V1.md) with the repo's `dcl-gdd` skill (review lens, preflight and pressure tests), 2026-12-14. Audience and comparables are skipped: the audience comes from Bay's community-oriented design research. No totals and no predicted verdict, as the skill asks. Each finding says what is weak, why it matters, and a possible fix; the fixes are suggestions, not decisions.

The pitches follow the Kaiju V0 layout (signed off before), not the skill's Creator Success template, so the template's mechanical word-count check does not apply. Where the template asks for something the Kaiju layout has no slot for, that is noted below.

## Status by review area

| Area | Status | Why |
|---|---|---|
| Player promise & Decentraland fit | Follow-up | No single one-line promise. The concept is clear across four bullets, but a reviewer cannot repeat it from memory. |
| Immediate comprehension | Follow-up | Spawn faces north into the hall toward the tanks with red rain in view, which should show the verb. Untested: whether players start collecting within 5 s and know the goal by 10 s. |
| Core gameplay & repeatability | Clear | Five verbs (collect, bank, launch, spend, unlock). Freshness at repetition 10 comes from new colours and visible growth, but the pitch never says so in one place. |
| Progression & return | Follow-up (the heaviest area) | Persistence is strong, but neither pitch names a Day-1 reason to come back. |
| Intentional social play | Follow-up | Solo play is worthwhile. Others improve it in one concrete way only (shared weather). |
| Social continuity | Follow-up | Nothing one player does changes another player's next session. |
| Audience | Skipped | Pending Bay's research. |
| Mobile readiness | Follow-up | Zoop has no touch aiming; performance risk is named with a plan. |
| V1 scope | Follow-up | Plausible and mostly polish, but no risk and fallback named. |
| Evidence | Follow-up | No link to the deployed build or playtest notes. |

## Findings

### 1. No one-line promise
The skill wants a promise of 25 words or fewer: a role, a verb, a goal and one strange thing. *Suggestion (mine):* "Vacuum up rainbow rain in a giant factory, fill colour tanks and blast them through the roof to unlock the next colour." Could open High Concept in both pitches.

### 2. Return reason is implied, not stated
Both pitches say "progress is saved", which the skill treats as a mechanism, not a reason. The real hooks already in the game are: the next colour part-way done ("2 of 3 orange tanks sent"), a half-full tank, and the next ability the pack can almost afford. Naming two of these as the reasons to return would lift this area without any new feature. A stronger hook would need a design choice, for example Roombas that keep collecting into the pack while the owner is away, or a daily weather event. Those are options, not recommendations.

*Update 2026-12-15:* ascension (in V0) now gives long-term players a concrete reason to return: a perk to spend and a faster next run. It does not cover a new player's first return, so naming the near-term hooks above still helps.

### 3. Social play is thin
Others' pickups and Roombas are visible, and one player's weather boost rains on everyone. Two issues:
- **A cost from other players.** When someone further along is present, rain is split across more colours, so a red-only player gets fewer red pops (already an open question in `TODO_HUMANS.md`). A reviewer may read this as other players making your game worse. Worth deciding before submission.
- **No continuity.** Nothing a player does carries into someone else's next visit. Cheap options: credit the buyer on weather ("stom boosted the rain!"), or a hall-wide goal everyone's launches feed.

### 4. "Roomba" is a trademark
"Roomba" is iRobot's registered trademark, and it appears throughout both pitches and in the game's shop signs. The skill's IP check flags names like this. Consider an in-game name of your own (for example "Pop-bots") and keep "Roomba" only in internal notes. Also: the World's scene title is still "Prototype: Pickup Pop", which does not match the "Popop" name in the pitch.

### 5. Mobile gaps
Every verb works by walking, tapping or clicking, except Zoop (hold F, left click). The pitch should say how Zoop works on touch, or say it is desktop-only in V0. Also from `TODO_HUMANS.md`: the floor chevrons use Font Awesome and Dynapuff, which the mobile app does not draw, so new players on mobile may get no guidance arrows.

### 6. V1 has no named risk or fallback
The likeliest risk is the Roomba models and their upgrade variants (art). A fallback such as "kit-built variants from the existing parts" would answer it in one line.

### 7. No evidence link
Adding the deployed World and a line on what has been playtested would help. The pitch can honestly say most systems are built but unplaytested.

### 8. Template slots the Kaiju layout lacks
Not required for this format, but a reviewer using the skill's template would look for: a 3-bullet How to Play, a first-minute walkthrough, exactly two return hooks, touch mapping, and a cut list. Findings 2, 5 and 6 cover the ones that matter most.

## What passed
- The loop is concrete and fully built; nothing in V0 depends on unspecified later features.
- V0 and V1 split cleanly: V1 is refinement, not new loops.
- The biggest performance risk (thousands of pops on screen) is named with a plan.
- Solo play stands on its own, with no waiting or queues.
