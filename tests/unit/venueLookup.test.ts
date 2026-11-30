import { describe, expect, it } from "vitest";
import { findPlacedVenue, isRideable, normaliseVenueName } from "../../src/lib/venueLookup";

const items = [
  { id: "71292", name: "Bossa Nova Civic Club", lat: 1, lng: 1, source: "ra-address" },
  { id: "254498", name: "San Antonio’s", lat: 2, lng: 2, source: "ra-location" },
  { id: "1", name: "The Loft", lat: 3, lng: 3, source: "name-search" },
  { id: "2", name: "The Loft", lat: 4, lng: 4, source: "name-search" },
  { id: null, name: "Pier 78", lat: 5, lng: 5, source: "manual" },
];

describe("findPlacedVenue", () => {
  it("id first", () => expect(findPlacedVenue(items, { id: "2", name: "whatever" })?.lat).toBe(4));
  it("then normalised name (punctuation, case, curly quotes)", () => {
    expect(findPlacedVenue(items, { name: "san antonios" })?.id).toBe("254498");
    expect(findPlacedVenue(items, { name: "BOSSA NOVA CIVIC CLUB" })?.id).toBe("71292");
  });
  it("never picks between two venues with the same name", () => expect(findPlacedVenue(items, { name: "the loft" })).toBeNull());
  it("does not let a name override an id the file does not know", () => {
    expect(findPlacedVenue(items, { id: "999", name: "Bossa Nova Civic Club" })).toBeNull();
  });
  it("matches a name when the file entry has no id and the caller has one", () => {
    expect(findPlacedVenue(items, { id: "55", name: "Pier 78" })?.lat).toBe(5);
  });
  it("handles an empty file", () => expect(findPlacedVenue(null, { name: "x" })).toBeNull());
  it("normalises ampersands", () => expect(normaliseVenueName("Black & Blue")).toBe("black and blue"));
});

describe("isRideable", () => {
  it("not for name-search entries", () => {
    expect(isRideable(items[2]!)).toBe(false);
    expect(isRideable(items[0]!)).toBe(true);
  });
});
