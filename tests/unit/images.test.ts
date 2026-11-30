import { beforeEach, describe, expect, it } from "vitest";
import {
  FLYER_WIDTHS,
  base64Url,
  directResizerBlocked,
  imageStages,
  noteDirectResizer,
  proxiedImageUrl,
  resetDirectResizerState,
  resizerUrl,
  startingStages,
} from "../../src/lib/images.js";

const FLYER = "https://images.ra.co/218e5a71fc39a8059c53c93878f1afdc2fc1e3d1.jpg";

describe("base64Url", () => {
  it("is URL-safe and unpadded", () => {
    // "??>" encodes to "Pz8+" in plain base64, and "a" to "YQ==".
    expect(base64Url("??>")).toBe("Pz8-");
    expect(base64Url("a")).toBe("YQ");
    expect(base64Url("a")).not.toContain("=");
    expect(base64Url("~~~~?")).not.toMatch(/[+/=]/);
  });

  it("matches Node's own base64url for a flyer URL", () => {
    expect(base64Url(FLYER)).toBe(Buffer.from(FLYER).toString("base64url"));
  });
});

describe("resizerUrl", () => {
  it("is quality, then width, then the source — and no height or crop", () => {
    expect(resizerUrl(FLYER, 320)).toBe(
      `https://imgproxy.ra.co/_/quality:66/w:320/${Buffer.from(FLYER).toString("base64url")}.jpg`,
    );
    for (const w of FLYER_WIDTHS) {
      const url = resizerUrl(FLYER, w);
      expect(url).toContain(`/w:${w}/`);
      expect(url).not.toMatch(/\/h:|rt:|\/rs:|\/c:/);
    }
  });

  it("is the same string every time", () => {
    expect(resizerUrl(FLYER, 160)).toBe(resizerUrl(FLYER, 160));
  });
});

describe("proxiedImageUrl", () => {
  it("keeps the old form with no width", () => {
    expect(proxiedImageUrl(FLYER)).toBe(`/api/image?u=${encodeURIComponent(FLYER)}`);
  });

  it("puts u first and w second", () => {
    expect(proxiedImageUrl(FLYER, 640)).toBe(`/api/image?u=${encodeURIComponent(FLYER)}&w=640`);
  });
});

describe("imageStages", () => {
  it("walks resizer, proxy resizing, proxy original for a thumbnail", () => {
    const stages = imageStages(FLYER, "thumb");
    expect(stages).toHaveLength(3);
    expect(stages[0]!.directResizer).toBe(true);
    expect(stages[0]!.src).toBe(resizerUrl(FLYER, 160));
    expect(stages[1]!.src).toBe(proxiedImageUrl(FLYER, 160));
    expect(stages[2]).toEqual({ src: proxiedImageUrl(FLYER) });
  });

  it("offers 160 and 320 for a thumb, so a 3x phone gets 320 and nothing larger", () => {
    const first = imageStages(FLYER, "thumb")[0]!;
    expect(first.srcSet).toBe(`${resizerUrl(FLYER, 160)} 160w, ${resizerUrl(FLYER, 320)} 320w`);
    expect(first.sizes).toBe("80px");
    expect(first.srcSet).not.toContain("w:640");
    expect(first.srcSet).not.toContain("w:1080");
  });

  it("offers 320, 640 and 1080 across the viewport for the hero", () => {
    const first = imageStages(FLYER, "hero")[0]!;
    expect(first.srcSet).toBe(
      [320, 640, 1080].map((w) => `${resizerUrl(FLYER, w as 320)} ${w}w`).join(", "),
    );
    expect(first.sizes).toBe("100vw");
  });

  it("uses only widths from the fixed list, in every srcset", () => {
    for (const kind of ["thumb", "hero"] as const) {
      for (const stage of imageStages(FLYER, kind)) {
        for (const m of (stage.srcSet ?? "").matchAll(/ (\d+)w/g)) {
          expect(FLYER_WIDTHS).toContain(Number(m[1]));
        }
      }
    }
  });

  it("gives the full-screen viewer the original, direct then proxied", () => {
    expect(imageStages(FLYER, "original")).toEqual([
      { src: FLYER },
      { src: proxiedImageUrl(FLYER) },
    ]);
  });

  it.each([
    "https://ra.co/x.jpg",
    "https://images.ra.co/a/b.jpg",
    "https://images.ra.co/a.jpg?x=1",
    "https://images.ra.co:8443/a.jpg",
    "http://images.ra.co/a.jpg",
    "not a url",
  ])("does not resize %s", (url) => {
    const stages = imageStages(url, "thumb");
    expect(stages[0]).toEqual({ src: url });
    expect(stages.some((s) => s.src.includes("imgproxy"))).toBe(false);
  });
});

describe("the direct stage backs off for a client the resizer refuses", () => {
  beforeEach(resetDirectResizerState);

  it("keeps trying through two failures", () => {
    noteDirectResizer(false);
    noteDirectResizer(false);
    expect(directResizerBlocked()).toBe(false);
    expect(startingStages(FLYER, "thumb")[0]!.directResizer).toBe(true);
  });

  it("drops the direct stage after three failures and no success", () => {
    for (let i = 0; i < 3; i++) noteDirectResizer(false);
    expect(directResizerBlocked()).toBe(true);
    const stages = startingStages(FLYER, "thumb");
    expect(stages[0]!.src).toBe(proxiedImageUrl(FLYER, 160));
    expect(stages.some((s) => s.directResizer)).toBe(false);
  });

  it("is never tripped once a single direct load has worked", () => {
    noteDirectResizer(true);
    for (let i = 0; i < 10; i++) noteDirectResizer(false);
    expect(directResizerBlocked()).toBe(false);
  });
});
