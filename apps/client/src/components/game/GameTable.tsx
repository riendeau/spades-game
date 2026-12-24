import type {
  Card as CardType,
  ClientGameState,
  PlayerId,
  Position,
  ScoreHistoryEntry,
} from '@spades/shared';
import { getPlayableCards } from '@spades/shared';
import { useState, useMemo, useEffect } from 'react';
import { HOLIDAY_THEME } from '../../holiday';
import { useIsMobile } from '../../hooks/use-is-mobile';
import {
  TEAM_ACCENT_COLORS,
  TEAM_ACCENT_RGB,
  TEAM_COLORS,
  TEAM_RGB,
} from '../../styles/colors';
import { AdUnit } from '../ads/AdUnit';
import { BiddingPanel } from '../bidding/BiddingPanel';
import { DealerHat } from '../holiday/SantaHat';
import { Avatar } from '../ui/Avatar';
import { AntiElevenIndicator } from './AntiElevenIndicator';
import { OpponentArea } from './OpponentArea';
import { PlayerHand } from './PlayerHand';
import { ScoreBoard } from './ScoreBoard';
import { ScoreChartModal } from './ScoreChartModal';
import { TableFelt, TableWatermark } from './TableFelt';
import { TeamNameRevealModal } from './TeamNameRevealModal';
import { TrickArea } from './TrickArea';

interface GameTableProps {
  gameState: ClientGameState;
  myPosition: Position;
  myHand: CardType[];
  cardsRevealed: boolean;
  scoreHistory: ScoreHistoryEntry[];
  onPlayCard: (card: CardType) => void;
  onBid: (bid: number, isNil?: boolean, isBlindNil?: boolean) => void;
  onRevealCards: () => void;
  onOpenSeat?: (playerId: PlayerId) => void;
  onKickIdle?: (playerId: PlayerId) => void;
  teamNameReveal?: {
    players: { nickname: string; team: 'team1' | 'team2' }[];
    teamNames: { team1: string; team2: string; startButton?: string } | null;
  } | null;
  onDismissTeamNames?: () => void;
}

export function GameTable({
  gameState,
  myPosition,
  myHand,
  cardsRevealed,
  scoreHistory,
  onPlayCard,
  onBid,
  onRevealCards,
  onOpenSeat,
  onKickIdle,
  teamNameReveal,
  onDismissTeamNames,
}: GameTableProps) {
  const [showScoreChart, setShowScoreChart] = useState(false);
  const [isCollecting, setIsCollecting] = useState(false);
  const [reviewingLastTrick, setReviewingLastTrick] = useState(false);
  const isMobile = useIsMobile();
  const isMyTurn = gameState.currentPlayerPosition === myPosition;
  const isBidding = gameState.phase === 'bidding';
  const isPlaying = gameState.phase === 'playing';

  // Self-warning for idle timer: show after 90s of own inactivity
  const idleTimerActive =
    isMyTurn && (isBidding || isPlaying) && gameState.turnStartedAt != null;
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(
    null
  );
  useEffect(() => {
    if (!idleTimerActive || !gameState.turnStartedAt) {
      return () => setIdleWarningSeconds(null);
    }
    const WARNING_THRESHOLD = 90; // seconds
    const KICK_THRESHOLD = 120;
    const turnStartedAt = gameState.turnStartedAt;
    const tick = () => {
      const elapsed = (Date.now() - turnStartedAt) / 1000;
      if (elapsed >= WARNING_THRESHOLD) {
        setIdleWarningSeconds(Math.max(0, Math.ceil(KICK_THRESHOLD - elapsed)));
      } else {
        setIdleWarningSeconds(null);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => {
      clearInterval(interval);
      setIdleWarningSeconds(null);
    };
  }, [idleTimerActive, gameState.turnStartedAt]);

  // Reviewable once a trick has been swept: not while one is still held on
  // the table (it's visible anyway) and not outside the playing phase.
  const canReviewLastTrick =
    isPlaying && !isCollecting && gameState.currentRound?.lastTrick != null;

  const myPlayer = gameState.players.find((p) => p.position === myPosition);
  const myPlayerId = myPlayer?.id;

  const playableCards = useMemo(() => {
    if (!isPlaying || !isMyTurn || !myPlayerId) return undefined;
    return getPlayableCards(gameState, myPlayerId, myHand);
  }, [isPlaying, isMyTurn, myPlayerId, gameState, myHand]);

  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        color: '#fff',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <TableFelt compact={isMobile} />
      {/* Top bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          padding: isMobile ? '4px 8px' : '16px',
          position: 'relative',
          zIndex: 3,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
          <ScoreBoard gameState={gameState} compact={isMobile} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <button
              onClick={() => setShowScoreChart(true)}
              disabled={scoreHistory.length <= 1}
              title="Score Progression"
              style={{
                background: 'rgba(255,255,255,0.95)',
                border: 'none',
                borderRadius: '8px',
                padding: isMobile ? '4px 6px' : '6px 8px',
                cursor: scoreHistory.length > 1 ? 'pointer' : 'default',
                opacity: scoreHistory.length > 1 ? 1 : 0.4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg
                width={isMobile ? 16 : 20}
                height={isMobile ? 16 : 20}
                viewBox="0 0 20 20"
                fill="none"
              >
                <path
                  d="M3 15L7 9L11 12L17 5"
                  stroke={TEAM_COLORS.team1}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M3 15L8 11L12 14L17 8"
                  stroke={TEAM_COLORS.team2}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              data-testid="last-trick-toggle"
              onClick={() => setReviewingLastTrick((r) => !r)}
              disabled={!canReviewLastTrick}
              aria-pressed={reviewingLastTrick && canReviewLastTrick}
              aria-label="Last trick"
              title="Last Trick"
              style={{
                background:
                  reviewingLastTrick && canReviewLastTrick
                    ? '#fde68a'
                    : 'rgba(255,255,255,0.95)',
                border: 'none',
                borderRadius: '8px',
                padding: isMobile ? '4px 6px' : '6px 8px',
                cursor: canReviewLastTrick ? 'pointer' : 'default',
                opacity: canReviewLastTrick ? 1 : 0.4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {/* A card with a counter-clockwise "go back" arrow */}
              <svg
                width={isMobile ? 16 : 20}
                height={isMobile ? 16 : 20}
                viewBox="0 0 20 20"
                fill="none"
              >
                <rect
                  x="8.5"
                  y="2.5"
                  width="9"
                  height="13"
                  rx="1.5"
                  stroke="#1f2937"
                  strokeWidth="1.6"
                />
                <path
                  d="M8 17.5A5.5 5.5 0 0 1 2.5 12V9.5"
                  stroke={TEAM_COLORS.team1}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <path
                  d="M0.5 11.5L2.5 9.5L4.5 11.5"
                  stroke={TEAM_COLORS.team1}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            {gameState.antiEleven && (
              <AntiElevenIndicator
                chance={gameState.antiEleven.chance}
                fired={gameState.antiEleven.fired}
                compact={isMobile}
              />
            )}
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: '4px',
          }}
        >
          {!isMobile && (
            <AdUnit
              slot="8297080653"
              format="horizontal"
              style={{ width: '350px', height: '75px' }}
            />
          )}
          <div
            style={{
              color: '#fff',
              fontSize: isMobile ? '12px' : '14px',
              opacity: 0.8,
            }}
          >
            Room: {gameState.id}
          </div>
        </div>
      </div>

      {/* Game area */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          position: 'relative',
          zIndex: 3,
        }}
      >
        {/* Top opponent */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            padding: isMobile ? '2px 6px' : '20px',
          }}
        >
          <OpponentArea
            gameState={gameState}
            myPosition={myPosition}
            relativePosition="top"
            compact={isMobile}
            onOpenSeat={onOpenSeat}
            onKickIdle={onKickIdle}
          />
        </div>

        {/* Middle section with left opponent, trick area, right opponent */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: isMobile ? '0 6px' : '0 20px',
            minHeight: 0,
            position: 'relative',
          }}
        >
          <TableWatermark />
          <OpponentArea
            gameState={gameState}
            myPosition={myPosition}
            relativePosition="left"
            compact={isMobile}
            onOpenSeat={onOpenSeat}
            onKickIdle={onKickIdle}
          />

          {/* Absolutely centered so side opponents don't affect position */}
          <div
            style={{
              position: 'absolute',
              // Above the badges, which overlap this on phones
              zIndex: 1,
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              maxWidth: isMobile ? '360px' : '500px',
              width: isBidding ? '100%' : undefined,
              pointerEvents: 'auto',
            }}
          >
            {isBidding ? (
              <BiddingPanel
                gameState={gameState}
                myPosition={myPosition}
                cardsRevealed={cardsRevealed}
                onBid={onBid}
                onRevealCards={onRevealCards}
                compact={isMobile}
              />
            ) : (
              <TrickArea
                gameState={gameState}
                myPosition={myPosition}
                compact={isMobile}
                onCollectingChange={setIsCollecting}
                reviewing={reviewingLastTrick && canReviewLastTrick}
                onReviewingChange={setReviewingLastTrick}
              />
            )}
          </div>

          <OpponentArea
            gameState={gameState}
            myPosition={myPosition}
            relativePosition="right"
            compact={isMobile}
            onOpenSeat={onOpenSeat}
            onKickIdle={onKickIdle}
          />

          {teamNameReveal && onDismissTeamNames && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                zIndex: 10,
              }}
            >
              <TeamNameRevealModal
                players={teamNameReveal.players}
                teamNames={teamNameReveal.teamNames}
                onClose={onDismissTeamNames}
              />
            </div>
          )}
        </div>

        {/* My player name badge — south position on the table */}
        {myPlayer && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              padding: isMobile ? '2px 6px 10px' : '8px 20px 20px',
            }}
          >
            <div
              data-testid={`player-badge-${myPosition}`}
              style={{
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                gap: isMobile ? '6px' : '16px',
                padding: isMobile ? '6px' : '16px',
                borderRadius: '10px',
                backgroundColor: isMyTurn
                  ? `rgba(${TEAM_ACCENT_RGB[myPlayer.team]}, 0.22)`
                  : `rgba(${TEAM_RGB[myPlayer.team]}, 0.07)`,
                border: isMyTurn
                  ? `2px solid ${TEAM_ACCENT_COLORS[myPlayer.team]}`
                  : `2px solid rgba(${TEAM_RGB[myPlayer.team]}, 0.35)`,
                boxShadow: isMyTurn
                  ? `0 0 0 2px rgba(${TEAM_ACCENT_RGB[myPlayer.team]}, 0.35), 0 0 20px 4px rgba(${TEAM_ACCENT_RGB[myPlayer.team]}, 0.85)`
                  : 'none',
                transition:
                  'background-color 0.2s, border-color 0.2s, box-shadow 0.2s',
              }}
            >
              {HOLIDAY_THEME && gameState.dealerPosition === myPosition && (
                <DealerHat compact={isMobile} />
              )}
              <Avatar url={myPlayer.pictureUrl} size={isMobile ? 24 : 44} />
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '2px',
                }}
              >
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: isMobile ? '12px' : '18px',
                    color: '#f9fafb',
                  }}
                >
                  {myPlayer.nickname}
                </span>
                <span
                  style={{
                    fontSize: isMobile ? '10px' : '14px',
                    color: '#d1d5db',
                  }}
                >
                  {(() => {
                    const myBid = gameState.currentRound?.bids.find(
                      (b) => b.playerId === myPlayerId
                    );
                    const bidLabel = myBid
                      ? myBid.isBlindNil
                        ? 'BNL'
                        : myBid.isNil
                          ? 'Nil'
                          : myBid.bid
                      : '—';
                    const tricksWon =
                      gameState.currentRound?.tricksWon[myPlayerId ?? ''] ?? 0;
                    return `Bid: ${bidLabel} | Won: ${tricksWon}`;
                  })()}
                </span>
                {idleWarningSeconds !== null && (
                  <span
                    style={{
                      fontSize: isMobile ? '10px' : '12px',
                      color: idleWarningSeconds <= 10 ? '#ef4444' : '#f59e0b',
                      fontWeight: 600,
                      marginTop: '2px',
                    }}
                  >
                    Bootable in {idleWarningSeconds}s — make your move!
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Bottom section with my hand */}
        <div
          data-testid={
            isPlaying && isMyTurn && !isCollecting ? 'my-turn' : undefined
          }
          style={{
            backgroundColor: 'rgba(0,0,0,0.2)',
            padding: isMobile ? '12px 12px' : '20px',
            borderRadius: '20px 20px 0 0',
          }}
        >
          <PlayerHand
            cards={myHand}
            onPlayCard={onPlayCard}
            isMyTurn={isPlaying && isMyTurn && !isCollecting}
            faceDown={!cardsRevealed}
            playableCards={playableCards}
            compact={isMobile}
          />
        </div>
      </div>

      {showScoreChart && (
        <ScoreChartModal
          scoreHistory={scoreHistory}
          winningScore={gameState.winningScore}
          onClose={() => setShowScoreChart(false)}
          teamNames={gameState.teamNames}
        />
      )}
    </div>
  );
}
