/**
 * The link to hand someone: the app's own address, wherever it's served from (the site's root, or
 * a GitHub Pages project path), followed by invite/<token>.
 */
export function inviteUrl(token: string, origin: string, base: string): string {
  return new URL(`invite/${token}`, new URL(base.endsWith('/') ? base : `${base}/`, origin)).toString();
}
