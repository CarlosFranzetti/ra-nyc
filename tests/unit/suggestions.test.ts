import { describe, expect, it } from "vitest";
import {
  buildItinerary,
  describeLeg,
  hasSignals,
  listedMinutes,
  suggestForNight,
  termMatches,
  type Preferences,
} from "../../src/lib/suggestions";
import type { PlacedVenue } from "../../src/lib/venueLookup";
import type { Event } from "../../src/types/event";

const DAY = "2026-11-28";

function event(over: Partial<Event> & { id: string }): Event {
  return {
    title: `Event ${over.id}`,
    date: `${DAY}T00:00:00.000`,
    startTime: `${DAY}T22:00:00.000`,
    endTime: "2026-11-29T03:00:00.000",
    url: `https://ra.co/events/${over.id}`,
    imageUrl: null,
    venue: { id: null, name: "Somewhere", area: "New York" },
    artists: [],
    attending: 0,
    isPick: false,
    pickBlurb: null,
    ...over,
  };
}

const NONE: Preferences = { artists: [], venues: [], events: [], searches: [] };
const fav = (name: string, id = "") => ({ id, name, savedAt: 1 });

// A fixed night. The coordinates are made up for the fixture; they only need
// to be a plausible distance apart.
const NIGHT: Event[] = [
  // Early, big, a favourite DJ on the bill.
  event({
    id: "e-early",
    title: "Theo Parrish All Day",
    startTime: `${DAY}T21:00:00.000`,
    endTime: "2026-11-29T04:00:00.000",
    venue: { id: "100", name: "Nowadays", area: "Queens" },
    artists: [{ id: "p1", name: "Penelope" }],
    attending: 300,
  }),
  // Middle, at a favourite venue.
  event({
    id: "e-mid",
    title: "Basement Night",
    startTime: `${DAY}T22:00:00.000`,
    endTime: "2026-11-29T03:00:00.000",
    venue: { id: "200", name: "Public Records", area: "Brooklyn" },
    artists: [{ id: "x1", name: "Objekt" }],
    attending: 120,
  }),
  // Past midnight in its own listing: ends at 05:00 on the 29th.
  event({
    id: "e-late",
    title: "Feedback Loop",
    startTime: `${DAY}T23:30:00.000`,
    endTime: "2026-11-29T05:00:00.000",
    venue: { id: "300", name: "Bossa Nova Civic Club", area: "Brooklyn" },
    artists: [{ id: "x2", name: "Someone Else" }],
    attending: 40,
  }),
  // A venue the file does not know.
  event({
    id: "e-unplaced",
    title: "Warehouse Thing",
    startTime: "2026-11-29T00:30:00.000",
    endTime: "2026-11-29T06:00:00.000",
    venue: { id: null, name: "Secret Warehouse", area: "Queens" },
    artists: [{ id: "p1", name: "Penelope" }],
    attending: 10,
  }),
  // Nothing to do with anything.
  event({ id: "e-none", title: "Unrelated", venue: { id: "900", name: "Elsewhere", area: "x" }, attending: 999 }),
];

const PLACES: PlacedVenue[] = [
  { id: "100", name: "Nowadays", lat: 40.7, lng: -73.9, address: "1 Fixture St, Queens, NY", source: "ra-location" },
  { id: "200", name: "Public Records", lat: 40.71, lng: -73.91, address: "2 Fixture Ave, Brooklyn, NY", source: "ra-address" },
  { id: "300", name: "Bossa Nova Civic Club", lat: 40.715, lng: -73.915, address: "3 Fixture Rd, Brooklyn, NY", source: "ra-location" },
];

describe("hasSignals", () => {
  it("is false with nothing starred and nothing searched", () => {
    expect(hasSignals(NONE)).toBe(false);
    expect(hasSignals({ ...NONE, searches: ["  "] })).toBe(false);
  });
  it("is true with any one of them", () => {
    expect(hasSignals({ ...NONE, searches: ["objekt"] })).toBe(true);
    expect(hasSignals({ ...NONE, venues: [{ id: null, name: "x", savedAt: 1 }] })).toBe(true);
  });
});

describe("suggestForNight", () => {
  it("suggests nothing when nothing is starred or searched", () => {
    expect(suggestForNight(NIGHT, NONE)).toEqual([]);
  });

  it("suggests nothing from an empty night", () => {
    expect(suggestForNight([], { ...NONE, artists: [fav("Penelope")] })).toEqual([]);
  });

  it("ranks a starred DJ, then a starred venue, then a search, with a one-line reason each", () => {
    const prefs: Preferences = {
      ...NONE,
      artists: [fav("Penelope", "p1")],
      venues: [{ id: "200", name: "Public Records", savedAt: 1 }],
      searches: ["feedbak"],
    };
    const out = suggestForNight(NIGHT, prefs);
    expect(out.map((s) => s.event.id)).toEqual(["e-early", "e-unplaced", "e-mid", "e-late"]);
    expect(out[0]!.line).toBe("Penelope is playing");
    expect(out[0]!.tier).toBe(1);
    expect(out[2]!.line).toBe("At Public Records, a favourite");
    expect(out[3]!.line).toBe("Matches your search for 'feedbak'");
    expect(out[3]!.tier).toBe(3);
  });

  it("puts an event the listener starred above everything, and says so", () => {
    const prefs: Preferences = {
      ...NONE,
      artists: [fav("Penelope", "p1")],
      events: [
        {
          id: "e-late", title: "x", date: DAY, startTime: "", endTime: "", url: "https://ra.co/events/e-late",
          imageUrl: null, venueId: "300", venueName: "Bossa Nova Civic Club", venueArea: "", artists: [], savedAt: 1,
        },
      ],
    };
    const out = suggestForNight(NIGHT, prefs);
    expect(out[0]!.event.id).toBe("e-late");
    expect(out[0]!.line).toBe("You starred this");
  });

  it("several reasons outrank one in the same tier, and the line carries two", () => {
    const prefs: Preferences = {
      ...NONE,
      artists: [fav("Penelope", "p1")],
      venues: [{ id: "100", name: "Nowadays", savedAt: 1 }],
    };
    const out = suggestForNight(NIGHT, prefs);
    expect(out[0]!.event.id).toBe("e-early");
    expect(out[0]!.line).toBe("Penelope is playing · At Nowadays, a favourite");
    expect(out[0]!.reasons).toHaveLength(2);
  });

  it("names two and counts the rest", () => {
    const bill = event({
      id: "e-b2b",
      artists: [
        { id: "1", name: "A" }, { id: "2", name: "B" }, { id: "3", name: "C" }, { id: "4", name: "D" },
      ],
    });
    const two = suggestForNight([bill], { ...NONE, artists: [fav("A", "1"), fav("B", "2")] });
    expect(two[0]!.line).toBe("A and B are playing");
    const four = suggestForNight([bill], { ...NONE, artists: ["1", "2", "3", "4"].map((id) => fav("x", id)) });
    expect(four[0]!.line).toBe("A, B and 2 more are playing");
  });

  it("matches a DJ by name when RA gave no id, ignoring case, accents and the (NY) suffix", () => {
    const e = event({ id: "e1", artists: [{ id: "", name: "Penélope (NY)" }] });
    expect(suggestForNight([e], { ...NONE, artists: [fav("penelope")] })).toHaveLength(1);
  });

  it("does not match two DJs whose ids differ", () => {
    const e = event({ id: "e1", artists: [{ id: "9", name: "Penelope" }] });
    expect(suggestForNight([e], { ...NONE, artists: [fav("Penelope", "1")] })).toEqual([]);
  });

  it("matches a venue by name when there is no id on one side", () => {
    const e = event({ id: "e1", venue: { id: null, name: "NOWADAYS", area: "" } });
    expect(suggestForNight([e], { ...NONE, venues: [{ id: "100", name: "Nowadays", savedAt: 1 }] })).toHaveLength(1);
  });

  it("uses the most recent search that matches, and not one that does not", () => {
    const out = suggestForNight(NIGHT, { ...NONE, searches: ["nothing like it", "objekt", "basement"] });
    expect(out).toHaveLength(1);
    expect(out[0]!.line).toBe("Matches your search for 'objekt'");
  });
});

describe("termMatches", () => {
  const e = NIGHT[2]!;
  it("matches the title, the venue and the lineup", () => {
    expect(termMatches("feedback", e)).toBe(true);
    expect(termMatches("bossa", e)).toBe(true);
    expect(termMatches("someone", e)).toBe(true);
  });
  it("forgives one slip in a word of five letters or more", () => {
    expect(termMatches("feedbak", e)).toBe(true);
    expect(termMatches("feedbk", e)).toBe(false);
  });
  it("folds look-alike digits, as the server's search does", () => {
    const holo = event({ id: "h", venue: { id: null, name: "h0l0", area: "" } });
    expect(termMatches("holo", holo)).toBe(true);
  });
  it("never matches a term under three letters", () => {
    expect(termMatches("ab", event({ id: "a", title: "abc" }))).toBe(false);
    expect(termMatches("", e)).toBe(false);
  });
});

describe("listedMinutes", () => {
  it("reads RA's wall-clock time without timezone arithmetic", () => {
    const a = listedMinutes("2026-11-28T22:00:00.000", DAY);
    const b = listedMinutes("2026-11-29T01:30:00.000", DAY);
    expect(b - a).toBe(210);
  });
  it("reads a bare HH:mm against the night's date", () => {
    expect(listedMinutes("22:00", DAY)).toBe(listedMinutes("2026-11-28T22:00:00.000", DAY));
  });
  it("is NaN for nonsense", () => {
    expect(listedMinutes("soon", DAY)).toBeNaN();
    expect(listedMinutes("", DAY)).toBeNaN();
  });
});

describe("buildItinerary", () => {
  const prefs: Preferences = {
    ...NONE,
    artists: [fav("Penelope", "p1")],
    venues: [{ id: "200", name: "Public Records", savedAt: 1 }, { id: "300", name: "Bossa Nova Civic Club", savedAt: 1 }],
  };

  it("orders three stops by start, closing latest last, and measures each hop", () => {
    const placed = NIGHT.filter((e) => e.id !== "e-unplaced");
    const night = buildItinerary(suggestForNight(placed, prefs), PLACES)!;
    expect(night.stops.map((s) => s.event.id)).toEqual(["e-early", "e-mid", "e-late"]);
    expect(night.legs).toHaveLength(2);
    expect(night.legs[0]!.miles).toBeGreaterThan(0.5);
    expect(night.legs[0]!.miles).toBeLessThan(2);
    const ends = night.stops.map((s) => s.end);
    expect(ends[2]).toBe(Math.max(...ends));
    // The last one ends past midnight, on the next morning: 05:00 on the 29th.
    expect(night.stops[2]!.end - night.stops[2]!.start).toBe(5.5 * 60);
  });

  it("reads an end time that is earlier than the start as the next morning", () => {
    const wrap = event({
      id: "e-wrap",
      startTime: `${DAY}T23:00:00.000`,
      endTime: `${DAY}T05:00:00.000`, // RA wrote the date of the start by mistake
      venue: { id: "300", name: "Bossa Nova Civic Club", area: "" },
      artists: [{ id: "p1", name: "Penelope" }],
    });
    const night = buildItinerary(suggestForNight([NIGHT[0]!, wrap], prefs), PLACES)!;
    expect(night.stops.map((s) => s.event.id)).toEqual(["e-early", "e-wrap"]);
    expect(night.stops[1]!.end - night.stops[1]!.start).toBe(6 * 60);
  });

  it("ride links carry coordinates for a verified venue", () => {
    const night = buildItinerary(suggestForNight(NIGHT.slice(0, 3), prefs), PLACES)!;
    const second = night.stops[1]!;
    expect(second.rides.precise).toBe(true);
    expect(second.rides.uber).toContain("dropoff%5Blatitude%5D=40.71");
    expect(second.rides.lyft).toContain("destination%5Blatitude%5D=40.71");
  });

  it("a venue with no coordinates is still a stop, with no distance and no coordinates in its links", () => {
    const unknown = suggestForNight(NIGHT, { ...NONE, artists: [fav("Penelope", "p1")] });
    const night = buildItinerary(unknown, PLACES)!;
    expect(night.stops.map((s) => s.event.id)).toEqual(["e-early", "e-unplaced"]);
    expect(night.legs[0]!.miles).toBeNull();
    expect(describeLeg(night.legs[0]!)).toBe("distance unknown");
    const last = night.stops[1]!;
    expect(last.place).toBeNull();
    expect(last.rides.precise).toBe(false);
    expect(last.rides.uber).not.toMatch(/latitude|longitude/);
    expect(last.rides.lyft).not.toMatch(/latitude|longitude/);
  });

  it("a point found by a name search is not a verified point either", () => {
    const guessed: PlacedVenue[] = [
      PLACES[0]!,
      { id: "200", name: "Public Records", lat: 40.0, lng: -74.5, address: null, source: "name-search" },
    ];
    const night = buildItinerary(suggestForNight(NIGHT.slice(0, 2), prefs), guessed)!;
    expect(night.legs[0]!.miles).toBeNull();
    expect(night.stops[1]!.rides.uber).not.toMatch(/latitude/);
  });

  it("two events that overlap impossibly are not a night out", () => {
    const a = event({
      id: "a", startTime: `${DAY}T22:00:00.000`, endTime: `${DAY}T23:00:00.000`,
      venue: { id: "100", name: "Nowadays", area: "" }, artists: [{ id: "p1", name: "Penelope" }],
    });
    const b = event({
      id: "b", startTime: `${DAY}T22:00:00.000`, endTime: `${DAY}T23:00:00.000`,
      venue: { id: "200", name: "Public Records", area: "" }, artists: [{ id: "p1", name: "Penelope" }],
    });
    expect(buildItinerary(suggestForNight([a, b], prefs), PLACES)).toBeNull();
  });

  it("a gap of hours between one closing and the next opening is not a night out", () => {
    const early = event({
      id: "early", startTime: `${DAY}T14:00:00.000`, endTime: `${DAY}T18:00:00.000`,
      venue: { id: "100", name: "Nowadays", area: "" }, artists: [{ id: "p1", name: "Penelope" }],
    });
    const late = event({
      id: "late", startTime: `${DAY}T23:59:00.000`, endTime: "2026-11-29T05:00:00.000",
      venue: { id: "200", name: "Public Records", area: "" }, artists: [{ id: "p1", name: "Penelope" }],
    });
    expect(buildItinerary(suggestForNight([early, late], prefs), PLACES)).toBeNull();
  });

  it("never stops twice at one venue", () => {
    const a = event({ id: "a", venue: { id: "100", name: "Nowadays", area: "" }, artists: [{ id: "p1", name: "Penelope" }] });
    const b = event({
      id: "b", startTime: `${DAY}T23:00:00.000`, endTime: "2026-11-29T05:00:00.000",
      venue: { id: "100", name: "Nowadays", area: "" }, artists: [{ id: "p1", name: "Penelope" }],
    });
    expect(buildItinerary(suggestForNight([a, b], prefs), PLACES)).toBeNull();
  });

  it("one suggestion, or none, is not an itinerary", () => {
    expect(buildItinerary([], PLACES)).toBeNull();
    expect(buildItinerary(suggestForNight(NIGHT.slice(0, 1), prefs), PLACES)).toBeNull();
  });

  it("with no venue file at all, still builds a night, with no distances", () => {
    const night = buildItinerary(suggestForNight(NIGHT, prefs), null)!;
    expect(night.stops.length).toBeGreaterThanOrEqual(2);
    expect(night.legs.every((leg) => leg.miles === null)).toBe(true);
  });

  it("leaves a favourite out of the itinerary rather than send someone across the city", () => {
    const far: PlacedVenue[] = [PLACES[0]!, { ...PLACES[1]!, lat: 41.2, lng: -74.2 }, PLACES[2]!];
    const night = buildItinerary(suggestForNight(NIGHT, prefs), far)!;
    expect(night.stops.map((s) => s.event.id)).not.toContain("e-mid");
  });

  it("an event with no usable start time is not a stop", () => {
    const broken = event({ id: "z", startTime: "", artists: [{ id: "p1", name: "Penelope" }] });
    expect(buildItinerary(suggestForNight([broken, NIGHT[0]!], prefs), PLACES)).toBeNull();
  });
});

describe("describeLeg", () => {
  it("rounds sensibly", () => {
    expect(describeLeg({ miles: 0.04 })).toBe("next door");
    expect(describeLeg({ miles: 0.83 })).toBe("about 0.8 mi");
    expect(describeLeg({ miles: 12.4 })).toBe("about 12 mi");
  });
});
