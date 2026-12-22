# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
pnpm install          # Install dependencies
pnpm build            # Build all packages (required before first run)
pnpm dev              # Start server (port 3001) and client (port 5173) in parallel
pnpm test             # Run all tests
pnpm knip             # Report unused files, exports, and dependencies (monorepo-wide)

# Package-specific commands
pnpm --filter @spades/shared build    # Build shared package only
pnpm --filter @spades/server dev      # Run server only
pnpm --filter @spades/client dev      # Run client only

# Run specific test file
pnpm --filter @spades/shared test src/__tests__/deck.test.ts
```

### Dead-Code Detection (knip)

`pnpm knip` finds unused files, exports, and dependencies across the whole module graph. This catches a class of dead code that **neither ESLint nor `tsc` can**: `@typescript-eslint/no-unused-vars` is file-scoped (an `export`ed symbol or a public class method is "used" by definition, since something _could_ import it), and TypeScript's `noUnusedLocals`/`noUnusedParameters` are likewise file-local and never flag exports. Knip walks importers across packages, so a never-imported export is reported.

- **Config**: `knip.json` at the root, intentionally just `{ "$schema": ... }`. Workspaces, entry points (app `main.tsx`/`index.ts`, test files, `playwright.config.ts`), and plugins (vite, vitest, playwright, eslint) are all **auto-detected** — keep the config minimal; knip emits "Remove redundant entry pattern" hints if you over-specify.
- **`ignoreExportsUsedInFile` is deliberately left off.** Knip therefore flags any `export` that no _other_ module imports, even one used within its own file — the correct fix is to drop the `export` keyword (the symbol stays, now module-private). This is the right policy for a single-consumer repo: there's no external API to preserve, so "exported" should mean "actually imported elsewhere." TypeScript permits this even for a type referenced by an exported signature (e.g. `PartnerStats` inside the exported `PlayerStats`): without `isolatedDeclarations`, `tsc` inlines the private type into the emitted `.d.ts`, so the build stays clean.
- **Caveat unrelated to the above:** an export imported _only_ by its own unit test is a cross-file import, so knip counts it as used and will **not** flag it. That blind spot is inherent to knip treating test files as consumers — it must still be caught by review, regardless of config.
- The baseline is green; a non-zero `pnpm knip` in CI means genuinely unreachable code (or a newly-redundant `export`) was added.

### Unit Tests (vitest) — dist exclusion

Each node package's tsconfig has `"include": ["src/**/*"]`, so `tsc` compiles `src/__tests__` into `dist/` alongside the app code. Vitest's default include pattern matches those compiled `*.test.js` copies, which silently ran every unit test **twice** — and worse, a compiled test whose source file was later deleted keeps running (and failing) from `dist/` until a manual clean, since `tsc` never removes stale outputs. Every node package (`shared`, `mods`, `server`) therefore has a `vitest.config.ts` with `exclude: [...configDefaults.exclude, '**/dist/**']` — keep that in any new package's config. The client is unaffected (its `dist` is a Vite bundle with no test files). If tests fail from a `dist/` path anyway, the fix is `rm -rf <pkg>/dist && pnpm build`.

## Architecture

This is a real-time multiplayer Spades card game using a pnpm monorepo with TypeScript throughout.

### Packages

- **packages/shared** (`@spades/shared`): Core game logic, types, validation, and state machine. Shared between server and client.
- **packages/mods** (`@spades/mods`): Rule mods and theme mods. Extensible via hook system. Currently active: anti-eleven mod. Reference examples (inactive): suicide-spades, joker-spades.
- **apps/server** (`@spades/server`): Express + Socket.io server. Manages rooms, sessions, and authoritative game state.
- **apps/client** (`@spades/client`): React + Vite + Zustand client with Socket.io connection.

### Key Design Patterns

**Server-Authoritative State**: All game logic runs on the server. Clients send intents (bid, play card), server validates and broadcasts state updates. Player hands are never sent to other players.

**Hand Tracking** (`apps/server/src/game/game-instance.ts`): The state machine is the single source of truth for player hands via `GameState.players[].hand`. `getPlayerHand()` reads directly from the state. `toClientState()` only exposes `cardCount` (not the cards themselves) to prevent cheating. Private hands are sent to individual clients via the `game:cards-dealt` socket event.

**State Machine** (`packages/shared/src/state-machine/game-machine.ts`): Game phases flow: `waiting` → `ready` → `dealing` → `bidding` → `playing` ↔ `trick-end` → `round-end` → `game-end`. All state transitions go through `processAction()`.

**Session Management**: 6-character room codes for joining. Session tokens stored in `sessionStorage` (per-tab) enable reconnection during games with 5-minute grace period.

**Reconnection Flow** (`apps/client/src/hooks/use-game.ts`, `apps/client/src/socket/socket-context.tsx`): The client emits `player:reconnect` (with sessionToken + roomId) from a handler bound directly to Socket.io's `'connect'` event — **not** from a `useEffect` gated on the SocketContext's `connected` boolean. React state can batch fast disconnect/reconnect transitions, so a brief blip can produce a `'connect'`-then-`'connect'` sequence where `connected` never observably flips to false — a `useEffect([connected])` would skip the emit, leaving the new server-side socket with no session attached. Subsequent actions then fail with `SESSION_NOT_FOUND`, and the only recovery is for a teammate to click "Replace." Always bind reconnection-critical logic to the underlying socket events, not to React-mirrored state. When debugging reconnection issues, the server log line `[reconnect] attempt …` (in `handleReconnect`) is the ground truth — its absence following a `[session] marking disconnected` means the client never tried to reconnect. The server's `'disconnect'` handler logs the Socket.io `reason` (`"ping timeout"`, `"transport close"`, `"transport error"`, `"client namespace disconnect"`, etc.), which distinguishes server-side ping timeouts from client-initiated closes.

**The client never expires a saved session on its own.** Until 2026-12, `loadSession()` dropped any entry more than 30 minutes past its `timestamp`. That timestamp was written only at create/join/`reconnect:success`, so it measured time since _joining_, not since the last activity. As a result, any game that ran past 30 minutes could no longer recover from a blip: the first one after that point deleted the entry and logged `reconnect-skip reason=no-saved-session`, the table kept rendering from the store, and the next bid hit `SESSION_NOT_FOUND`. The signature in the Render logs is a `reconnect-skip` on a mid-game socket, with **no** `[reconnect] attempt` line, followed by `[session] lookup FAILED`. Staleness is the server's call: `handleReconnect` answers every stale case with `reconnect:failed`, which clears the entry. Don't reintroduce a client TTL. `emitReconnect` and the debug relay go through `currentSession()`, which falls back to the store's `roomId`/`sessionToken` when storage has nothing, so a blip can't be stranded by storage alone. `[client ????????…]` means only that the breadcrumb carried no token (`handleClientDebug` substitutes it), and most such lines are expected. Every socket that connects in the lobby before joining sends one, and so does every socket after "Play Again" or a kick clears the session. Only a `????????` breadcrumb from a socket whose player is seated is suspicious. Since the fallback, that means storage **and** the store were both empty. To tell the cases apart, correlate the `socket=` id with the `[session] created … socket=` lines: a socket that never had a session is a pre-join line.

**Reload vs. blip reconnects** (issue #299): there are two flavors of reconnect and they need different things from the server. A **socket blip** keeps the page alive, so the Zustand store still holds `roomId`/`myPosition`/`sessionToken` from the original `room:joined`. A full page **reload** starts the store empty and `room:joined` never fires again, so `reconnect:success` is the only chance to rebuild the session identity — it therefore carries `roomId` and `position` alongside `state`/`hand`, and the client's handler calls `setSession()` with them (`sessionToken` comes from `loadSession()`, since sessionStorage is what survived). Without that, `App.tsx`'s `!roomId || !gameState` gate keeps rendering the lobby even though the server successfully reattached the seat. Because the server now promises a `position`, `handleReconnect` resolves the seat player **before** mutating anything and fails with `reconnect:failed` if the session outlived its seat.

The store's `restoringSession` flag exists only for the reload case: it's seeded synchronously at store-creation time from `loadSession() !== null` (before React's first render, so no effect-ordering race) and gates a "Rejoining game…" screen, otherwise the lobby flashes between `connected` flipping true and `reconnect:success` landing. It is cleared by the `reconnect:success` / `reconnect:failed` handlers, by the no-saved-session branch of `emitReconnect`, and by a 10s fallback timer (a malformed payload comes back as a generic `error`, not `reconnect:failed`, and must not strand the player). It is deliberately **not** in `initialState` — `reset()` means "leave the room" and those callers also `clearSession()`. Note this forced the `SESSION_KEY`/`saveSession`/`loadSession` block to move **above** `create<GameStore>()` in `game-store.ts`: `loadSession` is hoisted but `SESSION_KEY` is a `const`, so calling it during store creation from below would hit the TDZ.

Both flavors have E2E coverage in `e2e/tests/reconnect.spec.ts` — `blipConnection()` (via the dev-only `__blipSocket()`) for the narrow reveal-decision case, `reloadAndReconnect()` (via `page.reload()`) for the store-rebuild case. The reload helper arms `waitForEvent('console')` **before** calling `reload()`; console listeners survive navigation, and no reconnect has happened earlier in those tests, so there's no stale message to match and no gap for a fast reconnect to slip through.

**Client→Server Debug Relay** (`apps/client/src/socket/debug.ts`, `handleClientDebug` in `handler.ts`): Browser-side reconnect breadcrumbs (`connect`/`disconnect`/`reconnect-attempt`/`reconnect-success`/`reconnect-error`/`reconnect-failed` from socket-context, `reconnect-emit`/`reconnect-skip` from use-game) are relayed to the server via the `client:debug` event and logged as `[client <token8>…] <event> room=… reason=… socket=…` — so a phone's reconnect failures are visible in the Render logs, correlated by `sessionToken` with the existing `[reconnect]`/`[session]` lines. The server handler is deliberately **inert**: log-only, no state mutation, shape-coerces every field (never throws on a malformed payload), and rate-caps at 20 events/sec per socket via a `WeakMap` token bucket. Default on; set `DEBUG_CLIENT_RELAY='false'` to silence in production. Breadcrumbs that occur while the socket is _disconnected_ (e.g. `disconnect`, `reconnect-failed`) can't be emitted live, so `emitDebug` buffers them in `sessionStorage` (`spades_debug_buffer`, bounded to 50) and `flushDebugBuffer` drains them on the next `connect` — this is what captures the terminal "client silently vanished" cases. `emitDebug` always mirrors to `console.log` too, so local dev keeps identical breadcrumbs.

**Card Reveal Semantics** (`apps/client/src/store/game-store.ts:setHand`): The client's `setHand` action resets `cardsRevealed: false` as a side effect — that's correct for normal round dealing (player should click "See Cards" or "Bid Blind Nil" each round), but it means any logic that wants to reveal cards after a `game:cards-dealt` must do so in the same handler, _not_ via `setTimeout` or a separate handler. Inter-event ordering on the wire isn't reliable (especially on Socket.io polling transport, where successive emits can land in separate JS tasks), so anything that schedules a reveal "after the next setHand" via timers will race. For mid-game seat replacement **and** mid-game reconnect, the server sets `autoReveal: true` on the `game:cards-dealt` / `reconnect:success` payload whenever the seat has no See Cards / Bid Blind Nil decision left to make — i.e. past bidding entirely, or still bidding but the seat has already passed the decision point this round. Both paths go through the shared `computeAutoReveal()` helper in `handler.ts` so their decisions cannot drift (issue #230 was the reconnect path revealing unconditionally). That "passed the decision point" state is tracked server-side as `Player.hasViewedCards`, set by either a `PLAYER_VIEW_CARDS` action (fired from the client's `game:see-cards` socket event whenever the local `revealCards` runs) or a `MAKE_BID` action (any bid commits past the decision). It resets per round in `handleStartNextRound` and is not exposed in `ClientGameState`. The client honors `autoReveal` inline with `setHand` so both state changes commit atomically. Server logs the capture (`[seat] see-cards recorded …`) and the resulting decisions (`[seat] cards-dealt … hasViewedCards=… autoReveal=…`, `[reconnect] SUCCESS … hasViewedCards=… autoReveal=…`) so the input and output of the autoReveal decision can be correlated when debugging. Regression coverage: `apps/server/src/__tests__/reconnect-auto-reveal.test.ts` (socket round-trip) and `e2e/tests/reconnect.spec.ts`.

**`game:see-cards` is unreliable — the client re-asserts it via `viewedRound`.** `hasViewedCards` above is captured by a fire-and-forget event, and there are two ordinary ways for it to never land, both of which used to hand a reconnecting player a face-down hand plus a Bid Blind Nil they had already forfeited (reported after #298 made the reveal conditional; before that the unconditional reveal masked it):

1. **Lost on a half-open socket.** A phone that drops off the network keeps a socket that looks writable; the click's packet goes nowhere and socket.io only notices at the ~45s ping timeout. The emit isn't in the send buffer (it was already handed to the transport), so it is gone for good.
2. **Flushed ahead of the session.** Packets buffered while offline are re-sent on reconnect by `socket.emitBuffered()`, which runs **before** `emitReserved("connect")` — i.e. before the `'connect'` listener in `use-game.ts` emits `player:reconnect`. So a See Cards click made around the disconnect reaches `handleSeeCards` on a socket that has no session attached yet. (This is a general hazard for _any_ buffered client event, not just this one — `game:bid` and `game:play-card` would be dropped the same way. Only the reveal decision is recovered today.)

The fix makes the client the backup source of truth: `revealCards` persists `{roomId, roundNumber}` to `sessionStorage` (`spades_viewed_round`, so it survives a reload — the case where the store is gone _and_ the event was most likely lost), and `player:reconnect` carries it as `viewedRound`. `handleReconnect` applies it via `viewCards()` **only** when it names the round actually in progress, and only ever to _set_ the flag — a client can't clear a decision the server already recorded, so the worst a forged payload achieves is forfeiting the sender's own Blind Nil. Applying it (rather than just answering `autoReveal: true` once) also means a later reconnect or Replace into that seat sees the decision. The `[reconnect] SUCCESS` log carries `round=… viewedRound=…(applied)` for correlation. Correspondingly, `handleSeeCards` no longer answers a sessionless caller with a client-facing `SESSION_NOT_FOUND` error — that's case 2, which now self-heals, and the toast fired in the middle of an otherwise clean reconnect.

**Completed-trick display is client-timed** (`TrickArea.tsx`, `trick-display-logic.ts`). The server pauses 1500ms between the "four cards" (`trick-end`) and "table cleared" state updates, but that pause measures nothing on a lagging client: a stalled socket flushing, or long-polling packing both packets into one response, delivers them back-to-back. When both land in one task React batches them into a **single render**, so `TrickArea` saw plays go 3 → 0 and the 4th card was never drawn at all (reported from an iPad on Safari, 2026-12). Two pieces fix it, and both are needed:

- `ClientGameState.currentRound.lastTrick` (plays, lead suit, winner, 1-based `trickNumber`) rides in **every** state update. During `trick-end` it is the trick on the table; after collection it is the trick just swept; it resets to `null` with each new round. The cleared-table update therefore still carries all four cards.
- `TrickArea` starts a hold of `TRICK_HOLD_MS` whenever the `lastTrick` key (`round:trickNumber`) changes, timed from when **this client** learned of it, then plays the `TRICK_COLLECT_MS` sweep. It keys on `lastTrick`, never on observing four live plays, which is precisely the observation that can be skipped. A next lead that arrives during the hold waits. `onCollectingChange` covers both hold and sweep, so the hand stays locked through them. On mount (including reload), a trick is held only if it is still on the table (`trick-end`); otherwise every remount would flash a stale trick.
- Rotations, sluffs and React keys are keyed `${trickKey}/${playerId}`, not by player alone. A held trick and the next lead can be on screen in consecutive renders, and a player-only key let the new lead inherit the old card's spin and sluff placement. Sluff detection for a held trick is pointed at the held plays and lead suit, since `currentTrick` may already be empty.
- Breadcrumbs relayed to the server log: `trick-end-skipped reason=<round:trick>` means the `trick-end` state was never rendered at all (the bug's exact signature), and `trick-end-compressed reason=<ms>` means it lasted under half the server's pause. Grep Render for these before blaming a player's device.
- The "Last trick" button (`last-trick-toggle`) sits in `GameTable`'s top bar under the score-progression button, so `GameTable` owns the `reviewing` state and passes it into `TrickArea`. The button is enabled only while the phase is `playing`, a `lastTrick` exists and nothing is held or sweeping (`isCollecting`). `TrickArea` closes the review via `onReviewingChange(false)` after `TRICK_REVIEW_MS`, when a hold starts, or when a live card arrives, so it can never hide a play. The last two run in effects, not in the render-phase adjustment beside them, because React forbids updating a parent's state during a child's render. The review is drawn as a separate layer over the table, with the live cards kept mounted underneath under `visibility: hidden`. Rendering it in place of the live cards gave them different React keys, so closing the review remounted them and replayed their slide-in. The regression test tags the live card's DOM node and checks the tag survives. The client no longer listens to `game:trick-won`; the server still emits it.

**Returning to the lobby must `clearSession()`** (`returnToLobby` in `App.tsx` → `leaveGameSession` in `game-store.ts`). "Play Again" and the kicked-for-idle "Return to Lobby" both navigate to a fresh page, and `sessionStorage` survives that — so leaving the session in place reconnects straight back into the game just left. Since #332 `reconnect:success` restores `roomId`/`position`, which renders the table of an already-finished game instead of the lobby. Before #332 the same code reached the lobby only by accident (a reconnect couldn't rebuild enough state to render anything), which is why the omission went unnoticed. The shared `leaveToLobby(to)` helper navigates rather than reloading in place, and the two callers want opposite destinations: "Play Again" leaves a _finished_ game and goes to `/`, so a `/room/:id` URL doesn't re-prefill a dead room code, while a kicked-for-idle player's game is **still live** and their seat is open — that caller passes `/room/<roomId>` so the prefilled code stays their fast path back in via Replace.

**Idle Player Kick** (`apps/server/src/rooms/idle-timer.ts`): A 2-minute idle timer runs server-side during each player's turn (bidding/playing phases). The server tracks `turnStartedAt` per room and exposes it in `ClientGameState`. Clients compute countdowns locally. After 2 minutes, other players can kick the idle player via `player:kick-idle` → the server validates, notifies the kicked player with `player:kicked-for-idle`, disconnects their socket, and opens the seat for replacement (reuses the existing Replace flow). The `syncIdleTimer(room)` helper in `handler.ts` must be called after every action that changes the turn or phase.

**AI Calls** (`apps/server/src/ai/claude-service.ts`): team names and the post-game summary use Haiku (`MODEL_HAIKU`); bid advice uses Sonnet (`MODEL_SONNET`). CI never makes a real API call: `claude-service.test.ts` mocks the SDK and CI has no `ANTHROPIC_API_KEY`, so a model or SDK bump is only proven in production. **Check the thinking default on every model bump.** Newer models (Sonnet 5, Haiku 5.5) run adaptive thinking when `thinking` is omitted. Thinking tokens count against `max_tokens`, and the response can open with a `thinking` block, so an answer read as `content[0]` or a small token cap degrades silently to `null` rather than throwing. All three calls therefore pass `thinking: { type: 'disabled' }`, and text is read by block type (`firstText()`). Disabling thinking 400s at effort `xhigh`/`max`, so don't raise effort without revisiting this. Newer tokenizers also count the same text as ~30% more tokens, so scale `max_tokens` when bumping.

**Mod System**: Rule mods implement hooks (`onCalculateScore`, `onCalculateDisabledBids`, etc.) that intercept game events. Theme mods provide CSS variable definitions.

**Important Hook Semantics:**

- **`modifyConfig`**: Called **once** during room creation (`room-manager.ts:createRoom()`) to allow mods to declaratively modify game configuration (e.g., disable nil bids, change bag penalties). The modified config is passed to the `GameInstance` constructor and affects basic validation and game logic throughout the game.
- **`onCalculateDisabledBids`**: Called **once** per state update during bidding to pre-calculate which bids should be disabled for the current player. This hook should make any random decisions **once** and store them in `modState` for consistency. Subsequent calls should read from `modState` instead of re-randomizing.
- **Rule**: If you need randomness or state in bid restrictions, use `onCalculateDisabledBids` and store decisions in `modState`. Never call `Math.random()` in hooks that run multiple times per state update.
- **Which hook owns a `modState` mutation is decided by how often the hook runs, not by where the information is convenient.** `onCalculateDisabledBids` runs many times per turn (every `toClientState()` plus the `makeBid()` enforcement check), so it may only make **idempotent** writes — a flag, a cached decision, `chance = 0`. Anything cumulative (`+= 0.1`, a counter, an append) belongs in a once-per-round hook like `onRoundEnd`, which is called exactly once. Splitting a single mod rule across both hooks is fine and sometimes required; see the anti-eleven mod, whose odds-reset lives in the bid hook and odds-increment in `onRoundEnd`.
- **`onCalculateDisabledBids` cannot observe a completed set of four bids.** `getDisabledBids()` returns `[]` unless the phase is still `bidding` _and_ the player is the current bidder, and the phase leaves `bidding` the moment the 4th bid lands. So a mod reacting to the final table total must do it in `onRoundEnd` — during the 4th bidder's turn that bid does not exist yet, and the hook is never called again afterward.
- **A mod rule stated as "when X fires, do Y" must not be implemented as a check on a condition that X's own effect prevents.** The anti-eleven reset was written in `onRoundEnd` as "if the round totaled 11 and we fired, reset the odds" — but firing is exactly what stops the total from reaching 11, so the branch was unreachable and the odds never reset (they only ever climbed toward 100%). Its unit test passed because it hand-constructed the impossible state directly. When a hook's own effect changes the world the _next_ hook observes, test the sequence, not each hook in isolation.
- **Disabled bids are enforced server-side in `GameInstance.makeBid()`**, not just greyed out in the client's `BiddingPanel`. Both the enforcement check and `toClientState()` go through `GameInstance.getDisabledBids()`, which runs the hook chain and caches the decision in `modState` — so the buttons the client disables and the bids the server rejects come from the same computation. Don't add a second hook-invocation path.
- **The anti-11 trap rolls when the 4th bidder's turn starts, not when they click See Cards.** The first `getDisabledBids()` call with three bids on the table makes the decision, and that call comes from the `toClientState()` that builds the state update after the 3rd bid. The table-wide indicator (`ClientGameState.antiEleven`, drawn by `AntiElevenIndicator` under the Last Trick button) is computed **after** the disabled-bids block in `toClientState()` for exactly that reason: the same broadcast that rolls the trap reports it, with no extra event. Its odds come from the mod through `getAntiElevenStatus()`, so the server never reads the mod's private state shape. `fired` holds until `onRoundEnd` clears the decision. `chance` reads 0 after a firing, because firing spends the odds.

**Socket Input Hardening** (`apps/server/src/socket/handler.ts`): Socket.io does **not** catch exceptions thrown in event handlers — an uncaught throw propagates out of the emitter and kills the whole Node process. A bare `socket.emit('game:bid')` (no payload) used to crash the server via parameter destructuring. Every client-originated event must therefore be registered through the `safeOn()` wrapper (catches, logs, answers the sender with `INVALID_INPUT`), never with a raw `socket.on()`. Relatedly, the TypeScript types on `ClientToServerEvents` payloads are wire-level fiction: values must be runtime-validated before use. Existing guards to reuse: `isValidPosition()` (shared, `player.ts`) for seat positions (an out-of-range seat would deadlock the 0–3 turn rotation), `Number.isInteger` in `validateBid` for bids (NaN passes plain range comparisons and poisons scores into unfinishable games), `isValidCard()` for cards, `=== true` coercion for booleans. The regression suite `apps/server/src/__tests__/socket-handler-hardening.test.ts` fires malformed payloads at every client event — extend it when adding a new event.

### Socket Events

Client → Server: `room:create`, `room:join`, `room:ready`, `game:bid`, `game:play-card`, `game:see-cards`, `player:reconnect`, `player:kick-idle`, `client:debug`

Server → Client: `room:joined`, `game:state-update`, `game:cards-dealt`, `game:trick-won`, `game:round-end`, `player:kicked-for-idle`

### Important Files

- `packages/shared/src/types/` - All TypeScript types (Card, Player, GameState, Events, Mod)
- `packages/shared/src/game-logic/` - Deck, trick resolution, scoring, bidding rules
- `apps/server/src/socket/handler.ts` - All socket event handlers
- `apps/server/src/rooms/room-manager.ts` - Room and session management (includes modifyConfig hook invocation)
- `apps/server/src/rooms/idle-timer.ts` - Idle player kick timer (2-minute inactivity threshold)
- `apps/server/src/mods/mod-loader.ts` - Registers built-in mods (controls which mods are active)
- `apps/server/src/mods/hook-executor.ts` - Executes mod hooks in sequence
- `apps/server/src/db/game-results.ts` - Game result persistence and player stats queries
- `apps/client/src/hooks/use-game.ts` - Main client-side game hook

### Team Structure

- **Positions**: 0, 1, 2, 3 (clockwise from dealer's left)
- **Teams**: Positions 0 & 2 are `team1`, positions 1 & 3 are `team2`
- **Partners**: Use `getPartnerPosition(position)` helper which returns `(position + 2) % 4`
- **Bidding order**: Position 0 → 1 → 2 → 3 (partners alternate)

## Development Environment

### Dev Server Setup

The server uses **nodemon** (not `tsx watch`) for file watching in development. This choice is critical for proper process management:

**Why nodemon:**

- Properly forwards SIGINT/SIGTERM signals to child processes
- Waits for graceful shutdown before restarting on file changes
- Prevents orphaned Node.js processes when stopping with Ctrl+C
- More reliable when running under `pnpm --parallel`

**Graceful Shutdown:**
The server implements SIGINT/SIGTERM handlers (`apps/server/src/index.ts`) that:

- Immediately disconnect all Socket.io clients
- Close the HTTP server
- Exit within 100ms to prevent force-kill from process managers

**If you encounter EADDRINUSE errors:**

```bash
# Find and kill orphaned process on port 3001
lsof -ti :3001 | xargs kill
```

This typically happens if:

- The dev server was force-killed (kill -9) instead of Ctrl+C
- System crash or unexpected termination
- The graceful shutdown handler failed to complete

### Mobile Preview

Append `?mobile` to any URL to render the app inside a phone-shaped iframe on desktop:

```
http://localhost:5173/?mobile              # Lobby in compact mode
http://localhost:5173/room/ABC123?mobile   # Pre-fills room code
```

- **How it works**: `main.tsx` checks for `?mobile` and renders `MobilePreview` instead of `SocketProvider` + `App`. The component displays a phone frame (390×844) with an `<iframe>` that loads the same URL minus `?mobile`.
- **Why iframe**: `GameTable` uses `height: 100vh`, which resolves to the iframe's height. `useIsMobile()` naturally returns `true` inside the 390px-wide iframe — no hook changes needed.
- **Orientation toggle**: A toolbar button switches between portrait (390×844) and landscape (844×390). Landscape exercises the `height < 500` breakpoint. The iframe is not remounted, so game state is preserved.
- **No socket leak**: The parent page never renders `SocketProvider`, so no extra connection is created.

## Client Architecture Details

### Routing

- **No React Router** - Uses manual URL parsing in `App.tsx`
- Pattern: `window.location.pathname.match(/pattern/)`
- Server has SPA fallback (`apps/server/src/index.ts:55`) - all non-API routes serve `index.html`
- **Existing URL routes**:
  - `/room/:id` - Pre-fills room code on join screen (e.g., `/room/ABC123`)
  - `/stats` - Player stats page (win/loss record, partner history)
- **To add a new route**: Parse URL in `App.tsx`, pass extracted data as props to components

### Styling

- **Inline styles throughout** - No CSS modules, styled-components, or utility classes
- Custom UI components in `apps/client/src/components/ui/` (Button, Input, Card)
- No CSS preprocessing or CSS-in-JS libraries
- Design system uses hard-coded colors and spacing values
- **Overlapping elements**: Avoid using `opacity` on elements that overlap (e.g., cards with negative margins). Use CSS filters (`grayscale`, `brightness`) and solid background colors instead to prevent transparency stacking artifacts
- **Never put an SVG reference filter (`filter: url(#…)`) on a large HTML element.** WebKit runs those filters on the CPU and recomputes them on every repaint, and the game table repaints at least once a second (turn countdown). The felt texture in `TableFelt.tsx` used to be a full-viewport `feTurbulence` filter. It cost ~5x per repaint in WebKit and, with four Safari tabs open, blanked the screen, lagged the whole machine and got the tabs killed. Chrome hides the problem because it runs the filter on the GPU, so test any filter change in Safari. The texture is now the same filter inside a small SVG `background-image` tile, which is rasterized once. Built-in CSS filter functions like `grayscale()`/`brightness()` on small elements (e.g. disabled `Card`s) are fine. To measure repaint cost, Playwright WebKit (`npx playwright install webkit` from `e2e/`) works: time `page.screenshot()` on the table with and without a style override.
- **Hiding a subtree that contains `Card`s needs `opacity: 0`, not just `visibility: hidden`**: `Card` has `transition: all 0.15s`, and `visibility` is both inherited and animatable. An ancestor's `visibility: hidden` is therefore transitioned on each card, which stays visible for ~150ms and then disappears abruptly. Opacity is not inherited, so setting it on the wrapper takes effect at once. Use both: opacity for the instant hide, visibility to drop the cards from hit-testing and the accessibility tree. Never use `display: none` for a temporary hide, since it restarts the cards' CSS animations when they are shown again. See the last-trick review layer in `TrickArea`.

### Player Badge Design System

All four player positions (three opponents + the local player) use a consistent badge style:

- **Team colors**: team1 = maroon (`#861F41`), team2 = orange (`#E5751F`)
- **Team accent colors** (`apps/client/src/styles/colors.ts`): `TEAM_ACCENT_COLORS` / `TEAM_ACCENT_RGB` are brighter, same-hue variants used only for the active-turn highlight (border + glow + background tint). Derived from the base team colors by `brightenForAccent()`, which does an HSL nudge of `+17 saturation, +10 lightness` (clamped at 100). The base maroon is too dark to pop as a box-shadow glow against the dark green table; the accent produces a vibrant rose instead. Orange accent barely differs from the base (it was already bright). To retune, edit the `ACCENT_SAT_BOOST` / `ACCENT_LIGHTNESS_BOOST` constants — per-team overrides aren't supported on purpose.
- **Active player**: accent-colored border + `rgba(accent, 0.22)` background tint + layered `box-shadow` (2px inner accent ring at 0.35 alpha + 20px/4px outer glow at 0.85 alpha)
- **Inactive players**: faded border (`rgba(base, 0.35)`) + very subtle background tint (`rgba(base, 0.07)`)
- **Player names**: near-white (`#f9fafb`) for legibility on the dark green table; gray (`#9ca3af`) when disconnected
- **Bid/Won line**: always shown under every player name — displays `—` for bid until a bid is placed
- **Local player badge**: rendered between the trick area and hand section (south table position), styled identically to `OpponentArea` badges. Padding should match `OpponentArea`'s `12px` desktop / `6px` mobile to keep visual consistency.

### Round Effects (`components/effects/`)

Score-triggered celebrations declared in `packages/mods/src/rules/score-effects.ts` (e.g. `fake-victory` at exactly 245, `bowling-strike`) and rendered by `EffectsOverlay`. They fire rarely enough that a regression can sit unnoticed for months — `fake-victory` went a very long time between sightings.

- **Preview them without playing to the trigger score**: in dev, `__triggerEffect('fake-victory', 'team2')` on the console (registered in `App.tsx`) pushes the effect straight into the store. Combined with the E2E `fourPlayerBidding` fixture this is the practical way to screenshot one — a throwaway spec that calls it via `page.evaluate` and screenshots at desktop/portrait/landscape takes ~25s.
- **Never put a centering `transform` on an animated element.** `FakeVictory`'s banner had `transform: translate(-50%, -50%)` alongside an animation whose keyframes animate `transform`; the animation wins for its whole duration, so the banner sat with its corner — not its center — at the viewport midpoint. Centering belongs on a wrapper (flex, or `inset: 0`), with the animated node as its child. Any effect combining positioning with a keyframe animation has this hazard.
- **`gameState.teamNames` is effectively always populated once a game starts** — `generateTeamNamesForRoom` (`handler.ts`) calls `setTeamNames()` on both paths, substituting the literal `'Team 1'`/`'Team 2'` when `generateTeamNames` returns null (which is always locally, with no `ANTHROPIC_API_KEY`). So a "fall back to the players' nicknames when there's no team name" branch reads as sensible but is dead code; render `teamNames?.[teamId] ?? 'Team N'` like `RoundSummaryModal` and `GameEndModal` do.
- **Generated names are much longer than nicknames.** Anything sized for a nickname (fixed large `fontSize`, `whiteSpace: nowrap`) will overflow a phone once a real team name lands — `clamp()` the font and padding and let the text wrap.

### Mobile Responsiveness

- **`useIsMobile` hook** (`apps/client/src/hooks/use-is-mobile.ts`): Returns `true` when `width < 768` **OR** `height < 500`. The height check is critical — landscape-orientation phones have wide viewports (>768px) but short ones (~375px), so a width-only check misses them entirely.
- **All game components** accept a `compact` prop (passed as `compact={isMobile}` from `GameTable`) — desktop layout is completely unchanged when `isMobile` is false.
- **`GameTable`** uses `height: 100vh` + `overflow: hidden`, so it fills the viewport exactly regardless of orientation.
- **`WaitingRoom`** uses a 2×2 seat grid on mobile and the compass layout (North/W+E/South) on desktop. The header (Room Code + Share Link) is a single compact row on both.

### Favicon & App Icons

`apps/client/public/` holds `favicon.svg` (the source of truth — a white spade on the
felt-green radial gradient used by the lobby background), `favicon.ico` (16/32/48,
PNG-compressed entries) for browsers that don't accept an SVG icon, and
`apple-touch-icon.png` (180x180) for iOS home-screen installs. They're linked from
`apps/client/index.html` alongside a `theme-color` meta.

- **Hrefs must stay absolute** (`/favicon.svg`, not `./favicon.svg`): Vite rewrites
  absolute references to public files in `index.html` to the configured `base`, so the
  same markup works under `BASE_PATH=/spades/`. A relative href would not be rewritten.
- **Regenerating the raster sizes**: there is no ImageMagick/rsvg on this machine, and
  `sips` can't read SVG. Use the Playwright chromium in `e2e/` — `page.setContent()` the
  SVG at the target viewport size and `locator('svg').screenshot({ omitBackground: true })`.
  The script must live inside `e2e/` (or import `@playwright/test` by absolute path);
  running it from `e2e/` as cwd is not enough, since Node resolves bare specifiers from
  the _script's_ location.
- **The `.ico` is assembled by hand** (a 6-byte header + 16 bytes per entry, then the PNG
  bytes verbatim) — no packaging dependency was added for a one-off asset. Re-verify with
  `file favicon.ico`, which lists each embedded size.
- `.svg` is not in the `lint-staged` globs and prettier has no parser for it, so the icon
  source is left formatted as written.

### Champions Graphic (end-of-game)

`ChampionsGraphic` (`apps/client/src/components/game/ChampionsGraphic.tsx`) renders the end-game "Spades Champions" image shown inline in `GameEndModal`. It draws a fixed template photo (`apps/client/src/assets/champions.webp`, 929×895 — a paper-plate photo cropped tight to the plate's bounding box and saved as lossy WebP-with-alpha, ~72KB vs ~1.3MB as PNG) onto a `<canvas>` at native resolution (scaled down with `maxWidth: 100%`), then overlays four dynamic text fields — date, winner name, loser name, score (`winner > loser`) — at coordinates calibrated to the template's handwritten slots (the `FIELDS` constant). Cropping the asset means `FIELDS` coordinates are in the cropped pixel space; if the asset is ever re-cropped, shift every coordinate by the crop offset.

- **Canvas + custom font gotcha**: a `@font-face`/bundled font is **not** usable by `ctx.fillText` until it has actually loaded — canvas silently falls back to a default font with no error. The component loads the marker font (`assets/fonts/permanent-marker.woff2`) via the `FontFace` API and `await`s both `font.load()` and `img.decode()` **before** the first draw. Any redraw on prop change must re-await, not assume the font is ready.
- **Re-tuning coordinates**: append `?champions-debug` to the URL to overlay a 100px coordinate grid on the canvas, then nudge the `FIELDS` x/y values. `fitFontSize` auto-shrinks long team names to their field's `maxWidth`.
- **Previewing in dev**: the modal lives behind `LoginGate` inside `App`, so a standalone preview route only renders if the **auth server is also running** — use `pnpm dev` (both client + server), not `pnpm --filter @spades/client dev` alone, or `/auth/me` 404s and `App` never mounts. Screenshots were captured with the Playwright install in `e2e/` (import `chromium` from `@playwright/test`; run the script from inside `e2e/` so its `node_modules` resolves).

### State Management

- **Zustand store** in `apps/client/src/store/game-store.ts`
- Session persistence uses `sessionStorage` (per-tab, survives page refresh)
- **All `sessionStorage` access goes through `apps/client/src/store/session-storage.ts`** (`readStorageJson` / `writeStorageJson` / `removeStorageItem`) — never call `sessionStorage` directly from a new call site. That module owns the whole failure policy: the property access itself is guarded (a browser with storage disabled throws a `SecurityError` before `getItem` is ever reached), writes swallow `QuotaExceededError`, and reads return `null` for missing, unparseable, or wrong-shaped values. `readStorageJson` takes a **required** validator callback rather than a bare `<T>` cast — that's what keeps a corrupted entry from reading back as a shape-correct object with `undefined` fields, and it's deliberately not optional so the three call sites (session token, viewed round, debug breadcrumb buffer) can't drift apart again the way they had before #352.
- Server is authoritative - client state is derived from socket events
- No optimistic updates - all state changes are server-confirmed

## Database Integration Tests

`apps/server/src/db/__tests__/game-results.integration.test.ts` runs the db/ layer against a **real Postgres**. It exists because the sibling `game-results.test.ts` mocks `../client.js` wholesale — that spec verifies the JS around the SQL (column order, aggregation math, rollback bookkeeping) but proves nothing about the SQL itself. Before this, no CI job set `DATABASE_URL`, so the pool, `createTables()`, the insert transaction, and every stats query were dead code in CI and first executed in production.

- **CI**: the `unit-tests` job runs a `postgres:17` service container and sets `DATABASE_URL` on the `pnpm test` step. The `--health-cmd pg_isready` option is required, not decorative — the container reports ready before the server accepts connections, and without it the first query races startup and fails `ECONNREFUSED`. `NODE_ENV` is deliberately left unset so `db/client.ts` takes its `ssl: false` branch (the container speaks plaintext).
- **Locally** the spec **self-skips** via `describe.skipIf(!DATABASE_URL)`, so `pnpm test` is unchanged when you have no database. To actually run it:
  ```bash
  docker run --rm -e POSTGRES_USER=spades -e POSTGRES_PASSWORD=spades \
    -e POSTGRES_DB=spades_test -p 5432:5432 postgres:17
  DATABASE_URL=postgres://spades:spades@localhost:5432/spades_test \
    pnpm --filter @spades/server test
  ```
- **Setting `DATABASE_URL` for the whole `pnpm test` run is safe, but only by accident of how the other specs are written** — verify this still holds before adding a spec that branches on it. `game-results.test.ts` stubs the variable itself (`vi.stubEnv`) in `beforeEach` and `delete`s it in the tests that cover the unset path, so the ambient value never reaches it; `auth-routes.test.ts` assigns its own; and `index.ts` (which calls `createTables()` on boot when the variable is set) is imported by no test. A new spec that reads `process.env.DATABASE_URL` without stubbing would silently change behavior between local and CI runs.
- **Don't mock `../client.js` in this file** — the real pool is the point. It calls `pool.end()` in `afterAll`; vitest gives each test file its own module registry, so this doesn't disturb the mocked spec running in parallel.
- **`completed_at` ties**: `completed_at` defaults to `NOW()`, which is _transaction-start_ time. Several `insertGameResult()` calls in a row can land close enough that `ORDER BY completed_at DESC` has no stable tiebreak, making any recent-games ordering assertion a coin flip. The seed explicitly `UPDATE`s the timestamps to distinct values instead of trusting insert order.
- **Isolation** is by `TRUNCATE game_results, users CASCADE` in `beforeEach` (`round_bids` and `user_preferences` cascade from their parents), not by transaction rollback — `insertGameResult()` manages its own transaction, so wrapping tests in one would nest.
- **The container's Postgres version is not pinned to production's.** `render.yaml` doesn't declare a version, so `postgres:17` in CI is a reasonable guess rather than a verified match. If Render's instance is on a different major, check it before relying on CI to catch a version-specific SQL issue.

## E2E Testing

### Test Structure

- **Fixtures** in `e2e/fixtures/game-fixtures.ts` provide reusable test setups:
  - `createPlayerPage(nickname)`: Creates isolated browser context + page, navigates to home
  - `fourPlayerRoom`: Pre-creates 4-player room in waiting state
  - `fourPlayerBidding`: Pre-creates 4-player room in bidding phase (all players ready)
- All fixtures handle cleanup automatically (close contexts after test)

### Test Helpers

- **Location**: `e2e/helpers/` (e.g., `room-helpers.ts`, `game-helpers.ts`)
- **Pattern**: Export functions that take `Page` and perform common actions
- **Selector specificity**: Be specific with selectors to avoid "strict mode violations"
  - Use `data-testid` attributes when multiple similar elements exist
  - Use `.first()`, `.last()`, or filter by text/attributes
  - Example: `page.locator('code[title="Click to copy"]').first()` for room code

### Running Tests

```bash
pnpm --filter @spades/e2e test                    # All tests
pnpm --filter @spades/e2e test filename.spec.ts   # Single file
```

### Test Environment

- Tests run against **dev servers** (client: port 5173, server: port 3001)
- Not against built/production assets
- `baseURL` in `playwright.config.ts` is `http://localhost:5173`
- Both servers auto-start via `webServer` config

### Common Patterns & Gotchas

- **Clipboard tests**: Use `page.context().grantPermissions(['clipboard-read', 'clipboard-write'])`
- **Multiple elements**: Playwright throws "strict mode violation" if locator matches multiple elements
- **Card interactions**: Use `[data-testid="hand-card"]` to target hand cards (not trick area cards)
- **Native vs React events**: Always use Playwright's `.click()`, not `page.evaluate(() => btn.click())`
- **Bid button clicks**: When clicking bid number buttons, use the `placeBid()` helper from `bidding-helpers.ts` instead of manual `getByRole('button', { name: '5' }).click()`. This prevents "strict mode violations" when hand cards with the same number are visible (e.g., 5 of diamonds). The helper uses more specific selectors and handles the "See Cards" step automatically.
- **Port conflicts when running E2E locally**: E2E tests start their own dev servers on ports 3001 and 5173. If a preview server or `pnpm dev` is already running on those ports, all tests will fail. Always run `lsof -ti :3001 :5173 | xargs kill` before running E2E tests locally.
- **UI text changes break E2E assertions**: Tests in `shareable-url.spec.ts` and others assert on visible text labels. When renaming UI strings, grep for the old text in `e2e/` and update assertions to match.
- **Player-name assertions must be seat-scoped**: The waiting room renders player names in two places — the seat tiles _and_ the Recent Games table underneath them. Because the dev sample stats (`DEV_SAMPLE_STATS` in `game-results.ts`) use exactly the nicknames the tests pick (Alice/Bob/Charlie/Diana), a bare `getByText('Bob')` matches multiple elements and trips strict mode. Use `expectSeated(page, nickname)` from `room-helpers.ts` (scopes to `[data-testid^="seat-"]`) or `getByTestId('seat-N')` for a specific seat.
- **`locator.isVisible({ timeout })` does not wait** — Playwright ignores the timeout option there; it's an immediate check. `dismissTeamNameReveal` used it to gate its click, so the **first** page in a fixture's dismiss loop was tested while its modal still showed the spinner and was silently skipped _every_ run. That page's overlay then stayed up for the whole test, swallowing clicks on the center panel. It surfaced as a ~25% flake (failing only when that page happened to be the current bidder) with the misleading error `<div>…</div> intercepts pointer events` on a completely unrelated button. The helper now uses `click({ timeout })`, which auto-waits. Reach for `click()`, `waitFor({ state: 'visible' })`, or `expect(...).toBeVisible()` when you mean "wait for" — never `isVisible`. Related: with no `ANTHROPIC_API_KEY` locally the server never emits `game:team-names`, so every E2E game's team-name modal spins for `TeamNameRevealModal`'s full 10s fallback timer before its dismiss button exists — any dismiss budget must clear that.
- **Simulating a reconnect**: Call the dev-only `window.__blipSocket()` helper (exposed by `socket-context.tsx` when `import.meta.env.DEV`) via `page.evaluate` to force a transport close — socket.io auto-reconnects within ~1s. Then wait for the `[game] reconnect:success` console message as the deterministic "reconnect handler ran" signal (see `blipConnection` in `reconnect.spec.ts`). Do **not** use `context.setOffline(true)` — the websocket stays "up" until the ~45s ping timeout notices. `page.reload()` **is** now usable (see `reloadAndReconnect`): since #332 `reconnect:success` restores `roomId`/`position`, so a reload returns to the table rather than the lobby. Prefer a blip when only the reveal decision is under test, since it keeps the store; use a reload when the store being rebuilt from scratch is the point.
- **Simulating a laggy client** (`installLagValve` in `trick-visibility.spec.ts`): `page.routeWebSocket()` can hold server→client frames and release them in one burst. Playwright implements the route by patching `WebSocket` when a document loads, so a route added to an already-loaded page never sees the socket, **even after `__blipSocket()`**: the reconnect's new websocket goes unrouted, and the route callback never fires. Install the route and then `page.reload()`. Socket.io reconnects over polling first, so wait until the route has actually seen a frame before holding anything. The lag test was checked against the old client and fails there (`Received: 0`), so it is a real regression test. Rewriting frames with the same route has a related catch: the reload's `reconnect:success` arrives over **polling**, before the upgrade, so the route never sees it. To make a rewritten state reach the screen, trigger a fresh `game:state-update` after the route has seen a frame (e.g. have the current bidder bid).
- **Multi-socket event ordering**: Each socket.io connection delivers events in order, but streams of _different_ sockets interleave arbitrarily. In multi-client tests (unit or E2E), don't wait for a game-progress state-update on socket B after consuming setup events only on socket A — B's queue may still hold stale pre-setup updates that match a loose predicate. Track shared state from one designated observer socket whose stream you've already consumed to a known point (see the playing-phase test in `reconnect-auto-reveal.test.ts`).

## Authentication

### Architecture

**Session strategy:** `express-session` with a PostgreSQL store (`connect-pg-simple`) in production. The same session middleware is shared with Socket.io by calling it directly in `io.use()`. In dev (no `DATABASE_URL`), the default in-memory store is used — no Postgres required locally.

**Dev bypass:** When `NODE_ENV !== 'production'`, a middleware after passport auto-injects `DEV_USER` into every request, and the Socket.io auth check is skipped entirely. `GET /auth/me` returns `DEV_USER` so `LoginGate` immediately renders the app. `pnpm dev` requires no Google credentials or local database.

**What is/isn't protected:**

- **Protected (server-side):** `/api/*` routes, Socket.io connections (production only)
- **Public:** `/health`, `/auth/*`, all static files (needed to load the React app before LoginGate renders)

### Key Files

- `apps/server/src/auth/passport-config.ts` — Google OAuth strategy + `Express.User` global augmentation
- `apps/server/src/auth/auth-routes.ts` — Express router for `/auth/google`, `/auth/google/callback`, `/auth/logout`, `/auth/me`
- `apps/server/src/db/client.ts` — `pg.Pool` from `DATABASE_URL`
- `apps/server/src/db/schema.ts` — `createTables()` (idempotent; only runs when `DATABASE_URL` is set)
- `apps/server/src/db/game-results.ts` — `insertGameResult()` + `getPlayerStats()` for the `game_results` table
- `apps/client/src/components/auth/LoginGate.tsx` — Fetches `/auth/me` on mount; shows Google sign-in UI to unauthenticated users; exposes user via `UserContext`

### Gotchas

**`Express.User` augmentation:** `passport-config.ts` uses `declare global { namespace Express { interface User { ... } } }` to type `req.user` across the whole server. This pattern requires TypeScript namespace syntax, which the `@typescript-eslint/no-namespace` rule flags. The workaround is a `// eslint-disable-next-line` placed on the `namespace Express {` line _inside_ the `declare global {}` block — not on the `declare global {` line itself.

**Async passport callbacks:** `passport-google-oauth20` verify callbacks and `passport.deserializeUser` must **not** be declared `async` — the rule `@typescript-eslint/no-misused-promises` will fire. Use the `void (async () => { ... })().catch(done)` IIFE pattern for the verify callback, and a promise chain (`.then().catch()`) for `deserializeUser`.

**Session middleware + Socket.io:** All three middleware handlers — `sessionMiddleware`, `passport.initialize()`, and `passport.session()` — must run in the `io.use()` chain, not just `sessionMiddleware`. `passport.session()` is what reads `session.passport.user` and calls `deserializeUser()` to populate `socket.request.user`. Without it, the user is never deserialized, every Socket.io connection is rejected as `Unauthorized`, and the client gets stuck on "Connecting...". Store the passport handlers before `app.use()` so they can be reused in `io.use()`. Socket.io's `next` is narrower than Express's `NextFunction` — cast it: `next as unknown as express.NextFunction`.

**Cookie scoping in dev:** The Vite dev server proxies both `/socket.io` and `/auth` to port 3001. This keeps cookies scoped to `localhost:5173` so the OAuth callback cookie and the Socket.io connection cookie are the same origin. No `changeOrigin` needed — keeping the `Host: localhost:5173` header is intentional.

**Render.yaml DB wiring:** The `DATABASE_URL` env var is populated from `fromDatabase.property: connectionString` (Render's built-in linking). All OAuth secrets (`GOOGLE_CLIENT_ID`, etc.) are `sync: false` — set them manually in the Render dashboard to avoid committing secrets.

**`ALLOWED_EMAILS` is read once at boot:** `configurePassport()` parses the variable into `allowedEmails` at startup (split/trim/lowercase/filter), so a changed value needs a process restart — editing it in the Render dashboard triggers a redeploy, which covers that. Both sides of the `allowedEmails.includes(email)` comparison are lowercased (entries at parse time, the incoming address off the Google profile), so casing in the env var is irrelevant; keep it that way, since a case-sensitive entry locks a user out silently, with no server-side signal distinguishing it from a genuine rejection. An **empty** value disables the allowlist entirely (`allowedEmails.length > 0 &&` short-circuits) rather than locking everyone out. `apps/server/src/auth/__tests__/allowed-emails.test.ts` covers these cases by capturing the strategy's verify callback through a `vi.mock` of `passport-google-oauth20` — extend it rather than reaching into passport's internals. Adding a player also requires a second, separate step in Google Cloud Console while the OAuth app is in Testing status — the full runbook is [Managing Authorized Users](DEPLOYMENT.md#managing-authorized-users) in `DEPLOYMENT.md`.

**Session cookie must be `rolling`:** with `resave: false` and no `rolling`, express-session sends `Set-Cookie` only when the session is created/modified — i.e. at login. The store's row expiry slides on every request (`touch()`), but the **browser's** cookie keeps its original 30-day `Expires`, so every player was signed out exactly 30 days after login no matter how active. It surfaces confusingly: an already-connected socket only checks auth at handshake, so the game keeps working while `/api/stats` 401s (the waiting room's Recent Games silently disappears — `useRecentGames` swallows the error) and the next full navigation ("Play Again") lands on the Google sign-in. `rolling: true` re-issues the cookie on every response. Rejected `/api` requests now log `[auth] 401 … cookie=… session=…`: `cookie=false` means the browser sent no session cookie (expired / never signed in); `cookie=true session=false` means it sent one the store didn't resolve to a login.

**Static files are mounted before the session middleware:** `express.static` sits above `sessionMiddleware`/passport in `index.ts` (only the SPA fallback stays at the bottom — its catch-all would shadow `/api` and `/auth`). Mounted after them, every asset paid a session load + user lookup + touch against Postgres, and `preloadCardImages()` fetches all 52 card SVGs per page load. To verify ordering empirically, run the built server with `SERVE_CLIENT=true DEBUG=express-session` and confirm a `/cards/*.svg` request produces no `express-session` debug lines.

**Callback URL / trust proxy:** The passport strategy uses `callbackURL: '/auth/google/callback'` (a relative path). Passport constructs the full URL from the request's `Host` and `X-Forwarded-Proto` headers, so the same code works for any deployment — main app, preview apps, etc. — without a `GOOGLE_CALLBACK_URL` env var. `app.set('trust proxy', 1)` is required so Render's load balancer's `X-Forwarded-Proto: https` header is trusted and passport builds `https://` URLs. Each deployment's callback URL must still be registered as an authorized redirect URI in Google Console.

### Required Env Vars (production only)

| Variable               | Purpose                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID`     | Google OAuth app client ID                                                         |
| `GOOGLE_CLIENT_SECRET` | Google OAuth app secret                                                            |
| `SESSION_SECRET`       | Signs the session cookie (32+ random chars)                                        |
| `ALLOWED_EMAILS`       | Comma-separated allowlist, case-insensitive (e.g. `alice@gmail.com,bob@gmail.com`) |
| `DATABASE_URL`         | PostgreSQL connection string (auto-set by Render from DB resource)                 |

## Game Result Tracking

Completed games are recorded in the `game_results` table. Player identity is bridged from Google OAuth into game sessions via a `userId` field on `PlayerSession`.

**How it works:**

- `PlayerSession.userId` is populated from `socket.request.user.id` when a session is created (in `handleCreateRoom`, `handleJoinRoom`, `handleSelectSeat`).
- On the `GAME_COMPLETE` side effect, `handler.ts` calls `recordGameResult()` which maps player positions to user IDs and inserts a row (fire-and-forget).
- Player columns use `UUID REFERENCES users(id) ON DELETE SET NULL` — nullable so games survive user deletion.
- Position → column mapping: pos 0 → `team1_player1`, pos 2 → `team1_player2`, pos 1 → `team2_player1`, pos 3 → `team2_player2`.

**Stats API:** `GET /api/stats` returns `{ totalGames, wins, losses, winRate, partners[] }` for the authenticated user. In dev (no `DATABASE_URL`), returns zeros.

**Client:** `/stats` route renders `StatsPage` with summary cards and partner history. Linked from the lobby via "Your Stats". The "Recent Games" card is a shared component (`components/stats/RecentGamesTable.tsx`) used by both `StatsPage` (all rows the API returns — the server caps `recentGames` at `RECENT_GAMES_LIMIT`, 50 — in a card held to 5 rows tall via `visibleRows={5}`, scrolling the rest under a sticky header) and `WaitingRoom` (the newest 3, via `useRecentGames(limit)`, which fetches only `/api/stats` rather than the three endpoints `useStats()` hits). It renders `null` when there are no games, so callers don't need their own empty check. `compact` shrinks the paddings/font for the narrow waiting-room card. `visibleRows` measures the real height of the first N rows (names wrap on phones, so a fixed pixel height would show a ragged partial row) and re-measures via `ResizeObserver`; sticky `<th>`s need their own opaque background plus an inset `box-shadow` bottom edge, since `border-collapse` borders don't stick with them. Setting `overflowY: auto` on the scroller also makes `overflowX` `auto`, so on a 390px phone the Result column, which `overflow: hidden` used to cut off, can now be scrolled into view sideways.

### In-Person (IRL) Games

Games played with real cards can be added to the stats from a photo of the paper scoresheet. The full workflow is the project skill `.claude/skills/import-irl-game/SKILL.md`. The tool is `pnpm --filter @spades/server irl-game-sql <abs path to game.json>` (`apps/server/src/scripts/irl-game-sql.ts`). It validates a transcribed game, replays it through the shared `calculateRoundScore`/`updateTeamScore`, compares the result with the running totals written on the paper, and prints a transactional SQL script. The user runs that script against prod with `psql`, since Claude has no prod credentials.

- **They are ordinary rows.** In-person games carry `room_id = 'IRL-<YYYYMMDD>'` and nothing else distinguishes them. They count in win/loss, partner and bid stats exactly like app games. Filtering them out would need a new column.
- **The generated SQL checks itself.** It refuses to run twice for the same `room_id`, aborts unless each email matches exactly one user, and re-scores the inserted rows in SQL before `COMMIT`. On any failure the whole transaction rolls back. The `irl-game-sql script` block in `game-results.integration.test.ts` runs it against real Postgres in CI. That block lives in the existing integration spec on purpose: a second spec file would run in parallel and race its `TRUNCATE`.
- **Players are matched by email.** Prod `display_name` holds first names only, so a "John …" pattern matches nobody. Keep the game JSON, which has friends' emails, out of the repo, since the repo is public.
- **Paper sheets can be wrong.** The 2026-10-16 sheet credited 14 tricks in one round. When the replay disagrees with the paper, the script exits 1, and `--allow-paper-mismatch` overrides that once the user has chosen a correction. Ambiguous handwriting can usually be settled by the arithmetic instead: the ones digit of a running total is the team's bag count.

## Dependency Management

### Toolchain Versions (as of 2026-04)

- **Node 26 LTS**: Upgraded from Node 24 on 2026-11-16, once Node 26 ("Lithium") reached **Active LTS** (its `lts` date is 2026-10-28, verified against the official `nodejs/Release` `schedule.json`). The project policy is to move only to a line that has reached **Active LTS**, bumped as **one coordinated change** across the five places the runtime is pinned — all moved together: `engines.node` (`>=26.0.0`, root `package.json`), `.nvmrc` (`26`), `node-version` (×3 in `.github/workflows/ci.yml`), `NODE_VERSION` (`render.yaml`), and `@types/node` (a `^26` range in `apps/server/package.json`; in-major patches arrive via Dependabot and are fine, since CI, `.nvmrc` and Render all float to the latest 26.x). The reason this is coordinated rather than letting `@types/node` float: bumping the types ahead of the deployed runtime lets `tsc` green-light Node APIs that don't exist at runtime, so the types must match the runtime that CI and Render actually run.
  - **The Dependabot `ignore:` for `@types/node` `version-update:semver-major` is permanent.** `@types/node` for a new major is published while that line is still "Current", months before LTS, so without the ignore Dependabot re-proposes a premature major (as with #283 for 26). In-major minors/patches still flow.
  - **Node's release schedule changed: the next LTS is 27, not 28.** Starting with v27, Node ships one major per year and every major becomes LTS — the old "even numbers are LTS" rule no longer holds. `schedule.json` lists v27 with `start` 2027-04-22 and `lts` 2027-10-20, and has no v28 entry. Always read `schedule.json` for the next line's `lts` date rather than assuming a number.
  - **Confirm the Render runtime after a Node bump.** Check the deploy log for `Using Node.js version 26.x`. If the `render.yaml` Blueprint isn't synced, `NODE_VERSION` must be changed in the Render dashboard too. A stale runtime fails quietly: there's no `engine-strict`, so pnpm only warns about `engines.node`.
- **TypeScript 6**: Upgraded from TypeScript 5.9. TS 6 removes legacy module systems (`amd`, `umd`, `systemjs`, `none`), removes `--moduleResolution classic`, and changes several defaults (`strict` → `true`, `module` → `esnext`, `types` → `[]`). This project is unaffected because all tsconfigs already set these explicitly. `esModuleInterop: true` in `tsconfig.base.json` is now always-on and technically redundant, but harmless to keep. `typescript-eslint` 8.x supports `typescript <6.1.0` (the supported range is declared per-minor, so re-check it on a major bump rather than on routine minors). Use `"ignoreDeprecations": "6.0"` in tsconfig if you need to temporarily suppress deprecation warnings for removed options (they become hard errors in TS 7).
- **ESLint 10**: Project uses ESLint 10 with flat config (`eslint.config.js`). Two plugins (`eslint-plugin-react`, `eslint-plugin-import`) haven't declared ESLint 10 peer support yet — they're wrapped with `fixupPluginRules()` from `@eslint/compat` to shim removed APIs like `context.getFilename()`. `eslint-plugin-react-hooks` added ESLint 10 peer support in 7.1.0 and `eslint-plugin-react-refresh` in v0.5.1, so both are used directly without `fixupPluginRules()`.
- **Vite 8 / Vitest 5**: Client uses Vite 8 (upgraded from Vite 7). Vite 8 uses Rolldown instead of Rollup as its production bundler. Use Vitest 5 across all packages (upgraded from Vitest 4). `@vitejs/plugin-react` v6 dropped built-in Babel support (Vite 8 handles React Refresh via Oxc natively) — this project doesn't use Babel options so no impact. Vite 8 requires Node `>=20.19.0 || >=22.12.0`; Vitest 5 requires Node `>=22` and Vite `>=6.4`, both already satisfied (`engines.node` is `>=26.0.0` and the client is on Vite 8). Three Vitest 5 changes to keep in mind when writing tests:
  - **`clearMocks` now defaults to `true`**, i.e. `vi.clearAllMocks()` runs before every test. Call history therefore does _not_ accumulate across `it` blocks in a file; implementations survive (that would be `resetMocks`). Specs that need a stronger reset still call `mockReset()` themselves — see `claude-service.test.ts` and `allowed-emails.test.ts`.
  - **An async assertion that isn't awaited now fails the test**, and a hoisted `vi.mock` outside the top-level scope now throws instead of silently misbehaving. Both are strictness increases that turn previously-silent bugs into failures.
  - **Config files are no longer looked up from ancestor directories.** Every package must have its own config in its own directory — which the per-package `vitest.config.ts` files already do (the client falls back to `apps/client/vite.config.ts`). `configDefaults` survived the major, so the `dist` exclusion described above is unchanged.
- **pnpm.overrides**: **Currently empty — no active overrides.** The last one, `"ws@>=8.0.0 <8.21.0": "8.21.0"` (added 2026-06-15 for GHSA / Dependabot #31, a memory-exhaustion DoS in `ws < 8.21.0`), was removed on 2026-08-26 once its documented remove-condition was met: `engine.io@6.6.9`, `engine.io-client@6.6.6`, and `socket.io-adapter@2.5.8` all raised their declared `ws` range from `~8.20.1` to `~8.21.0`, and each is inside the range its parent already declares (`socket.io` wants `engine.io: ~6.6.0` and `socket.io-adapter: ~2.5.2`; `socket.io-client` wants `engine.io-client: ~6.6.1`). **Dropping the override alone is not sufficient and silently regresses `ws` to the vulnerable 8.20.1** — the lockfile still pins the old `engine.io`, so the removal has to be paired with `pnpm update -r --depth Infinity engine.io engine.io-client socket.io-adapter` in the same commit. This is the "consumers raised their declared floor" flavor of upstream catching up (like `picomatch` below), not the "patch published within the existing range" flavor — which is precisely why a bare `pnpm install` after deleting the block looks fine and isn't. The other three alerts in that batch (`esbuild` → 0.28.1, `@babel/core` → 7.29.7, `brace-expansion` → 5.0.6) needed **no** override — their fixed versions were already inside the consumers' declared ranges (`tsx` pins `esbuild: ~0.28.0`, react-hooks pins `@babel/core: ^7.24.4`, `minimatch` pins `brace-expansion: ^5.0.2`), so `pnpm update -r --depth Infinity <pkg>` pulled them. A prior batch of nine security overrides (`minimatch@3`/`minimatch@10`, `socket.io-parser`, `flatted`, `picomatch`, `yaml`, two `brace-expansion` majors, and `path-to-regexp`) was removed on 2026-06-10 once upstream caught up: every consumer's declared semver range now resolves to a CVE-fixed version on its own, so the overrides had become no-ops. Note that "upstream caught up" can mean two different things — most deps published a patch _within_ their existing range (e.g. `socket.io-parser@4.2.6` under `socket.io`'s `~4.2.4`), but `picomatch` was only freed because its _consumers_ (`tinyglobby`, `lint-staged`) raised their declared floor to `^4.0.4` (there is still no `picomatch > 4.0.4`). The `yaml` override was the subtle one: it forced `yaml@2.8.3` to satisfy Vite's _optional peer_ (`^2.4.2`), so its redundancy could only be confirmed empirically — removing it let Vite's peer resolve to `2.9.0` and deduped the lockfile's two `yaml` copies into one.
  - **How to verify an override is now redundant** (the method used here, fully non-mutating thanks to git): for each override, find the consumer's declared range with `npm view <consumer>@<version> dependencies.<dep>`, then check `npm view <dep> version` (or the published versions list) — the override is redundant if the highest in-range publish is ≥ the CVE-fixed version. Then confirm empirically: delete the `overrides` block, run `pnpm install --lockfile-only`, and grep the regenerated `pnpm-lock.yaml` to confirm every formerly-pinned package stayed at/above its fixed version (watch for _optional peer deps_ like `yaml`, which static analysis can't fully predict). Run `pnpm build && pnpm test && pnpm lint && pnpm knip`, then `git checkout package.json pnpm-lock.yaml` if anything regressed. Re-resolving the lockfile may also bump unrelated in-range deps (e.g. `lint-staged`, `typescript-eslint` minor versions) — that's expected and harmless.
  - **Dependabot's pnpm updater strips the `overrides:` block from the lockfile.** As of the 2026-08-24 batch (PRs #358–#362) it regenerates `pnpm-lock.yaml` _without_ `overrides:` while leaving `pnpm.overrides` in `package.json` untouched, so every PR it opens dies at step 1 of both CI jobs with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` — meaning `build`/`lint`/`knip`/`test` never run and `e2e-tests` (`needs: unit-tests`) is skipped. The 2026-08-19 batch was unaffected, so this is a recent updater regression rather than anything about the packages being bumped. While an override is active, the per-PR workaround is `pnpm install --no-frozen-lockfile` on the branch and commit the repaired lockfile. **The loud failure is luck:** CI only catches it because the manifest and lockfile disagree — if a future updater strips both, `--frozen-lockfile` passes and the downgrade merges green. After merging a Dependabot PR while any override is active, re-check the overridden package's resolved version.
  - **When a new Dependabot/CVE alert fires**, re-add a targeted override here (e.g. `"<pkg>@<vulnerable-range>": "<fixed-version>"`), keeping the fixed version inside the range the consumer already declares so there's no compatibility risk, and add a one-line note above describing the CVE and the removal condition.
  - **A cross-major override is not always available — check the export shape first.** Dependabot #36 (GHSA-mh99-v99m-4gvg / CVE-2026-14257, `brace-expansion` DoS, vulnerable range `<= 5.0.7`) was fixed in `5.0.8` only; no `1.x`/`2.x`/`3.x` backport is published, even though the maintainer keeps live `maintenance-v1`/`-v2`/`-v3` dist-tags and _did_ backport the previous CVE as `1.1.13`. Overriding `brace-expansion@1.x` → `5.0.8` **breaks lint**: v5 is a dual ESM/CJS package whose CJS entry exports an _object_ (`{ EXPANSION_MAX, EXPANSION_MAX_LENGTH, expand }`), while `minimatch@3` does `var expand = require('brace-expansion')` and calls the module directly — a `TypeError` at lint time, not a version conflict pnpm would warn about. Verify with `node -e "const m=require('<pkg>'); console.log(typeof m, Object.keys(m))"` in a scratch install before assuming a major bump can be forced. So a vulnerable transitive dep can be genuinely unfixable, and the honest outcome is to leave the alert open (or dismiss it) rather than ship a broken override.
  - **Alerts are per package + manifest, not per resolved version.** A single alert stays open while _any_ in-range copy remains, so partial remediation won't close it. #36 was raised against `brace-expansion` with two copies in the tree — `5.0.7` (via `nodemon@3.1.14` → `minimatch@10.2.5`, fixed by `pnpm update -r --depth Infinity minimatch` since nodemon declares `^10.2.1` and `minimatch@10.2.6` → `brace-expansion@5.0.8` is in range) and `1.1.16` (via `minimatch@3.1.5`, pinned `^3.1.2` by `eslint-plugin-import` and `eslint-plugin-react`, both already latest). Only the first was fixable. **Outcome, re-checked 2026-09-09: `brace-expansion@1.1.16` is still in the tree** (`minimatch@3.1.5` is unchanged, still pinned `^3.1.2` by the two eslint plugins) — but the alert is gone, **auto-dismissed** by GitHub on 2026-08-05, not fixed. Two lessons follow. An alert disappearing is not evidence the dependency moved, so re-check `pnpm-lock.yaml` rather than reading the alert list as a scoreboard. And **alert numbers are not stable** — the `#36` cited above 404s today, because GitHub re-created the same advisory as #39/#40. The GHSA is the durable identifier; look alerts up by `.security_advisory.ghsa_id`, not by number. Always enumerate _every_ copy with `grep -n "^  <pkg>@" pnpm-lock.yaml` plus the `minimatch: <version>` consumer lines before estimating the work.
  - **"No backport" is a point-in-time fact — re-check the dist-tags on every new advisory.** The bullet above found `brace-expansion@1.x` unfixable for GHSA-mh99-v99m-4gvg, but the next advisory against it (GHSA-q2hr-2g5m-vwhr, 2026-10, alerts #51/#52) _did_ get a `1.1.21` backport, which `minimatch@3`'s `^1.1.7` already admits. So the same `minimatch@3.1.5` copy that couldn't be fixed before was fixed in-range by `pnpm update -r --depth Infinity brace-expansion` (alongside `5.0.9` → `5.0.12` under `minimatch@10`'s `^5.0.8`). `npm view <pkg> dist-tags` shows the per-major lines (`1.x`, `maintenance-v1`, …) in one call. The same batch's `ip-address` alerts (#53/#54, `10.7.0` → `10.7.3`) are a genuine **production** path: `express-rate-limit` runs every `req.ip` through `new Address6()`/`isInSubnet()` to build its key. Exposure is limited, since with `trust proxy 1` `req.ip` is the address Render's proxy appends rather than an arbitrary attacker string, and the key isn't an allowlist. It was still in-range, so it rode along in the same update.
  - **A disputed advisory can resolve by withdrawal, with no code change: `braces` GHSA-vfj7-8cjw-p6xm (#55, High).** `braces@3.0.3` had no fix on any line. Its only path is `nodemon@3.1.14` → `chokidar@3.6.0`, which is dev-only (`pnpm why -r --prod braces` is empty), and it only ever parses our own watch globs. The owner left the alert open as a reminder rather than dismiss it. Neither expected fix arrived: the maintainer disputed the report and a `maxDepth` fix PR was withdrawn, and nodemon's chokidar 4 bump ([remy/nodemon#2235](https://github.com/remy/nodemon/pull/2235)) is stalled on a major-version bump plus a glob-to-filter rewrite of its ignore handling. Instead the CVE issuer (VulnCheck) **withdrew the advisory on 2026-10-23**, and the alert went with it. The GitHub API now answers HTTP 410 "has been withdrawn" for that alert number. The advisory-database PR proposing a correction ([github/advisory-database#10132](https://github.com/github/advisory-database/pull/10132)) was closed unmerged, since a form-generated diff like that one can widen the affected range instead of narrowing it. Withdrawal goes through the CNA, not a PR. `braces@3.0.3` is **still in the lockfile**. As with the auto-dismissed `brace-expansion` alert above, a vanished alert says nothing about the dependency tree. Swapping nodemon for `tsx watch` was never on the table (see Dev Server Setup).
  - **Check the production graph before triaging severity.** Dependabot's `scope` field on a transitive npm dep is unreliable — it labeled #36 `runtime` even though `pnpm why -r --prod brace-expansion` returns empty (the only paths are eslint/nodemon dev tooling). Run that command to establish real exposure; it's also the correct evidence for a "vulnerable code is not actually used" dismissal.
  - **A transitive-only alert never gets a Dependabot PR — fix it by hand.** The two alerts open on 2026-09-09 (`browserslist` GHSA-73wf-gq98-2v4g, `baseline-browser-mapping` GHSA-w5vr-8v7q-w6rv) reached the tree solely through `eslint-plugin-react-hooks → @babel/core → @babel/helper-compilation-targets → browserslist → baseline-browser-mapping`, with no manifest entry of their own — so Dependabot's pnpm updater could not open a PR, and never did. Nothing was waiting to be merged; the alerts would simply have sat there. Both fixed versions were already inside the consumers' declared ranges (`^4.24.0` and `^2.10.12`), i.e. the in-range flavor, so `pnpm update -r --depth Infinity browserslist baseline-browser-mapping` was the entire fix with no override. When the alert list is non-empty but the PR list is empty, assume a transitive dep and go update it yourself.
  - **`require`d is not the same as called — probe the invocation before rating urgency.** GHSA-73wf-gq98-2v4g is a High (7.5) crash in `browserslist`'s `normalizeStats()`, which the advisory notes runs on **every** `browserslist()` call regardless of query. `browserslist` genuinely _is_ loaded during `pnpm lint` (by `@babel/helper-compilation-targets`), so grepping for the entry point — the technique the `qs` bullet below prescribes — says "reachable." It isn't: with no `browserslist` config, no `.browserslistrc` and no `browserslist-stats.json` anywhere in the repo, Babel never resolves targets, so `browserslist()` is never invoked and the vulnerable function never runs. Settle this empirically instead of by reading code: run the real command under `NODE_OPTIONS="--require probe.cjs"` where `probe.cjs` patches `Module._load` to log the require and return a wrapper around the exported function that logs each call. Loaded-but-never-called is the difference between a High CVSS and a non-issue, and only the wrapper distinguishes them.
  - **A true `runtime` scope still isn't reachability — check the call path too.** #42 (`qs` array-limit bypass, GHSA-x5fp-wj9c-mxmx) was correctly labeled `runtime`: `pnpm why -r --prod qs` returns two real production paths, `express@5.2.1 → qs` and `express@5.2.1 → body-parser@2.3.0 → qs`. It was still unreachable, for reasons only the source shows. Express **5** defaults `query parser` to `'simple'` (Node's `querystring`, see `express/lib/application.js`) rather than Express 4's `'extended'`, so `qs` never parses a query string unless the app opts back in; `body-parser`'s `qs` use is confined to `urlencoded()`, and `index.ts` mounts only `express.json()`; and the bug additionally requires the non-default `comma: true`. So after `pnpm why` says "runtime", grep for the entry point (`query parser`, `urlencoded`, and the advisory's required options) before rating urgency — the graph says a package is present, not that it runs.
  - **The client-side `ws` copy is unreachable, so an alert on it can wait for an in-range fix.** `ws` reaches the client through `socket.io-client` → `engine.io-client`, whose `browser` field maps its `websocket.node.js` transport to the native `WebSocket`, so `ws` never reaches the Vite bundle (confirm by grepping `apps/client/dist/assets/*.js` for `Sec-WebSocket-Key`). The only Node consumer is `socket.io-client` as a server **devDependency**, used by the unit tests to connect to our own server. GHSA-37g9-w4hg-h9qr (fixed in `ws@8.23.0`, 2026-12) stayed open for this reason while `engine.io-client` pinned `ws` to `~8.21.0`. `engine.io-client@6.6.9` widened that to `^8.23.0`, so the alert was fixed by `pnpm update -r --depth Infinity engine.io-client ws`, with no override. When an alert is blocked by a parent's range, re-check the parent's latest release (`npm view <parent> dependencies`) before considering an override.
  - **`pnpm update` rewrites lockfile snapshot keys; `pnpm install` doesn't.** The #42 fix (`pnpm update -r --depth Infinity qs`) produced a 140/-122 lockfile diff for what is really three package changes (`qs` 6.15.2→6.16.0, `side-channel` 1.1.0→1.1.1, plus the new leaves `side-channel-list`/`es-define-property` that `qs@6.16.0` pulls). The other ~250 lines were `pnpm update` re-emitting snapshot keys **without** the `(supports-color@5.5.0)` optional-peer suffix — `express@5.2.1(supports-color@5.5.0):` → `express@5.2.1:` across express, socket.io, and the whole eslint subtree, which reads alarmingly like a resolution change and is not one. Confirm the churn is cosmetic the same way: the `supports-color@5.5.0` package entry and every `debug: 4.4.3(supports-color@5.5.0)` edge survive untouched, and a plain `pnpm install --lockfile-only` against the **pre-update** lockfile is a zero-line diff (so the rewrite comes from `update`, not from re-resolving). Read the diff with `git diff pnpm-lock.yaml | grep -E "^[-+]  [a-z@][^ ]*@"` to separate real version moves from key churn before assuming a bump touched more than it did.
  - **`pnpm why` reads `node_modules`, not the lockfile — they drift.** During #36 triage `pnpm why` reported `eslint@10.7.0`/`minimatch@10.2.5` everywhere while `pnpm-lock.yaml` already had `eslint@10.8.0` on the patched `minimatch@10.2.6`, which badly overstated the blast radius. Trust `pnpm-lock.yaml` for what CI will install; use `awk` to attribute a lockfile line to its containing snapshot. Relatedly, `pnpm update`/`pnpm install` does **not** GC orphaned `node_modules/.pnpm/<pkg>@<version>` directories, so a stale vulnerable copy can linger on disk with nothing linking to it — confirm with `readlink node_modules/.pnpm/<consumer>/node_modules/<dep>` rather than `find`ing the directory and panicking.
- **pnpm.onlyBuiltDependencies**: `esbuild` is listed here so its postinstall script (which downloads the native binary) runs when the version changes.

### Upgrading ESLint plugins to ESLint 10

When a plugin causes `context.getFilename is not a function` or similar errors on ESLint 10, wrap it:

```js
import { fixupPluginRules } from '@eslint/compat';
// In eslint.config.js:
plugins: { 'plugin-name': fixupPluginRules(thePlugin) }
```

## Workflow

After every bug fix or feature implementation:

1. Create a new branch with a descriptive name for the work (e.g., `fix/bidding-validation`, `feat/dark-mode`).
2. Commit the changes using the [Conventional Commits](https://www.conventionalcommits.org/) standard. Format: `<type>(<optional scope>): <description>`. Common types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `style`, `perf`, `ci`, `build`. Use `!` after the type/scope for breaking changes (e.g., `feat!: ...`). Include a body for additional context when needed.
3. **Run all tests locally** to ensure they pass before pushing:
   ```bash
   pnpm test                       # Unit tests only — the root script is
                                   # `pnpm -r --filter '!@spades/e2e' test`,
                                   # so this does NOT run E2E
   pnpm --filter @spades/e2e test  # E2E — a separate, required run
   ```
   Both commands are needed before pushing. `pnpm test` passing is **not**
   evidence that E2E passed, which matters most for changes to the socket
   layer, state machine, or reconnect paths — precisely the areas unit tests
   cover least.
4. Push the branch and open a PR to merge into `main` using `gh pr create`. Do **not** push directly to `main`.
5. **Update Documentation**: After successful implementation (all tests pass, PR ready), reflect on what you had to discover or learn during implementation. Update this `CLAUDE.md` file with any patterns, gotchas, or architectural details that would have saved time. This keeps the documentation current and helps future work go faster. Add a `docs(claude): <description>` commit to the same branch before merging.
