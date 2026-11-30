import { describe, expect, it } from "vitest";
import {
  acceptAddressHit,
  acceptNameHit,
  addressQuery,
  cleanRaAddress,
  distanceMetres,
  isPlainlyNotAVenue,
  preciseRaLocation,
  streetAndBorough,
} from "../../api/_lib/venueRules.js";

// Every fixture below is a real answer seen on 2026-11-29 (RA graphql and
// Nominatim for the venues with events that week).
const hit = (name: string, category: string, type: string, lat: number, lon: number) => ({
  name, category, type, lat: String(lat), lon: String(lon), display_name: `${name}, somewhere`,
});

describe("name searches that landed on the wrong thing", () => {
  const cases: Array<[string, ReturnType<typeof hit>]> = [
    ["SILO", hit("Nike Silo", "historic", "ruins", 40.5616879, -73.8882064)],
    ["Jean’s", hit("Cathedral of Saint John the Divine", "amenity", "place_of_worship", 40.803766, -73.9617843)],
    ["Public Arts", hit("New York Public Library for the Performing Arts", "amenity", "library", 40.7732287, -73.9847509)],
    ["Eden NYC", hit("Mount Eden Avenue", "railway", "station", 40.8443436, -73.9147452)],
    ["Animal", hit("AMA Animal Rescue", "amenity", "animal_shelter", 40.5862773, -73.9879359)],
    ["Refuge", hit("Jamaica Bay Wildlife Refuge", "leisure", "nature_reserve", 40.6141526, -73.8542663)],
    ["Fama New York", hit("Colombia Fama Bakery", "shop", "bakery", 40.7456638, -73.9039457)],
  ];
  it.each(cases)("%s is refused", (venue, h) => {
    expect(acceptNameHit(venue, h)).toBeNull();
  });

  it("20 Meadow resolved to a house in Great Neck, inside the box but in Nassau County", () => {
    expect(acceptNameHit("20 Meadow", { ...hit("20 Meadow", "building", "house", 40.7705595, -73.7137817), display_name: "20, Meadow Woods Road, Village of Great Neck, Nassau County, New York" })).toBeNull();
  });

  it("a real venue name that matches, in the city, is accepted as name-confidence only", () => {
    const p = acceptNameHit("Bossa Nova Civic Club", hit("Bossa Nova Civic Club", "amenity", "bar", 40.697902, -73.927892));
    expect(p?.confidence).toBe("name");
    expect(p?.source).toBe("name-search");
  });

  it("every word of the venue's name must be in the hit's name", () => {
    expect(acceptNameHit("Good Room", hit("Room Service", "amenity", "bar", 40.7, -73.9))).toBeNull();
  });

  it("flags plainly-not-a-venue types", () => {
    expect(isPlainlyNotAVenue(hit("x", "amenity", "school", 0, 0))).toBe(true);
    expect(isPlainlyNotAVenue(hit("x", "amenity", "nightclub", 0, 0))).toBe(false);
  });
});

describe("RA's own pin", () => {
  it("takes a six-decimal pin inside the city", () => {
    expect(preciseRaLocation({ latitude: 40.715679, longitude: -73.914379 })).toEqual({ lat: 40.715679, lon: -73.914379 });
  });
  it.each([
    [0, 0, "default"],
    [41, -74, "placeholder, 33 km off (Keybar, Trans-Pecos, Outer Heaven, SILO...)"],
    [40.72, -73.99, "block-sized rounding (San Antonios, Silence Please)"],
    [40.87, -73.92, "rounding (Fama)"],
  ])("refuses %s,%s: %s", (lat, lon) => {
    expect(preciseRaLocation({ latitude: lat, longitude: lon })).toBeNull();
  });
  it("refuses missing and out-of-city pins", () => {
    expect(preciseRaLocation(null)).toBeNull();
    expect(preciseRaLocation({ latitude: 34.052235, longitude: -118.243683 })).toBeNull();
  });
});

describe("RA's street address", () => {
  it.each([
    ["2 Wyckoff Avenue; Brooklyn, NY 11237; USA", "2 Wyckoff Avenue, Brooklyn, NY 11237"],
    ["177 2nd Ave Brooklyn, NY  11215 , USA", "177 2nd Ave Brooklyn, NY 11215"],
    ["52-19 Flushing Ave., Maspeth, NY 11378 USA", "52-19 Flushing Ave., Maspeth, NY 11378"],
    ["140 Stewart Ave, BROOKLYN, NY 11237, UNITED STATES", "140 Stewart Ave, BROOKLYN, NY 11237"],
  ])("cleans %s", (raw, want) => expect(cleanRaAddress(raw)).toBe(want));

  it("returns null for nothing", () => {
    expect(cleanRaAddress("")).toBeNull();
    expect(cleanRaAddress(null)).toBeNull();
  });

  it("does not append the city to an address that has one (it returned nothing for 16 of 77)", () => {
    expect(addressQuery("2 Wyckoff Avenue, Brooklyn, NY 11237")).toBe("2 Wyckoff Avenue, Brooklyn, NY 11237");
    expect(addressQuery("20 w 36th St")).toBe("20 w 36th St, New York, NY");
  });

  it("simplifies SILO's address, which OpenStreetMap does not resolve with a neighbourhood", () => {
    expect(streetAndBorough("90 Scott Ave, East Williamsburg, Brooklyn")).toBe("90 Scott Ave, Brooklyn, NY");
    expect(streetAndBorough("20 w 36th St")).toBe("20 w 36th St, New York, NY");
    // the three venues the first run could not place
    expect(streetAndBorough("132 Bowery Floor 2, New York, NY 10013")).toBe("132 Bowery, New York, NY");
    expect(streetAndBorough("190 Allen Street, 7th Floor")).toBe("190 Allen Street, New York, NY");
    expect(streetAndBorough("Out Of Ordinary NYC 48 West 21st Street")).toBe("48 West 21st Street, New York, NY");
  });

  it("accepts an address hit in the city and refuses one outside it", () => {
    const ok = acceptAddressHit({ lat: "40.7105087", lon: "-73.922873", category: "place", type: "house" }, "90 Scott Ave");
    expect(ok).toMatchObject({ source: "ra-address", confidence: "address" });
    expect(acceptAddressHit({ lat: "40.7705595", lon: "-73.7137817", category: "building", type: "house", display_name: "20, Meadow Woods Road, Village of Great Neck, Town of North Hempstead, Nassau County, New York, 11021, United States" }, "20 Meadow St")).toBeNull();
    expect(acceptAddressHit({ lat: "40.7", lon: "-73.9", category: "boundary", type: "administrative" }, "x")).toBeNull();
  });
});

describe("an address whose ZIP is not the city's", () => {
  it("The Loft's Westhampton address must not resolve to a Mill Road on Staten Island", () => {
    const h = { lat: "40.565253", lon: "-74.109054", category: "highway", type: "residential", display_name: "Mill Road, Staten Island, Richmond County, New York" };
    expect(acceptAddressHit(h, "142 Mill Road, Westhampton, NY 11978")).toBeNull();
    expect(acceptAddressHit(h, "142 Mill Road, Staten Island, NY 10306")).not.toBeNull();
  });
});

describe("distance", () => {
  it("SILO's name match is about 17 km from its door", () => {
    const d = distanceMetres(40.5616879, -73.8882064, 40.7105087, -73.922873);
    expect(d).toBeGreaterThan(16_000);
    expect(d).toBeLessThan(18_000);
  });
});
