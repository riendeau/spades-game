import { pool } from './client.js';

// Stand-in for the database in local dev
let devHolidayTheme = false;

/** Whether an admin has switched the Christmas theme on. Off until then. */
export async function getHolidayTheme(): Promise<boolean> {
  if (!process.env.DATABASE_URL) return devHolidayTheme;

  const result = await pool.query<{ holiday_theme: boolean }>(
    'SELECT holiday_theme FROM settings'
  );
  return result.rows[0]?.holiday_theme ?? false;
}

/** For everyone but the admin page: a failed lookup only costs the decorations. */
export async function getHolidayThemeOrOff(): Promise<boolean> {
  try {
    return await getHolidayTheme();
  } catch (err) {
    console.error('[settings] holiday theme lookup failed:', err);
    return false;
  }
}

export async function setHolidayTheme(on: boolean): Promise<void> {
  if (!process.env.DATABASE_URL) {
    devHolidayTheme = on;
    return;
  }
  await pool.query(
    `INSERT INTO settings (holiday_theme) VALUES ($1)
     ON CONFLICT (id) DO UPDATE SET holiday_theme = EXCLUDED.holiday_theme`,
    [on]
  );
}
