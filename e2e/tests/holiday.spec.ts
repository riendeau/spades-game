import { test, expect } from '../fixtures/game-fixtures';

// `?holiday=` overrides the calendar, so these run the same all year. The
// navigation reconnects to the game in progress.
test.describe('Holiday theme', () => {
  test('decorates the table, and can be switched off', async ({
    fourPlayerBidding,
  }) => {
    const page = fourPlayerBidding.players[0];
    const seeCards = page.getByRole('button', { name: 'See Cards' });

    await page.goto('/?holiday=on');
    await expect(seeCards).toBeVisible();
    await expect(page.getByTestId('holiday-table')).toBeAttached();
    await expect(page.getByTestId('dealer-hat')).toHaveCount(1);

    await page.goto('/?holiday=off');
    await expect(seeCards).toBeVisible();
    await expect(page.getByTestId('holiday-table')).toHaveCount(0);
    await expect(page.getByTestId('dealer-hat')).toHaveCount(0);
  });

  test('player badges stay behind the bidding panel on a phone', async ({
    fourPlayerBidding,
  }) => {
    const page = fourPlayerBidding.players[0];
    await page.setViewportSize({ width: 390, height: 844 });
    const seeCards = page.getByRole('button', { name: 'See Cards' });
    const box = await seeCards.boundingBox();
    if (!box) throw new Error('See Cards is not on screen');

    // The right-hand badge overlaps this edge of the button. A click only goes
    // through if the button is the topmost element there.
    await seeCards.click({
      position: { x: box.width - 4, y: box.height / 2 },
      timeout: 3_000,
    });
    await expect(seeCards).toHaveCount(0);
  });
});
