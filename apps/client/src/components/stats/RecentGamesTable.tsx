import type React from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { RecentGame } from '../../hooks/use-stats';

function formatGameTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = diffMs / 3_600_000;

  if (diffHours < 24) {
    return date.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  if (diffHours < 168) {
    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function RecentGameRow({
  game,
  edgePadding,
}: {
  game: RecentGame;
  edgePadding: string;
}) {
  return (
    <tr style={{ borderTop: '1px solid #f3f4f6' }}>
      <td
        style={{
          padding: `10px ${edgePadding}`,
          color: '#6b7280',
          whiteSpace: 'nowrap',
        }}
      >
        {formatGameTime(game.completedAt)}
      </td>
      <td
        style={{
          padding: '10px 12px',
          color: '#111827',
          fontWeight: 500,
        }}
      >
        {game.partner}
      </td>
      <td
        style={{
          padding: '10px 12px',
          color: '#374151',
        }}
      >
        {game.opponents[0]} & {game.opponents[1]}
      </td>
      <td
        style={{
          padding: `10px ${edgePadding}`,
          textAlign: 'right',
          whiteSpace: 'nowrap',
        }}
      >
        <span
          style={{
            color: game.won ? '#16a34a' : '#dc2626',
            fontWeight: 600,
          }}
        >
          {game.won ? 'W' : 'L'}
        </span>
        <span style={{ color: '#6b7280', marginLeft: '6px' }}>
          {game.myScore}–{game.opponentScore}
        </span>
      </td>
    </tr>
  );
}

/**
 * Caps `scroller`'s height at the header plus the first `visibleRows` body
 * rows, so the rest scroll. Measured rather than hard-coded because names can
 * wrap onto a second line on narrow screens; re-measured on resize for the
 * same reason. Returns `undefined` (no cap) when everything already fits.
 */
function useVisibleRowsHeight(
  scrollerRef: React.RefObject<HTMLDivElement | null>,
  visibleRows: number | undefined,
  rowCount: number
): number | undefined {
  const [height, setHeight] = useState<number | undefined>(undefined);
  const needsCap = visibleRows !== undefined && rowCount > visibleRows;

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!needsCap || !scroller) {
      setHeight(undefined);
      return;
    }
    const measure = () => {
      const lastVisible = scroller.querySelectorAll('tbody tr')[
        visibleRows - 1
      ] as HTMLElement | undefined;
      if (!lastVisible) return;
      // Relative to the scroller's content box, independent of scroll offset.
      const top = scroller.getBoundingClientRect().top - scroller.scrollTop;
      setHeight(Math.ceil(lastVisible.getBoundingClientRect().bottom - top));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scrollerRef, needsCap, visibleRows, rowCount]);

  return needsCap ? height : undefined;
}

/**
 * "Recent Games" card — the table shown on the stats page and, limited to the
 * last few games, under the waiting room's seat selection. With
 * `visibleRows`, the card stays that many rows tall and the remaining games
 * scroll beneath a sticky header.
 */
export function RecentGamesTable({
  games,
  compact = false,
  visibleRows,
  style,
}: {
  games: RecentGame[];
  compact?: boolean;
  visibleRows?: number;
  style?: React.CSSProperties;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const maxHeight = useVisibleRowsHeight(
    scrollerRef,
    visibleRows,
    games.length
  );

  if (games.length === 0) return null;

  const edgePadding = compact ? '12px' : '20px';
  // Sticky cells need their own opaque background, or scrolled rows show
  // through; the shadow stands in for the border collapse drops when stuck.
  const headerCell: React.CSSProperties = {
    position: 'sticky',
    top: 0,
    backgroundColor: '#f9fafb',
    boxShadow: 'inset 0 -1px 0 #e5e7eb',
    color: '#6b7280',
    fontWeight: 500,
  };

  return (
    <div
      style={{
        backgroundColor: '#fff',
        borderRadius: '12px',
        boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
        overflow: 'hidden',
        ...style,
      }}
    >
      <div
        style={{
          padding: `${compact ? '12px' : '16px'} ${edgePadding}`,
          borderBottom: '1px solid #e5e7eb',
        }}
      >
        <h2
          style={{
            fontSize: compact ? '14px' : '16px',
            fontWeight: 600,
            color: '#1f2937',
            margin: 0,
          }}
        >
          Recent Games
        </h2>
      </div>
      <div
        ref={scrollerRef}
        style={{
          maxHeight,
          overflowY: maxHeight === undefined ? undefined : 'auto',
        }}
      >
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: compact ? '13px' : '14px',
          }}
        >
          <thead>
            <tr>
              <th
                style={{
                  textAlign: 'left',
                  padding: `10px ${edgePadding}`,
                  ...headerCell,
                }}
              >
                Date
              </th>
              <th
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  ...headerCell,
                }}
              >
                Partner
              </th>
              <th
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  ...headerCell,
                }}
              >
                Opponents
              </th>
              <th
                style={{
                  textAlign: 'right',
                  padding: `10px ${edgePadding}`,
                  ...headerCell,
                }}
              >
                Result
              </th>
            </tr>
          </thead>
          <tbody>
            {games.map((game, i) => (
              <RecentGameRow key={i} game={game} edgePadding={edgePadding} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
