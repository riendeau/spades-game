import express from 'express';
import type { Response } from 'express';
import { requireAdmin } from '../auth/require-admin.js';
import { listUsers, setNaughty } from '../db/naughty-list.js';
import { getHolidayTheme, setHolidayTheme } from '../db/settings.js';

export const adminRouter: express.Router = express.Router();

// On the router rather than on each route, so a new route can't forget it.
// Keep this above every route. Bodies are parsed only once the caller is let in.
adminRouter.use(requireAdmin, express.json());

function serverError(res: Response, err: unknown): void {
  console.error('[admin] error:', err);
  res.status(500).json({ error: 'Internal server error' });
}

adminRouter.get('/holiday-theme', (_req, res) => {
  void getHolidayTheme().then(
    (on) => res.json({ on }),
    (err) => serverError(res, err)
  );
});

adminRouter.put('/holiday-theme', (req, res) => {
  const { on } = (req.body ?? {}) as { on?: unknown };
  if (typeof on !== 'boolean') {
    res.status(400).json({ error: 'on must be a boolean' });
    return;
  }
  const adminId = req.user!.id;
  void setHolidayTheme(on).then(
    () => {
      console.log(`[admin] holiday-theme=${on} by=${adminId}`);
      res.json({ on });
    },
    (err) => serverError(res, err)
  );
});

adminRouter.get('/users', (_req, res) => {
  void listUsers().then(
    (users) => res.json(users),
    (err) => serverError(res, err)
  );
});

adminRouter.put('/users/:id/naughty', (req, res) => {
  const { naughty } = (req.body ?? {}) as { naughty?: unknown };
  if (typeof naughty !== 'boolean') {
    res.status(400).json({ error: 'naughty must be a boolean' });
    return;
  }
  const { id } = req.params;
  const adminId = req.user!.id;
  void setNaughty(id, naughty, adminId).then(
    (found) => {
      if (!found) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      console.log(`[admin] user=${id} naughty=${naughty} by=${adminId}`);
      res.json({ id, naughty });
    },
    (err) => serverError(res, err)
  );
});
