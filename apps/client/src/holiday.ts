import { isHolidaySeason } from '@spades/shared';
import { readStorageJson, writeStorageJson } from './store/session-storage';

const OVERRIDE_KEY = 'spades_holiday_override';

// `?holiday=on` / `?holiday=off` beats the calendar. It is remembered for the
// tab, because creating a room, "Play Again" and /stats all drop the query.
function readOverride(): boolean | null {
  const param = new URLSearchParams(globalThis.location?.search ?? '').get(
    'holiday'
  );
  if (param === 'on' || param === 'off') {
    writeStorageJson(OVERRIDE_KEY, param === 'on');
    return param === 'on';
  }
  return readStorageJson(OVERRIDE_KEY, (value) =>
    typeof value === 'boolean' ? value : null
  );
}

/**
 * Whether to show the Christmas theme. Decided once per page load, so the look
 * never changes in the middle of a game. Purely cosmetic: nothing that affects
 * play may depend on it.
 */
export const HOLIDAY_THEME: boolean = readOverride() ?? isHolidaySeason();
