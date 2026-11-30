import type { IncomingMessage, ServerResponse } from "http";
import {
  DEFAULT_SEARCH_BACK,
  NYC_AREA_ID,
  RAError,
  SEARCH_BACK_STEPS,
  searchRAEvents,
  type RAEvent,
  type SearchRange,
} from "./_lib/ra.js";
import { cacheTerm } from "./_lib/normalize.js";
import { unknownParamsError } from "./_lib/params.js";
import { clientIp, rateLimit, rateLimitHeaders } from "./_lib/rateLimit.js";

export interface SearchResponse {
  q: string;
  /** How far back this answer looked and whether asking further could find more. */
  range: SearchRange;
  upcoming: RAEvent[];
  past: RAEvent[];
  /** The search window was full, so there may be more beyond it. */
  truncated: boolean;
  /** Days of the window the durable index holds, out of how many it spans. */
  coverage: { indexed: number; window: number };
  /**
   * What the index holds *beyond* that window, back five years: distinct days
   * and the oldest one. Null when there is no database to ask. `coverage` and
   * `truncated` describe the recent window only, and still do.
   */
  older: { days: number; oldest: string | null } | null;
}

/**
 * Twenty upstream requests per search — three ahead, one for each of the last
 * ten days, seven sampled further back — plus a page or two for any day busier
 * than one page, so this is the most expensive endpoint.
 */
const UPSTREAM_TIMEOUT_MS = 12_000;

/**
 * Tighter than /api/events. Typing is debounced client-side, but a search costs
 * several upstream requests where a day listing costs one.
 */
const RATE_LIMIT = { limit: 20, windowMs: 60_000 };

const MIN_TERM = 2;
const MAX_TERM = 80;

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  cacheControl?: string,
): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (cacheControl) res.setHeader("Cache-Control", cacheControl);
  res.end(JSON.stringify(body));
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    if (req.method !== "GET") {
      return send(res, 405, { error: "Method not allowed" });
    }

    const limit = rateLimit(`search:${clientIp(req)}`, RATE_LIMIT);
    if (!limit.ok) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      for (const [key, value] of Object.entries(rateLimitHeaders(limit))) {
        res.setHeader(key, value);
      }
      return send(
        res,
        429,
        { error: "Too many searches. Please try again shortly." },
        "no-store",
      );
    }

    const url = new URL(req.url ?? "/", "http://localhost");
    const unknown = unknownParamsError(url.searchParams, ["q", "back"]);
    if (unknown) return send(res, 400, unknown);
    // Exactly one of the fixed steps, so `back` cannot mint cache keys.
    const backParam = url.searchParams.get("back");
    const back = backParam === null ? DEFAULT_SEARCH_BACK : Number(backParam);
    if (!SEARCH_BACK_STEPS.some((step) => String(step) === (backParam ?? String(back)))) {
      return send(res, 400, { error: "Query param `back` is not an accepted range" });
    }
    const q = cacheTerm(url.searchParams.get("q") ?? "");

    if (q.length < MIN_TERM) {
      return send(res, 400, {
        error: `Query param \`q\` must be at least ${MIN_TERM} characters`,
      });
    }
    if (q.length > MAX_TERM) {
      return send(res, 400, { error: "Query param `q` is too long" });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const { upcoming, past, truncated, coverage, older, range } = await searchRAEvents({
        term: q,
        areaId: NYC_AREA_ID,
        signal: controller.signal,
        back,
      });

      // Long edge cache: the listings behind a search barely move within an
      // hour, and this is the endpoint where a cache miss is most expensive.
      // Repeated searches for the same DJ cost RA nothing after the first.
      return send(
        res,
        200,
        { q, range, upcoming, past, truncated, coverage, older } satisfies SearchResponse,
        "public, max-age=120, s-maxage=900, stale-while-revalidate=86400",
      );
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    if (error instanceof RAError) {
      return send(res, error.status, { error: error.message });
    }
    if (error instanceof Error && error.name === "AbortError") {
      return send(res, 504, { error: "Resident Advisor timed out" });
    }
    console.error("[api/search] unexpected failure", error);
    return send(res, 500, { error: "Search failed" });
  }
}
