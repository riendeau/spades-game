import { test, expect } from '../fixtures/game-fixtures';

// The load event waits for third-party scripts, which now and then stall
const SKIP_LOAD_EVENT = { waitUntil: 'domcontentloaded' } as const;

test.describe('Admin page', () => {
  test('moves a user on and off the list', async ({ createPlayerPage }) => {
    const page = await createPlayerPage();
    // The server outlives a failed run, which could leave Bob naughty
    const reset = await page.request.put('/api/admin/users/dev-bob/naughty', {
      data: { naughty: false },
    });
    expect(reset.ok()).toBe(true);
    // Not Dev User: that is every local player, in tests running alongside
    const bob = page.getByRole('switch', { name: 'Bob is naughty' });

    await page.goto('/admin', SKIP_LOAD_EVENT);
    await expect(bob).toHaveAttribute('aria-checked', 'false');
    await bob.click();
    await expect(bob).toHaveAttribute('aria-checked', 'true');
    await page.reload(SKIP_LOAD_EVENT);
    await expect(bob).toHaveAttribute('aria-checked', 'true');
    await bob.click();
    await expect(bob).toHaveAttribute('aria-checked', 'false');
  });

  test('shows nothing to a player the server refuses', async ({
    createPlayerPage,
  }) => {
    const page = await createPlayerPage();
    await page.route('**/api/admin/users', (route) =>
      route.fulfill({ status: 403, json: { error: 'Forbidden' } })
    );
    await page.goto('/admin', SKIP_LOAD_EVENT);
    await expect(page.getByText('Page not found')).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
  });
});
