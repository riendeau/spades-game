import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// HOLIDAY_THEME is decided at import time, so each load is a fresh page load.
async function loadPage(setting: boolean | undefined, search = '') {
  vi.stubGlobal('SPADES_HOLIDAY_THEME', setting);
  vi.stubGlobal('location', { search });
  vi.resetModules();
  const { HOLIDAY_THEME } = await import('../holiday');
  const { TEAM1_COLOR, TEAM2_COLOR } = await import('../styles/colors');
  return { HOLIDAY_THEME, TEAM1_COLOR, TEAM2_COLOR };
}

describe('HOLIDAY_THEME', () => {
  beforeEach(() => {
    const entries = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // undefined: the setting could not be loaded
  it.each([false, undefined])('is off when %s', async (setting) => {
    expect(await loadPage(setting)).toEqual({
      HOLIDAY_THEME: false,
      TEAM1_COLOR: '#861F41',
      TEAM2_COLOR: '#E5751F',
    });
  });

  it('is on when switched on', async () => {
    const page = await loadPage(true);
    expect(page.HOLIDAY_THEME).toBe(true);
    expect(page.TEAM1_COLOR).not.toBe('#861F41');
  });

  it('lets the URL override the setting, for the rest of the tab', async () => {
    expect((await loadPage(true, '?holiday=off')).HOLIDAY_THEME).toBe(false);
    expect((await loadPage(true)).HOLIDAY_THEME).toBe(false);
    expect((await loadPage(false, '?holiday=on')).HOLIDAY_THEME).toBe(true);
    expect((await loadPage(false)).HOLIDAY_THEME).toBe(true);
  });

  it('ignores unknown values', async () => {
    expect((await loadPage(false, '?holiday=maybe')).HOLIDAY_THEME).toBe(false);
  });
});
