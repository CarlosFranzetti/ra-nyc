/**
 * Hand-off links to the ride apps.
 *
 * Both are plain https links rather than custom `uber://` schemes on purpose: a
 * universal link opens the installed app when there is one and the mobile site
 * when there isn't, where a custom scheme on a phone without the app does
 * nothing at all and leaves the tap looking broken.
 *
 * What the vendors document (read 2026-11-29):
 *  - Uber, developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/faq:
 *    a dropoff shows in the app only if `dropoff[nickname]` or
 *    `dropoff[formatted_address]` is given; coordinates are optional. The
 *    introduction page says `pickup=my_location` needs no coordinates and that
 *    address lines "will not override the latitude/longitude". Neither page says
 *    what happens when address and coordinates name different places, so this
 *    file never sends two sources: the address is always the one the
 *    coordinates were found from (see api/venue.ts).
 *  - Lyft, developer.lyft.com/docs/universal-links (summarised by search; the
 *    page itself is not reachable from the build sandbox): `id` picks the ride
 *    type, `destination[latitude]` / `destination[longitude]` the drop-off.
 *    No address or name parameter is documented, so Lyft's pin is exactly the
 *    coordinates we send, and a venue without them cannot be sent to Lyft by name.
 *
 * Neither link has been opened in the real apps from here.
 */

export interface RideDestination {
  name: string;
  lat: number;
  lon: number;
  /** The street address the coordinates were found from, when there is one. */
  address?: string | null;
}

/** "name" is a name-search match; anything else is the door. */
export type RideConfidence = "exact" | "address" | "name" | null | undefined;

/**
 * Nominatim's `display_name` is "Bossa Nova Civic Club, 1271, Myrtle Avenue,
 * Bushwick, Brooklyn, Kings County, New York, 11221, United States". Uber shows
 * this string to the rider, so trim the parts a person would not write.
 */
export function tidyAddress(address: string): string {
  return address
    .replace(/,\s*(United States|USA|US)\s*$/i, "")
    .replace(/,\s*[^,]*\bCounty\b/gi, "")
    .replace(/,\s*(Manhattan )?Community Board \d+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Uber's universal link, to a point.
 *
 * `pickup=my_location` lets Uber resolve where the rider is rather than this app
 * asking for geolocation. No `client_id`: it exists for affiliate attribution
 * and the link deep-links correctly without one.
 */
export function uberLink(destination: RideDestination): string {
  const params = new URLSearchParams({
    action: "setPickup",
    pickup: "my_location",
    "dropoff[latitude]": String(destination.lat),
    "dropoff[longitude]": String(destination.lon),
    "dropoff[nickname]": destination.name,
  });
  if (destination.address) {
    params.set("dropoff[formatted_address]", tidyAddress(destination.address));
  }
  return `https://m.uber.com/ul/?${params.toString()}`;
}

/**
 * Uber with no coordinates: the name and city as a formatted address, so the
 * app opens with the dropoff filled in and resolves it itself. Whether Uber
 * resolves a coordinate-less dropoff well is not documented; it is still
 * better than a car sent to the wrong borough.
 */
export function uberSearchLink(name: string, address?: string | null): string {
  const params = new URLSearchParams({
    action: "setPickup",
    pickup: "my_location",
    "dropoff[nickname]": name,
    "dropoff[formatted_address]": address ? tidyAddress(address) : `${name}, New York, NY`,
  });
  return `https://m.uber.com/ul/?${params.toString()}`;
}

/** Lyft's universal link, to a point. Lyft documents coordinates only. */
export function lyftLink(destination: RideDestination): string {
  const params = new URLSearchParams({
    id: "lyft",
    "destination[latitude]": String(destination.lat),
    "destination[longitude]": String(destination.lon),
  });
  return `https://lyft.com/ride?${params.toString()}`;
}

/** Lyft with no usable point: open the ride screen and let the rider type it. */
export const LYFT_OPEN = "https://lyft.com/ride?id=lyft";

export interface RideLinks {
  uber: string;
  lyft: string;
  /** True when the links carry a point; false when they only open the apps. */
  precise: boolean;
}

/**
 * The one call the venue sheet needs.
 *
 * Coordinates are used only when the placement is the door (`exact` or
 * `address`, or a file entry, which has none of these and is passed as
 * `exact`). A `name` match, or none, degrades to opening the apps with the
 * venue's name (Uber) or empty (Lyft) rather than guessing a destination.
 */
export function rideLinks(
  venue: { name: string; lat?: number | null; lon?: number | null; address?: string | null },
  confidence: RideConfidence,
): RideLinks {
  const hasPoint = typeof venue.lat === "number" && typeof venue.lon === "number";
  if (hasPoint && confidence !== "name" && confidence !== null) {
    const destination = { name: venue.name, lat: venue.lat as number, lon: venue.lon as number, address: venue.address };
    return { uber: uberLink(destination), lyft: lyftLink(destination), precise: true };
  }
  return { uber: uberSearchLink(venue.name, venue.address), lyft: LYFT_OPEN, precise: false };
}
