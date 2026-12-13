import { getAntiElevenStatus } from '@spades/mods';
import {
  type GameState,
  type GameConfig,
  type Card,
  type PlayerId,
  type Position,
  type ClientGameState,
  type RoundEffect,
  type ScoreHistoryEntry,
  processAction,
  DEFAULT_GAME_CONFIG,
  type GameAction,
  type ActionResult,
  type SideEffect,
} from '@spades/shared';
import { hookExecutor } from '../mods/hook-executor.js';

export interface RoundBidData {
  roundNumber: number;
  playerId: PlayerId;
  position: Position;
  bid: number;
  isNil: boolean;
  isBlindNil: boolean;
  tricksWon: number;
}

export class GameInstance {
  private state: GameState;
  private config: GameConfig;
  private modState = new Map<string, unknown>();
  private teamNames: { team1: string; team2: string } | null = null;
  private roundEffects: RoundEffect[] = [];
  private roundBids: RoundBidData[] = [];
  private scoreHistory: ScoreHistoryEntry[] = [
    { round: 0, team1Score: 0, team2Score: 0 },
  ];

  constructor(
    initialState: GameState,
    config: GameConfig = DEFAULT_GAME_CONFIG
  ) {
    this.state = initialState;
    this.config = config;
  }

  getState(): GameState {
    return this.state;
  }

  getConfig(): GameConfig {
    return this.config;
  }

  getPlayerHand(playerId: PlayerId): Card[] {
    return this.state.players.find((p) => p.id === playerId)?.hand ?? [];
  }

  getModState(modId: string): unknown {
    return this.modState.get(modId);
  }

  getRoundEffects(): RoundEffect[] {
    return this.roundEffects;
  }

  getScoreHistory(): ScoreHistoryEntry[] {
    return this.scoreHistory;
  }

  getRoundBids(): RoundBidData[] {
    return this.roundBids;
  }

  getTeamNames(): { team1: string; team2: string } | null {
    return this.teamNames;
  }

  setTeamNames(names: { team1: string; team2: string }): void {
    this.teamNames = names;
  }

  setModState(modId: string, state: unknown): void {
    this.modState.set(modId, state);
  }

  dispatch(action: GameAction): ActionResult {
    const result = processAction(this.state, action, this.config);

    if (result.valid) {
      this.state = result.state;
    }

    return result;
  }

  // Mod-computed disabled bids for the current bidder. Returns [] outside the
  // bidding phase or when playerId isn't the current bidder. Runs the
  // onCalculateDisabledBids hook chain and persists any modState it produces,
  // so the first call for a turn makes the (possibly random) decision and
  // every later call — including the makeBid() enforcement check — reads the
  // same cached decision.
  getDisabledBids(playerId: PlayerId): number[] {
    if (this.state.phase !== 'bidding') return [];

    const player = this.state.players.find((p) => p.id === playerId);
    if (player?.position !== this.state.currentPlayerPosition) {
      return [];
    }

    const context = hookExecutor.executeCalculateDisabledBids({
      gameState: this.state,
      config: this.config,
      playerId,
      currentBids: this.state.currentRound?.bids ?? [],
      modState: this.getModState('anti-eleven'),
      disabledBids: [],
    });

    if (context.modState !== undefined) {
      this.setModState('anti-eleven', context.modState);
    }

    return context.disabledBids;
  }

  // The most recently completed trick: the one on the table during
  // 'trick-end' (its winner is already decided), otherwise the last one
  // collected this round.
  private getLastTrick(): NonNullable<
    ClientGameState['currentRound']
  >['lastTrick'] {
    const round = this.state.currentRound;
    if (!round) return null;
    const onTable = round.currentTrick;
    if (this.state.phase === 'trick-end' && onTable.winner) {
      return {
        trickNumber: round.tricks.length + 1,
        plays: onTable.plays,
        leadSuit: onTable.leadSuit,
        winner: onTable.winner,
      };
    }
    const collected = round.tricks.at(-1);
    if (!collected?.winner) return null;
    return {
      trickNumber: round.tricks.length,
      plays: collected.plays,
      leadSuit: collected.leadSuit,
      winner: collected.winner,
    };
  }

  toClientState(): ClientGameState {
    const tricksWon: Record<PlayerId, number> = {};
    this.state.players.forEach((p) => {
      tricksWon[p.id] = 0;
    });

    if (this.state.currentRound) {
      for (const trick of this.state.currentRound.tricks) {
        if (trick.winner) {
          tricksWon[trick.winner]++;
        }
      }
    }

    const result: ClientGameState = {
      id: this.state.id,
      phase: this.state.phase,
      players: this.state.players.map((p) => ({
        id: p.id,
        nickname: p.nickname,
        pictureUrl: p.pictureUrl,
        position: p.position,
        team: p.team,
        cardCount: p.hand.length,
        connected: p.connected,
        ready: p.ready,
      })),
      scores: this.state.scores,
      currentRound: this.state.currentRound
        ? {
            roundNumber: this.state.currentRound.roundNumber,
            bids: this.state.currentRound.bids,
            currentTrick: {
              plays: this.state.currentRound.currentTrick.plays,
              leadSuit: this.state.currentRound.currentTrick.leadSuit,
            },
            tricksWon,
            spadesBroken: this.state.currentRound.spadesBroken,
            lastTrick: this.getLastTrick(),
          }
        : null,
      dealerPosition: this.state.dealerPosition,
      currentPlayerPosition: this.state.currentPlayerPosition,
      turnStartedAt: null,
      winningScore: this.state.winningScore,
      teamNames: this.teamNames ?? undefined,
    };

    // Calculate disabled bids for current bidder
    if (this.state.phase === 'bidding') {
      const currentPlayer = this.state.players.find(
        (p) => p.position === this.state.currentPlayerPosition
      );

      if (currentPlayer) {
        const disabledBids = this.getDisabledBids(currentPlayer.id);
        if (disabledBids.length > 0) {
          result.disabledBids = disabledBids;
        }
      }
    }

    // After the block above, so the 4th bidder's decision is already made.
    const antiEleven = this.getAntiElevenIndicator();
    if (antiEleven) {
      result.antiEleven = antiEleven;
    }

    return result;
  }

  // The anti-11 mod's odds and whether it has fired, for every player to see.
  // A firing shows up in the very update that rolls it (the 4th bidder's turn
  // starting), since toClientState() computes this after getDisabledBids().
  private getAntiElevenIndicator(): ClientGameState['antiEleven'] {
    if (!hookExecutor.getAllModIds().includes('anti-eleven')) return undefined;
    return getAntiElevenStatus(this.getModState('anti-eleven'));
  }

  addPlayer(
    playerId: PlayerId,
    nickname: string,
    pictureUrl: string | null = null
  ): ActionResult {
    return this.dispatch({
      type: 'PLAYER_JOIN',
      playerId,
      nickname,
      pictureUrl,
    });
  }

  removePlayer(playerId: PlayerId): ActionResult {
    return this.dispatch({
      type: 'PLAYER_LEAVE',
      playerId,
    });
  }

  setPlayerReady(playerId: PlayerId): ActionResult {
    return this.dispatch({
      type: 'PLAYER_READY',
      playerId,
    });
  }

  reconnectPlayer(playerId: PlayerId): ActionResult {
    return this.dispatch({
      type: 'PLAYER_RECONNECT',
      playerId,
    });
  }

  disconnectPlayer(playerId: PlayerId): ActionResult {
    return this.dispatch({
      type: 'PLAYER_DISCONNECT',
      playerId,
    });
  }

  startGame(): ActionResult {
    const startResult = this.dispatch({ type: 'START_GAME' });
    if (!startResult.valid) return startResult;

    return this.dispatch({ type: 'DEAL_CARDS' });
  }

  makeBid(
    playerId: PlayerId,
    bid: number,
    isNil = false,
    isBlindNil = false
  ): ActionResult {
    // Server-side enforcement of mod-disabled bids. The client disables the
    // matching buttons, but that's cosmetic — a crafted or stale client can
    // still emit the bid, so it must be rejected here.
    if (!isNil && !isBlindNil && this.getDisabledBids(playerId).includes(bid)) {
      return {
        state: this.state,
        valid: false,
        error: 'That bid is currently disabled by a game mod',
      };
    }

    return this.dispatch({
      type: 'MAKE_BID',
      playerId,
      bid,
      isNil,
      isBlindNil,
    });
  }

  playCard(playerId: PlayerId, card: Card): ActionResult {
    return this.dispatch({
      type: 'PLAY_CARD',
      playerId,
      card,
    });
  }

  // Dispatches COLLECT_TRICK (and END_ROUND if the round is over). Must only
  // be called when the game is in the 'trick-end' phase — i.e. after playCard()
  // has returned a result containing a TRICK_COMPLETE side effect.
  collectTrick(): ActionResult {
    const collectResult = this.dispatch({ type: 'COLLECT_TRICK' });

    // If round ended, process scoring and run mod hooks
    let endRoundSideEffects: SideEffect[] = [];
    if (this.getState().phase === 'round-end') {
      // Capture bid and trick data before END_ROUND
      const bids = this.state.currentRound!.bids;
      const roundNumber = this.state.currentRound!.roundNumber;

      const playerTricksWon: Record<PlayerId, number> = {};
      for (const p of this.state.players) {
        playerTricksWon[p.id] = 0;
      }
      for (const trick of this.state.currentRound!.tricks) {
        if (trick.winner) {
          playerTricksWon[trick.winner]++;
        }
      }

      const endRoundResult = this.dispatch({ type: 'END_ROUND' });
      endRoundSideEffects = endRoundResult.sideEffects ?? [];

      const roundSummary = endRoundSideEffects.find(
        (e): e is Extract<SideEffect, { type: 'ROUND_COMPLETE' }> =>
          e.type === 'ROUND_COMPLETE'
      )?.summary;

      if (roundSummary) {
        this.scoreHistory.push({
          round: roundSummary.roundNumber,
          team1Score: this.state.scores.team1.score,
          team2Score: this.state.scores.team2.score,
        });

        // Record all player bids for this round
        for (const bid of bids) {
          const player = this.state.players.find((p) => p.id === bid.playerId)!;
          this.roundBids.push({
            roundNumber,
            playerId: bid.playerId,
            position: player.position,
            bid: bid.bid,
            isNil: bid.isNil,
            isBlindNil: bid.isBlindNil,
            tricksWon: playerTricksWon[bid.playerId] ?? 0,
          });
        }

        this.roundEffects = [];

        for (const modId of hookExecutor.getAllModIds()) {
          const hookResult = hookExecutor.executeRoundEnd(
            {
              gameState: this.state,
              config: this.config,
              roundSummary,
              modState: this.getModState(modId),
            },
            modId
          );

          if (hookResult.modState !== undefined) {
            this.setModState(modId, hookResult.modState);
          }

          if (hookResult.effects) {
            this.roundEffects.push(...hookResult.effects);
          }
        }
      }
    }

    return {
      ...collectResult,
      state: this.state,
      sideEffects: [
        ...(collectResult.sideEffects ?? []),
        ...endRoundSideEffects,
      ],
    };
  }

  startNextRound(): ActionResult {
    const nextResult = this.dispatch({ type: 'START_NEXT_ROUND' });
    if (!nextResult.valid) return nextResult;

    return this.dispatch({ type: 'DEAL_CARDS' });
  }

  replacePlayer(
    playerId: PlayerId,
    nickname: string,
    pictureUrl: string | null = null
  ): ActionResult {
    return this.dispatch({
      type: 'PLAYER_REPLACE',
      playerId,
      nickname,
      pictureUrl,
    });
  }

  viewCards(playerId: PlayerId): ActionResult {
    return this.dispatch({ type: 'PLAYER_VIEW_CARDS', playerId });
  }

  movePlayerToSeat(playerId: PlayerId, newPosition: Position): ActionResult {
    return this.dispatch({
      type: 'PLAYER_CHANGE_SEAT',
      playerId,
      newPosition,
    });
  }
}
