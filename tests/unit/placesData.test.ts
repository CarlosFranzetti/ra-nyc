import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inFiveBoroughs, inNyc } from "../../api/_lib/venueRules";

const read = (f: string) => JSON.parse(readFileSync(`public/places/${f}`, "utf8")) as { items: Array<Record<string, unknown>> };
const SOURCES = new Set(["ra-location", "ra-address", "name-search", "manual"]);

describe("public/places/venues.json is the store of venue locations", () => {
  const { items } = read("venues.json");
  it("has an id, a name, a point in the city and a known source on every entry", () => {
    for (const v of items) {
      expect(typeof v.id, String(v.name)).toBe("string");
      expect(inNyc(v.lat as number, v.lng as number), String(v.name)).toBe(true);
      expect(SOURCES.has(v.source as string), `${v.name}: ${v.source}`).toBe(true);
    }
  });
  it("has no id twice", () => expect(new Set(items.map((v) => v.id)).size).toBe(items.length));
  it("keeps SILO in Brooklyn, not on Nike Silo in Queens", () => {
    const silo = items.find((v) => v.id === "207254")!;
    expect(silo.lat as number).toBeGreaterThan(40.70);
    expect(silo.lat as number).toBeLessThan(40.72);
  });
  it("never lets an unverified name-search point sit beside a street address it contradicts", () => {
    for (const v of items) if (v.source === "name-search") expect(inFiveBoroughs(String(v.address)), String(v.name)).toBe(true);
  });
});

describe("public/places/shops.json", () => {
  const { items } = read("shops.json");
  it("is every shop with an address, a point in the city and a unique key", () => {
    for (const s of items) {
      expect(inNyc(s.lat as number, s.lng as number), String(s.name)).toBe(true);
      expect(s.address, String(s.name)).toBeTruthy();
    }
    expect(new Set(items.map((s) => s.osm)).size).toBe(items.length);
  });
});
