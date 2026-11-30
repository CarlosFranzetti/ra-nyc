import { describe, expect, it } from "vitest";
import { unknownParams, unknownParamsError } from "../../api/_lib/params.js";

const sp = (q: string) => new URL(`http://x/api?${q}`).searchParams;

describe("unknownParams", () => {
  it("accepts exactly the documented parameters", () => {
    expect(unknownParams(sp("id=1&name=a&v=4"), ["id", "name", "v"])).toEqual([]);
  });
  it("accepts a subset and an empty query", () => {
    expect(unknownParams(sp("id=1"), ["id", "name", "v"])).toEqual([]);
    expect(unknownParams(sp(""), [])).toEqual([]);
  });
  it("names each stray parameter once", () => {
    expect(unknownParams(sp("q=a&zz=1&zz=2&_=3"), ["q"])).toEqual(["zz", "_"]);
  });
  it("is case-sensitive", () => {
    expect(unknownParams(sp("Q=a"), ["q"])).toEqual(["Q"]);
  });
});

describe("unknownParamsError", () => {
  it("is null when nothing is unexpected", () => {
    expect(unknownParamsError(sp("q=a"), ["q"])).toBeNull();
  });
  it("is generic: it does not echo the parameter", () => {
    const body = unknownParamsError(sp("q=a&secret=1"), ["q"]);
    expect(body).toEqual({ error: "Unknown query parameter" });
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});
