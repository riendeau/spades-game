import type { RequestHandler } from 'express';

/**
 * Authorization, as opposed to authentication: 401 means "I don't know who you
 * are", 403 means "I know who you are, and you may not do this". Anything other
 * than an explicit admin role is refused.
 *
 * `req.user` is loaded from the database on every request, so changing a role
 * takes effect on the next one. It does not wait for a new login.
 */
export const requireAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.user.role !== 'admin') {
    console.warn(
      `[auth] 403 ${req.method} ${req.originalUrl} user=${req.user.id}`
    );
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  next();
};
