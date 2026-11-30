import { afterEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "http";
import handler from "../../api/backfill.js";

function call(headers: Record<string, string>, url = "/api/backfill") {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: "",
    setHeader(k: string, v: string) {
      this.headers[k] = v;
    },
    end(b: string) {
      this.body = b;
    },
  };
  const req = { method: "GET", url, headers } as unknown as IncomingMessage;
  return handler(req, res as unknown as ServerResponse).then(() => res);
}

afterEach(() => vi.unstubAllEnvs());

describe("/api/backfill bearer check", () => {
  it("refuses to run at all without CRON_SECRET (503)", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const res = await call({ authorization: "Bearer anything" });
    expect(res.statusCode).toBe(503);
  });

  it("answers 401 to a wrong bearer, including one of a different length", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    expect((await call({ authorization: "Bearer s3cret-valuf" })).statusCode).toBe(401);
    expect((await call({ authorization: "Bearer s3cret-value-and-more" })).statusCode).toBe(401);
    expect((await call({ authorization: "Bearer " })).statusCode).toBe(401);
  });

  it("answers 401 to a missing Authorization header", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    expect((await call({})).statusCode).toBe(401);
  });

  it("lets the right bearer through (it then stops at the missing database, 503)", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    vi.stubEnv("DATABASE_URL", "");
    const res = await call({ authorization: "Bearer s3cret-value" });
    expect(res.statusCode).toBe(503);
    expect(res.body).toContain("DATABASE_URL");
  });

  it("answers 400 to an unknown parameter, once authorised", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    vi.stubEnv("DATABASE_URL", "postgres://unused");
    const res = await call({ authorization: "Bearer s3cret-value" }, "/api/backfill?zz=1");
    expect(res.statusCode).toBe(400);
  });
});
