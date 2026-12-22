import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DECEMBER = new Date('2026-12-22T18:00:00Z');
const JULY = new Date('2026-07-04T18:00:00Z');

// HOLIDAY_THEME is decided at import time, so each load is a fresh page load.
async function loadPage(now: Date, search = '') {
  vi.setSystemTime(now);
  vi.stubGlobal('location', { search });
  vi.resetModules();
  const { HOLIDAY_THEME } = await import('../holiday');
  const { TEAM1_COLOR, TEAM2_COLOR } = await import('../styles/colors');
  return { HOLIDAY_THEME, TEAM1_COLOR, TEAM2_COLOR };
}

describe('HOLIDAY_THEME', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const entries = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('restores the regular team colors out of season', async () => {
    expect(await loadPage(JULY)).toEqual({
      HOLIDAY_THEME: false,
      TEAM1_COLOR: '#861F41',
      TEAM2_COLOR: '#E5751F',
    });
  });

  it('is on in December', async () => {
    const page = await loadPage(DECEMBER);
    expect(page.HOLIDAY_THEME).toBe(true);
    expect(page.TEAM1_COLOR).not.toBe('#861F41');
  });

  it('lets the URL override the calendar, for the rest of the tab', async () => {
    expect((await loadPage(DECEMBER, '?holiday=off')).HOLIDAY_THEME).toBe(
      false
    );
    expect((await loadPage(DECEMBER)).HOLIDAY_THEME).toBe(false);
    expect((await loadPage(JULY, '?holiday=on')).HOLIDAY_THEME).toBe(true);
    expect((await loadPage(JULY)).HOLIDAY_THEME).toBe(true);
  });

  it('ignores unknown values', async () => {
    expect((await loadPage(JULY, '?holiday=maybe')).HOLIDAY_THEME).toBe(false);
  });
});
