import type { ClientGameState } from '@spades/shared';

/**
 * Minimum time a completed trick stays on screen, measured from when THIS
 * client learned the trick was complete — not from the server's clock. The
 * server's own 1500ms pause before collecting is invisible to a client whose
 * two state updates arrive back-to-back (a stalled socket flushing, or
 * long-polling packing both into one response), so the client enforces its
 * own floor.
 */
export const TRICK_HOLD_MS = 1500;

/** Duration of the sweep-to-winner animation that follows the hold. */
export const TRICK_COLLECT_MS = 400;

/** How long the "Last trick" review stays open before closing itself. */
export const TRICK_REVIEW_MS = 4000;

/** Identity of a trick across state updates: `${roundNumber}:${trickNumber}`. */
function trickKey(roundNumber: number, trickNumber: number): string {
  return `${roundNumber}:${trickNumber}`;
}

/** Key of the round's most recently completed trick, or null if none. */
export function lastTrickKey(gameState: ClientGameState): string | null {
  const round = gameState.currentRound;
  if (!round?.lastTrick) return null;
  return trickKey(round.roundNumber, round.lastTrick.trickNumber);
}

/**
 * Key of the trick currently being played. During `trick-end` that is the
 * completed trick still on the table (same key as `lastTrick`); otherwise it
 * is the trick after the last completed one.
 */
export function liveTrickKey(gameState: ClientGameState): string | null {
  const round = gameState.currentRound;
  if (!round) return null;
  const completed = round.lastTrick?.trickNumber ?? 0;
  const n = gameState.phase === 'trick-end' ? completed : completed + 1;
  return trickKey(round.roundNumber, n);
}

/**
 * Whether a state update that moves the last-completed-trick key from
 * `prevKey` to `nextKey` should start a display hold.
 *
 * `prevKey === undefined` means this is the component's first observation
 * (mount, including after a page reload). A trick completed before we
 * mounted is history, not news — hold it only if it is still on the table
 * (`trick-end`), otherwise every remount would flash a stale trick.
 */
export function shouldHoldTrick(
  prevKey: string | null | undefined,
  nextKey: string | null,
  phase: ClientGameState['phase']
): boolean {
  if (nextKey === null) return false;
  if (prevKey === undefined) return phase === 'trick-end';
  return nextKey !== prevKey;
}
