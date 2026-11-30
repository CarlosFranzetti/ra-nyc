import type { IncomingMessage, ServerResponse } from "http";
import {
  getArtistLinks,
  soundcloudMode,
  type ArtistLinks,
} from "./_lib/artistLinks.js";
import { isDbEnabled } from "./_lib/db.js";
import type { DossierSummary } from "./_lib/dossier.js";
import { ARTIST_RULES_VERSION, checkRulesVersion } from "./_lib/rulesVersion.js";
import { unknownParamsError } from "./_lib/params.js";
import { clientIp, rateLimit, rateLimitHeaders } from "./_lib/rateLimit.js";

export interface ArtistResponse extends ArtistLinks {
  /** Whether a database is configured — surfaced so the UI can be honest. */
  persisted: boolean;
  /**
   * Which SoundCloud credential shape is configured. Names the mode only, never
   * a value. Here because a missing or wrong key looks exactly like SoundCloud
   * having no sets for a DJ, and that ambiguity has cost real debugging time.
   */
  soundcloud: "official" | "api-v2" | "off";
  /**
   * Who this DJ is, in a form safe to show: where they are based, what they are
   * tied to, and why the SoundCloud account was chosen. Null when there is no
   * dossier to report (no database, or the migration is not applied and this
   * answer came from the saved copy).
   */
  dossier: DossierSummary | null;
}

/**
 * Third-party lookups are the expensive part, so the budget is tighter than
 * /api/events. With the database on, a given artist is resolved once ever.
 */
const RATE_LIMIT = { limit: 60, windowMs: 60_000 };

const MAX_NAME_LENGTH = 120;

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

    const limit = rateLimit(`artist:${clientIp(req)}`, RATE_LIMIT);
    if (!limit.ok) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      for (const [k, v] of Object.entries(rateLimitHeaders(limit))) {
        res.setHeader(k, v);
      }
      return send(
        res,
        429,
        { error: "Too many requests. Please try again shortly." },
        "no-store",
      );
    }

    const url = new URL(req.url ?? "/", "http://localhost");
    const unknown = unknownParamsError(url.searchParams, ["id", "name", "v"]);
    if (unknown) return send(res, 400, unknown);
    const id = url.searchParams.get("id")?.trim();
    const name = url.searchParams.get("name")?.trim();

    if (!id || !name) {
      return send(res, 400, {
        error: "Query params `id` and `name` are both required",
      });
    }
    // RA ids are numeric strings; anything else is not a real lookup.
    if (!/^\d{1,12}$/.test(id)) {
      return send(res, 400, { error: "Query param `id` must be an RA artist id" });
    }
    if (name.length > MAX_NAME_LENGTH) {
      return send(res, 400, { error: "Query param `name` is too long" });
    }
    // The rules version is part of the edge's cache key (see rulesVersion.ts). Any
    // value but the current one is refused, so it cannot be used to bust the cache.
    const rules = checkRulesVersion(url.searchParams.get("v"));
    if (rules === "wrong") {
      return send(res, 400, { error: `Query param \`v\` must be ${ARTIST_RULES_VERSION}` }, "no-store");
    }

    const { links, degraded, dossier } = await getArtistLinks(id, name);

    // Very long edge cache: a DJ's Mixcloud/SoundCloud identity effectively
    // never changes, and this is the layer that protects those APIs from our
    // traffic when there's no database configured.
    //
    // Except when the lookup was degraded — an upstream rate limit, a timeout, or
    // two same-named accounts we declined to choose between. The database
    // already refuses to remember those, but the edge would: a week at s-maxage
    // is how a single 429 used to become a permanently empty artist page. Five
    // minutes keeps the load off SoundCloud and Mixcloud without that, and drops
    // stale-while-revalidate, which would keep serving the hole while it healed.
    return send(
      res,
      200,
      {
        ...links,
        persisted: isDbEnabled(),
        soundcloud: soundcloudMode(),
        dossier,
      } satisfies ArtistResponse,
      // An old client sends no version: its copies cannot be told from ones made
      // under earlier rules, so they live minutes at the edge, not a week.
      degraded || rules === "absent"
        ? "public, max-age=60, s-maxage=300"
        : "public, max-age=3600, s-maxage=604800, stale-while-revalidate=2592000",
    );
  } catch (error) {
    console.error("[api/artist] unexpected failure", error);
    return send(res, 500, { error: "Failed to load artist" });
  }
}
