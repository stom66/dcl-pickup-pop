---
name: auth-template-messaging
description: Adds client-to-server requests and server-to-client notifications in this authoritative-server template. Use when adding net messages, message handlers, or client/server event-bus events.
---

# Template messaging

## Net messages

Define contracts in `src/shared/net.ts` and payload types in `src/shared/types/shared-types.ts`.

- Client → server: `REQUEST_*`
- Server → client: `NOTIFY_*`
- Name broad-to-narrow so related names sort together: `REQUEST_GAME_START`, `REQUEST_GAME_STOP`, `REQUEST_PLAYER_SCORE_CHANGE`
- Leave a blank line between domains (game, player, net) in the enum

Do not send a notification that only repeats a component the server already synced. Synced components are for state, which a late joiner must also receive. Messages are for one-off events and oversized data.

## Adding a notification

1. Add the `MessageType` and declare its schema with `notifySchema({ ... })`, which adds `sentAt`.
2. Send from `src/server/serverMessaging.ts` with `net.send(type, stampSentAt({ ... }))`.
3. Handle in `src/client/clientHandler.ts`. Start the handler with `syncClock(data)`.

`getMessagePayloadSizeBytes(type, payload)` in `net.ts` returns a message's wire size. It is not called by default. Use it to check a large payload while developing.

## Adding a request

1. Add the `MessageType` and `Schemas.Map` payload.
2. Send from `src/client/clientMessaging.ts`.
3. Handle in `src/server/serverHandler.ts`.
4. Trust only `context.from` for identity.
5. Validate the payload, then mutate authoritative state on the server.

The shipped `REQUEST_PLAYER_SCORE_CHANGE` is the pattern. The handler has a project hook where real games must authenticate that the change was earned.

Gate debug-only requests with `assertDebugRequest`. It allows them in development, and outside development only from wallets in `src/shared/data/admins.ts`.

## Runtime-local events

`ClientEvents` and `ServerEvents` are separate in-memory buses. Matching names are allowed (`PLAYER_SCENE_ENTER` / `PLAYER_SCENE_LEAVE`) but they do not cross the network.

Client enter/leave payloads include `isLocalPlayer`, computed once from normalized `userId` (never ECS entity equality).
