export type Platform = 'ios' | 'android' | 'computer';

export const BLUEFY_STORE = 'https://apps.apple.com/app/id1492822055';

export function platformOf(nav: { userAgent: string; maxTouchPoints: number }): Platform {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return 'ios';
  // iPads report a Mac user agent; no Mac has a touch screen.
  if (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1) return 'ios';
  return /Android/.test(nav.userAgent) ? 'android' : 'computer';
}

/** Opens a page in the Bluefy app, if it's installed. */
export const bluefyLink = (url: string) => `bluefy://open?url=${encodeURIComponent(url)}`;
