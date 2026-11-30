import { describe, expect, it } from "vitest";
import { LYFT_OPEN, lyftLink, rideLinks, tidyAddress, uberLink, uberSearchLink } from "../../src/lib/rideLinks";

const silo = { name: "SILO", lat: 40.7105087, lon: -73.922873, address: "90 Scott Ave, East Williamsburg, Brooklyn" };

describe("ride links", () => {
  it("Uber gets coordinates, nickname and the street address the coordinates came from", () => {
    const u = new URL(uberLink(silo));
    expect(u.origin + u.pathname).toBe("https://m.uber.com/ul/");
    expect(u.searchParams.get("dropoff[latitude]")).toBe("40.7105087");
    expect(u.searchParams.get("dropoff[nickname]")).toBe("SILO");
    expect(u.searchParams.get("dropoff[formatted_address]")).toBe("90 Scott Ave, East Williamsburg, Brooklyn");
    expect(u.searchParams.get("pickup")).toBe("my_location");
  });

  it("Lyft carries coordinates only, which is all it documents", () => {
    const u = new URL(lyftLink(silo));
    expect(u.searchParams.get("destination[longitude]")).toBe("-73.922873");
    expect([...u.searchParams.keys()].some((k) => /address/.test(k))).toBe(false);
  });

  it("trims Nominatim's verbose label", () => {
    expect(
      tidyAddress("Bossa Nova Civic Club, 1271, Myrtle Avenue, Bushwick, Brooklyn, Kings County, New York, 11221, United States"),
    ).toBe("Bossa Nova Civic Club, 1271, Myrtle Avenue, Bushwick, Brooklyn, New York, 11221");
  });

  it("a placed venue gets point links", () => {
    const l = rideLinks(silo, "address");
    expect(l.precise).toBe(true);
    expect(l.lyft).toContain("destination%5Blatitude%5D=40.7105087");
  });

  it("a name-search match never carries coordinates (SILO landed on Nike Silo, 17 km away)", () => {
    const l = rideLinks({ name: "SILO", lat: 40.5616879, lon: -73.8882064 }, "name");
    expect(l.precise).toBe(false);
    expect(l.uber).not.toContain("latitude");
    expect(l.uber).toContain("dropoff%5Bnickname%5D=SILO");
    expect(l.lyft).toBe(LYFT_OPEN);
  });

  it("no point degrades to the name, or to RA's address when there is one", () => {
    expect(new URL(uberSearchLink("Nexo")).searchParams.get("dropoff[formatted_address]")).toBe("Nexo, New York, NY");
    const l = rideLinks({ name: "Nexo", address: "29 W 36th St., New York, NY 10018" }, null);
    expect(new URL(l.uber).searchParams.get("dropoff[formatted_address]")).toBe("29 W 36th St., New York, NY 10018");
    expect(l.precise).toBe(false);
  });

  it("an entry from the checked-in file (no confidence) is a point", () => {
    expect(rideLinks({ name: "A", lat: 40.7, lon: -73.9 }, undefined).precise).toBe(true);
  });
});
