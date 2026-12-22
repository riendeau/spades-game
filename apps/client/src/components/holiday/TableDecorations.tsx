import type React from 'react';

// Everything here is a static SVG background image, never an animation or an
// SVG filter on an HTML element: the table repaints at least once a second and
// WebKit has to keep up (see the note in TableFelt).
function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const LIGHTS_TILE = { width: 176, height: 40 };

function bulb(x: number, y: number, tilt: number, color: string): string {
  return (
    `<circle cx='${x}' cy='${y + 10}' r='13' fill='${color}' opacity='0.16'/>` +
    `<g transform='translate(${x} ${y}) rotate(${tilt})'>` +
    "<rect x='-2.5' y='-1' width='5' height='5' rx='1' fill='#1f3d2b'/>" +
    `<path d='M0 17C-6 12 -5 4 0 4C5 4 6 12 0 17Z' fill='${color}'/>` +
    "<ellipse cx='-1.4' cy='8.5' rx='1' ry='2.2' fill='#fff' opacity='0.65'/>" +
    '</g>'
  );
}

const LIGHTS = svgUrl(
  `<svg xmlns='http://www.w3.org/2000/svg' width='${LIGHTS_TILE.width}' height='${LIGHTS_TILE.height}'>` +
    "<path d='M0 0Q44 26 88 0Q132 26 176 0' fill='none' stroke='#4b8a66' stroke-width='1.5'/>" +
    bulb(22, 9, 10, '#ff4d4d') +
    bulb(66, 9, -10, '#ffd24a') +
    bulb(110, 9, 10, '#4ade80') +
    bulb(154, 9, -10, '#60a5fa') +
    '</svg>'
);

function hollyLeaf(rotation: number, fill: string): string {
  return (
    `<g transform='translate(60 60) rotate(${rotation})'>` +
    `<path d='M0 0Q4 -9 13 -8Q14 -15 24 -12Q28 -18 37 -11Q45 -9 54 0Q45 9 37 11Q28 18 24 12Q14 15 13 8Q4 9 0 0Z' fill='${fill}' stroke='#0c3b20' stroke-width='1.2'/>` +
    "<path d='M3 0H47' stroke='#8fd0a0' stroke-width='1.2' opacity='0.6'/>" +
    '</g>'
  );
}

function berry(x: number, y: number): string {
  return (
    `<circle cx='${x}' cy='${y}' r='7' fill='#d42a35' stroke='#7f121b' stroke-width='1'/>` +
    `<circle cx='${x - 2}' cy='${y - 2.5}' r='1.8' fill='#fff' opacity='0.75'/>`
  );
}

// Leaves fan up and to the right, so this suits a bottom-left corner.
const HOLLY = svgUrl(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='44 0 76 76'>" +
    hollyLeaf(-88, '#1f7a3f') +
    hollyLeaf(-2, '#1f7a3f') +
    hollyLeaf(-45, '#2b9450') +
    berry(58, 58) +
    berry(70, 62) +
    berry(62, 47) +
    '</svg>'
);

export function TableDecorations({ compact }: { compact: boolean }) {
  const hollySize = compact ? '56px' : '116px';
  const holly: React.CSSProperties = {
    position: 'absolute',
    bottom: '4px',
    width: hollySize,
    height: hollySize,
    backgroundImage: HOLLY,
    backgroundSize: '100% 100%',
  };

  return (
    <div
      data-testid="holiday-table"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 2,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: '0 0 auto',
          height: `${LIGHTS_TILE.height}px`,
          backgroundImage: LIGHTS,
          backgroundRepeat: 'repeat-x',
          backgroundPosition: 'top center',
        }}
      />
      <div style={{ ...holly, left: '4px' }} />
      <div style={{ ...holly, right: '4px', transform: 'scaleX(-1)' }} />
    </div>
  );
}
