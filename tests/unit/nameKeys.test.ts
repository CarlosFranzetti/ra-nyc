import { describe, expect, it } from "vitest";
import * as server from "../../api/_lib/normalize";
import * as client from "../../src/lib/nameKeys";

/** The browser's copy of the search folding must agree with the server's, input for input. */
const INPUTS = [
  "Penelope",
  "Penélope (NY)",
  "Bjørn Torske",
  "h0l0",
  "Theo  Parrish",
  "Cosmo's Midnight",
  "DJ Koze & Friends",
  "Ñandú",
  "łódź",
  "SRI (1)",
  "8ULENTINA",
  "$tar @ night!",
  "",
  "   ",
  "日本",
];

describe("nameKeys parity with api/_lib/normalize", () => {
  it("normalizeName agrees on every input", () => {
    for (const input of INPUTS) expect(client.normalizeName(input)).toBe(server.normalizeName(input));
  });

  it("searchKey agrees on every input", () => {
    for (const input of INPUTS) expect(client.searchKey(input)).toBe(server.searchKey(input));
  });

  it("withinEditDistance agrees on every pair and bound", () => {
    for (const a of INPUTS) {
      for (const b of INPUTS) {
        for (const max of [0, 1, 2]) {
          expect(client.withinEditDistance(a, b, max)).toBe(server.withinEditDistance(a, b, max));
        }
      }
    }
  });
});
