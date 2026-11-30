/**
 * The rules that decide whether a coordinate is good enough to send a car to.
 *
 * Pure functions, no I/O, so each rule can be tested against the real failures
 * that produced it (tests/unit/venueRules.test.ts). api/venue.ts does the
 * fetching; this file does the judging.
 *
 * What the 2026-11-29 measurement of 87 venues with events that week found:
 *
 *  - A name-only Nominatim search in New York matches whatever shares a word:
 *    "SILO" -> a ruined Nike missile silo, "Jean's" -> a cathedral, "Public
 *    Arts" -> a library, "Eden NYC" -> a subway station, "Animal" -> an animal
 *    shelter, "Refuge" -> a wildlife refuge, "20 Meadow" -> a house in Great
 *    Neck. Nine of 61 placed venues were wrong by more than a kilometre.
 *  - RA holds the answer. Every venue record has a street address typed by the
 *    promoter, and about two thirds also carry `location`. But `location` is
 *    not always a real pin: it comes back as 0,0, as 41,-74 (a placeholder 33 km
 *    from anywhere we care about) and as two-decimal values that are only
 *    good to a kilometre. Only a pin with at least five decimals is trusted.
 *  - Nominatim given a *full address* is good, except that appending ", New
 *    York, NY, USA" to an address that already has a city and ZIP made
 *    it return nothing for 16 of 77 venues.
 */

/** Roughly the five boroughs and a margin. lat/lon, not Nominatim's box order. */
export const NYC_BOX = { minLat: 40.45, maxLat: 40.92, minLon: -74.30, maxLon: -73.65 } as const;

export function inNyc(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= NYC_BOX.minLat &&
    lat <= NYC_BOX.maxLat &&
    lon >= NYC_BOX.minLon &&
    lon <= NYC_BOX.maxLon
  );
}

/**
 * The box is generous (it has to contain Staten Island and the Rockaways) and so
 * contains Great Neck, Yonkers and Hoboken. Nominatim's label names the county,
 * which settles it: a label that names a county must name one of the five.
 */
export function inFiveBoroughs(displayName: string | undefined): boolean {
  if (!displayName || !/\bCounty\b/.test(displayName)) return true;
  return /\b(Kings|Queens|New York|Bronx|Richmond) County\b/.test(displayName);
}

export function distanceMetres(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(bLat - aLat) / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function decimals(n: number): number {
  const s = String(n);
  const dot = s.indexOf(".");
  return dot === -1 ? 0 : s.length - dot - 1;
}

/**
 * RA's own pin for a venue, if it is a real one.
 *
 * Seen in production data: 0,0; 41,-74; 40.72,-73.99; 40.87,-73.92. Those are a
 * default, a placeholder and two city-block guesses. A real pin has six
 * decimals (40.715679,-73.914379); five is the floor.
 */
export function preciseRaLocation(
  loc: { latitude?: number | null; longitude?: number | null } | null | undefined,
): { lat: number; lon: number } | null {
  const lat = loc?.latitude;
  const lon = loc?.longitude;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (decimals(lat) < 5 || decimals(lon) < 5) return null;
  if (!inNyc(lat, lon)) return null;
  return { lat, lon };
}

/**
 * RA addresses are free text: "2 Wyckoff Avenue; Brooklyn, NY 11237; USA",
 * "177 2nd Ave Brooklyn, NY  11215 , USA", "52-19 Flushing Ave., Maspeth, NY
 * 11378 USA". Tidy without rewriting what the promoter wrote.
 */
export function cleanRaAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw
    .replace(/;/g, ",")
    .replace(/\s+,/g, ",")
    .replace(/\s+/g, " ")
    .replace(/[, ]*\b(USA|U\.S\.A\.|US|United States(?: of America)?)\b\.?\s*$/i, "")
    .replace(/,\s*,/g, ",")
    .replace(/^[, ]+|[, ]+$/g, "")
    .trim();
  return s.length >= 5 ? s : null;
}

const HAS_CITY_OR_ZIP = /\b(NY|N\.Y\.|New York|Brooklyn|Queens|Bronx|Manhattan|Staten Island)\b|\b1\d{4}\b/i;

/** The query for an address: add the city only when the address has none. */
export function addressQuery(address: string): string {
  return HAS_CITY_OR_ZIP.test(address) ? address : `${address}, New York, NY`;
}

const BOROUGH = /\b(Brooklyn|Queens|Bronx|Manhattan|Staten Island)\b/i;
const STREET =
  /\d+[A-Za-z]?(?:-\d+)?\s+(?:(?:N|S|E|W)\.?\s+|North\s+|South\s+|East\s+|West\s+)?[A-Za-z0-9.' ]*?\b(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Pl|Place|Way|Broadway|Bowery|Plaza|Pkwy|Parkway|Dr|Drive|Lane|Ln)\b\.?/i;

/**
 * The bare street, with the borough, for the one retry after a miss.
 *
 * "90 Scott Ave, East Williamsburg, Brooklyn" -> "90 Scott Ave, Brooklyn, NY":
 * OpenStreetMap does not know East Williamsburg as an address component.
 * "132 Bowery Floor 2, New York, NY" -> "132 Bowery, New York, NY" and "Out Of
 * Ordinary NYC 48 West 21st Street" -> "48 West 21st Street, New York, NY": a
 * floor or a venue's name inside the address line sinks the whole query.
 */
export function streetAndBorough(address: string): string | null {
  const street = address.match(STREET)?.[0]?.trim().replace(/\.$/, "");
  if (!street) return null;
  const borough = address.match(BOROUGH)?.[1] ?? "New York";
  const simplified = `${street}, ${borough}, NY`;
  return simplified.toLowerCase() === address.toLowerCase() ? null : simplified;
}

/** What Nominatim says a hit is. Only the fields these rules read. */
export interface GeoHit {
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  category?: string;
  type?: string;
}

/**
 * Things a name search must never place a *venue* on. The first group is what
 * the real failures were; the rest are the same kind of thing.
 */
const NOT_A_VENUE_TYPES = new Set([
  "ruins", "place_of_worship", "library", "station", "animal_shelter", "nature_reserve",
  "school", "kindergarten", "college", "university", "hospital", "clinic", "cemetery",
  "bus_stop", "bus_station", "subway_entrance", "halt", "stop", "park", "peak", "water",
  "bakery", "supermarket", "pharmacy", "bank", "post_office", "police", "fire_station",
]);
const NOT_A_VENUE_CATEGORIES = new Set(["highway", "railway", "natural", "boundary", "waterway", "landuse", "military", "historic"]);

export function isPlainlyNotAVenue(hit: GeoHit): boolean {
  if (hit.category && NOT_A_VENUE_CATEGORIES.has(hit.category)) return true;
  return Boolean(hit.type && NOT_A_VENUE_TYPES.has(hit.type));
}

const norm = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const STOP = new Set(["the", "nyc", "new", "york", "ny", "club", "bar", "and", "of", "at", "brooklyn", "queens", "manhattan", "bronx"]);

/**
 * The hit's own name must contain every distinctive word of the venue's name.
 * "Public Arts" against "New York Public Library for the Performing Arts" shares
 * words but not "arts" as a word of a name that is the venue; "The House"
 * against a restaurant called The House passes this and is caught by
 * `inRaBorough` / the address rule instead, which is why this is only ever the
 * rule of last resort, for venues RA gave no address for.
 */
export function nameMatches(venueName: string, hit: GeoHit): boolean {
  const head = norm(hit.name || (hit.display_name ?? "").split(",")[0] || "");
  const words = norm(venueName).split(" ").filter((w) => w && !STOP.has(w));
  if (!words.length || !head) return false;
  const headWords = new Set(head.split(" "));
  return words.every((w) => headWords.has(w));
}

export type Source = "ra-location" | "ra-address" | "name-search";
export type Confidence = "exact" | "address" | "name";

export interface Placement {
  lat: number;
  lon: number;
  source: Source;
  confidence: Confidence;
  /** The address these coordinates answer for. */
  address: string | null;
}

/** Nominatim hit -> placement, or null when the rules refuse it. */
/** A ZIP that is not one of the five boroughs' (100-104, 111-114, 116). */
export function zipOutsideNyc(address: string): boolean {
  const zip = address.match(/\b(1\d{4})\b/)?.[1];
  return Boolean(zip) && !/^(10[0-4]|11[1-4]|116)/.test(zip!);
}

export function acceptAddressHit(hit: GeoHit | undefined, address: string): Placement | null {
  // "142 Mill Road, Westhampton, NY 11978" resolved to a Mill Road on Staten
  // Island. When RA's own ZIP is not the city's, nothing in the city is right.
  if (zipOutsideNyc(address)) return null;
  if (!hit?.lat || !hit.lon) return null;
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  if (!inNyc(lat, lon) || !inFiveBoroughs(hit.display_name)) return null;
  // An address resolving to a river, a road or a borough centroid is a miss.
  if (hit.category === "boundary" || hit.category === "natural" || hit.type === "administrative") return null;
  return { lat, lon, source: "ra-address", confidence: "address", address };
}

export function acceptNameHit(venueName: string, hit: GeoHit | undefined): Placement | null {
  if (!hit?.lat || !hit.lon) return null;
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  if (!inNyc(lat, lon) || !inFiveBoroughs(hit.display_name)) return null;
  if (isPlainlyNotAVenue(hit)) return null;
  if (!nameMatches(venueName, hit)) return null;
  return { lat, lon, source: "name-search", confidence: "name", address: hit.display_name ?? null };
}
