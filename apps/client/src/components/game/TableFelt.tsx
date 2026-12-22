import React from 'react';
import { HOLIDAY_THEME } from '../../holiday';
import { TABLE_BACKGROUND } from '../../styles/colors';
import { SantaHat } from '../holiday/SantaHat';
import { TableDecorations } from '../holiday/TableDecorations';

const SPADE_PATH =
  'M50 0C50 0 0 40 0 70C0 90 15 100 30 100C37 100 43 97 47 92C45 105 38 115 25 120L75 120C62 115 55 105 53 92C57 97 63 100 70 100C85 100 100 90 100 70C100 40 50 0 50 0Z';

// The felt noise lives inside an SVG *image* rather than in a CSS
// `filter: url(#…)` on a full-screen div. WebKit runs SVG reference filters on
// HTML elements on the CPU and recomputes them on every repaint of the table, so
// the old version cost ~5x per repaint in WebKit and, with a few game tabs open,
// stalled Safari until it killed them. As a background image the filter is
// rasterized once per tile and reused. `stitchTiles` plus a filter region equal
// to the tile (x/y 0, 100%) keeps the repeat seamless.
const FELT_TILE_PX = 128;
const FELT_NOISE_SVG =
  `<svg xmlns='http://www.w3.org/2000/svg' width='${FELT_TILE_PX}' height='${FELT_TILE_PX}'>` +
  "<filter id='n' x='0' y='0' width='100%' height='100%'>" +
  "<feTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='4' stitchTiles='stitch'/>" +
  "<feColorMatrix type='saturate' values='0'/>" +
  '</filter>' +
  "<rect width='100%' height='100%' filter='url(#n)'/>" +
  '</svg>';
const FELT_NOISE_TILE = `url("data:image/svg+xml,${encodeURIComponent(FELT_NOISE_SVG)}")`;

export function TableFelt({ compact }: { compact: boolean }) {
  return (
    <>
      {/* Base color + radial spotlight gradient */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: TABLE_BACKGROUND,
          zIndex: 0,
        }}
      />

      {/* Felt texture: a pre-filtered noise tile, repeated */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: FELT_NOISE_TILE,
          backgroundSize: `${FELT_TILE_PX}px ${FELT_TILE_PX}px`,
          opacity: 0.04,
          zIndex: 1,
          pointerEvents: 'none',
        }}
      />

      {/* Vignette — dark edges */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          boxShadow: 'inset 0 0 120px 40px rgba(0, 0, 0, 0.5)',
          zIndex: 2,
          pointerEvents: 'none',
        }}
      />

      {HOLIDAY_THEME && <TableDecorations compact={compact} />}
    </>
  );
}

export function TableWatermark() {
  return (
    <div
      style={{
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        pointerEvents: 'none',
      }}
    >
      <svg
        viewBox="0 0 100 120"
        width="220"
        height="264"
        fill="rgba(255, 255, 255, 0.8)"
        style={{ opacity: 0.05, display: 'block' }}
      >
        <path d={SPADE_PATH} />
      </svg>
      {HOLIDAY_THEME && (
        <SantaHat
          width={130}
          style={{
            position: 'absolute',
            top: '-62px',
            left: '48px', // centers the brim, not the pom-pom, on the spade
            opacity: 0.16,
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          top: '48%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          opacity: 0.09,
          color: 'rgba(255, 255, 255, 0.8)',
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: '32px',
          fontWeight: 700,
          letterSpacing: '4px',
          userSelect: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        CCXLV
      </div>
    </div>
  );
}
