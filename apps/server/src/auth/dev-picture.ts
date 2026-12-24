const COLORS = ['royalblue', 'gold', 'hotpink', 'teal'];
let next = 0;

/**
 * A solid-color stand-in for a Google profile picture. Local sockets have no
 * signed-in user, so without this no picture would ever show up in dev. Each
 * call takes the next color, so four players joining in a row all differ.
 */
export function nextDevPictureUrl(): string {
  const color = COLORS[next++ % COLORS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="${color}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
