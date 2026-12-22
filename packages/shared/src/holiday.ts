// UTC-12, "anywhere on Earth": a date counts as over only once it has ended
// everywhere. Using one fixed offset (instead of local time) keeps a UTC server
// and its clients agreeing on when the season ends.
const ANYWHERE_ON_EARTH_OFFSET_MS = 12 * 60 * 60 * 1000;

/** True from December 1 through January 1, every year. */
export function isHolidaySeason(now: Date = new Date()): boolean {
  const date = new Date(now.getTime() - ANYWHERE_ON_EARTH_OFFSET_MS);
  const month = date.getUTCMonth();
  return month === 11 || (month === 0 && date.getUTCDate() === 1);
}
