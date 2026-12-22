import type React from 'react';

const FLAKES = Array.from({ length: 45 }, () => {
  const duration = 9 + Math.random() * 11;
  return {
    left: Math.random() * 100,
    size: 3 + Math.random() * 5,
    opacity: 0.35 + Math.random() * 0.5,
    drift: Math.random() * 80 - 40,
    duration,
    // Negative, so the snow is already falling when the page appears
    delay: -Math.random() * duration,
  };
});

const SNOW_CSS = `
  @keyframes holiday-snow {
    from { transform: translate(0, -10px); }
    to { transform: translate(var(--drift), 100vh); }
  }
  @media (prefers-reduced-motion: reduce) {
    .holiday-snow { display: none; }
  }
`;

/**
 * For the lobby and stats pages, via SnowyPage, whose `isolation: isolate` keeps
 * the snow behind the content. The game table repaints constantly and must not
 * carry a full-screen animation.
 */
export function Snowfall() {
  return (
    <div
      className="holiday-snow"
      data-testid="snowfall"
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: -1,
      }}
    >
      <style>{SNOW_CSS}</style>
      {FLAKES.map((flake, i) => (
        <div
          key={i}
          style={
            {
              position: 'absolute',
              top: 0,
              left: `${flake.left}%`,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              borderRadius: '50%',
              backgroundColor: '#fff',
              opacity: flake.opacity,
              animation: `holiday-snow ${flake.duration}s linear ${flake.delay}s infinite`,
              '--drift': `${flake.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
