import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The database layer is replaced so the branch under test (index covers the
// window, or does not) is chosen by the test, not by a Postgres that is not here.
const mocks = vi.hoisted(() => ({
  indexStatus: vi.fn(),
  searchCachedEvents: vi.fn(),
  recentCachedEvents: vi.fn(),
  searchOlderCachedEvents: vi.fn(),
  olderCoverage: vi.fn(),
  cacheEvents: vi.fn(),
}));
vi.mock("../../api/_lib/eventCache.js", () => mocks);

import {
  indexCoversWindow,
  searchRAEvents,
  SEARCH_AHEAD_DAYS,
  SEARCH_BEHIND_DAYS,
  SEARCH_LIVE_DAYS,
  type RAEvent,
} from "../../api/_lib/ra.js";
import { cacheTerm } from "../../api/_lib/normalize.js";
import { requestTerm } from "../../src/hooks/useSearch.js";

const nyToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(Date.now());
const day = (offset: number) =>
  new Date(Date.parse(`${nyToday()}T00:00:00Z`) + offset * 86_400_000)
    .toISOString()
    .slice(0, 10);

const WINDOW = SEARCH_AHEAD_DAYS + SEARCH_BEHIND_DAYS + 1;

const covered = (over: Record<string, unknown> = {}) => ({
  reachable: true,
  tables: { artist_links: true, event_cache: true },
  daysCovered: WINDOW - 6,
  oldest: day(-SEARCH_BEHIND_DAYS),
  newest: day(SEARCH_AHEAD_DAYS),
  ...over,
});

const none = {
  reachable: false,
  tables: { artist_links: false, event_cache: false },
  daysCovered: 0,
  oldest: null,
  newest: null,
};

function indexed(id: string, offset: number, artist: string): RAEvent {
  return {
    id,
    title: "From the index",
    date: `${day(offset)}T00:00:00.000`,
    startTime: `${day(offset)}T22:00:00.000`,
    endTime: "",
    url: `/events/${id}`,
    imageUrl: null,
    venue: { id: "v", name: "Nowadays", area: "Ridgewood" },
    artists: [{ id: `${id}0`, name: artist }],
    attending: 1,
    isPick: false,
    pickBlurb: null,
  };
}

/** An RA that has nothing, counting every request and the range it asked for. */
function countingRA() {
  const ranges: { from: string; to: string; page: number }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    const { gte, lte } = body.variables.filters.listingDate;
    ranges.push({ from: gte, to: lte, page: body.variables.page });
    return {
      ok: true,
      json: async () => ({ data: { eventListings: { data: [], totalResults: 0 } } }),
    };
  });
  return ranges;
}

beforeEach(() => {
  mocks.searchCachedEvents.mockResolvedValue({ events: [], daysCovered: WINDOW - 6 });
  mocks.recentCachedEvents.mockResolvedValue([]);
  mocks.searchOlderCachedEvents.mockResolvedValue([]);
  mocks.olderCoverage.mockResolvedValue(null);
  mocks.cacheEvents.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("indexCoversWindow", () => {
  const today = nyToday();
  it("is true for a nearly full index that reaches both ends", () => {
    expect(indexCoversWindow(covered(), today)).toBe(true);
  });
  it("is false with no database, an unreachable one, or no table", () => {
    expect(indexCoversWindow(none, today)).toBe(false);
    expect(
      indexCoversWindow(covered({ tables: { artist_links: true, event_cache: false } }), today),
    ).toBe(false);
  });
  it("is false when too many days are missing", () => {
    expect(indexCoversWindow(covered({ daysCovered: WINDOW - 9 }), today)).toBe(false);
  });
  it("is false when the index stops short of either end", () => {
    expect(indexCoversWindow(covered({ newest: day(SEARCH_AHEAD_DAYS - 10) }), today)).toBe(false);
    expect(indexCoversWindow(covered({ oldest: day(-SEARCH_BEHIND_DAYS + 10) }), today)).toBe(false);
  });
});

describe("searchRAEvents when the index covers the window", () => {
  it("asks RA only for the next seven days: 3 requests, not 20", async () => {
    mocks.indexStatus.mockResolvedValue(covered());
    const ranges = countingRA();
    await searchRAEvents({ term: "lakuti" });
    expect(ranges).toHaveLength(3);
    for (const r of ranges) {
      expect(r.from).toBe(day(0));
      expect(r.to).toBe(day(SEARCH_LIVE_DAYS));
    }
  });

  it("answers the far future and the past from the index", async () => {
    mocks.indexStatus.mockResolvedValue(covered());
    mocks.searchCachedEvents.mockResolvedValue({
      events: [indexed("far", 30, "Lakuti"), indexed("old", -40, "Lakuti")],
      daysCovered: WINDOW - 6,
    });
    countingRA();
    const result = await searchRAEvents({ term: "lakuti" });
    expect(result.upcoming.map((e) => e.id)).toEqual(["far"]);
    expect(result.past.map((e) => e.id)).toEqual(["old"]);
    expect(result.truncated).toBe(false);
  });

  it("still matches a typo through the index scan", async () => {
    mocks.indexStatus.mockResolvedValue(covered());
    mocks.recentCachedEvents.mockResolvedValue([indexed("far", 20, "Lakuti")]);
    countingRA();
    const result = await searchRAEvents({ term: "lakuki" });
    expect(result.upcoming.map((e) => e.id)).toEqual(["far"]);
  });
});

describe("searchRAEvents when it does not", () => {
  it("falls back to the full live fan-out (20 or more requests) on a thin index", async () => {
    mocks.indexStatus.mockResolvedValue(covered({ daysCovered: 40 }));
    const ranges = countingRA();
    await searchRAEvents({ term: "lakuti" });
    // 3 ahead + 10 single days + 3+2+1+1 sampled pages
    expect(ranges.length).toBeGreaterThanOrEqual(20);
    expect(ranges.some((r) => r.to === day(SEARCH_AHEAD_DAYS))).toBe(true);
  });

  it("falls back with no database at all", async () => {
    mocks.indexStatus.mockResolvedValue(none);
    const ranges = countingRA();
    await searchRAEvents({ term: "lakuti" });
    expect(ranges.length).toBeGreaterThanOrEqual(20);
  });
});

describe("search term folding", () => {
  it("makes one cache entry of different spellings of one name", () => {
    expect(cacheTerm("Theo Parrish")).toBe("theo parrish");
    expect(cacheTerm("  theo   parrish ")).toBe("theo parrish");
    expect(cacheTerm("THEO\tPARRISH")).toBe("theo parrish");
  });
  it("is the same rule on both sides of the wire", () => {
    for (const q of ["Theo Parrish", "theo  parrish", " DJ  Koze ", "Björk"]) {
      expect(requestTerm(q)).toBe(cacheTerm(q));
    }
  });
});
