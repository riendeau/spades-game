/**
 * True for the tabs opened by the "Open 3 Auto-Ready Tabs" dev button. They
 * join as a new player, so they must never use a saved session: `window.open`
 * copies the opener's sessionStorage, and the token in it is the opener's.
 */
export function isAutoJoinTab(): boolean {
  return new URLSearchParams(window.location.search).has('autoName');
}
