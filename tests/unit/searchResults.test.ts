import { describe, expect, it } from "vitest";
import type { Event } from "../../src/types/event";
import { entitiesIn, fold, matchesExactly, nameMatches, rangeLine, spanWords, splitMatches } from "../../src/lib/searchResults";

const ev = (id: string, title: string, venue: string, artists: [string, string][] = []): Event => ({
  id,
  title,
  date: "2026-12-01",
  startTime: "2026-12-01T22:00:00.000",
  endTime: null,
  url: "https://ra.co/events/1",
  imageUrl: null,
  venue: { id: null, name: venue, area: "New York" },
  artists: artists.map(([aid, name]) => ({ id: aid, name })),
  attending: 1,
  isPick: false,
  pickBlurb: null,
});

describe("fold", () => {
  it("drops accents, case and punctuation", () => {
    expect(fold("Nick  León!")).toBe("nick leon");
  });
});

describe("matchesExactly", () => {
  const theo = ev("1", "Theo Parrish All Day", "Nowadays", [["900", "Theo Parrish"]]);
  it("matches a prefix of a lineup name, accent-blind", () => {
    expect(matchesExactly(ev("2", "x", "y", [["1", "Nick León"]]), "nick leo")).toBe(true);
  });
  it("matches words spread across title and venue", () => {
    expect(matchesExactly(theo, "theo nowadays")).toBe(true);
  });
  it("does not match a typo", () => {
    expect(matchesExactly(theo, "thoe parish")).toBe(false);
  });
});

describe("splitMatches", () => {
  it("puts exact results ahead of close ones and keeps each list's order", () => {
    const a = ev("a", "Paris Cafe NYE27", "Paris Cafe");
    const b = ev("b", "Theo Parrish All Day", "Nowadays");
    const out = splitMatches([a], [b], "paris");
    expect(out.exactUpcoming.map((e) => e.id)).toEqual(["a"]);
    expect(out.close.map((e) => e.id)).toEqual(["b"]);
    const typo = splitMatches([a], [b], "thoe parish");
    expect(typo.close.map((e) => e.id)).toEqual(["a", "b"]);
  });
});

describe("nameMatches", () => {
  it("forgives one slip in a long enough word", () => {
    expect(nameMatches("Theo Parrish", "thoe parish")).toBe(true);
  });
  it("does not forgive a short word", () => {
    expect(nameMatches("Paris Aden", "thoe parish")).toBe(false);
    expect(nameMatches("Ada", "ade")).toBe(false);
  });
});

describe("entitiesIn", () => {
  const events = [
    ev("1", "Night one", "Nowadays", [["900", "Theo Parrish"], ["5", "Someone"]]),
    ev("2", "Night two", "Nowadays", [["900", "Theo Parrish"]]),
    ev("3", "Night three", "Public Records", [["901", "Theo Parrish"]]),
  ];
  it("counts a DJ once per result, and shows one row for one name", () => {
    // Two ids, one name on the page: two rows reading "Theo Parrish" is one
    // answer shown twice. The better-attested id keeps the tap.
    const out = entitiesIn(events, "theo");
    expect(out.djs.map((d) => [d.artist.id, d.events])).toEqual([["900", 3]]);
    expect(out.venues).toEqual([]);
  });
  it("keeps two DJs apart when RA's own names tell them apart", () => {
    const two = [
      ev("1", "Night one", "Nowadays", [["11", "Cosmo (NY)"]]),
      ev("2", "Night two", "Nowadays", [["11", "Cosmo (NY)"]]),
      ev("3", "Night three", "Nowadays", [["12", "Cosmo (IT)"]]),
    ];
    expect(entitiesIn(two, "cosmo").djs.map((d) => [d.artist.name, d.events])).toEqual([
      ["Cosmo (NY)", 2],
      ["Cosmo (IT)", 1],
    ]);
  });
  it("finds a venue by name, once", () => {
    const out = entitiesIn(events, "nowadays");
    expect(out.venues).toEqual([{ name: "Nowadays", events: 2 }]);
    expect(out.djs).toEqual([]);
  });
});

describe("ranges in words", () => {
  it("says how far back", () => {
    expect(spanWords(30)).toBe("30 days");
    expect(spanWords(120)).toBe("four months");
    expect(spanWords(210)).toBe("seven months");
    expect(spanWords(390)).toBe("a year");
    expect(spanWords(1825)).toBe("five years");
    expect(rangeLine(30)).toBe("Upcoming and the last 30 days");
  });
});
