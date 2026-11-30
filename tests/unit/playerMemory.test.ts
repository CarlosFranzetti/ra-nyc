import { describe, expect, it } from "vitest";
import {
  MAX_AGE_MS,
  MAX_ENTRIES,
  parsePosition,
  parseQueue,
  windowOf,
  type SavedEntry,
} from "../../src/lib/playerMemory";

const set = (n: number, over: Record<string, unknown> = {}) => ({
  provider: "soundcloud",
  id: `sc-${n}`,
  title: `Set ${n}`,
  url: `https://soundcloud.com/a/${n}`,
  embedUrl: `https://w.soundcloud.com/player/?url=${n}`,
  duration: 3600,
  plays: null,
  createdAt: null,
  artwork: null,
  ...over,
});
const entry = (n: number): SavedEntry => ({
  set: set(n) as SavedEntry["set"],
  artistName: `DJ ${n}`,
  source: null,
});
const raw = (over: Record<string, unknown> = {}, now = 1_000_000) =>
  JSON.stringify({
    v: 1,
    savedAt: now,
    index: 1,
    entries: [entry(0), entry(1), entry(2)],
    ...over,
  });

describe("parseQueue", () => {
  it("reads what saveQueue wrote", () => {
    const q = parseQueue(raw(), 1_000_500);
    expect(q?.entries.map((e) => e.set.id)).toEqual(["sc-0", "sc-1", "sc-2"]);
    expect(q?.index).toBe(1);
    expect(q?.entries[1]?.artistName).toBe("DJ 1");
  });

  it("is null for nothing, for junk and for another version", () => {
    expect(parseQueue(null)).toBeNull();
    expect(parseQueue("{not json")).toBeNull();
    expect(parseQueue(raw({ v: 2 }), 1_000_500)).toBeNull();
    expect(parseQueue(raw({ entries: [] }), 1_000_500)).toBeNull();
  });

  it("forgets a queue older than two weeks, and one dated in the future", () => {
    expect(parseQueue(raw(), 1_000_000 + MAX_AGE_MS + 1)).toBeNull();
    expect(parseQueue(raw(), 1_000_000 + MAX_AGE_MS - 1)).not.toBeNull();
    expect(parseQueue(raw({ savedAt: 9_000_000 }), 1_000_000)).toBeNull();
  });

  it("drops a row that cannot be played and keeps the live one live", () => {
    const rows = [entry(0), { set: { id: "bad" }, artistName: null, source: null }, entry(2), entry(3)];
    const q = parseQueue(raw({ entries: rows, index: 2 }), 1_000_500);
    expect(q?.entries.map((e) => e.set.id)).toEqual(["sc-0", "sc-2", "sc-3"]);
    // The live row was sc-2, and it is still the one the index points at.
    expect(q?.entries[q.index]?.set.id).toBe("sc-2");
  });

  it("clamps an index that no longer fits", () => {
    expect(parseQueue(raw({ index: 99 }), 1_000_500)?.index).toBe(2);
    expect(parseQueue(raw({ index: -4 }), 1_000_500)?.index).toBe(0);
  });

  it("rejects a provider it does not know and a source it cannot read", () => {
    const bad = { ...entry(1), set: set(1, { provider: "youtube" }) };
    expect(parseQueue(raw({ entries: [bad] }), 1_000_500)).toBeNull();
    const odd = { ...entry(1), source: { label: 5 } };
    const q = parseQueue(raw({ entries: [odd], index: 0 }), 1_000_500);
    expect(q?.entries[0]?.source).toBeNull();
  });
});

describe("parsePosition", () => {
  const pos = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ v: 1, savedAt: 1_000_000, setId: "sc-1", seconds: 120, ...over });

  it("reads a position", () => {
    expect(parsePosition(pos(), 1_000_100)).toEqual({ setId: "sc-1", seconds: 120 });
  });

  it("refuses a negative, a missing or a stale one", () => {
    expect(parsePosition(pos({ seconds: -1 }), 1_000_100)).toBeNull();
    expect(parsePosition(pos({ seconds: "9" }), 1_000_100)).toBeNull();
    expect(parsePosition(pos({ setId: undefined }), 1_000_100)).toBeNull();
    expect(parsePosition(pos(), 1_000_000 + MAX_AGE_MS + 1)).toBeNull();
    expect(parsePosition(null)).toBeNull();
  });
});

describe("windowOf", () => {
  it("leaves a normal queue alone", () => {
    const entries = Array.from({ length: 10 }, (_, i) => entry(i));
    expect(windowOf(entries, 4)).toEqual({ entries, index: 4 });
  });

  it("keeps the live set inside a window when the queue is huge", () => {
    const entries = Array.from({ length: MAX_ENTRIES + 50 }, (_, i) => entry(i));
    for (const live of [0, 7, 60, MAX_ENTRIES + 49]) {
      const w = windowOf(entries, live);
      expect(w.entries.length).toBe(MAX_ENTRIES);
      expect(w.entries[w.index]?.set.id).toBe(`sc-${live}`);
    }
  });
});
