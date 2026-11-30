/**
 * Find a venue in public/places/venues.json before asking /api/venue.
 *
 * The file is the store of verified venue locations (no database table). Each
 * entry carries the RA venue id, the name, coordinates, the street address those
 * coordinates answer for, and `source`: how it was placed.
 *
 *   "ra-location"  RA's own six-decimal pin
 *   "ra-address"   Nominatim, given RA's street address
 *   "name-search"  Nominatim by name only: not verified, used as a pin, never
 *                  as a ride destination
 *   "manual"       placed by a person from an address they checked
 *
 * Lookup order: RA id first (exact, unambiguous), then normalised name, and a
 * name only when exactly one entry carries it — two venues called "The Loft"
 * must not share a pin.
 */

export interface PlacedVenue {
  id?: string | null;
  name: string;
  lat: number;
  lng: number;
  address?: string | null;
  source?: string;
}

export function normaliseVenueName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function findPlacedVenue<T extends PlacedVenue>(
  items: readonly T[] | null | undefined,
  query: { id?: string | null; name?: string | null },
): T | null {
  if (!items?.length) return null;
  if (query.id) {
    const byId = items.find((v) => v.id === query.id);
    if (byId) return byId;
  }
  if (query.name) {
    const wanted = normaliseVenueName(query.name);
    if (!wanted) return null;
    const matches = items.filter((v) => normaliseVenueName(v.name) === wanted);
    // An id the file does not know, with a name it does, is the same name
    // reused by a different venue as often as it is a renamed one: only trust
    // the name when the caller had no id to contradict it.
    if (matches.length === 1 && (!query.id || !matches[0]!.id)) return matches[0]!;
  }
  return null;
}

/** Entries a car may be sent to: verified against an address or RA's own pin. */
export function isRideable(v: PlacedVenue): boolean {
  return v.source === "ra-location" || v.source === "ra-address" || v.source === "manual";
}
