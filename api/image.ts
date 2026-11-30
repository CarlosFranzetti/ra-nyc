import type { IncomingMessage, ServerResponse } from "http";
import { clientIp, rateLimit, rateLimitHeaders } from "./_lib/rateLimit.js";

/**
 * Same-origin proxy for RA flyer images.
 *
 * Loading `images.ra.co` directly from the browser can fail — the CDN applies
 * hotlink protection based on `Referer`/`Origin` and refuses requests with no
 * browser-like `User-Agent`. The same problem, and the same fix, as
 * `api/events.ts`: do it server-side.
 *
 * This is a *fallback*, not the default path. `EventThumb` asks RA's own
 * resizer directly first, so in the common case no bytes flow through this
 * function.
 *
 * ## Query parameters — exactly two, and both are validated
 *
 * - `u`  the flyer's absolute https URL, on an allowlisted host.
 * - `w`  optional; one of `RESIZE_WIDTHS`. The function then asks RA's
 *        resizer (`imgproxy.ra.co`) for that width and falls back to the
 *        original if the resizer fails. Anything else is a 400.
 *
 * The resizer URL is *built here*, from the validated `u` and `w`. A caller
 * can never hand this function an imgproxy URL or processing options: the
 * resizer host is not on `ALLOWED_HOSTS`, and the only options it is ever sent
 * are the quality and width from `RESIZE_TABLE`.
 *
 * Any other query parameter is a 400. A cache key that varies on junk is a
 * cache-busting lever, and "ignored" parameters are how allowlists get walked
 * around.
 */

/** Strict allowlist for `u`. Without it this is an open proxy anyone could abuse. */
const ALLOWED_HOSTS = new Set(["images.ra.co", "ra.co", "www.ra.co"]);

/**
 * The only other host the server ever builds a URL for. Deliberately *not* in
 * `ALLOWED_HOSTS`: a caller-supplied `u` on this host is refused.
 */
const RESIZER_HOST = "imgproxy.ra.co";

/**
 * The resizer is only asked about flyers: `images.ra.co`, a single path
 * segment, no query. Anything else is served as the original.
 */
const RESIZABLE_HOST = "images.ra.co";
const RESIZABLE_PATH = /^\/[A-Za-z0-9._-]+$/;

/**
 * Widths the resizer is asked for, with the JPEG quality for each. Fixed, so
 * the cache holds four variants of a flyer rather than one per whim. Mirrored
 * in `src/lib/images.ts` (`FLYER_WIDTHS`); a unit test keeps the lists equal.
 * Only a width, never a height: the flyer keeps its own aspect ratio.
 */
const RESIZE_TABLE: Readonly<Record<string, number>> = {
  "160": 66,
  "320": 66,
  "640": 70,
  "1080": 72,
};
const RESIZE_WIDTHS: readonly number[] = Object.keys(RESIZE_TABLE).map(Number);

/**
 * Formats that may be relayed. `image/svg+xml` is excluded on purpose: an SVG
 * is a document that can carry script, and served from our origin it would run
 * there if anyone navigated to the URL.
 */
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const ALLOWED_PARAMS = new Set(["u", "w"]);

const MAX_BYTES = 8 * 1024 * 1024;
/**
 * Two upstream attempts at most (resizer, then original), and the function's
 * `maxDuration` is 15s (vercel.json), so the budgets add to less than that.
 */
const RESIZER_TIMEOUT_MS = 5_000;
const UPSTREAM_TIMEOUT_MS = 8_000;

/**
 * Higher than the events limit: one screen of listings can ask for ~50 flyers,
 * and if the CDN is blocking direct loads every one of them arrives here. Still
 * bounded, because this endpoint moves real bytes.
 */
const RATE_LIMIT = { limit: 200, windowMs: 60_000 };

const IMMUTABLE = "public, max-age=86400, s-maxage=2592000, immutable";
/**
 * For an original served in place of a resized variant that failed. It must not
 * be cached for a month under the *thumbnail's* URL, or one RA blip would pin a
 * full-size flyer into every thumbnail slot at the edge and in browsers.
 */
const FALLBACK_CACHE = "public, max-age=300, s-maxage=300";

function fail(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({ error: message }));
}

/** Base64url, no padding — the form the resizer reads its source URL in. */
function base64url(text: string): string {
  return Buffer.from(text, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** The resizer URL for a flyer at a validated width, or null if not resizable. */
function resizerUrl(source: URL, width: string): string | null {
  const quality = RESIZE_TABLE[width];
  if (quality === undefined) return null;
  if (source.hostname !== RESIZABLE_HOST) return null;
  if (source.search !== "" || !RESIZABLE_PATH.test(source.pathname)) return null;
  // `.jpg` asks for a JPEG whatever the source was: a PNG flyer at 320px is
  // 290 KB as PNG and 30 KB as JPEG.
  return `https://${RESIZER_HOST}/_/quality:${quality}/w:${width}/${base64url(source.toString())}.jpg`;
}

/**
 * Reads the body with a running count and stops at `MAX_BYTES`, returning null.
 * `Content-Length` is the upstream's word and a chunked response has none, so
 * buffering first and checking after meant a 64 MB stream was pulled in full
 * before the refusal. Cancelling the reader drops the connection.
 */
async function readCapped(upstream: Response): Promise<Buffer | null> {
  if (!upstream.body) return Buffer.alloc(0);
  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

type Fetched =
  | { ok: true; body: Buffer; contentType: string }
  | { ok: false; status: number; message: string };

/**
 * One upstream fetch with every rule applied: no redirects, 2xx only, an
 * allowed image type only, at most `MAX_BYTES`.
 */
async function fetchImage(target: string, timeoutMs: number): Promise<Fetched> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetch(target, {
      // The host allowlist is checked once, against the URL the caller
      // supplied. Node follows redirects by default, and the hop target is
      // never re-checked — so an open redirect on an allowed host would walk
      // this proxy straight off the allowlist and relay whatever it landed
      // on, from our origin, under our immutable cache header. Refusing to
      // follow keeps the allowlist meaning what it says.
      redirect: "manual",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        Referer: "https://ra.co/",
      },
      signal: controller.signal,
    });

    // `manual` surfaces the 3xx rather than throwing, so reject it explicitly.
    // RA serves flyers directly; a redirect here means something changed and
    // is worth failing loudly over rather than chasing.
    if (upstream.status >= 300 && upstream.status < 400) {
      return { ok: false, status: 502, message: "Upstream redirected; refusing to follow" };
    }
    if (!upstream.ok) {
      return { ok: false, status: 502, message: `Upstream responded with ${upstream.status}` };
    }

    // Never let this endpoint relay anything but a raster image; that turns an
    // image proxy into a general-purpose content relay.
    const contentType = (upstream.headers.get("content-type") ?? "")
      .split(";")[0]!
      .trim()
      .toLowerCase();
    if (!ALLOWED_TYPES.has(contentType)) {
      return { ok: false, status: 502, message: "Upstream did not return a supported image" };
    }

    const declaredLength = Number(upstream.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_BYTES) {
      return { ok: false, status: 413, message: "Image too large" };
    }

    const body = await readCapped(upstream);
    if (body === null) {
      return { ok: false, status: 413, message: "Image too large" };
    }
    return { ok: true, body, contentType };
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    if (req.method !== "GET") return fail(res, 405, "Method not allowed");

    const limit = rateLimit(`image:${clientIp(req)}`, RATE_LIMIT);
    if (!limit.ok) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      for (const [k, v] of Object.entries(rateLimitHeaders(limit))) {
        res.setHeader(k, v);
      }
      // no-store, or the edge serves this 429 to everyone.
      res.setHeader("Cache-Control", "no-store");
      return fail(res, 429, "Too many requests. Please try again shortly.");
    }

    const url = new URL(req.url ?? "/", "http://localhost");

    for (const key of url.searchParams.keys()) {
      if (!ALLOWED_PARAMS.has(key)) {
        return fail(res, 400, `Unknown query param \`${key}\``);
      }
    }
    if (url.searchParams.getAll("u").length > 1 || url.searchParams.getAll("w").length > 1) {
      return fail(res, 400, "Query params may appear only once");
    }

    const target = url.searchParams.get("u");
    if (!target) return fail(res, 400, "Query param `u` is required");

    // `w` is matched as the literal string, not parsed: "0320", "+320", "320.0"
    // and " 320" are all different cache keys for the same image.
    const width = url.searchParams.get("w");
    if (width !== null && !Object.hasOwn(RESIZE_TABLE, width)) {
      return fail(res, 400, `Query param \`w\` must be one of ${RESIZE_WIDTHS.join(", ")}`);
    }

    let parsed: URL;
    try {
      parsed = new URL(target);
    } catch {
      return fail(res, 400, "Query param `u` must be an absolute URL");
    }

    if (parsed.protocol !== "https:") {
      return fail(res, 400, "Only https URLs are allowed");
    }
    // The URL parser drops a default port (`:443`) and normalises userinfo
    // away from `hostname`, so the parsed fields alone cannot see either. The
    // raw authority can.
    const authority = /^https:\/\/([^/?#\\]*)/i.exec(target)?.[1] ?? "";
    if (
      parsed.port !== "" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      authority.includes(":") ||
      authority.includes("@")
    ) {
      return fail(res, 400, "URLs with a port or credentials are not allowed");
    }
    if (!ALLOWED_HOSTS.has(parsed.hostname)) {
      return fail(res, 400, `Host ${parsed.hostname} is not allowed`);
    }
    // A fragment or a bare "?" changes nothing upstream but is part of the URL
    // as given, so each distinct one would be a new edge cache entry and a new
    // upstream fetch of the same image: a cache-busting lever. Refused.
    if (parsed.hash !== "" || target.includes("#") || (parsed.search === "" && target.includes("?"))) {
      return fail(res, 400, "URLs with a fragment or an empty query are not allowed");
    }

    // The resizer first, when asked and when the flyer is the resizable kind.
    // Any failure there — status, type, size, timeout — is not the caller's
    // problem: fall through to the original.
    let fetched: Fetched | null = null;
    let resized = false;
    const viaResizer = width === null ? null : resizerUrl(parsed, width);
    // `w` asks for a resize. A URL the resizer cannot take would be answered
    // with the full-size original under a `w` URL, cached for a month as if it
    // were the thumbnail. Refused instead; the client never asks for it.
    if (width !== null && !viaResizer) {
      return fail(res, 400, "Query param `w` is only supported for flyer URLs on images.ra.co");
    }
    if (viaResizer) {
      try {
        const attempt = await fetchImage(viaResizer, RESIZER_TIMEOUT_MS);
        if (attempt.ok) {
          fetched = attempt;
          resized = true;
        }
      } catch {
        /* fall back to the original */
      }
    }

    if (!fetched) fetched = await fetchImage(parsed.toString(), UPSTREAM_TIMEOUT_MS);
    if (!fetched.ok) return fail(res, fetched.status, fetched.message);

    res.statusCode = 200;
    res.setHeader("Content-Type", fetched.contentType);
    res.setHeader("Content-Length", String(fetched.body.byteLength));
    // A flyer that is only ever opened as an image should never be sniffed into
    // anything else, and if someone navigates here the sandbox stops it
    // running anything even so.
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    // RA flyer URLs are content-addressed, so the bytes behind a given URL
    // never change — cache them hard at the edge and in the browser. Except
    // an original standing in for a resize that failed (see `FALLBACK_CACHE`).
    res.setHeader("Cache-Control", viaResizer && !resized ? FALLBACK_CACHE : IMMUTABLE);
    res.end(fetched.body);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return fail(res, 504, "Upstream timed out");
    }
    console.error("[api/image] unexpected failure", error);
    return fail(res, 500, "Failed to load image");
  }
}
