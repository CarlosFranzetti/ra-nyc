import { describe, expect, it } from "vitest";
import { isPersistableKey } from "../../src/lib/persistence.js";

describe("isPersistableKey", () => {
  it("never persists artist answers", () => {
    expect(isPersistableKey(["artist", "74814", "Penelope (2)"])).toBe(false);
    expect(isPersistableKey(["artist"])).toBe(false);
    expect(isPersistableKey(["artists", "x"])).toBe(false);
  });
  it("keeps everything else", () => {
    expect(isPersistableKey(["events", "2026-11-30"])).toBe(true);
    expect(isPersistableKey(["search", "theo parrish"])).toBe(true);
    expect(isPersistableKey([])).toBe(true);
    expect(isPersistableKey([{ artist: 1 }])).toBe(true);
  });
});
