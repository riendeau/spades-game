import { describe, expect, it } from 'vitest';
import { isHolidaySeason } from '../holiday.js';

describe('isHolidaySeason', () => {
  it.each([
    ['2026-11-30T12:00:00Z', false],
    ['2026-12-01T12:00:00Z', true],
    ['2026-12-25T18:00:00Z', true],
    ['2027-01-01T18:00:00Z', true],
    // Still the evening of January 1 in the US
    ['2027-01-02T04:00:00Z', true],
    ['2027-01-02T12:00:00Z', false],
    ['2027-07-04T12:00:00Z', false],
    ['2027-12-15T12:00:00Z', true],
  ])('%s → %s', (iso, expected) => {
    expect(isHolidaySeason(new Date(iso))).toBe(expected);
  });
});
