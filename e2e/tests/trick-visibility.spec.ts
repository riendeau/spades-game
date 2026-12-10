import type { WebSocketRoute } from '@playwright/test';
import { test, expect, type Page } from '../fixtures/game-fixtures';
import { completeAllBids } from '../helpers/bidding-helpers';
import {
  completeTrick,
  findCurrentPlayer,
  playCurrentPlayerCard,
} from '../helpers/playing-helpers';

/**
 * Puts a page's socket.io websocket behind a valve that can hold
 * server→client frames and later release them in one burst — reproducing a
 * laggy client (a stalled connection flushing, or long-polling packing
 * several packets into one response) where the trick-end update and the
 * cleared-table update arrive back-to-back.
 *
 * Playwright routes websockets by patching `WebSocket` when a document
 * loads, so a route added to an already-loaded page never sees the existing
 * socket — not even after a reconnect (a `__blipSocket()` blip goes
 * unrouted). Hence the reload, which also exercises the restore path: the
 * reloaded page rebuilds the table from `reconnect:success`.
 */
async function installLagValve(page: Page) {
  let holding = false;
  let routed = false;
  const queue: Parameters<WebSocketRoute['send']>[0][] = [];
  let release: (() => void) | null = null;

  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((msg) => {
      routed = true;
      if (holding) queue.push(msg);
      else ws.send(msg);
    });
    ws.onMessage((msg) => server.send(msg));
    release = () => {
      holding = false;
      for (const msg of queue.splice(0)) ws.send(msg);
    };
  });

  // Arm the listener before reload(): console listeners survive navigation.
  const reconnected = page.waitForEvent('console', {
    predicate: (msg) => msg.text().includes('[game] reconnect:success'),
    timeout: 15_000,
  });
  await page.reload();
  await reconnected;
  // socket.io reconnects over polling first; wait for the websocket upgrade
  await expect.poll(() => routed, { timeout: 10_000 }).toBe(true);

  return {
    hold: () => {
      holding = true;
    },
    release: () => release?.(),
  };
}

test.describe('trick card visibility after completion', () => {
  // After the 4th card is played the server briefly holds the game in
  // trick-end phase before dispatching COLLECT_TRICK (1500ms delay).
  // During that window all 4 played cards must be visible in the trick area.

  test('all 4 played cards are visible until the trick is collected', async ({
    fourPlayerBidding,
  }) => {
    const { players } = fourPlayerBidding;

    await completeAllBids(players, 3);

    // Play the first 3 cards of the opening trick
    for (let i = 0; i < 3; i++) {
      await playCurrentPlayerCard(players);
    }

    // Play the 4th card — after server confirmation the game is in trick-end
    // phase and game:state-update has been sent with all 4 plays present
    await playCurrentPlayerCard(players);

    // All 4 trick cards must be visible before the server collects the trick
    await expect(players[0].locator('[data-testid="trick-card"]')).toHaveCount(
      4,
      { timeout: 3_000 }
    );

    // After ~1.5s the server dispatches COLLECT_TRICK and sends a cleared
    // game:state-update — the trick area should return to empty
    await expect(players[0].locator('[data-testid="trick-card"]')).toHaveCount(
      0,
      { timeout: 5_000 }
    );
  });

  test('all 4 played cards are visible on the final trick before the round summary appears', async ({
    fourPlayerBidding,
  }) => {
    test.setTimeout(180_000);
    const { players } = fourPlayerBidding;

    await completeAllBids(players, 3);

    // Play tricks 1–12 using the standard helper
    for (let trick = 0; trick < 12; trick++) {
      await completeTrick(players);
    }

    // Play the first 3 cards of the 13th (final) trick
    for (let i = 0; i < 3; i++) {
      await playCurrentPlayerCard(players);
    }

    // Play the 4th and final card of the round
    await playCurrentPlayerCard(players);

    // All 4 trick cards must be visible in the trick-end window
    await expect(players[0].locator('[data-testid="trick-card"]')).toHaveCount(
      4,
      { timeout: 3_000 }
    );

    // After COLLECT_TRICK runs the round summary modal should appear
    await expect(players[0].getByText(/Round \d+ Complete/)).toBeVisible({
      timeout: 10_000,
    });
  });

  test('a lagging client still shows all 4 cards when both updates arrive at once', async ({
    fourPlayerBidding,
  }) => {
    const { players } = fourPlayerBidding;
    await completeAllBids(players, 3);

    for (let i = 0; i < 3; i++) {
      await playCurrentPlayerCard(players);
    }

    // The 4th card's player plays it; observe from a different seat.
    const fourth = await findCurrentPlayer(players);
    const observer = players.find((p) => p !== fourth)!;
    const valve = await installLagValve(observer);
    const trickCards = observer.locator('[data-testid="trick-card"]');
    await expect(trickCards).toHaveCount(3);

    valve.hold();
    await playCurrentPlayerCard(players);
    // Let the server finish its 1500ms trick-end pause and collect the trick,
    // so the observer receives "4 cards" and "table cleared" back-to-back.
    await observer.waitForTimeout(2_500);
    valve.release();

    await expect(trickCards).toHaveCount(4, { timeout: 2_000 });
    // The client-side hold keeps them up even though the server has long
    // since cleared the table (previously they were swept within ~400ms).
    await observer.waitForTimeout(1_000);
    await expect(trickCards).toHaveCount(4);
    await expect(trickCards).toHaveCount(0, { timeout: 5_000 });
  });

  test('"Last trick" shows the previous trick on demand', async ({
    fourPlayerBidding,
  }) => {
    const { players } = fourPlayerBidding;
    await completeAllBids(players, 3);

    const page = players[0];
    const toggle = page.getByTestId('last-trick-toggle');
    // Nothing to review before the first trick completes
    await expect(toggle).toBeDisabled();

    await completeTrick(players);

    // Disabled while the completed trick is still held on the table
    await expect(page.locator('[data-testid="trick-card"]')).toHaveCount(0, {
      timeout: 5_000,
    });
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect(page.getByTestId('last-trick-card')).toHaveCount(4);
    // The winner is shown by the gold ring on exactly one card
    await expect(
      page.locator('[data-testid="last-trick-card"][data-winner]')
    ).toHaveCount(1);

    await toggle.click();
    await expect(page.getByTestId('last-trick-card')).toHaveCount(0);
  });

  test("closing the review does not replay the current trick's cards", async ({
    fourPlayerBidding,
  }) => {
    const { players } = fourPlayerBidding;
    await completeAllBids(players, 3);
    await completeTrick(players);

    // The next trick is under way: one card on the table
    await playCurrentPlayerCard(players);
    const page = players[0];
    const liveCard = page.locator('[data-testid="trick-card"]');
    await expect(liveCard).toHaveCount(1);

    // Tag the card's DOM node; a remount (which restarts its slide-in
    // animation) would replace the node and lose the tag.
    await liveCard.evaluate((el) => el.setAttribute('data-e2e-tag', 'live'));

    const toggle = page.getByTestId('last-trick-toggle');
    await toggle.click();
    // Hidden at once, not after a transition: read without retrying. Card's
    // `transition: all` delays an inherited visibility change by ~150ms, so a
    // visibility-only hide let the live card show through the review briefly.
    const effectiveOpacity = await liveCard.evaluate((el) => {
      let o = 1;
      for (let n: Element | null = el; n; n = n.parentElement) {
        o *= Number(getComputedStyle(n).opacity);
      }
      return o;
    });
    expect(effectiveOpacity).toBe(0);
    await expect(page.getByTestId('last-trick-card')).toHaveCount(4);
    await expect(liveCard).toBeHidden();
    await toggle.click();
    await expect(page.getByTestId('last-trick-card')).toHaveCount(0);

    await expect(liveCard).toBeVisible();
    await expect(liveCard).toHaveAttribute('data-e2e-tag', 'live');
  });
});
