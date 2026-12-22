import type React from 'react';
import { HOLIDAY_THEME } from '../../holiday';
import { PAGE_BACKGROUND } from '../../styles/colors';
import { Snowfall } from './Snowfall';

/** Full-page background for the non-table screens, with snow in season. */
export function SnowyPage({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: '100vh',
        background: PAGE_BACKGROUND,
        // Contains the snow's negative z-index: above this background, below
        // the content
        isolation: 'isolate',
      }}
    >
      {HOLIDAY_THEME && <Snowfall />}
      {children}
    </div>
  );
}
