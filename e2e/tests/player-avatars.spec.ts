import { test, expect } from '../fixtures/game-fixtures';
import { findCurrentBidder, placeBid } from '../helpers/bidding-helpers';

const picture = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="${color}"/></svg>`
  )}`;

// By seat. Seat 3's picture doesn't load.
const PICTURES = [
  picture('royalblue'),
  picture('gold'),
  picture('hotpink'),
  'data:image/png;base64,broken',
];

test('player badges show profile pictures', async ({ fourPlayerBidding }) => {
  const { players } = fourPlayerBidding;
  const page = players[0];

  // The dev user has no picture, so write some into the state updates
  let routed = false;
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((msg) => server.send(msg));
    server.onMessage((msg) => {
      routed = true;
      let seat = 0;
      ws.send(
        typeof msg === 'string'
          ? msg.replace(/"pictureUrl":null/g, () =>
              JSON.stringify({ pictureUrl: PICTURES[seat++ % 4] }).slice(1, -1)
            )
          : msg
      );
    });
  });
  // The route only applies to sockets opened by a newly loaded document
  await page.goto('/?holiday=on');
  await expect.poll(() => routed, { timeout: 15_000 }).toBe(true);

  // The reload's own state came over polling, unrouted. A bid sends another.
  await placeBid(await findCurrentBidder(players), 3);

  for (const seat of [0, 1, 2]) {
    await expect(
      page.getByTestId(`player-badge-${seat}`).getByTestId('player-avatar')
    ).toHaveAttribute('src', PICTURES[seat]);
  }
  const broken = page.getByTestId('player-badge-3');
  await expect(broken).toBeVisible();
  await expect(broken.getByTestId('player-avatar')).toHaveCount(0);
});
