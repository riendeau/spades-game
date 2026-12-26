import type { Server } from 'node:http';
import express from 'express';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { adminRouter } from '../admin-routes.js';

// Without DATABASE_URL the list lives in memory
beforeEach(() => {
  vi.stubEnv('DATABASE_URL', '');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('admin routes', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use((req, _res, next) => {
      const role = req.headers['x-test-role'];
      if (role) {
        // `role` stays unvalidated so a bogus one can be tried
        req.user = {
          id: 'u1',
          email: 'u1@example.com',
          displayName: 'U1',
          pictureUrl: null,
          role: role as 'admin',
        };
      }
      next();
    });
    app.use('/api/admin', adminRouter);
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/admin`;
  });

  afterAll(() => {
    server.close();
  });

  const send = (path: string, role?: string, body?: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(role ? { 'x-test-role': role } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const naughtyIds = async () => {
    const res = await send('/users', 'admin');
    const users = (await res.json()) as { id: string; naughty: boolean }[];
    return users.filter((u) => u.naughty).map((u) => u.id);
  };

  const holidayTheme = async () => {
    const res = await send('/holiday-theme', 'admin');
    return (await res.json()) as { on: boolean };
  };

  // The unknown path stands in for a route somebody adds later
  it.each([
    ['/users', undefined],
    ['/users/dev-bob/naughty', { naughty: true }],
    ['/holiday-theme', undefined],
    ['/holiday-theme', { on: true }],
    ['/added-later', undefined],
  ])('refuses %s to anyone but an admin', async (path, body) => {
    expect((await send(path, undefined, body)).status).toBe(401);
    expect((await send(path, 'player', body)).status).toBe(403);
    expect((await send(path, 'Admin', body)).status).toBe(403);
    expect(await naughtyIds()).toEqual([]);
    expect(await holidayTheme()).toEqual({ on: false });
  });

  it('refuses before it reads the body', async () => {
    const sendBroken = (role?: string) =>
      fetch(`${baseUrl}/users/dev-bob/naughty`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(role ? { 'x-test-role': role } : {}),
        },
        body: '{',
      });
    expect((await sendBroken()).status).toBe(401);
    expect((await sendBroken('player')).status).toBe(403);
  });

  it('lets an admin add and remove a user', async () => {
    const path = '/users/dev-bob/naughty';
    expect((await send(path, 'admin', { naughty: true })).status).toBe(200);
    expect(await naughtyIds()).toEqual(['dev-bob']);
    expect((await send(path, 'admin', { naughty: false })).status).toBe(200);
    expect(await naughtyIds()).toEqual([]);
  });

  it('lets an admin switch the Christmas theme', async () => {
    for (const on of [true, false]) {
      const res = await send('/holiday-theme', 'admin', { on });
      expect(res.status).toBe(200);
      expect(await holidayTheme()).toEqual({ on });
    }
    const bad = await send('/holiday-theme', 'admin', { on: 'yes' });
    expect(bad.status).toBe(400);
  });

  it('rejects bad input', async () => {
    const path = '/users/dev-bob/naughty';
    expect((await send(path, 'admin', { naughty: 'yes' })).status).toBe(400);
    expect((await send(path, 'admin', {})).status).toBe(400);
    expect(
      (await send('/users/nobody/naughty', 'admin', { naughty: true })).status
    ).toBe(404);
  });
});
