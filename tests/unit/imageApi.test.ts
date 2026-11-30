import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../api/image.js";
import { FLYER_WIDTHS, base64Url } from "../../src/lib/images.js";

const FLYER = "https://images.ra.co/218e5a71fc39a8059c53c93878f1afdc2fc1e3d1.jpg";
const B64 = Buffer.from(FLYER).toString("base64url");

interface Result {
  status: number;
  headers: Record<string, string>;
  body: Buffer | string;
}

let ipCounter = 0;

async function call(path: string, method = "GET", ip?: string): Promise<Result> {
  const headers: Record<string, string> = {};
  let status = 0;
  let body: Buffer | string = "";
  const req = {
    method,
    url: path,
    headers: { "x-forwarded-for": ip ?? `10.1.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}` },
    socket: {},
  };
  const res = {
    set statusCode(v: number) {
      status = v;
    },
    get statusCode() {
      return status;
    },
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    end(b?: Buffer | string) {
      body = b ?? "";
    },
  };
  await handler(req as never, res as never);
  return { status, headers, body };
}

function upstreamImage(type = "image/jpeg", bytes = 1000, extra: Record<string, string> = {}) {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": type, ...extra },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => upstreamImage());
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const u = (target: string) => `/api/image?u=${encodeURIComponent(target)}`;

describe("api/image — width table", () => {
  it("matches the client's FLYER_WIDTHS", async () => {
    // A width the client may ask for must be one the server answers.
    for (const w of FLYER_WIDTHS) {
      const r = await call(`${u(FLYER)}&w=${w}`);
      expect(r.status, `w=${w}`).toBe(200);
    }
    // And one more, to show the list is closed.
    expect((await call(`${u(FLYER)}&w=${FLYER_WIDTHS[3] + 1}`)).status).toBe(400);
  });
});

describe("api/image — the resizer", () => {
  it("asks imgproxy.ra.co for the width, built by the server", async () => {
    await call(`${u(FLYER)}&w=320`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `https://imgproxy.ra.co/_/quality:66/w:320/${B64}.jpg`,
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it("uses the same URL the browser builds for the same width", async () => {
    await call(`${u(FLYER)}&w=640`);
    expect(String(fetchMock.mock.calls[0]![0])).toContain(`/w:640/${base64Url(FLYER)}.jpg`);
  });

  it("never sends the resizer anything but the quality and width it chose", async () => {
    await call(`${u(FLYER)}&w=1080`);
    const url = String(fetchMock.mock.calls[0]![0]);
    expect(url).toMatch(/^https:\/\/imgproxy\.ra\.co\/_\/quality:\d+\/w:1080\/[A-Za-z0-9_-]+\.jpg$/);
  });

  it("serves the resized bytes with the long cache", async () => {
    const r = await call(`${u(FLYER)}&w=160`);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toContain("immutable");
    expect(r.headers["cache-control"]).toContain("s-maxage=2592000");
  });

  it("falls back to the original when the resizer answers an error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 403 }));
    const r = await call(`${u(FLYER)}&w=320`);
    expect(r.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe(FLYER);
  });

  it("falls back when the resizer throws, or returns HTML, or something too big", async () => {
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));
    expect((await call(`${u(FLYER)}&w=320`)).status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe(FLYER);

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(
      new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }),
    );
    expect((await call(`${u(FLYER)}&w=320`)).status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe(FLYER);

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(upstreamImage("image/jpeg", 9 * 1024 * 1024));
    expect((await call(`${u(FLYER)}&w=320`)).status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe(FLYER);
  });

  it("does not cache a fallback original for a month under the thumbnail's URL", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500 }));
    const r = await call(`${u(FLYER)}&w=320`);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).not.toContain("immutable");
    expect(r.headers["cache-control"]).toContain("s-maxage=300");
  });

  it("502s when the resizer and the original both fail", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 500 }));
    expect((await call(`${u(FLYER)}&w=320`)).status).toBe(502);
  });

  it("serves a request with no w straight from the original, no resizer", async () => {
    const r = await call(u(FLYER));
    expect(r.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(FLYER);
  });

  it("refuses w for a URL the resizer cannot take, rather than serving the original under a w URL", async () => {
    for (const target of [
      "https://images.ra.co/a/b.jpg",
      "https://images.ra.co/a.jpg?x=1",
      "https://ra.co/x/y.jpg",
      "https://www.ra.co/a.jpg",
    ]) {
      const r = await call(`${u(target)}&w=160`);
      expect(r.status, target).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still serves those URLs as the original when no w is asked for", async () => {
    expect((await call(u("https://images.ra.co/a/b.jpg"))).status).toBe(200);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://images.ra.co/a/b.jpg");
  });
});

describe("api/image — fragments and bare queries are cache-busting levers", () => {
  it.each([
    "https://images.ra.co/abc.jpg#/x",
    "https://images.ra.co/abc.jpg#",
    "https://images.ra.co/abc.jpg?",
    "https://images.ra.co/abc.jpg?#",
  ])("refuses %s, with or without w", async (target) => {
    expect((await call(u(target))).status).toBe(400);
    expect((await call(`${u(target)}&w=320`)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never lets one reach the resizer's source", async () => {
    await call(`${u(FLYER)}&w=320`);
    expect(String(fetchMock.mock.calls[0]![0])).not.toMatch(/%23|#/);
  });
});

describe("api/image — the 8 MB cap is applied while reading", () => {
  function stream(totalBytes: number, pulled: { n: number }): Response {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= totalBytes) return controller.close();
        sent += chunk.byteLength;
        pulled.n = sent;
        controller.enqueue(chunk);
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "image/jpeg" } });
  }

  it("stops pulling a chunked 64 MB stream with no Content-Length at the cap", async () => {
    const pulled = { n: 0 };
    fetchMock.mockResolvedValueOnce(stream(64 * 1024 * 1024, pulled));
    const r = await call(u(FLYER));
    expect(r.status).toBe(413);
    expect(pulled.n).toBeLessThan(12 * 1024 * 1024);
  });

  it("serves a stream just under the cap", async () => {
    fetchMock.mockResolvedValueOnce(stream(8 * 1024 * 1024, { n: 0 }));
    const r = await call(u(FLYER));
    expect(r.status).toBe(200);
    expect((r.body as Buffer).byteLength).toBe(8 * 1024 * 1024);
  });
});

describe("api/image — w is a fixed list", () => {
  it.each(["0", "100", "321", "2000", "-320", "+320", "0320", "320.0", " 320", "320px", "abc", "", "__proto__", "constructor", "toString"])(
    "refuses w=%j",
    async (w) => {
      const r = await call(`${u(FLYER)}&w=${encodeURIComponent(w)}`);
      expect(r.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("refuses w given twice", async () => {
    expect((await call(`${u(FLYER)}&w=320&w=160`)).status).toBe(400);
  });
});

describe("api/image — unknown query parameters", () => {
  it.each(["h=100", "q=50", "format=png", "quality=1", "rt=fill", "x"])(
    "refuses %s",
    async (extra) => {
      const r = await call(`${u(FLYER)}&${extra}`);
      expect(r.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("refuses a repeated u", async () => {
    expect((await call(`${u(FLYER)}&u=${encodeURIComponent(FLYER)}`)).status).toBe(400);
  });

  it("refuses an unknown parameter even with a valid w", async () => {
    expect((await call(`${u(FLYER)}&w=320&flush=1`)).status).toBe(400);
  });
});

describe("api/image — the host allowlist", () => {
  it("refuses imgproxy.ra.co as a caller-supplied URL", async () => {
    const proxy = `https://imgproxy.ra.co/_/w:320/${B64}`;
    expect((await call(u(proxy))).status).toBe(400);
    expect((await call(`${u(proxy)}&w=320`)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "https://evil.example/x.jpg",
    "https://images.ra.co.evil.example/x.jpg",
    "https://evilimages.ra.co/x.jpg",
    "https://sub.images.ra.co/x.jpg",
    "http://images.ra.co/x.jpg",
    "ftp://images.ra.co/x.jpg",
    "//images.ra.co/x.jpg",
    "images.ra.co/x.jpg",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
  ])("refuses %s", async (target) => {
    expect((await call(u(target))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["https://images.ra.co/x.jpg", "https://ra.co/x.jpg", "https://www.ra.co/x.jpg"])(
    "accepts %s",
    async (target) => {
      expect((await call(u(target))).status).toBe(200);
    },
  );

  it("requires u", async () => {
    expect((await call("/api/image")).status).toBe(400);
    expect((await call("/api/image?w=320")).status).toBe(400);
  });
});

describe("api/image — ports and userinfo", () => {
  it.each([
    "https://images.ra.co:8443/x.jpg",
    "https://images.ra.co:443/x.jpg",
    "https://images.ra.co:/x.jpg",
    "https://user@images.ra.co/x.jpg",
    "https://user:pass@images.ra.co/x.jpg",
    "https://images.ra.co@evil.example/x.jpg",
    "https://evil.example@images.ra.co/x.jpg",
    "https://:@images.ra.co/x.jpg",
  ])("refuses %s", async (target) => {
    const r = await call(u(target));
    expect(r.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("api/image — content types", () => {
  it.each(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"])(
    "relays %s",
    async (type) => {
      fetchMock.mockResolvedValueOnce(upstreamImage(type));
      const r = await call(u(FLYER));
      expect(r.status).toBe(200);
      expect(r.headers["content-type"]).toBe(type);
    },
  );

  it("accepts a content type with parameters, and says only the type", async () => {
    fetchMock.mockResolvedValueOnce(upstreamImage("Image/JPEG; charset=binary"));
    const r = await call(u(FLYER));
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("image/jpeg");
  });

  it.each([
    "image/svg+xml",
    "image/svg+xml; charset=utf-8",
    "image/x-icon",
    "image/tiff",
    "image/",
    "text/html",
    "application/json",
    "application/octet-stream",
    "",
  ])("refuses %j", async (type) => {
    fetchMock.mockResolvedValueOnce(upstreamImage(type));
    const r = await call(u(FLYER));
    expect(r.status).toBe(502);
  });

  it("refuses an SVG from the resizer too, then falls back to the original", async () => {
    fetchMock.mockResolvedValueOnce(upstreamImage("image/svg+xml"));
    const r = await call(`${u(FLYER)}&w=320`);
    expect(r.status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe(FLYER);
  });
});

describe("api/image — response headers on a 200", () => {
  it("sends nosniff and a sandboxing CSP", async () => {
    const r = await call(u(FLYER));
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
  });

  it("sends the same on a resized 200", async () => {
    const r = await call(`${u(FLYER)}&w=160`);
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
  });

  it("never sends X-RateLimit-* on a cacheable 200", async () => {
    const r = await call(`${u(FLYER)}&w=320`);
    expect(Object.keys(r.headers).filter((k) => k.startsWith("x-ratelimit"))).toEqual([]);
    expect(r.headers["cache-control"]).toContain("public");
  });
});

describe("api/image — the rules that were already there", () => {
  it("refuses a redirect from upstream and does not follow it", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "https://evil.example/" } }),
    );
    const r = await call(u(FLYER));
    expect(r.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it("refuses a redirect from the resizer by falling back, not following", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 301, headers: { location: "https://evil.example/" } }),
    );
    await call(`${u(FLYER)}&w=320`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe(FLYER);
  });

  it("413s an original declared larger than 8 MB, and one that turns out larger", async () => {
    fetchMock.mockResolvedValueOnce(
      upstreamImage("image/jpeg", 10, { "content-length": String(9 * 1024 * 1024) }),
    );
    expect((await call(u(FLYER))).status).toBe(413);
    fetchMock.mockResolvedValueOnce(upstreamImage("image/jpeg", 9 * 1024 * 1024));
    expect((await call(u(FLYER))).status).toBe(413);
  });

  it("only answers GET", async () => {
    expect((await call(u(FLYER), "POST")).status).toBe(405);
  });

  it("429s with no-store and the rate-limit headers once the limit is spent", async () => {
    const ip = "10.99.99.99";
    let last: Result = { status: 0, headers: {}, body: "" };
    for (let i = 0; i < 201; i++) last = await call(u(FLYER), "GET", ip);
    expect(last.status).toBe(429);
    expect(last.headers["cache-control"]).toBe("no-store");
    expect(last.headers["retry-after"]).toBeDefined();
  });

  it("answers an error with no-store, so the edge never keeps it", async () => {
    const r = await call(`${u(FLYER)}&w=7`);
    expect(r.status).toBe(400);
    expect(r.headers["cache-control"]).toBe("no-store");
  });
});
