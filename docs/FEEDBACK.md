# Player feedback

Ask players what they think of oPop!, without interrupting them early or nagging them.
This page is the plan and the reference for how it works.

## What was asked for

From stom, 2026-12-23:

- Integrate Decentraland's feedback module.
- After about 5 minutes of actual play, first ask "do you want to give feedback?". If not, fine.
- A feedback button at the top right that opens it at any time.

## Flow

1. The client counts seconds of play. A second counts only if the player has moved in the last 30 seconds.
2. At 5 minutes it waits for a clear screen: no letter, cinematic, reward, rest prompt, upgrade cards, menu or
   ascension panel. The first playtime gift also lands at 5 minutes, so the prompt follows it.
3. The prompt asks whether they want to give feedback. **Skip** closes it. **Give feedback** goes straight to the questions.
4. Once answered, either way, that player is never prompted again. This is saved as `feedbackPromptEnabled` in their
   preferences. Leaving without answering means they are asked again on a later visit.
5. The panel opens in the middle of the screen, in front of the HUD. Rewards, the rest prompt, upgrade cards and
   milestone toasts wait until it closes.
6. The **FEEDBACK** button opens the questions directly, whatever they answered before. Using it also turns the prompt off.

## Questions

| Id | Question | Answer |
|---|---|---|
| `popLoop` | How enjoyable is collecting pops and filling the tanks? | 1-5, optional comment |
| `nextStep` | How clear is what to do next? | 1-5, optional comment |
| `anythingElse` | Is there anything you would change, add or fix? | Text only |

Each one can be skipped. Once live, do not reword a question under the same id: give the new wording a new id.

## Defaults chosen, not dictated

The wording and choice of questions, the once-per-player rule, the 30 second idle cut-off, and the button skipping the
"do you want to" step.

## Where things are

- `src/client/playerFeedback.ts` - play timer, when to prompt, what the button does
- `src/client/ui/layouts/ui.feedback.tsx` - the button
- `src/scene-feedback/questions.ts` - prompt text and questions. Ours to edit
- `src/scene-feedback/lib/`, `assets/scene-feedback/` - the module, copied from
  [sdk7-test-scenes](https://github.com/decentraland/sdk7-test-scenes/tree/82a5b505160cb0504d57e486a62ed6a5494a6440/scenes/0,-1-scene-feedback)
  at commit `82a5b50`. To update, replace both folders, keep `questions.ts`, and redo the change below

One file in `lib/` is changed, `client/ui.tsx`: the panel is centred instead of bottom right, its renderer has a `zIndex`
so the HUD cannot cover it, and desktop text boxes are as tall as their wrapped text.

The rest of `lib/` stays as it came so it can be updated, so it does not follow this project's conventions: it draws its own panel
rather than using the UI kit, names its messages `feedbackSubmit` and `feedbackSaved`, and sets its own write validator
on its heartbeat component. That validator accepts only the server, the same rule as `writeGuard.ts`.

## Reading the answers

The server saves CSV files named `scene-feedback-<part>-<time>-<random>.csv` in Scene Storage, up to a minute after an
answer. In Creator Hub: Manage, the world's menu, View Storage. Each row holds the player's wallet address.

The `trigger` column says where a row came from: `played-5-min` (the prompt), `feedback-button`, or `debug` (Debug > UI
tests, ignore these). Rows with `questionId` `intro` record `accepted`, `declined`, or `enrolled` (used the button).
