import type { IncomingMessage, ServerResponse } from "http";
import { clientIp, rateLimit, rateLimitHeaders } from "./_lib/rateLimit.js";
import { RA_GRAPHQL_URL } from "./_lib/ra.js";
import {
  acceptAddressHit,
  acceptNameHit,
  addressQuery,
  cleanRaAddress,
  preciseRaLocation,
  streetAndBorough,
  type Confidence,
  type GeoHit,
  type Placement,
  type Source,
} from "./_lib/venueRules.js";

/**
 * Resolves a venue name to coordinates.
 *
 * RA's API gives us a venue *name* and nothing else — no address, no lat/lon —
 * so a map means geocoding. Nominatim is OpenStreetMap's own geocoder: keyless,
 * and free provided you identify yourself and don't hammer it. Both of those are
 * why this is a server function rather than a browser call: the browser cannot
 * set a meaningful `User-Agent`, and a per-visitor call would be exactly the
 * hammering their policy asks you to avoid. One edge-cached response serves
 * everyone.
 *
 * Cached for a month. A venue's location is the least volatile thing in this
 * entire app.
 */

export interface VenueResponse {
  name: string;
  /** Null when the geocoder found nothing — the UI then offers a plain search. */
  lat: number | null;
  lon: number | null;
  /** Nominatim's own label, so the sheet can show what it actually matched. */
  label: string | null;
  /**
   * The address, from whichever source produced one.
   *
   * Nominatim's `display_name` when it geocoded, RA's own venue record when it
   * did not. Those are the two halves of "some venues have no address": a
   * warehouse party or a one-off loft is exactly what a street-address geocoder
   * cannot place, and exactly what RA does know, because a promoter typed it in.
   */
  address: string | null;
  /** Which of the two answered, so the sheet can be honest about precision. */
  addressSource: "geocoder" | "ra" | null;
  /** Always present: opens the platform's map app, coordinates or not. */
  mapsUrl: string;
  /**
   * How the point was found: RA's own pin, a geocode of RA's street address, or
   * a strictly-checked name search. Null when there is no point.
   */
  source: Source | null;
  /**
   * `exact` and `address` are the door; `name` is a name search that passed the
   * rules in _lib/venueRules.ts. Callers sending a car should treat anything
   * else (no point) as "open the app and search by name".
   */
  confidence: Confidence | null;
}

const UPSTREAM_TIMEOUT_MS = 6_000;
const RATE_LIMIT = { limit: 40, windowMs: 60_000 };
const MAX_NAME_LENGTH = 120;

/** Everything here is New York; biasing the query stops "Signal" landing abroad. */
const CITY_SUFFIX = "New York, NY, USA";

/** Roughly the five boroughs plus a margin, as Nominatim's viewbox order (and hard-bounded). */
const NYC_VIEWBOX = "-74.30,40.90,-73.65,40.45";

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

/**
 * A maps link that works everywhere.
 *
 * `geo:` is the correct scheme but desktop browsers do nothing with it, and
 * Apple's `maps.apple.com` handles both platforms: iOS opens Apple Maps, and
 * everything else gets a usable web map.
 */
function mapsLink(name: string, lat: number | null, lon: number | null): string {
  const label = encodeURIComponent(`${name}, ${CITY_SUFFIX}`);
  return lat !== null && lon !== null
    ? `https://maps.apple.com/?q=${label}&ll=${lat},${lon}`
    : `https://maps.apple.com/?q=${label}`;
}

const VENUE_QUERY = `
  query GET_VENUE($id: ID!) {
    venue(id: $id) {
      id
      name
      address
      location {
        latitude
        longitude
      }
    }
  }
`;

interface RaVenue {
  /** False when RA did not answer; true with nulls when it answered "nothing". */
  ok: boolean;
  address: string | null;
  location: { latitude?: number | null; longitude?: number | null } | null;
}

/**
 * RA's own record for a venue: the street address a promoter typed and, for
 * many venues, a map pin.
 *
 * The pin is only used when it is a real one (see `preciseRaLocation`): RA also
 * returns 0,0, 41,-74 and city-block roundings for venues nobody pinned.
 *
 * Every failure is silent and expected: this is an enhancement, and a schema
 * change at RA must lose a line on the sheet rather than turn this endpoint
 * into a 500.
 */
async function raVenue(id: string, signal: AbortSignal): Promise<RaVenue> {
  const none: RaVenue = { ok: false, address: null, location: null };
  try {
    const res = await fetch(RA_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        // Same browser-shaped headers the listings client sends; RA rejects
        // requests that do not look like one.
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Referer: "https://ra.co/events/us/newyork",
        Origin: "https://ra.co",
      },
      body: JSON.stringify({ operationName: "GET_VENUE", query: VENUE_QUERY, variables: { id } }),
      signal,
    });
    if (!res.ok) return none;
    const json = (await res.json()) as {
      data?: { venue?: { address?: string | null; location?: RaVenue["location"] } | null };
      errors?: unknown[];
    };
    if (json.errors?.length) return none;
    const venue = json.data?.venue;
    return { ok: true, address: cleanRaAddress(venue?.address), location: venue?.location ?? null };
  } catch {
    return none;
  }
}

/**
 * One Nominatim lookup, hard-bounded to the five boroughs and a margin.
 *
 * `ok` separates "the geocoder answered, and has nothing" from "it did not
 * answer": this response is cached for a month, and a transient timeout must
 * not pin a venue as unmappable for thirty days.
 */
interface GeocodeResult {
  ok: boolean;
  hit?: GeoHit;
}

async function geocode(q: string, signal: AbortSignal): Promise<GeocodeResult> {
  const query = new URLSearchParams({
    q,
    format: "jsonv2",
    limit: "1",
    viewbox: NYC_VIEWBOX,
    // Bounded. It used to be a bias only, so "Animal" found a shelter in Bath
    // Beach and "20 Meadow" found a house in Great Neck.
    bounded: "1",
  });

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${query.toString()}`, {
      headers: {
        Accept: "application/json",
        // Nominatim's usage policy requires a real identifier.
        "User-Agent": "ra-nyc/1.0 (+https://ra-nyc.vercel.app)",
      },
      signal,
    });
    if (!res.ok) return { ok: false };
    return { ok: true, hit: ((await res.json()) as GeoHit[])[0] };
  } catch {
    return { ok: false };
  }
}

const KNOWN_PARAMS = new Set(["name", "id"]);

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      return send(res, 405, { error: "Method not allowed" });
    }

    const limit = rateLimit(`venue:${clientIp(req)}`, RATE_LIMIT);
    if (!limit.ok) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      for (const [key, value] of Object.entries(rateLimitHeaders(limit))) {
        res.setHeader(key, value);
      }
      return send(res, 429, { error: "Too many requests. Please try again shortly." }, "no-store");
    }

    const url = new URL(req.url ?? "/", "http://localhost");
    // Only `name` and `id` mean anything here. Any other parameter is a
    // guaranteed edge-cache miss and so a fresh geocode; refuse it before it
    // costs anything.
    for (const key of url.searchParams.keys()) {
      if (!KNOWN_PARAMS.has(key)) {
        return send(res, 400, { error: `Unknown query param \`${key}\`` }, "no-store");
      }
    }
    const name = url.searchParams.get("name")?.trim();
    // RA's numeric venue id, when the caller has one. Digits only, and capped.
    const rawId = url.searchParams.get("id")?.trim() ?? "";
    const venueId = /^\d{1,12}$/.test(rawId) ? rawId : null;

    if (!name) {
      return send(res, 400, { error: "Query param `name` is required" });
    }
    if (name.length > MAX_NAME_LENGTH) {
      return send(res, 400, { error: "Query param `name` is too long" });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      /**
       * Order of trust, cheapest first:
       *
       *  1. RA's own pin, when it is a real one: zero geocoder calls.
       *  2. RA's street address through Nominatim: one call (two on a miss).
       *  3. The venue's name, only when RA gave no address at all, and only
       *     when the hit passes `acceptNameHit`: one call.
       *
       * Before this, every request made a name call, and a second when it
       * missed. A name is the weakest evidence we have; it is now the last
       * resort instead of the first.
       */
      const ra = venueId ? await raVenue(venueId, controller.signal) : null;
      let degraded = Boolean(venueId) && !ra?.ok;
      let placement: Placement | null = null;
      let label: string | null = null;

      const precise = preciseRaLocation(ra?.location);
      if (precise) {
        placement = { ...precise, source: "ra-location", confidence: "exact", address: ra?.address ?? null };
      } else if (ra?.address) {
        let attempt = await geocode(addressQuery(ra.address), controller.signal);
        if (!attempt.ok) degraded = true;
        let accepted = acceptAddressHit(attempt.hit, ra.address);
        if (!accepted && attempt.ok) {
          const simpler = streetAndBorough(ra.address);
          if (simpler) {
            attempt = await geocode(simpler, controller.signal);
            if (!attempt.ok) degraded = true;
            accepted = acceptAddressHit(attempt.hit, ra.address);
          }
        }
        placement = accepted;
        label = attempt.hit?.display_name ?? null;
      } else {
        const attempt = await geocode(`${name}, ${CITY_SUFFIX}`, controller.signal);
        if (!attempt.ok) degraded = true;
        placement = acceptNameHit(name, attempt.hit);
        label = placement ? (attempt.hit?.display_name ?? null) : null;
      }

      const address = placement?.address ?? ra?.address ?? null;
      const addressSource: VenueResponse["addressSource"] = !address
        ? null
        : placement?.source === "name-search"
          ? "geocoder"
          : "ra";

      return send(
        res,
        200,
        {
          name,
          lat: placement ? placement.lat : null,
          lon: placement ? placement.lon : null,
          label,
          address,
          addressSource,
          mapsUrl: mapsLink(name, placement?.lat ?? null, placement?.lon ?? null),
          source: placement?.source ?? null,
          confidence: placement?.confidence ?? null,
        } satisfies VenueResponse,
        // A month when the answer is real: venues do not move. Five minutes when
        // any leg failed rather than merely came up empty, so a Nominatim blip is
        // not pinned for thirty days.
        degraded
          ? "public, max-age=60, s-maxage=300"
          : "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=2592000",
      );
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    console.error("[api/venue] unexpected failure", error);
    return send(res, 500, { error: "Failed to locate venue" });
  }
}
