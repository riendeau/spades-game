import type React from 'react';

const HAT_BODY =
  'M9 36C11 16 24 3 38 5C48 7 54 16 54 27C49 21 45 19 42 20C45 25 47 30 48 36Z';
const HAT_BRIM = { x: 4, y: 33, width: 49, height: 12, rx: 6 };

interface SantaHatProps {
  width: number;
  style?: React.CSSProperties;
}

export function SantaHat({ width, style }: SantaHatProps) {
  return (
    <svg
      viewBox="0 0 60 48"
      width={width}
      height={width * 0.8}
      aria-hidden="true"
      style={{ display: 'block', pointerEvents: 'none', ...style }}
    >
      <path d={HAT_BODY} fill="#d42a35" />
      <path
        d="M42 20C38 16 33 15 29 17C35 20 40 28 41 36L48 36C47 30 45 25 42 20Z"
        fill="#a81c27"
      />
      <rect {...HAT_BRIM} fill="#f8fafc" />
      <circle cx="54" cy="28" r="5.5" fill="#f8fafc" />
    </svg>
  );
}

/** The hat's outline in its own 60x48 units, for cutting it out of a mask. */
export function SantaHatCutout({ transform }: { transform: string }) {
  return (
    <g transform={transform} fill="#000">
      <path d={HAT_BODY} />
      <rect {...HAT_BRIM} />
    </g>
  );
}

/** Marks the dealer's badge. The badge must be `position: relative`. */
export function DealerHat({ compact }: { compact: boolean }) {
  return (
    <div
      data-testid="dealer-hat"
      title="Dealer"
      style={{
        position: 'absolute',
        top: compact ? '-13px' : '-24px',
        left: compact ? '-5px' : '-14px',
        transform: 'rotate(-16deg)',
      }}
    >
      <SantaHat width={compact ? 24 : 44} />
    </div>
  );
}
