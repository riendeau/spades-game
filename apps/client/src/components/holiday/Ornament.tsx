import React from 'react';
import { TEAM_COLORS } from '../../styles/colors';
import type { DotState } from '../game/trick-tracker-logic';

interface OrnamentProps {
  state: DotState;
  r: number;
  cx: number;
  cy: number;
}

/**
 * The trick tracker's dot as a tree ornament, inside the same r-sized circle:
 * gray = unclaimed, shiny team color = won, pale with a plus = bag.
 */
export function Ornament({ state, r, cx, cy }: OrnamentProps) {
  const ballR = r * 0.84;
  const ballY = cy + r - ballR;
  const unclaimed = state.type === 'unclaimed';
  const color = unclaimed ? '#9ca3af' : TEAM_COLORS[state.team];
  const plus = r * 0.4;

  return (
    <g opacity={unclaimed ? 0.35 : 1}>
      <rect
        x={cx - r * 0.28}
        y={cy - r}
        width={r * 0.56}
        height={r * 0.5}
        rx={r * 0.1}
        fill={unclaimed ? color : '#d4a017'}
      />
      <circle
        cx={cx}
        cy={ballY}
        r={ballR}
        fill={color}
        opacity={state.type === 'bag' ? 0.3 : 1}
      />
      {state.type === 'won' && (
        <ellipse
          cx={cx - ballR * 0.35}
          cy={ballY - ballR * 0.35}
          rx={ballR * 0.3}
          ry={ballR * 0.2}
          transform={`rotate(-40 ${cx - ballR * 0.35} ${ballY - ballR * 0.35})`}
          fill="#fff"
          opacity={0.85}
        />
      )}
      {state.type === 'bag' && (
        <path
          d={`M${cx - plus} ${ballY}H${cx + plus}M${cx} ${ballY - plus}V${ballY + plus}`}
          stroke={color}
          strokeWidth={r * 0.35}
          strokeLinecap="round"
        />
      )}
    </g>
  );
}
