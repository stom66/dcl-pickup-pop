# Game states

Server-only match lifecycle. Full rules and extension points:
[Project structure → Match lifecycle](../../../docs/template/PROJECT_STRUCTURE.md#match-lifecycle).

- Extend [`gameState.ts`](gameState.ts). Do not rewrite [`gameStateManager.ts`](gameStateManager.ts) just to add round logic.
- Put phase behaviour in `state.lobby.ts`, `state.starting.ts`, `state.running.ts`, `state.ending.ts`.
- Each state declares `getNextStatus()` (may branch). There is no `CYCLE` array.
- Durations live in `GameSettings`. Timed phases set a wall-clock deadline with `scheduleNextState` / `scheduleNextStateAt`; the manager advances when `isDue` on a tick. Lobby is untimed.
- Override `onUpdate` for per-tick checks (win, abort, start condition). Do not call `setState` / `nextState` from `onEnter` or `onExit`; use `scheduleNextState(0)`.
- Clients read `SharedGameData.status`, `startTime`, and `phaseEndsAt`. They do not advance the machine.
- To add a phase: `GameStatus` value, `GameState` subclass, manager map entry.
- `state.ending.ts` calls `PlayerSessionManager.checkpoint()` on enter. That is the "game complete" save for per-player data. Keep it when you rewrite the Ending phase.
