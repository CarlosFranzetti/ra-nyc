import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "http";

const mocks = vi.hoisted(() => ({
  indexStatus: vi.fn(),
  searchCachedEvents: vi.fn(),
  recentCachedEvents: vi.fn(),
  searchOlderCachedEvents: vi.fn(),
  olderCoverage: vi.fn(),
  cacheEvents: vi.fn(),
}));
vi.mock("../../api/_lib/eventCache.js", () => mocks);

import handler from "../../api/search.js";
import {
  DEFAULT_SEARCH_BACK,
  searchRAEvents,
  SEARCH_BACK_STEPS,
  SEARCH_BEHIND_DAYS,
  HISTORY_BEHIND_DAYS,
  type RAEvent,
} from "../../api/_lib/ra.js";
import { searchUrl } from "../../src/hooks/useSearch.js";

const nyToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(Date.now());
const day = (offset: number) =>
  new Date(Date.parse(`${nyToday()}T00:00:00Z`) + offset * 86_400_000)
    .toISOString()
    .slice(0, 10);

function indexed(id: string, offset: number): RAEvent {
  return {
    id,
    title: "Lakuti night",
    date: `${day(offset)}T00:00:00.000`,
    startTime: `${day(offset)}T22:00:00.000`,
    endTime: "",
    url: `/events/${id}`,
    imageUrl: null,
    venue: { id: "v", name: "Nowadays", area: "Ridgewood" },
    artists: [{ id: `${id}0`, name: "Lakuti" }],
    attending: 1,
    isPick: false,
    pickBlurb: null,
  };
}

const emptyRA = () =>
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => ({ data: { eventListings: { data: [], totalResults: 0 } } }),
  }));

let ip = 0;
async function call(query: string) {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: "",
    setHeader(k: string, v: string) {
      this.headers[k.toLowerCase()] = v;
    },
    end(b: string) {
      this.body = b;
    },
  };
  const req = {
    method: "GET",
    url: `/api/search?${query}`,
    headers: { "x-forwarded-for": `10.0.0.${(ip += 1)}` },
    socket: {},
  } as unknown as IncomingMessage;
  await handler(req, res as unknown as ServerResponse);
  return res;
}

beforeEach(() => {
  mocks.indexStatus.mockResolvedValue({
    reachable: false,
    tables: { artist_links: false, event_cache: false },
    daysCovered: 0,
    oldest: null,
    newest: null,
  });
  mocks.searchCachedEvents.mockResolvedValue({ events: [], daysCovered: 0 });
  mocks.recentCachedEvents.mockResolvedValue([]);
  mocks.searchOlderCachedEvents.mockResolvedValue([]);
  mocks.olderCoverage.mockResolvedValue(null);
  mocks.cacheEvents.mockResolvedValue(undefined);
  emptyRA();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the steps", () => {
  it("start at 30, then 120, then about three months each to the edge of what is kept", () => {
    expect(SEARCH_BACK_STEPS.slice(0, 4)).toEqual([30, 120, 210, 300]);
    expect(SEARCH_BACK_STEPS.at(-1)).toBe(HISTORY_BEHIND_DAYS);
    expect(DEFAULT_SEARCH_BACK).toBe(30);
    for (let i = 2; i < SEARCH_BACK_STEPS.length - 1; i++) {
      expect(SEARCH_BACK_STEPS[i]! - SEARCH_BACK_STEPS[i - 1]!).toBe(90);
    }
  });
});

describe("/api/search back parameter", () => {
  it("defaults to 30 when absent", async () => {
    const res = await call("q=lakuti");
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).range.back).toBe(30);
  });

  it.each(SEARCH_BACK_STEPS.map(String))("accepts %s", async (value) => {
    const res = await call(`q=lakuti&back=${value}`);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).range.back).toBe(Number(value));
  });

  it.each(["0", "7", "31", "121", "030", "30.0", "1e2", "-30", "1826", "9999", "", "abc", "30 "])(
    "refuses %j with a 400 and no cache header",
    async (value) => {
      const res = await call(`q=lakuti&back=${encodeURIComponent(value)}`);
      expect(res.statusCode).toBe(400);
      expect(res.headers["cache-control"]).toBeUndefined();
    },
  );

  it("still refuses any other parameter", async () => {
    expect((await call("q=lakuti&forward=5")).statusCode).toBe(400);
  });
});

describe("what a range returns", () => {
  it("shows nothing older than it was asked for", async () => {
    mocks.searchCachedEvents.mockResolvedValue({
      events: [indexed("near", -10), indexed("mid", -60)],
      daysCovered: 100,
    });
    const at = async (back: number) =>
      (await searchRAEvents({ term: "lakuti", back })).past.map((e) => e.id);
    expect(await at(30)).toEqual(["near"]);
    expect(await at(120)).toEqual(["near", "mid"]);
  });

  it("reads the older band only once the person asked to go past the recent one", async () => {
    mocks.searchOlderCachedEvents.mockResolvedValue([indexed("old", -150)]);
    mocks.olderCoverage.mockResolvedValue({ days: 3, oldest: day(-400) });
    await searchRAEvents({ term: "lakuti", back: 30 });
    await searchRAEvents({ term: "lakuti", back: 120 });
    expect(mocks.searchOlderCachedEvents).not.toHaveBeenCalled();
    const further = await searchRAEvents({ term: "lakuti", back: 210 });
    expect(mocks.searchOlderCachedEvents).toHaveBeenCalledTimes(1);
    expect(mocks.searchOlderCachedEvents.mock.calls[0]![0].from).toBe(day(-210));
    expect(further.past.map((e) => e.id)).toEqual(["old"]);
  });
});

describe("range.more at the edge of what is stored", () => {
  it("is true inside the recent band: 120 is always there to ask for", async () => {
    const r = await searchRAEvents({ term: "lakuti", back: 30 });
    expect(r.range).toEqual({ back: 30, more: true, next: 120 });
  });

  it("follows the oldest night held", async () => {
    mocks.olderCoverage.mockResolvedValue({ days: 9, oldest: day(-250) });
    expect((await searchRAEvents({ term: "lakuti", back: 120 })).range).toEqual({
      back: 120,
      more: true,
      next: 210,
    });
    expect((await searchRAEvents({ term: "lakuti", back: 210 })).range).toEqual({
      back: 210,
      more: true,
      next: 300,
    });
    // 300 days back already reaches past the oldest held night (250).
    expect((await searchRAEvents({ term: "lakuti", back: 300 })).range).toEqual({
      back: 300,
      more: false,
      next: null,
    });
  });

  it("is false past 120 with no database, and at the last step", async () => {
    expect((await searchRAEvents({ term: "lakuti", back: 120 })).range.more).toBe(false);
    mocks.olderCoverage.mockResolvedValue({ days: 9, oldest: day(-1824) });
    expect((await searchRAEvents({ term: "lakuti", back: HISTORY_BEHIND_DAYS })).range).toEqual({
      back: HISTORY_BEHIND_DAYS,
      more: false,
      next: null,
    });
  });

  it("is false when the older band is empty", async () => {
    mocks.olderCoverage.mockResolvedValue({ days: 0, oldest: null });
    expect((await searchRAEvents({ term: "lakuti", back: SEARCH_BEHIND_DAYS })).range.more).toBe(false);
  });
});

describe("the client's URL", () => {
  it("leaves the default off, so it shares an edge entry with a bare search", () => {
    expect(searchUrl("Theo  Parrish")).toBe("/api/search?q=theo%20parrish");
    expect(searchUrl("Theo Parrish", 30)).toBe("/api/search?q=theo%20parrish");
  });
  it("adds back for any other step", () => {
    expect(searchUrl("Theo Parrish", 120)).toBe("/api/search?q=theo%20parrish&back=120");
  });
});
