/**
 * Where a flyer's pixels come from, and in what size.
 *
 * RA serves every flyer at full size — about 950 KB, for a picture a card draws
 * 80px wide. `images.ra.co` ignores size parameters, but RA's own resizer
 * (`imgproxy.ra.co`) does not: the same flyer is ~15 KB at 320px wide. So the
 * app asks the resizer for a width from a short fixed list and lets the browser
 * choose among them with `srcset`/`sizes`.
 *
 * ## The chain a flyer walks
 *
 * For a thumbnail or the sheet's hero (`FlyerKind` "thumb" / "hero"):
 *
 *  1. the resizer, direct from the browser — RA's CDN, no function invocation;
 *  2. our proxy asking the resizer (`/api/image?u=…&w=…`), for clients the
 *     resizer refuses;
 *  3. the original through our proxy (`/api/image?u=…`);
 *  4. nothing: `EventThumb` shows its placeholder, never a broken-image icon.
 *
 * The full-screen viewer (`"original"`) wants the pixels, so it walks the
 * original directly, then through the proxy.
 *
 * Every URL here is a pure function of the flyer's URL and a width, so the same
 * flyer at the same width is the same URL on every render — which is what lets
 * the browser cache and the service worker's cache key on it.
 *
 * `api/image.ts` carries the matching width table; a unit test keeps the two
 * lists equal.
 */

/** Widths the resizer is ever asked for. Mirrored in `api/image.ts`. */
export const FLYER_WIDTHS = [160, 320, 640, 1080] as const;
export type FlyerWidth = (typeof FLYER_WIDTHS)[number];

/** JPEG quality per width, mirrored in `api/image.ts`. */
const QUALITY: Record<FlyerWidth, number> = { 160: 66, 320: 66, 640: 70, 1080: 72 };

export type FlyerKind = "thumb" | "hero" | "original";

/**
 * Which widths a kind offers and how wide it is drawn.
 *
 * - thumb: the card's 80px square. 1x/2x get 160, 3x gets 320 (240 needed).
 * - hero: the sheet's picture spans the sheet's width.
 */
const KINDS: Record<
  Exclude<FlyerKind, "original">,
  { widths: readonly FlyerWidth[]; sizes: string }
> = {
  thumb: { widths: [160, 320], sizes: "80px" },
  hero: { widths: [320, 640, 1080], sizes: "100vw" },
};

const RESIZER_ORIGIN = "https://imgproxy.ra.co";

/** A flyer: `images.ra.co`, one path segment, no query. Mirrors `api/image.ts`. */
function isResizable(absoluteUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(absoluteUrl);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname === "images.ra.co" &&
    parsed.port === "" &&
    parsed.search === "" &&
    /^\/[A-Za-z0-9._-]+$/.test(parsed.pathname)
  );
}

/** Base64url without padding — the form the resizer reads its source in. */
export function base64Url(text: string): string {
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * RA's resizer URL for a flyer at a width. `quality:` and `w:` only — never a
 * height or `rt:fill`, which would crop; with a width alone the aspect ratio is
 * kept. The `.jpg` suffix makes a PNG flyer come back as a JPEG (290 KB → 30 KB
 * at 320px).
 */
export function resizerUrl(absoluteUrl: string, width: FlyerWidth): string {
  return `${RESIZER_ORIGIN}/_/quality:${QUALITY[width]}/w:${width}/${base64Url(absoluteUrl)}.jpg`;
}

/**
 * Routes an RA image through our own `/api/image` function, optionally resized.
 * `u` always comes first and `w` second, so one flyer at one width is one URL.
 */
export function proxiedImageUrl(absoluteUrl: string, width?: FlyerWidth): string {
  const base = `/api/image?u=${encodeURIComponent(absoluteUrl)}`;
  return width === undefined ? base : `${base}&w=${width}`;
}

export interface ImageStage {
  src: string;
  srcSet?: string;
  sizes?: string;
  /** True for the stage that asks RA's resizer straight from the browser. */
  directResizer?: boolean;
}

function srcSet(widths: readonly FlyerWidth[], build: (w: FlyerWidth) => string): string {
  return widths.map((w) => `${build(w)} ${w}w`).join(", ");
}

/**
 * The ordered stages for a flyer. An unresizable URL (or `"original"`) gets the
 * original chain whatever the kind.
 */
export function imageStages(absoluteUrl: string, kind: FlyerKind): ImageStage[] {
  const originalChain: ImageStage[] = [
    { src: absoluteUrl },
    { src: proxiedImageUrl(absoluteUrl) },
  ];
  if (kind === "original" || !isResizable(absoluteUrl)) return originalChain;

  const { widths, sizes } = KINDS[kind];
  const smallest = widths[0] as FlyerWidth;
  const stages: ImageStage[] = [
    {
      src: resizerUrl(absoluteUrl, smallest),
      srcSet: srcSet(widths, (w) => resizerUrl(absoluteUrl, w)),
      sizes,
      directResizer: true,
    },
    {
      src: proxiedImageUrl(absoluteUrl, smallest),
      srcSet: srcSet(widths, (w) => proxiedImageUrl(absoluteUrl, w)),
      sizes,
    },
    { src: proxiedImageUrl(absoluteUrl) },
  ];
  return stages;
}

/**
 * Whether to skip the direct resizer stage.
 *
 * Some clients are refused by RA's CDN outright (no browser-like User-Agent),
 * and for them every card would pay a failed round trip before falling back.
 * After three failures with no success in between the page stops trying the
 * direct stage, and cards start at the proxy. One bad flyer cannot trip it: a
 * single success resets the count for good.
 */
let directFailures = 0;
let directSucceeded = false;

export function noteDirectResizer(ok: boolean): void {
  if (ok) directSucceeded = true;
  else directFailures += 1;
}

export function directResizerBlocked(): boolean {
  return !directSucceeded && directFailures >= 3;
}

/** The stages a new `<img>` should walk, with the direct one dropped if blocked. */
export function startingStages(absoluteUrl: string, kind: FlyerKind): ImageStage[] {
  const stages = imageStages(absoluteUrl, kind);
  return directResizerBlocked() ? stages.filter((s) => !s.directResizer) : stages;
}

/** Test hook. */
export function resetDirectResizerState(): void {
  directFailures = 0;
  directSucceeded = false;
}
