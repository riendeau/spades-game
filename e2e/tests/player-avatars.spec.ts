import { test, expect } from '../fixtures/game-fixtures';

// The dev server gives each player a placeholder picture in its own color
test('player badges show profile pictures', async ({ fourPlayerBidding }) => {
  const page = fourPlayerBidding.players[0];
  const avatar = (seat: number) =>
    page.getByTestId(`player-badge-${seat}`).getByTestId('player-avatar');

  const pictures = new Set<string | null>();
  for (const seat of [0, 1, 2, 3]) {
    await expect(avatar(seat)).toBeVisible();
    pictures.add(await avatar(seat).getAttribute('src'));
  }
  expect(pictures.size).toBe(4);

  // A picture that fails to load is left out
  await avatar(3).dispatchEvent('error');
  await expect(avatar(3)).toHaveCount(0);
  await expect(page.getByTestId('player-badge-3')).toBeVisible();
  await expect(avatar(2)).toBeVisible();
});
