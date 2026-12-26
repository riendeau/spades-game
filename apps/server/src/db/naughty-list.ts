import { pool } from './client.js';

interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  pictureUrl: string | null;
  naughty: boolean;
}

// Postgres raises an error, rather than finding nothing, for a malformed UUID.
// DEV_USER's id is one, when the dev server runs against a database.
const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Stand-in for the database in local dev. The first entry is DEV_USER, who is
// every local player at once.
const devUsers: AdminUser[] = [
  ['dev-user', 'Dev User', 'dev@localhost'],
  ['dev-alice', 'Alice', 'alice@example.com'],
  ['dev-bob', 'Bob', 'bob@example.com'],
  ['dev-charlie', 'Charlie', 'charlie@example.com'],
].map(([id, displayName, email]) => ({
  id,
  displayName,
  email,
  pictureUrl: null,
  naughty: false,
}));

/** Everyone who has ever signed in, by name. */
export async function listUsers(): Promise<AdminUser[]> {
  if (!process.env.DATABASE_URL) return devUsers;

  const result = await pool.query<AdminUser>(
    `SELECT u.id, u.email, u.display_name AS "displayName",
            u.picture_url AS "pictureUrl", (n.user_id IS NOT NULL) AS naughty
     FROM users u
     LEFT JOIN naughty_list n ON n.user_id = u.id
     ORDER BY LOWER(u.display_name), u.email`
  );
  return result.rows;
}

export async function isNaughty(userId: string): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    return devUsers.find((u) => u.id === userId)?.naughty ?? false;
  }
  if (!UUID_PATTERN.test(userId)) return false;

  const result = await pool.query(
    'SELECT 1 FROM naughty_list WHERE user_id = $1',
    [userId]
  );
  return result.rows.length > 0;
}

/** Returns false when there is no such user. Repeating a call is harmless. */
export async function setNaughty(
  userId: string,
  naughty: boolean,
  adminId: string
): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    const user = devUsers.find((u) => u.id === userId);
    if (user) user.naughty = naughty;
    return user !== undefined;
  }

  if (!UUID_PATTERN.test(userId)) return false;

  const user = await pool.query('SELECT 1 FROM users WHERE id = $1', [userId]);
  if (user.rows.length === 0) return false;

  if (naughty) {
    await pool.query(
      `INSERT INTO naughty_list (user_id, added_by) VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId, UUID_PATTERN.test(adminId) ? adminId : null]
    );
  } else {
    await pool.query('DELETE FROM naughty_list WHERE user_id = $1', [userId]);
  }
  return true;
}
