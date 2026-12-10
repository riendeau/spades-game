import type {
  Card as CardType,
  ClientGameState,
  Position,
} from '@spades/shared';
import React from 'react';
import { emitDebug } from '../../socket/debug';
import { useSocket } from '../../socket/socket-context';
import { Card, CARD_WIDTH, CARD_HEIGHT } from '../ui/Card';
import { detectSluff, type SluffInfo } from './sluff-detection';
import {
  lastTrickKey,
  liveTrickKey,
  shouldHoldTrick,
  TRICK_COLLECT_MS,
  TRICK_HOLD_MS,
  TRICK_REVIEW_MS,
} from './trick-display-logic';

const slideKeyframes = `
@keyframes slide-from-south {
  0% { transform: translateY(var(--slide-dist)) rotate(var(--rot-start)); opacity: 0; }
  15% { opacity: 1; }
  100% { transform: rotate(var(--rot-end)); opacity: 1; }
}
@keyframes slide-from-north {
  0% { transform: translateY(calc(-1 * var(--slide-dist))) rotate(var(--rot-start)); opacity: 0; }
  15% { opacity: 1; }
  100% { transform: rotate(var(--rot-end)); opacity: 1; }
}
@keyframes slide-from-west {
  0% { transform: translateX(calc(-1 * var(--slide-dist-x))) rotate(var(--rot-start)); opacity: 0; }
  15% { opacity: 1; }
  100% { transform: rotate(var(--rot-end)); opacity: 1; }
}
@keyframes slide-from-east {
  0% { transform: translateX(var(--slide-dist-x)) rotate(var(--rot-start)); opacity: 0; }
  15% { opacity: 1; }
  100% { transform: rotate(var(--rot-end)); opacity: 1; }
}
@keyframes collect {
  0% { transform: rotate(var(--rot-end)); opacity: 1; }
  100% { transform: translate(var(--collect-x), var(--collect-y)) rotate(calc(var(--rot-end) + var(--collect-rot))); opacity: 0; }
}
`;

const getAnimationName = (relPos: Position): string => {
  const names: Record<Position, string> = {
    0: 'slide-from-south',
    1: 'slide-from-west',
    2: 'slide-from-north',
    3: 'slide-from-east',
  };
  return names[relPos];
};

// Card slot position relative to trick-area center (mirrors getPositionStyle)
const getSlotOffset = (
  relPos: Position,
  width: number,
  offset: number,
  gap: number
): { x: number; y: number } => {
  const slots: Record<Position, { x: number; y: number }> = {
    0: { x: 0, y: gap }, // south — centered, slightly below middle
    1: { x: -(width / 2 - offset), y: 0 }, // west — near left edge
    2: { x: 0, y: -gap }, // north — centered, slightly above middle
    3: { x: width / 2 - offset, y: 0 }, // east — near right edge
  };
  return slots[relPos];
};

// Slide-in translate offset per position (matches the slide-from-* keyframes)
const getSlideInOffset = (
  relPos: Position,
  slideDist: number,
  slideDistX: number
): { x: number; y: number } => {
  const offsets: Record<Position, { x: number; y: number }> = {
    0: { x: 0, y: slideDist }, // south: enters from below
    1: { x: -slideDistX, y: 0 }, // west: enters from left
    2: { x: 0, y: -slideDist }, // north: enters from above
    3: { x: slideDistX, y: 0 }, // east: enters from right
  };
  return offsets[relPos];
};

// Per-card collect offset: all cards converge on the winner's slide-in origin
// (i.e. winnerSlot + winnerSlideInOffset), so the convergence point is always
// identical to where the winner's card entered from.
const getCollectOffset = (
  cardRelPos: Position,
  winnerRelPos: Position,
  width: number,
  offset: number,
  gap: number,
  slideDist: number,
  slideDistX: number
): { x: number; y: number; rot: number } => {
  const card = getSlotOffset(cardRelPos, width, offset, gap);
  const winnerSlot = getSlotOffset(winnerRelPos, width, offset, gap);
  const winnerEntry = getSlideInOffset(winnerRelPos, slideDist, slideDistX);

  const x = winnerSlot.x + winnerEntry.x - card.x;
  const y = winnerSlot.y + winnerEntry.y - card.y;

  // Slight rotation in the dominant travel direction
  const rot = Math.abs(x) > Math.abs(y) ? (x > 0 ? 12 : -12) : y > 0 ? 8 : -8;

  return { x, y, rot };
};

// How far from the target toward the sluffer to place the sluff card (0=on target, 1=at sluffer)
const SLUFF_FACTOR = 0.45;

// True card-center offsets from container center. getSlotOffset returns edge-based
// positions for west/east (card left/right edge) and top-edge for south/north;
// this corrects to actual card centers so interpolation is direction-independent.
const getTrueCenterOffset = (
  relPos: Position,
  containerWidth: number,
  offset: number,
  gap: number,
  cardWidth: number,
  cardHeight: number
): { x: number; y: number } => {
  const slot = getSlotOffset(relPos, containerWidth, offset, gap);
  const corrections: Record<Position, { dx: number; dy: number }> = {
    0: { dx: 0, dy: cardHeight / 2 },
    1: { dx: cardWidth / 2, dy: 0 },
    2: { dx: 0, dy: -cardHeight / 2 },
    3: { dx: -cardWidth / 2, dy: 0 },
  };
  const c = corrections[relPos];
  return { x: slot.x + c.dx, y: slot.y + c.dy };
};

// Position a sluffed card partway from the target card toward the sluffer,
// so roughly half the card remains visible sticking out from under the target.
const getSluffPositionStyle = (
  slufferRelPos: Position,
  targetRelPos: Position,
  containerWidth: number,
  offset: number,
  gap: number,
  cardWidth: number,
  cardHeight: number
): React.CSSProperties => {
  const target = getTrueCenterOffset(
    targetRelPos,
    containerWidth,
    offset,
    gap,
    cardWidth,
    cardHeight
  );
  const sluffer = getTrueCenterOffset(
    slufferRelPos,
    containerWidth,
    offset,
    gap,
    cardWidth,
    cardHeight
  );
  const x = target.x + (sluffer.x - target.x) * SLUFF_FACTOR;
  const y = target.y + (sluffer.y - target.y) * SLUFF_FACTOR;
  return {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`,
  };
};

// Collect offset for a sluffed card: starts from the sluff position, not the normal slot
const getSluffCollectOffset = (
  slufferRelPos: Position,
  targetRelPos: Position,
  winnerRelPos: Position,
  containerWidth: number,
  offset: number,
  gap: number,
  cardWidth: number,
  cardHeight: number,
  slideDist: number,
  slideDistX: number
): { x: number; y: number; rot: number } => {
  const target = getTrueCenterOffset(
    targetRelPos,
    containerWidth,
    offset,
    gap,
    cardWidth,
    cardHeight
  );
  const sluffer = getTrueCenterOffset(
    slufferRelPos,
    containerWidth,
    offset,
    gap,
    cardWidth,
    cardHeight
  );
  const cardPos = {
    x: target.x + (sluffer.x - target.x) * SLUFF_FACTOR,
    y: target.y + (sluffer.y - target.y) * SLUFF_FACTOR,
  };
  const winnerCenter = getTrueCenterOffset(
    winnerRelPos,
    containerWidth,
    offset,
    gap,
    cardWidth,
    cardHeight
  );
  const winnerEntry = getSlideInOffset(winnerRelPos, slideDist, slideDistX);

  const x = winnerCenter.x + winnerEntry.x - cardPos.x;
  const y = winnerCenter.y + winnerEntry.y - cardPos.y;
  const rot = Math.abs(x) > Math.abs(y) ? (x > 0 ? 12 : -12) : y > 0 ? 8 : -8;

  return { x, y, rot };
};

interface ShownTrick {
  key: string;
  plays: { playerId: string; card: CardType }[];
  leadSuit: CardType['suit'] | null;
}

interface CompletedTrick extends ShownTrick {
  winner: string;
}

interface Rotation {
  start: number;
  end: number;
}

// Rotations/sluffs are keyed per trick, not just per player, so the next
// trick's lead never inherits the previous trick's spin or sluff placement.
const playKey = (trick: string, playerId: string): string =>
  `${trick}/${playerId}`;
const trickOfPlayKey = (key: string): string => key.slice(0, key.indexOf('/'));

interface TrickAreaProps {
  gameState: ClientGameState;
  myPosition: Position;
  compact?: boolean;
  /** True while a completed trick is held or being swept (hand is locked). */
  onCollectingChange?: (collecting: boolean) => void;
  /**
   * Show the last completed trick instead of the live one. Owned by the
   * parent (the toggle lives in GameTable's top bar); this component asks
   * to close it via onReviewingChange(false) when a hold starts, a live card
   * arrives, or TRICK_REVIEW_MS passes.
   */
  reviewing?: boolean;
  onReviewingChange?: (reviewing: boolean) => void;
}

export function TrickArea({
  gameState,
  myPosition,
  compact = false,
  onCollectingChange,
  reviewing = false,
  onReviewingChange,
}: TrickAreaProps) {
  const { socket } = useSocket();
  const round = gameState.currentRound;
  const lastTrick = round?.lastTrick ?? null;
  const lastKey = lastTrickKey(gameState);
  const liveKey = liveTrickKey(gameState);
  const livePlays = round?.currentTrick.plays ?? [];

  // A completed trick held on screen for TRICK_HOLD_MS from when this client
  // learned of it, then swept to the winner for TRICK_COLLECT_MS. While
  // either is set, the live trick is not shown — a next lead that arrives
  // early (a lagging client receives it right behind the collect) waits.
  const [held, setHeld] = React.useState<CompletedTrick | null>(null);
  const [collecting, setCollecting] = React.useState<CompletedTrick | null>(
    null
  );

  // Random rotations and sluff metadata for each displayed play. Stored as
  // state (not refs) so render can read them without violating
  // react-hooks/refs, and so updates propagate via normal setState.
  const [rotations, setRotations] = React.useState<Map<string, Rotation>>(
    () => new Map()
  );
  const [sluffInfo, setSluffInfo] = React.useState<Map<string, SluffInfo>>(
    () => new Map()
  );

  // undefined = not yet observed (first render after mount / reload)
  const seenKeyRef = React.useRef<string | null | undefined>(undefined);
  const holdStartedAtRef = React.useRef<number | null>(null);
  const prevPhaseRef = React.useRef(gameState.phase);
  const holdTimerRef = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const collectTimerRef =
    React.useRef<ReturnType<typeof setTimeout>>(undefined);

  React.useEffect(() => {
    return () => {
      clearTimeout(holdTimerRef.current);
      clearTimeout(collectTimerRef.current);
      onCollectingChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busy = held !== null || collecting !== null;
  React.useEffect(() => {
    onCollectingChange?.(busy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  // Start a hold whenever a new completed trick appears. This keys on the
  // server-provided lastTrick, not on observing the live trick reach four
  // cards, so it fires even when the all-four-cards update was never
  // rendered (both updates arriving in one task get batched by React).
  React.useLayoutEffect(() => {
    const prevKey = seenKeyRef.current;
    seenKeyRef.current = lastKey;
    if (!lastTrick || !lastKey) return;
    if (!shouldHoldTrick(prevKey, lastKey, gameState.phase)) return;

    if (gameState.phase !== 'trick-end') {
      // The all-four-cards state was never committed on this client — the
      // exact signature of the "4th card never appeared" report.
      if (socket) emitDebug(socket, 'trick-end-skipped', lastKey);
    }

    const snapshot: CompletedTrick = {
      key: lastKey,
      plays: lastTrick.plays,
      leadSuit: lastTrick.leadSuit,
      winner: lastTrick.winner,
    };
    clearTimeout(holdTimerRef.current);
    clearTimeout(collectTimerRef.current);
    holdStartedAtRef.current = Date.now();
    onReviewingChange?.(false);
    setCollecting(null);
    setHeld(snapshot);
    holdTimerRef.current = setTimeout(() => {
      setHeld(null);
      setCollecting(snapshot);
      collectTimerRef.current = setTimeout(
        () => setCollecting(null),
        TRICK_COLLECT_MS
      );
    }, TRICK_HOLD_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on trick identity
  }, [lastKey]);

  // Diagnostic: the server keeps a trick on the table for 1500ms. If this
  // client saw trick-end end much sooner than that, its updates are arriving
  // bunched up — the lag the hold above compensates for.
  React.useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = gameState.phase;
    if (prev !== 'trick-end' || gameState.phase === 'trick-end') return;
    const startedAt = holdStartedAtRef.current;
    if (startedAt === null) return;
    const elapsed = Date.now() - startedAt;
    if (elapsed < TRICK_HOLD_MS / 2) {
      if (socket) emitDebug(socket, 'trick-end-compressed', `${elapsed}ms`);
    }
  }, [gameState.phase, socket]);

  // A new card in the live trick ends a sweep early (so the lead shows
  // promptly). Done as a state adjustment during render rather than in an
  // effect. A collect timer left pending by this is harmless: it only clears
  // state that is already cleared, and a new hold clears it first.
  const liveSig = `${liveKey}#${livePlays.length}`;
  const [prevLiveSig, setPrevLiveSig] = React.useState(liveSig);
  if (liveSig !== prevLiveSig) {
    setPrevLiveSig(liveSig);
    if (livePlays.length > 0 && collecting && liveKey !== collecting.key) {
      setCollecting(null);
    }
  }

  // A new live card also closes the last-trick review, so it never hides a
  // play. The parent owns that state, so this is an effect, not a render-
  // phase update (React forbids updating another component during render).
  React.useEffect(() => {
    if (livePlays.length > 0) onReviewingChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to new plays only
  }, [liveSig]);

  React.useEffect(() => {
    if (!reviewing) return;
    const timer = setTimeout(() => onReviewingChange?.(false), TRICK_REVIEW_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewing]);

  const showReview =
    reviewing && lastTrick !== null && !busy && gameState.phase === 'playing';

  // What the table shows, in priority order. The last-trick review is not
  // one of these: it is drawn as a separate layer over the table, with the
  // table's cards kept mounted underneath (only hidden). Swapping them out
  // instead would remount the live cards on close and replay their slide-in.
  let shown: ShownTrick | null = null;
  if (held) {
    shown = held;
  } else if (collecting) {
    shown = collecting;
  } else if (round && liveKey) {
    shown = {
      key: liveKey,
      plays: livePlays,
      leadSuit: round.currentTrick.leadSuit,
    };
  }
  const shownKey = shown?.key ?? null;
  const shownCount = shown?.plays.length ?? 0;

  // Rotation generation (also detects sluffs for new plays). Runs for any
  // shown trick, including a held one whose last card this client never
  // rendered live. Builds a new Map when anything changes and commits via
  // setState — the conditional commit keeps this from triggering
  // set-state-in-effect as a forced-rerender antipattern.
  React.useLayoutEffect(() => {
    if (!shown || !round) return;
    const keep = new Set(
      [held?.key, collecting?.key, liveKey].filter((k) => k != null)
    );
    const newRotations = new Map(rotations);
    const newSluffs = new Map(sluffInfo);
    let changed = false;

    for (const key of newRotations.keys()) {
      if (!keep.has(trickOfPlayKey(key))) {
        newRotations.delete(key);
        changed = true;
      }
    }
    for (const key of newSluffs.keys()) {
      if (!keep.has(trickOfPlayKey(key))) {
        newSluffs.delete(key);
        changed = true;
      }
    }

    // Sluff detection reads the trick from gameState; point it at the
    // trick actually shown (a held trick may already be gone from state).
    const context: ClientGameState = {
      ...gameState,
      currentRound: {
        ...round,
        currentTrick: { plays: shown.plays, leadSuit: shown.leadSuit },
      },
    };

    for (let i = 0; i < shown.plays.length; i++) {
      const play = shown.plays[i];
      const key = playKey(shown.key, play.playerId);
      if (newRotations.has(key)) continue;

      const sluff = detectSluff(shown.plays, i, context);
      if (sluff) {
        newSluffs.set(key, sluff);
        newRotations.set(key, { start: 0, end: 0 });
      } else {
        const player = gameState.players.find((p) => p.id === play.playerId);
        if (!player) continue;
        const relPos = ((player.position - myPosition + 4) % 4) as Position;
        const sign = relPos === 0 || relPos === 3 ? 1 : -1;
        newRotations.set(key, {
          start: sign * (12 + Math.random() * 348),
          end: (Math.random() - 0.5) * 8,
        });
      }
      changed = true;
    }
    if (changed) {
      setRotations(newRotations);
      setSluffInfo(newSluffs);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on shown trick identity/size to avoid rotation churn
  }, [shownKey, shownCount]);

  if (!shown) return null;

  const width = compact ? 180 : 320;
  const height = compact ? 150 : 280;
  const offset = compact ? 8 : 15;
  const gap = compact ? 4 : 10;
  const slideDist = compact ? 80 : 150;
  const slideDistX = compact ? 120 : 220;
  const cardWidth = compact ? CARD_WIDTH.small : CARD_WIDTH.normal;
  const cardHeight = compact ? CARD_HEIGHT.small : CARD_HEIGHT.normal;

  // Calculate relative positions (rotate so my position is at bottom)
  const getRelativePosition = (pos: Position): Position => {
    return ((pos - myPosition + 4) % 4) as Position;
  };

  const getPositionStyle = (relPos: Position): React.CSSProperties => {
    const positions: Record<Position, React.CSSProperties> = {
      0: {
        top: `calc(50% + ${gap}px)`,
        left: '50%',
        transform: 'translateX(-50%)',
      },
      1: { top: '50%', left: `${offset}px`, transform: 'translateY(-50%)' },
      2: {
        bottom: `calc(50% + ${gap}px)`,
        left: '50%',
        transform: 'translateX(-50%)',
      },
      3: { top: '50%', right: `${offset}px`, transform: 'translateY(-50%)' },
    };
    return positions[relPos];
  };

  const collectWinner = collecting
    ? gameState.players.find((p) => p.id === collecting.winner)
    : undefined;
  const collectWinnerRelPos = collectWinner
    ? getRelativePosition(collectWinner.position)
    : null;
  return (
    <div
      data-testid="trick-area"
      style={
        {
          position: 'relative',
          width: `${width}px`,
          height: `${height}px`,
          margin: '0 auto',
          '--slide-dist': `${slideDist}px`,
          '--slide-dist-x': `${slideDistX}px`,
        } as React.CSSProperties
      }
    >
      <style>{slideKeyframes}</style>
      {showReview && (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: compact ? '-4px' : '-8px',
            background: 'rgba(0,0,0,0.35)',
            borderRadius: '12px',
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          // Both are needed. Card has `transition: all`, and visibility is
          // inherited and animatable, so on its own it only switches off when
          // each card's transition ends, leaving the cards showing briefly.
          // Opacity on this wrapper is not inherited, so nothing transitions
          // it and it hides them at once. Visibility then keeps them out of
          // hit-testing and the accessibility tree.
          opacity: showReview ? 0 : 1,
          visibility: showReview ? 'hidden' : 'visible',
        }}
      >
        {shown.plays.map((play, playIndex) => {
          const player = gameState.players.find((p) => p.id === play.playerId);
          if (!player) return null;

          const relPos = getRelativePosition(player.position);
          const key = playKey(shown.key, play.playerId);
          const rot = rotations.get(key) ?? { start: 0, end: 0 };

          const sluffData = sluffInfo.get(key);
          const isSluff = !!sluffData;

          // Resolve target player's relative position for sluff positioning
          let targetRelPos: Position | null = null;
          if (isSluff) {
            const targetPlayer = gameState.players.find(
              (p) => p.id === sluffData.targetPlayerId
            );
            if (targetPlayer) {
              targetRelPos = getRelativePosition(targetPlayer.position);
            }
          }

          const positionStyle =
            isSluff && targetRelPos !== null
              ? getSluffPositionStyle(
                  relPos,
                  targetRelPos,
                  width,
                  offset,
                  gap,
                  cardWidth,
                  cardHeight
                )
              : { position: 'absolute' as const, ...getPositionStyle(relPos) };

          const isCollecting =
            collecting !== null && collectWinnerRelPos !== null;
          const zIndex = isSluff ? 0 : playIndex + 1;
          const animDuration = isSluff && !isCollecting ? '2000ms' : '350ms';

          return (
            <div key={key} style={{ ...positionStyle, zIndex }}>
              <div
                style={
                  {
                    animation: isCollecting
                      ? `collect ${TRICK_COLLECT_MS}ms ease-in forwards`
                      : `${getAnimationName(relPos)} ${animDuration} ease-out forwards`,
                    '--rot-start': `${rot.start}deg`,
                    '--rot-end': `${rot.end}deg`,
                    ...(isCollecting
                      ? (() => {
                          const c =
                            isSluff && targetRelPos !== null
                              ? getSluffCollectOffset(
                                  relPos,
                                  targetRelPos,
                                  collectWinnerRelPos,
                                  width,
                                  offset,
                                  gap,
                                  cardWidth,
                                  cardHeight,
                                  slideDist,
                                  slideDistX
                                )
                              : getCollectOffset(
                                  relPos,
                                  collectWinnerRelPos,
                                  width,
                                  offset,
                                  gap,
                                  slideDist,
                                  slideDistX
                                );
                          return {
                            '--collect-x': `${c.x}px`,
                            '--collect-y': `${c.y}px`,
                            '--collect-rot': `${c.rot}deg`,
                          };
                        })()
                      : {}),
                  } as React.CSSProperties
                }
              >
                <Card card={play.card} small={compact} testId="trick-card" />
              </div>
            </div>
          );
        })}
      </div>
      {showReview && lastTrick && lastKey && (
        <div style={{ position: 'absolute', inset: 0 }}>
          {lastTrick.plays.map((play, playIndex) => {
            const player = gameState.players.find(
              (p) => p.id === play.playerId
            );
            if (!player) return null;
            const relPos = getRelativePosition(player.position);
            const key = playKey(lastKey, play.playerId);
            const rot = rotations.get(key) ?? { start: 0, end: 0 };
            // Static, un-tucked layout: every card fully visible, winner ringed.
            const isWinner = play.playerId === lastTrick.winner;
            return (
              <div
                key={key}
                data-testid="last-trick-card"
                data-winner={isWinner || undefined}
                style={{
                  position: 'absolute',
                  ...getPositionStyle(relPos),
                  zIndex: playIndex + 1,
                }}
              >
                <div
                  style={{
                    transform: `rotate(${rot.end}deg)`,
                    borderRadius: '8px',
                    boxShadow: isWinner ? '0 0 0 3px #fbbf24' : undefined,
                  }}
                >
                  <Card card={play.card} small={compact} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
