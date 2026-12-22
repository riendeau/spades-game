import React from 'react';

const PAPERS = [
  { paper: '#b3202a', stripe: '#c93640', ribbon: '#f5d27a', edge: '#7f121b' },
  { paper: '#1b6e38', stripe: '#268548', ribbon: '#f3f4f6', edge: '#0f4a24' },
];

/** Wrapping paper for face-down cards; neighbors in a hand alternate. */
export function GiftCardBack({
  width,
  height,
  index,
}: {
  width: number;
  height: number;
  index: number;
}) {
  const { paper, stripe, ribbon, edge } = PAPERS[index % PAPERS.length];
  return (
    <div
      style={{
        width: `${width}px`,
        height: `${height}px`,
        border: `2px solid ${edge}`,
        borderRadius: '8px',
        overflow: 'hidden',
        background: `repeating-linear-gradient(45deg, ${paper} 0 6px, ${stripe} 6px 12px)`,
      }}
    >
      <svg
        viewBox="0 0 110 160"
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        style={{ display: 'block' }}
      >
        <path d="M33 0H45V160H33ZM0 58H110V70H0Z" fill={ribbon} />
        <g fill={ribbon} stroke={edge} strokeWidth="1.5">
          <path d="M39 64L20 88L30 88L33 97L42 68Z" />
          <path d="M39 64L58 88L48 88L45 97L36 68Z" />
          <path d="M39 64C26 42 9 44 11 58C12 70 28 71 39 64Z" />
          <path d="M39 64C52 42 69 44 67 58C66 70 50 71 39 64Z" />
          <circle cx="39" cy="64" r="6" />
        </g>
      </svg>
    </div>
  );
}
