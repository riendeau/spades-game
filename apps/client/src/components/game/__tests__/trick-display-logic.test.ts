import type { Card, ClientGameState } from '@spades/shared';
import { describe, expect, it } from 'vitest';
import {
  lastTrickKey,
  liveTrickKey,
  shouldHoldTrick,
} from '../trick-display-logic';

const RANKS: Card['rank'][] = ['2', '3', '4', '5'];

function state(
  phase: ClientGameState['phase'],
  completed: number,
  livePlays: number
): ClientGameState {
  const plays = ['p0', 'p1', 'p2', 'p3'].map(
    (playerId, i): { playerId: string; card: Card } => ({
      playerId,
      card: { suit: 'hearts', rank: RANKS[i] },
    })
  );
  return {
    id: 'r',
    phase,
    players: [],
    scores: {} as ClientGameState['scores'],
    currentRound: {
      roundNumber: 2,
      bids: [],
      currentTrick: { plays: plays.slice(0, livePlays), leadSuit: 'hearts' },
      tricksWon: {},
      spadesBroken: false,
      lastTrick:
        completed === 0
          ? null
          : { trickNumber: completed, plays, leadSuit: 'hearts', winner: 'p0' },
    },
    dealerPosition: 0,
    currentPlayerPosition: 0,
    turnStartedAt: null,
    winningScore: 500,
  };
}

describe('trick keys', () => {
  it('live trick is the one after the last completed, except during trick-end', () => {
    expect(liveTrickKey(state('playing', 0, 2))).toBe('2:1');
    expect(lastTrickKey(state('playing', 0, 2))).toBeNull();

    // 4th card lands: the live trick IS the completed trick (same key, so
    // the cards already on the table are not remounted when the hold starts)
    const trickEnd = state('trick-end', 1, 4);
    expect(lastTrickKey(trickEnd)).toBe('2:1');
    expect(liveTrickKey(trickEnd)).toBe('2:1');

    const collected = state('playing', 1, 0);
    expect(lastTrickKey(collected)).toBe('2:1');
    expect(liveTrickKey(collected)).toBe('2:2');
  });
});

describe('shouldHoldTrick', () => {
  it('holds when the 4th card arrives normally (trick-end observed)', () => {
    const s = state('trick-end', 1, 4);
    expect(shouldHoldTrick(null, lastTrickKey(s), s.phase)).toBe(true);
  });

  it('does not re-hold when the cleared update follows the trick-end one', () => {
    const s = state('playing', 1, 0);
    expect(shouldHoldTrick('2:1', lastTrickKey(s), s.phase)).toBe(false);
  });

  it('holds when the trick-end update was never rendered (the lag bug)', () => {
    // The client last rendered 3 cards (no completed trick yet); the next
    // state it renders already has the table cleared. Without lastTrick in
    // that state the 4th card was never shown at all.
    const s = state('playing', 1, 0);
    expect(shouldHoldTrick(null, lastTrickKey(s), s.phase)).toBe(true);
  });

  it('holds when the next lead arrived in the same burst', () => {
    const s = state('playing', 1, 1);
    expect(shouldHoldTrick(null, lastTrickKey(s), s.phase)).toBe(true);
  });

  it('on mount, holds only a trick still on the table', () => {
    expect(shouldHoldTrick(undefined, '2:1', 'trick-end')).toBe(true);
    expect(shouldHoldTrick(undefined, '2:1', 'playing')).toBe(false);
    expect(shouldHoldTrick(undefined, null, 'playing')).toBe(false);
  });

  it('does not hold when a new round clears lastTrick', () => {
    expect(shouldHoldTrick('1:13', null, 'bidding')).toBe(false);
  });
});
