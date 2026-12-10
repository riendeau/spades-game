import { createInitialGameState, type Card } from '@spades/shared';
import { describe, it, expect } from 'vitest';
import { GameInstance } from '../game-instance.js';

function createFourPlayerGame(): GameInstance {
  const state = createInitialGameState('test-room');
  const game = new GameInstance(state);

  for (let i = 0; i < 4; i++) {
    game.addPlayer(`p${i}`, `Player ${i}`);
  }
  for (let i = 0; i < 4; i++) {
    game.setPlayerReady(`p${i}`);
  }

  return game;
}

function startAndDeal(game: GameInstance): void {
  const result = game.startGame();
  if (!result.valid) throw new Error(`startGame failed: ${result.error}`);
}

function bidAll(game: GameInstance, bid = 3): void {
  for (let i = 0; i < 4; i++) {
    const pos = ((game.getState().dealerPosition + 1 + i) % 4) as 0 | 1 | 2 | 3;
    const player = game.getState().players.find((p) => p.position === pos)!;
    const result = game.makeBid(player.id, bid);
    if (!result.valid)
      throw new Error(`Bid failed for ${player.id}: ${result.error}`);
  }
}

// Play one card for whoever's turn it is, following suit when possible.
function playOne(game: GameInstance): void {
  const state = game.getState();
  const player = state.players.find(
    (p) => p.position === state.currentPlayerPosition
  )!;
  const hand = game.getPlayerHand(player.id);
  const leadSuit = state.currentRound!.currentTrick.leadSuit;
  const card: Card = leadSuit
    ? (hand.find((c) => c.suit === leadSuit) ?? hand[0])
    : (hand.find((c) => c.suit !== 'spades') ?? hand[0]);
  const result = game.playCard(player.id, card);
  if (!result.valid) throw new Error(`playCard failed: ${result.error}`);
}

describe('GameInstance', () => {
  describe('toClientState lastTrick', () => {
    it('is null before any trick completes', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);
      expect(game.toClientState().currentRound!.lastTrick).toBeNull();
      for (let i = 0; i < 3; i++) playOne(game);
      expect(game.toClientState().currentRound!.lastTrick).toBeNull();
    });

    it('exposes the trick on the table during trick-end, then the collected trick', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);
      for (let i = 0; i < 4; i++) playOne(game);

      const atTrickEnd = game.toClientState();
      expect(atTrickEnd.phase).toBe('trick-end');
      const onTable = atTrickEnd.currentRound!.lastTrick!;
      expect(onTable.trickNumber).toBe(1);
      expect(onTable.plays).toHaveLength(4);
      expect(onTable.plays).toEqual(
        atTrickEnd.currentRound!.currentTrick.plays
      );
      expect(onTable.winner).toBe(
        game.getState().currentRound!.currentTrick.winner
      );

      game.collectTrick();

      // The update that clears the table must still carry all four cards —
      // a client that never rendered the trick-end update relies on this.
      const afterCollect = game.toClientState();
      expect(afterCollect.currentRound!.currentTrick.plays).toHaveLength(0);
      expect(afterCollect.currentRound!.lastTrick).toEqual(onTable);

      // It stays the last trick while the next one is in progress
      playOne(game);
      expect(game.toClientState().currentRound!.lastTrick).toEqual(onTable);
    });

    it('numbers tricks sequentially and resets with the next round', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);
      for (let trick = 1; trick <= 13; trick++) {
        for (let i = 0; i < 4; i++) playOne(game);
        expect(game.toClientState().currentRound!.lastTrick!.trickNumber).toBe(
          trick
        );
        game.collectTrick();
      }
      expect(game.getState().phase).toBe('round-end');
      expect(game.toClientState().currentRound!.lastTrick!.trickNumber).toBe(
        13
      );

      game.startNextRound();
      expect(game.toClientState().currentRound!.lastTrick).toBeNull();
    });
  });

  describe('hand tracking', () => {
    it('should populate playerHands after dealing', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);

      for (let i = 0; i < 4; i++) {
        const hand = game.getPlayerHand(`p${i}`);
        expect(hand).toHaveLength(13);
      }
    });

    it('should remove a played card from playerHands', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);

      const currentPos = game.getState().currentPlayerPosition;
      const player = game
        .getState()
        .players.find((p) => p.position === currentPos)!;
      const hand = game.getPlayerHand(player.id);

      // Find a card that is valid to play (any card works on first trick lead)
      // but must not be a spade (can't lead spades until broken)
      const nonSpade = hand.find((c) => c.suit !== 'spades');
      const cardToPlay = nonSpade ?? hand[0]; // fallback if all spades (extremely unlikely)

      const result = game.playCard(player.id, cardToPlay);
      expect(result.valid).toBe(true);

      const newHand = game.getPlayerHand(player.id);
      expect(newHand).toHaveLength(12);
      expect(
        newHand.some(
          (c) => c.suit === cardToPlay.suit && c.rank === cardToPlay.rank
        )
      ).toBe(false);
    });

    it('should reject playing a card not in hand', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);

      const currentPos = game.getState().currentPlayerPosition;
      const player = game
        .getState()
        .players.find((p) => p.position === currentPos)!;

      const fakeCard: Card = { suit: 'spades', rank: 'A' };
      const hand = game.getPlayerHand(player.id);
      const hasCard = hand.some(
        (c) => c.suit === fakeCard.suit && c.rank === fakeCard.rank
      );

      // If the player happens to have ace of spades, pick a different fake card
      const cardToReject: Card = hasCard
        ? { suit: 'diamonds', rank: '2' }
        : fakeCard;

      // Make sure this card isn't actually in hand
      const actuallyHas = hand.some(
        (c) => c.suit === cardToReject.suit && c.rank === cardToReject.rank
      );
      if (actuallyHas) return; // skip if unlucky with random deal

      const result = game.playCard(player.id, cardToReject);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Card not in hand');
    });

    it('should track hands correctly through a full trick', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);

      // Play 4 cards (one full trick)
      for (let i = 0; i < 4; i++) {
        const state = game.getState();
        const currentPos = state.currentPlayerPosition;
        const player = state.players.find((p) => p.position === currentPos)!;
        const hand = game.getPlayerHand(player.id);

        // Find a playable card
        let cardToPlay: Card;
        if (i === 0) {
          // Leader: pick non-spade
          cardToPlay = hand.find((c) => c.suit !== 'spades') ?? hand[0];
        } else {
          // Follower: must follow lead suit if possible
          const leadSuit = state.currentRound!.currentTrick.leadSuit;
          const suitCard = hand.find((c) => c.suit === leadSuit);
          cardToPlay =
            suitCard ?? hand.find((c) => c.suit !== 'spades') ?? hand[0];
        }

        const result = game.playCard(player.id, cardToPlay);
        expect(result.valid).toBe(true);
        expect(game.getPlayerHand(player.id)).toHaveLength(
          12 - (i === 0 ? 0 : 0)
        );
        // Each player should have exactly 12 cards after playing
        expect(game.getPlayerHand(player.id)).toHaveLength(12);
      }

      // All 4 players should have 12 cards
      for (let i = 0; i < 4; i++) {
        expect(game.getPlayerHand(`p${i}`)).toHaveLength(12);
      }
    });

    it('should update playerHands after startNextRound deals new cards', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game);

      // Play all 13 tricks
      for (let trick = 0; trick < 13; trick++) {
        for (let play = 0; play < 4; play++) {
          const state = game.getState();
          const currentPos = state.currentPlayerPosition;
          const player = state.players.find((p) => p.position === currentPos)!;
          const hand = game.getPlayerHand(player.id);

          let cardToPlay: Card;
          if (play === 0) {
            cardToPlay = hand.find((c) => c.suit !== 'spades') ?? hand[0];
          } else {
            const leadSuit = state.currentRound!.currentTrick.leadSuit;
            const suitCard = hand.find((c) => c.suit === leadSuit);
            cardToPlay = suitCard ?? hand[0];
          }

          game.playCard(player.id, cardToPlay);
        }
        game.collectTrick();
      }

      // After 13 tricks, all hands should be empty
      for (let i = 0; i < 4; i++) {
        expect(game.getPlayerHand(`p${i}`)).toHaveLength(0);
      }

      // Start next round — hands should be repopulated
      expect(game.getState().phase).toBe('round-end');
      game.startNextRound();

      for (let i = 0; i < 4; i++) {
        expect(game.getPlayerHand(`p${i}`)).toHaveLength(13);
      }
    });
  });

  describe('round bid tracking', () => {
    it('should record 4 round bids after a complete round', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game, 3);

      // Play all 13 tricks
      for (let trick = 0; trick < 13; trick++) {
        for (let play = 0; play < 4; play++) {
          const state = game.getState();
          const currentPos = state.currentPlayerPosition;
          const player = state.players.find((p) => p.position === currentPos)!;
          const hand = game.getPlayerHand(player.id);

          let cardToPlay: Card;
          if (play === 0) {
            cardToPlay = hand.find((c) => c.suit !== 'spades') ?? hand[0];
          } else {
            const leadSuit = state.currentRound!.currentTrick.leadSuit;
            const suitCard = hand.find((c) => c.suit === leadSuit);
            cardToPlay = suitCard ?? hand[0];
          }

          game.playCard(player.id, cardToPlay);
        }
        game.collectTrick();
      }

      const roundBids = game.getRoundBids();
      expect(roundBids).toHaveLength(4);

      // Each bid should be 3 (what we bid)
      for (const rb of roundBids) {
        expect(rb.bid).toBe(3);
        expect(rb.roundNumber).toBe(1);
        expect(rb.isNil).toBe(false);
        expect(rb.isBlindNil).toBe(false);
        expect(rb.position).toBeGreaterThanOrEqual(0);
        expect(rb.position).toBeLessThanOrEqual(3);
        expect(rb.tricksWon).toBeGreaterThanOrEqual(0);
      }

      // Total tricks won across all players should be 13
      const totalTricks = roundBids.reduce((sum, rb) => sum + rb.tricksWon, 0);
      expect(totalTricks).toBe(13);
    });

    it('should accumulate bids across multiple rounds', () => {
      const game = createFourPlayerGame();
      startAndDeal(game);
      bidAll(game, 3);

      // Play round 1
      for (let trick = 0; trick < 13; trick++) {
        for (let play = 0; play < 4; play++) {
          const state = game.getState();
          const currentPos = state.currentPlayerPosition;
          const player = state.players.find((p) => p.position === currentPos)!;
          const hand = game.getPlayerHand(player.id);

          let cardToPlay: Card;
          if (play === 0) {
            cardToPlay = hand.find((c) => c.suit !== 'spades') ?? hand[0];
          } else {
            const leadSuit = state.currentRound!.currentTrick.leadSuit;
            const suitCard = hand.find((c) => c.suit === leadSuit);
            cardToPlay = suitCard ?? hand[0];
          }

          game.playCard(player.id, cardToPlay);
        }
        game.collectTrick();
      }

      expect(game.getRoundBids()).toHaveLength(4);

      // Start round 2
      game.startNextRound();
      bidAll(game, 4);

      for (let trick = 0; trick < 13; trick++) {
        for (let play = 0; play < 4; play++) {
          const state = game.getState();
          const currentPos = state.currentPlayerPosition;
          const player = state.players.find((p) => p.position === currentPos)!;
          const hand = game.getPlayerHand(player.id);

          let cardToPlay: Card;
          if (play === 0) {
            cardToPlay = hand.find((c) => c.suit !== 'spades') ?? hand[0];
          } else {
            const leadSuit = state.currentRound!.currentTrick.leadSuit;
            const suitCard = hand.find((c) => c.suit === leadSuit);
            cardToPlay = suitCard ?? hand[0];
          }

          game.playCard(player.id, cardToPlay);
        }
        game.collectTrick();
      }

      const allBids = game.getRoundBids();
      expect(allBids).toHaveLength(8); // 4 per round * 2 rounds

      const round1Bids = allBids.filter((rb) => rb.roundNumber === 1);
      const round2Bids = allBids.filter((rb) => rb.roundNumber === 2);
      expect(round1Bids).toHaveLength(4);
      expect(round2Bids).toHaveLength(4);

      for (const rb of round1Bids) expect(rb.bid).toBe(3);
      for (const rb of round2Bids) expect(rb.bid).toBe(4);
    });
  });
});
