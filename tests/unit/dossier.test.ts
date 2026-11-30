import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getArtistLinks,
  persistVerdict,
  RESOLVER_EPOCH,
  sameArtistName,
  SOUNDCLOUD_REQUEST_CAP,
} from "../../api/_lib/artistLinks.js";
import {
  buildDossier,
  classifyAffiliation,
  contextFromDossier,
  dossierStoreStatus,
  DOSSIER_TTL_MS,
  DOSSIER_VERSION,
  INCOMPLETE_DOSSIER_TTL_MS,
  isDossierStale,
  mergeLearned,
  queryTerms,
  resetDossierStore,
  summarizeDossier,
  THIN_DOSSIER_TTL_MS,
  type Dossier,
  type RaSnapshot,
} from "../../api/_lib/dossier.js";
import { ARTIST_RULES_VERSION, checkRulesVersion } from "../../api/_lib/rulesVersion.js";
import { ARTIST_RULES_VERSION as CLIENT_RULES_VERSION } from "../../src/hooks/useArtist";

// ─── The database, as far as the dossier and the links row can tell ─────────

const db = vi.hoisted(() => {
  const state = {
    /** Whether migration 0008 has been run. */
    present: false,
    dossiers: new Map<string, { complete: boolean; dossier: unknown }>(),
    dossierWrites: 0,
    linkWrites: 0,
    /** What the lineup index returns: rows of the event cache. */
    index: [] as unknown[],
  };
  const tagged = vi.fn(async (strings: TemplateStringsArray) => {
    if (/insert into artist_links/i.test(strings.join("?"))) state.linkWrites += 1;
    return [];
  });
  const query = vi.fn(async (text: string, params?: unknown[]) => {
    if (/to_regclass/i.test(text)) return [{ present: state.present }];
    if (/count\(\*\)/i.test(text)) {
      const all = [...state.dossiers.values()];
      return [{ rows: all.length, complete: all.filter((d) => d.complete).length }];
    }
    if (/from artist_dossier/i.test(text)) {
      const row = state.dossiers.get(String(params?.[0]));
      return row ? [{ dossier: row.dossier }] : [];
    }
    if (/insert into artist_dossier/i.test(text)) {
      const [id, , , complete, json] = params as [string, string, number, boolean, string];
      const existing = state.dossiers.get(id);
      // The statement's own guard: an incomplete answer never replaces a complete one.
      if (existing?.complete && !complete) return [];
      state.dossiers.set(id, { complete, dossier: JSON.parse(json) });
      state.dossierWrites += 1;
      return [];
    }
    return state.index;
  });
  return Object.assign(tagged, { state, query });
});

vi.mock("../../api/_lib/db.js", () => ({ getSql: () => db, isDbEnabled: () => true }));

// ─── RA and SoundCloud ──────────────────────────────────────────────────────

type Handler = (url: string, init?: { body?: string }) => unknown;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stub(routes: [string, Handler][]) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: { body?: string }) => {
    const url = String(input);
    calls.push(url);
    for (const [needle, handler] of routes) {
      if (url.includes(needle)) {
        const out = handler(url, init);
        return out instanceof Response ? out : json(out);
      }
    }
    return json({}, 404);
  });
  return calls;
}

/**
 * A real RA: the schema as checked against ra.co/graphql on 2026-11-29. Asking
 * for a field it does not have fails the whole query, as GraphQL does; every
 * request is counted and every selection recorded.
 */
function ra(artist: Record<string, unknown> | null, options: { status?: number } = {}) {
  const asked: string[] = [];
  const known = new Set([
    "name", "contentUrl", "country", "residentCountry", "area", "biography", "soundcloud",
    "instagram", "website", "bandcamp", "aliases", "labels", "facebook", "twitter", "discogs",
  ]);
  const route: [string, Handler] = [
    "ra.co/graphql",
    (_url, init) => {
      const query = JSON.parse(init?.body ?? "{}").query as string;
      const selection = query.match(/artist\(id: \$id\) \{ (.*) \} \}$/)?.[1] ?? "";
      asked.push(selection);
      if (options.status) return json({}, options.status);
      const fields = selection.replace(/\{[^}]*\}/g, "").split(/\s+/).filter(Boolean);
      const unknown = fields.find((f) => !known.has(f));
      if (unknown) return json({ errors: [{ message: `Cannot query field "${unknown}" on type "Artist".` }] }, 400);
      if (!artist) return { data: { artist: null } };
      return { data: { artist: Object.fromEntries(fields.map((f) => [f, artist[f] ?? null])) } };
    },
  ];
  return { route, asked };
}

const MIN = 60_000;
const HOUR = 3_600_000;
const track = (id: number, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  permalink_url: `https://soundcloud.com/x/${id}`,
  duration: 2 * HOUR,
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
});
const account = (id: number, username: string, permalink: string, extra: Record<string, unknown> = {}) => ({
  id,
  username,
  permalink,
  permalink_url: `https://soundcloud.com/${permalink}`,
  ...extra,
});
const queryOf = (url: string) => decodeURIComponent(new URL(url).searchParams.get("q") ?? "");
const scLog = (): Record<string, any> | undefined =>
  vi.mocked(console.info).mock.calls.filter((c) => c[0] === "[sc] resolve").at(-1)?.[1] as Record<string, any> | undefined;
const scRequests = (calls: string[]) => calls.filter((u) => u.includes("soundcloud.com")).length;

const NOTHING: [string, Handler][] = [
  ["api-v2.soundcloud.com/search/users", () => ({ collection: [] })],
  ["api-v2.soundcloud.com/search/tracks", () => ({ collection: [] })],
  ["api.mixcloud.com/search/", () => ({ data: [] })],
  ["archive.org", () => ({ response: { docs: [] } })],
];

beforeEach(() => {
  db.mockClear();
  db.query.mockClear();
  db.state.present = true;
  db.state.dossiers.clear();
  db.state.dossierWrites = 0;
  db.state.linkWrites = 0;
  db.state.index = [];
  resetDossierStore();
  vi.stubEnv("SOUNDCLOUD_CLIENT_ID", "test-client-id");
  vi.stubEnv("SOUNDCLOUD_CLIENT_SECRET", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ─── The real RA records the fixtures come from ─────────────────────────────

const PENELOPE_BIO =
  "Having already released on Mari.te’s Tresydos imprint and Basic Moves' sub label For Playful Manners, " +
  "French-born artist Penelope has slowly grown her presence in the underground music panorama.\r\n\r\n" +
  "She moved to Berlin for some years where she spent time refining her taste around heavy basslines.\r\n\r\n" +
  "Based in Lisbon since 2018, she also has built a solid foundation in her new adopted city. " +
  "Founder of the oDYSea parties and platform, she is a familiar face of the Portuguese scene.";

const PENELOPE = {
  name: "Penelope (2)",
  contentUrl: "/dj/penelope-2",
  country: { name: "France", urlCode: "FR" },
  residentCountry: { name: "Portugal", urlCode: "PT" },
  area: { name: "Paris" },
  soundcloud: "https://www.soundcloud.com/penelope_sound",
  instagram: "https://www.instagram.com/penelope__cz",
  website: null,
  bandcamp: null,
  aliases: null,
  labels: [{ name: "Basic Moves" }, { name: "tresydos" }],
  biography: { blurb: "Lisbon based dj & producer", content: PENELOPE_BIO },
};

const HUGO = {
  name: "Hugo (US)",
  contentUrl: "/dj/hugo-dj-usa",
  country: null,
  residentCountry: { name: "United States of America", urlCode: "US" },
  area: null,
  soundcloud: "https://www.soundcloud.com/itshugo",
  instagram: "https://www.instagram.com/__hugogb",
  website: null,
  bandcamp: null,
  aliases: null,
  labels: [],
  biography: null,
};

const COSMO_NY = {
  name: "Cosmo (NY)",
  contentUrl: "/dj/cosmo-ny",
  country: { name: "United States of America", urlCode: "US" },
  residentCountry: { name: "United States of America", urlCode: "US" },
  area: { name: "New York City" },
  soundcloud: null,
  instagram: null,
  labels: [],
  biography: {
    blurb: "Cosmo is a DJ born and raised in Ohio, currently residing in Brooklyn, NY.",
    content:
      "Born in Ohio and raised by New York clubs, Cosmo is a shining modern representative of the city’s Golden Age of DJing. " +
      "She is a resident at Public Records, where she can explore every inch of her collection.",
  },
};

const COSMO_IT = {
  name: "Cosmo",
  contentUrl: "/dj/cosmo",
  country: { name: "Italy", urlCode: "IT" },
  residentCountry: { name: "Italy", urlCode: "IT" },
  area: { name: "Central" },
  soundcloud: null,
  instagram: null,
  website: "http://www.slowmotionmusic.it",
  labels: [{ name: "Pacific Wizard Foundation" }],
  biography: null,
};

const BYRON = {
  name: "Byron Yeates",
  contentUrl: "/dj/byronyeates",
  country: { name: "Germany", urlCode: "DE" },
  residentCountry: { name: "Germany", urlCode: "DE" },
  area: { name: "Berlin" },
  soundcloud: null,
  labels: [{ name: "High Hoops" }, { name: "Dischi Autunno" }, { name: "Planet Euphorique" }, { name: "Amniote" }],
  biography: { blurb: null, content: "Berlin based DJ and producer, runs Dischi Autunno." },
};

/** An index row, as the event cache returns it. */
const played = (title: string, venue: string, date = "2026-12-01", co: { id: string; name: string }[] = []) => ({
  title,
  venue_name: venue,
  venue_area: "New York",
  event_date: date,
  artists: co,
});

function snapshot(artist: Record<string, any>): RaSnapshot {
  return {
    name: artist.name ?? null,
    url: `https://ra.co${artist.contentUrl}`,
    biography: artist.biography?.content ?? artist.biography?.blurb ?? null,
    residentCountry: artist.residentCountry ? { iso2: artist.residentCountry.urlCode, countryName: artist.residentCountry.name } : null,
    homeCountry: artist.country ? { iso2: artist.country.urlCode, countryName: artist.country.name } : null,
    area: artist.area?.name ?? null,
    labels: (artist.labels ?? []).map((l: { name: string }) => l.name),
    aliases: [],
    profiles: { soundcloud: artist.soundcloud ?? null, instagram: artist.instagram ?? null, website: artist.website ?? null, bandcamp: null },
    fetchedAt: "2027-01-15T12:00:00.000Z",
  };
}

const build = (id: string, artist: Record<string, any>, appearances: any[] = [], extra: Partial<Parameters<typeof buildDossier>[0]> = {}) =>
  buildDossier({
    id,
    name: artist.name,
    ra: snapshot(artist),
    appearances: appearances.map((r) => ({
      title: r.title,
      venue: r.venue_name,
      area: r.venue_area,
      date: r.event_date,
      coArtists: r.artists,
    })),
    variants: [],
    complete: true,
    missing: [],
    ...extra,
  });

// ─── The dossier itself ─────────────────────────────────────────────────────

describe("PENELOPE (RA 74814): the dossier says who she is before SoundCloud is asked", () => {
  const d = build("74814", PENELOPE);

  it("is based in Lisbon on her biography, in Portugal on RA's field, and not in Paris", () => {
    expect(d.based[0]).toMatchObject({ name: "Lisbon", kind: "city", source: "ra-bio", confidence: "high" });
    expect(d.based.map((p) => p.name)).toContain("Portugal");
    // RA's area says Paris and RA's resident country says Portugal: where she was, not where she is.
    expect(d.based.map((p) => p.name)).not.toContain("Paris");
    expect(d.origin.map((p) => p.name)).toEqual(expect.arrayContaining(["France", "Paris"]));
    // Berlin was a chapter: "moved to Berlin for some years" is not "lives in Berlin".
    expect(d.based.find((p) => p.name === "Berlin")?.confidence).toBe("medium");
    expect(d.countries).toEqual(expect.arrayContaining(["PT", "FR"]));
  });

  it("knows her labels from RA's own list, and her party from the biography", () => {
    const byName = Object.fromEntries(d.affiliations.map((a) => [a.name, a]));
    expect(byName["Basic Moves"]).toMatchObject({ kind: "label", source: "ra-field", confidence: "high" });
    expect(byName["tresydos"]).toMatchObject({ kind: "label", source: "ra-field", confidence: "high" });
    expect(byName["oDYSea"]).toMatchObject({ kind: "party", source: "ra-bio", confidence: "medium" });
    // Labels RA lists outrank what a biography merely names.
    expect(d.terms.indexOf("Basic Moves")).toBeLessThan(d.terms.indexOf("oDYSea"));
  });

  it("holds the handles RA itself gives", () => {
    expect(d.handles.soundcloud).toEqual({ value: "penelope_sound", source: "ra-field", confidence: "high" });
    expect(d.handles.instagram?.value).toBe("penelope__cz");
  });

  it("has a summary a stranger could be shown", () => {
    const s = summarizeDossier(d);
    expect(s.basedIn).toBe("Lisbon");
    expect(s.line?.startsWith("Lisbon · ")).toBe(true);
    expect(s.affiliations.map((a) => a.name)).toEqual(expect.arrayContaining(["Basic Moves", "tresydos"]));
    expect(JSON.stringify(s)).not.toMatch(/@|headsup|instagram/i);
  });

  it("turns into the context the account choice reads: Lisbon, Portugal and her label", () => {
    const ctx = contextFromDossier(d);
    expect(ctx.origin?.places).toEqual(expect.arrayContaining(["lisbon", "portugal"]));
    expect(ctx.origin?.countries).toEqual(expect.arrayContaining(["PT"]));
    expect(ctx.affiliations).toEqual(expect.arrayContaining(["Basic Moves", "tresydos"]));
    expect(ctx.handles.soundcloud).toBe("penelope_sound");
    expect(ctx.handleSource.soundcloud).toBe("structured");
  });
});

describe("HUGO (RA 106141): RA says almost nothing, and the index fills in", () => {
  const rows = [
    played("feedbk with Borja S, Hugo", "feedbk", "2026-12-04"),
    played("feedbk with Hugo", "feedbk", "2026-11-20"),
    played("feedbk", "feedbk", "2026-11-06", [{ id: "1", name: "Borja S" }]),
  ];
  const d = build("106141", HUGO, rows);

  it("has a country and no city, and does not pretend otherwise", () => {
    expect(d.based.map((p) => [p.name, p.kind])).toEqual(expect.arrayContaining([["United States of America", "country"]]));
    expect(d.based.some((p) => p.kind === "city" && p.confidence !== "low")).toBe(false);
    expect(d.thin).toBe(true);
  });

  it("learns feedbk from the dates it has seen him play, at medium confidence because it recurs", () => {
    const feedbk = d.affiliations.find((a) => a.name === "feedbk");
    expect(feedbk).toMatchObject({ source: "index", confidence: "medium" });
    expect(feedbk?.count).toBeGreaterThanOrEqual(3);
    expect(d.playsIn[0]).toEqual({ name: "New York", count: 3 });
  });

  it("reads the Instagram RA gives, which is the evidence that confirms an account", () => {
    expect(d.handles.instagram?.value).toBe("__hugogb");
    expect(contextFromDossier(d).handles.instagram).toBe("__hugogb");
  });
});

describe("a DJ with no biography at all: the dossier comes only from the index", () => {
  it("is built from the lineup history, marked thin, and still gives the resolver terms to search with", () => {
    const rows = [
      played("Dischi Night with Nobody", "Nowadays"),
      played("Dischi Night", "Nowadays", "2026-11-20"),
      played("Other", "Public Records", "2026-11-10"),
    ];
    const d = build("9", { name: "Nobody", contentUrl: "/dj/nobody" }, rows);
    expect(d.based).toEqual([]);
    expect(d.thin).toBe(true);
    expect(d.affiliations.every((a) => a.source === "index")).toBe(true);
    expect(d.terms).toEqual(expect.arrayContaining(["Nowadays", "Dischi Night"]));
    expect(contextFromDossier(d).queryTerms?.slice(0, 2)).toEqual(["Dischi Night", "Nowadays"]);
    // Nothing structured says where they live, so nothing can contradict an account.
    expect(contextFromDossier(d).origin?.countries ?? []).toEqual([]);
  });

  it("never prints the listings site as an affiliation, and does not say a name twice", () => {
    const d = build("9", { name: "Someone", contentUrl: "/dj/s", biography: { content: "x" } });
    // What production showed on 30 November: "Chicago · Liminal Radio, Resident
    // Advisor" and "oomfRAVE, Mood Ring, oomfRAVE presents".
    d.affiliations = [
      { name: "oomfRAVE", kind: "party", source: "index", confidence: "medium", count: 3 },
      { name: "Resident Advisor", kind: "radio", source: "sets", confidence: "medium" },
      { name: "Mood Ring", kind: "venue", source: "index", confidence: "medium", count: 2 },
      { name: "oomfRAVE presents", kind: "party", source: "index", confidence: "medium", count: 2 },
    ] as typeof d.affiliations;
    const names = summarizeDossier(d).affiliations.map((a) => a.name);
    expect(names).not.toContain("Resident Advisor");
    expect(names).toContain("oomfRAVE");
    expect(names).not.toContain("oomfRAVE presents");
    // It is still evidence for matching: nothing was removed from the dossier.
    expect(d.affiliations.some((a) => a.name === "Resident Advisor")).toBe(true);
  });

  it("keeps bios' bare names out of the summary", () => {
    const d = build("9", { name: "Someone", contentUrl: "/dj/s", biography: { content: "Plays with Wata Igarashi and Terrence Dixon. Resident at Public Records." } });
    const names = summarizeDossier(d).affiliations.map((a) => a.name);
    expect(names).not.toContain("Wata Igarashi");
    expect(d.affiliations.find((a) => a.name === "Wata Igarashi")?.kind).toBe("associate");
  });
});

describe("classifyAffiliation reads the words beside a term, not the whole sentence", () => {
  const bio = "Influenced by Ron Hardy and the Chicago radio of the 80s. Released on Tresydos imprint. Founder of the oDYSea parties.";
  it("tells a collaborator from a label from a party", () => {
    expect(classifyAffiliation("Ron Hardy", bio)).toBe("associate");
    expect(classifyAffiliation("Tresydos", bio)).toBe("label");
    expect(classifyAffiliation("oDYSea", bio)).toBe("party");
  });
});

describe("queries: the strongest, and varied", () => {
  it("takes a label, then a radio show, then a venue, before a second label", () => {
    const d = build("1", { name: "Xan", contentUrl: "/dj/x", labels: [{ name: "Alpha Records" }, { name: "Beta Discs" }] }, [
      played("Night", "Nowadays"),
      played("Night", "Nowadays"),
    ], {
      learned: { affiliations: [{ name: "Kiosk Radio", kind: "radio", source: "sets", confidence: "low" }], based: [] },
    });
    expect(queryTerms(d.affiliations, 3)).toEqual(["Alpha Records", "Kiosk Radio", "Nowadays"]);
    expect(queryTerms(d.affiliations, 4)).toEqual(["Alpha Records", "Kiosk Radio", "Nowadays", "Beta Discs"]);
  });
});

// ─── Resolving with it ──────────────────────────────────────────────────────

describe("PENELOPE through the resolver", () => {
  const kiosk = track(21, "heads up w penelope", {
    permalink_url: "https://soundcloud.com/kioskradio/heads-up-w-penelope",
    user: { id: 9, username: "Kiosk Radio", permalink: "kioskradio" },
    duration: 25 * MIN,
  });
  const penelopeAccount = account(1, "Penelope", "penelope_sound", {
    description: "Bookings: stijn@headsup.brussels @odysea-lisboa",
    city: "Lisbon",
    country_code: "PT",
    track_count: 0,
    followers_count: 1800,
  });
  const upstream = (rest: ReturnType<typeof ra> = ra(PENELOPE)) => {
    const calls = stub([
      rest.route,
      ["api-v2.soundcloud.com/resolve", () => ({ kind: "user", ...penelopeAccount })],
      ["api-v2.soundcloud.com/users/1/tracks", () => ({ collection: [] })],
      ["api-v2.soundcloud.com/users/1/playlists", () => ({ collection: [] })],
      ["api-v2.soundcloud.com/stream/users/1/reposts", () => ({ collection: [] })],
      ["api-v2.soundcloud.com/search/tracks", (url: string) => ({ collection: url.includes("filter.duration=epic") ? [kiosk] : [] })],
      ["api.mixcloud.com/search/", () => ({ data: [] })],
      ["archive.org", () => ({ response: { docs: [] } })],
    ]);
    return { calls, ra: rest };
  };

  it("asks RA three questions, not six, and none of them the scalar biography that always failed", async () => {
    const { ra: rest } = upstream();
    await getArtistLinks("74814", "Penelope (2)");
    expect(rest.asked).toHaveLength(3);
    expect(rest.asked.some((s) => s === "biography")).toBe(false);
    expect(rest.asked.join(" ")).toContain("labels { name }");
  });

  it("finds the Kiosk set, searches beside her labels, and stays inside ten SoundCloud requests", async () => {
    const { calls } = upstream();
    const { links, dossier } = await getArtistLinks("74814", "Penelope (2)");
    expect(links.sets.map((s) => s.title)).toEqual(["heads up w penelope"]);
    const asked = calls.filter((u) => u.includes("search/tracks")).map((u) => queryOf(u).toLowerCase());
    expect(asked).toEqual(expect.arrayContaining(["penelope basic moves", "penelope tresydos"]));
    expect(scRequests(calls)).toBeLessThanOrEqual(SOUNDCLOUD_REQUEST_CAP);
    expect(scLog()?.requests).toBe(scRequests(calls));
    expect(scLog()?.dossier.queryTerms).toEqual(expect.arrayContaining(["Basic Moves"]));
    expect(dossier?.basedIn).toBe("Lisbon");
  });

  it("says why the account was chosen, and keeps what it learned out of the summary where it is private", async () => {
    upstream();
    const { dossier } = await getArtistLinks("74814", "Penelope (2)");
    expect(dossier?.account).toMatchObject({ handle: "penelope_sound", confirmed: true });
    expect(dossier?.account?.reasons).toEqual(expect.arrayContaining(["Resident Advisor lists this account", "City matches Lisbon"]));
    const names = dossier?.affiliations.map((a) => a.name) ?? [];
    expect(names).toContain("Kiosk Radio");
    // The booking address's host is evidence, and is never shown.
    expect(JSON.stringify(dossier)).not.toMatch(/headsup/i);
  });

  it("stores the dossier, and the next cold resolve asks RA nothing and searches beside Kiosk Radio", async () => {
    upstream();
    await getArtistLinks("74814", "Penelope (2)");
    expect(db.state.dossiers.get("74814")?.complete).toBe(true);
    const stored = db.state.dossiers.get("74814")!.dossier as Dossier;
    expect(stored.version).toBe(DOSSIER_VERSION);
    expect(stored.learned.affiliations.map((a) => a.name)).toEqual(expect.arrayContaining(["Kiosk Radio"]));

    const again = upstream();
    await getArtistLinks("74814", "Penelope (2)", { refresh: true });
    expect(again.ra.asked).toHaveLength(0);
    const asked = again.calls.filter((u) => u.includes("search/tracks")).map((u) => queryOf(u).toLowerCase());
    expect(asked).toContain("penelope kiosk radio");
  });

  it("answers from the saved links with the dossier's summary, and asks no one", async () => {
    upstream();
    await getArtistLinks("74814", "Penelope (2)");
    // The links row is what `readCached` finds; the dossier store is what the summary comes from.
    const row = {
      ra_artist_id: "74814", name: "Penelope (2)", mixcloud_user: null, mixcloud_url: null, soundcloud_user: "Penelope",
      soundcloud_url: "https://soundcloud.com/penelope_sound", ra_url: null, bio: null, sets: [{ id: "a", provider: "soundcloud", title: "x", url: "https://soundcloud.com/x", embedUrl: "https://w.soundcloud.com/x" }],
      links: [], link_source: "auto", resolved_at: "2027-01-14T12:00:00Z",
    };
    db.mockImplementationOnce(async () => [row] as never);
    const calls = stub([]);
    const out = await getArtistLinks("74814", "Penelope (2)");
    expect(out.links.cached).toBe(true);
    expect(out.dossier?.basedIn).toBe("Lisbon");
    expect(calls).toEqual([]);
  });
});

describe("HUGO through the resolver", () => {
  it("takes the RA-listed account, and the reason is RA's", async () => {
    db.state.index = [played("feedbk with Hugo", "feedbk"), played("feedbk", "feedbk", "2026-11-20")];
    const rest = ra(HUGO);
    stub([
      rest.route,
      ["api-v2.soundcloud.com/resolve", () => ({ kind: "user", ...account(7, "Hugo", "itshugo", { track_count: 0, followers_count: 247, city: "Venice / NY" }) })],
      ["api-v2.soundcloud.com/users/7/", () => ({ collection: [] })],
      ...NOTHING,
    ]);
    const { dossier } = await getArtistLinks("106141", "Hugo (US)");
    expect(dossier?.account?.reasons[0]).toBe("Resident Advisor lists this account");
    expect(dossier?.basedIn).toBe("Venice / NY");
    expect(dossier?.affiliations.map((a) => a.name)).toContain("feedbk");
  });
});

describe("a DJ with an uncommon name and uploads of their own", () => {
  it("is taken on the name, keeps the long uploads, and is not held to a Berlin bio it does not need", async () => {
    const rest = ra(BYRON);
    stub([
      rest.route,
      ["api-v2.soundcloud.com/search/users", () => ({ collection: [account(5, "Byron Yeates", "byronyeates", { description: "Berlin. Dischi Autunno.", city: "Berlin" })] })],
      ["api-v2.soundcloud.com/users/5/tracks", () => ({ collection: [track(50, "Byron Yeates - Live at Panorama Bar"), track(51, "A single", { duration: 5 * MIN })] })],
      ["api-v2.soundcloud.com/users/5/", () => ({ collection: [] })],
      ...NOTHING,
    ]);
    const { links, dossier } = await getArtistLinks("69666", "Byron Yeates");
    expect(links.sets.map((s) => s.id)).toEqual(["sc-50"]);
    expect(dossier?.account?.reasons).toEqual(expect.arrayContaining(["Name matches exactly", "Its profile names Dischi Autunno", "City matches Berlin"]));
  });

  it("drops the one same-named account that lives in another country, though the bio never says so", async () => {
    // RA says Germany. The account says Brooklyn. Before the dossier, a country
    // alone could not contradict anything, so the lone account was taken.
    const rest = ra({ ...BYRON, biography: null, area: null, labels: [] });
    stub([
      rest.route,
      ["api-v2.soundcloud.com/search/users", () => ({ collection: [account(5, "Byron Yeates", "byronyeates", { description: "Brooklyn. Resident at Public Records." })] })],
      ["api-v2.soundcloud.com/users/5/", () => ({ collection: [track(50, "Byron Yeates - Live")] })],
      ...NOTHING,
    ]);
    const { links } = await getArtistLinks("69666", "Byron Yeates");
    expect(links.soundcloudUser).toBeNull();
    expect(links.sets).toEqual([]);
  });
});

describe("COSMO: two DJs, one name, two cities (readthis.md)", () => {
  const brooklyn = account(1, "Cosmo", "cosmobandz", { description: "Brooklyn. Resident at Public Records." });
  const italy = account(2, "Cosmo", "cosmo_slowmotion", { description: "Slow Motion Music, Pacific Wizard Foundation. Italia.", country_code: "IT" });
  const tracks = (ids: number[]): [string, Handler][] =>
    ids.map((id) => [`api-v2.soundcloud.com/users/${id}/tracks`, () => ({ collection: [track(id * 10, `Set by ${id}`)] })]);

  it("Cosmo (NY) takes the Brooklyn account when both are offered", async () => {
    stub([ra(COSMO_NY).route, ["api-v2.soundcloud.com/search/users", () => ({ collection: [italy, brooklyn] })], ...tracks([1, 2]), ...NOTHING]);
    const { links } = await getArtistLinks("103962", "Cosmo (NY)");
    expect(links.soundcloudUrl).toBe("https://soundcloud.com/cosmobandz");
  });

  it("Cosmo (Italy) takes the Italian account, because its profile names RA's label and country", async () => {
    stub([ra(COSMO_IT).route, ["api-v2.soundcloud.com/search/users", () => ({ collection: [brooklyn, italy] })], ...tracks([1, 2]), ...NOTHING]);
    const { links, dossier } = await getArtistLinks("4421", "Cosmo");
    expect(links.soundcloudUrl).toBe("https://soundcloud.com/cosmo_slowmotion");
    expect(dossier?.account?.reasons).toEqual(expect.arrayContaining(["Its profile names Pacific Wizard Foundation", "Country matches Resident Advisor"]));
  });

  it("Cosmo (Italy) refuses Brooklyn's account when it is the only one: RA places him in Italy", async () => {
    // Fails before the dossier: with no biography and a country-level origin, nothing could contradict it.
    stub([ra(COSMO_IT).route, ["api-v2.soundcloud.com/search/users", () => ({ collection: [brooklyn] })], ...tracks([1]), ...NOTHING]);
    const { links } = await getArtistLinks("4421", "Cosmo");
    expect(links.soundcloudUser).toBeNull();
    expect(links.sets).toEqual([]);
  });

  it("does not hold a US-only name suffix against a Miami account", async () => {
    const gianna = { name: "Gianna (US)", contentUrl: "/dj/g", labels: [], biography: null };
    stub([ra(gianna).route, ["api-v2.soundcloud.com/search/users", () => ({ collection: [account(3, "Gianna", "gianna", { description: "Miami-based" })] })], ...tracks([3]), ...NOTHING]);
    const { links } = await getArtistLinks("173682", "Gianna (US)");
    expect(links.soundcloudUrl).toBe("https://soundcloud.com/gianna");
  });
});

describe("BUDGET: ten SoundCloud requests, and what was dropped to make room", () => {
  const manyTerms = {
    name: "H0l0",
    contentUrl: "/dj/holo",
    residentCountry: { name: "Germany", urlCode: "DE" },
    labels: [{ name: "Alpha Records" }, { name: "Beta Discs" }, { name: "Gamma Tapes" }, { name: "Delta Sounds" }],
    biography: null,
  };

  it("drops the plain bare-name search for a common name with four things to search beside it", async () => {
    // Two name spellings (h0l0, holo) cost two user searches: the budget is full.
    const calls = stub([ra(manyTerms).route, ...NOTHING]);
    await getArtistLinks("1", "H0l0");
    const log = scLog()!;
    expect(log.dropped).toEqual(["scoped-plain"]);
    expect(log.queries).toHaveLength(4);
    expect(log.requests).toBeLessThanOrEqual(SOUNDCLOUD_REQUEST_CAP);
    expect(scRequests(calls)).toBe(log.requests);
    const bare = calls.filter((u) => u.includes("search/tracks") && queryOf(u) === "H0l0");
    expect(bare.every((u) => u.includes("filter.duration=epic"))).toBe(true);
  });

  it("drops nothing, and spends the spare request on a fourth search, when the handle is known", async () => {
    const rest = ra({ ...manyTerms, soundcloud: "https://soundcloud.com/holo" });
    const calls = stub([
      rest.route,
      ["api-v2.soundcloud.com/resolve", () => ({ kind: "user", ...account(4, "Holo", "holo") })],
      ["api-v2.soundcloud.com/users/4/", () => ({ collection: [] })],
      ...NOTHING,
    ]);
    await getArtistLinks("1", "H0l0");
    expect(scLog()!.dropped).toEqual([]);
    expect(scLog()!.queries).toHaveLength(4);
    expect(scRequests(calls)).toBeLessThanOrEqual(SOUNDCLOUD_REQUEST_CAP);
  });

  it("never exceeds ten whatever is configured", async () => {
    const rest = ra({ ...manyTerms, soundcloud: "https://soundcloud.com/not-this-one" });
    const calls = stub([
      rest.route,
      ["api-v2.soundcloud.com/resolve", () => ({ kind: "user", ...account(4, "Some Label", "not-this-one") })],
      ["api-v2.soundcloud.com/search/users", () => ({ collection: [account(5, "Holo", "holo")] })],
      ["api-v2.soundcloud.com/users/", () => ({ collection: [] })],
      ...NOTHING,
    ]);
    await getArtistLinks("1", "H0l0");
    expect(scRequests(calls)).toBeLessThanOrEqual(SOUNDCLOUD_REQUEST_CAP);
  });
});

// ─── Persistence ────────────────────────────────────────────────────────────

describe("PERSISTENCE: what is kept, for how long, and when it is not", () => {
  it("retires a dossier by version, and by age according to how much RA gave", () => {
    const base = { version: DOSSIER_VERSION, complete: true, thin: false, builtAt: "2027-01-01T00:00:00.000Z" };
    const t0 = Date.parse(base.builtAt);
    expect(isDossierStale(base, t0 + DOSSIER_TTL_MS - 1)).toBe(false);
    expect(isDossierStale(base, t0 + DOSSIER_TTL_MS + 1)).toBe(true);
    expect(isDossierStale({ ...base, thin: true }, t0 + THIN_DOSSIER_TTL_MS + 1)).toBe(true);
    expect(isDossierStale({ ...base, complete: false }, t0 + INCOMPLETE_DOSSIER_TTL_MS + 1)).toBe(true);
    expect(isDossierStale({ ...base, version: DOSSIER_VERSION + 1 }, t0 + 1)).toBe(true);
    expect(isDossierStale({ ...base, builtAt: "not a date" })).toBe(true);
    expect(DOSSIER_TTL_MS).toBeGreaterThan(90 * 24 * 3_600_000); // longer than a resolved row's life
  });

  it("is versioned by a counter, not a date, so there is no date that could be in the future", () => {
    expect(Number.isInteger(DOSSIER_VERSION)).toBe(true);
    // The date constant that does exist (RESOLVER_EPOCH, bumped with this change) is already past.
    expect(Date.parse(RESOLVER_EPOCH)).toBeLessThan(Date.now());
    expect(Date.parse(RESOLVER_EPOCH)).toBeGreaterThan(Date.parse("2026-11-19T00:00:00Z"));
  });

  it("rebuilds and rewrites a stale dossier, and a different version", async () => {
    const old = { ...build("5", COSMO_IT), version: DOSSIER_VERSION - 1, builtAt: "2026-01-01T00:00:00.000Z" };
    db.state.dossiers.set("5", { complete: true, dossier: old });
    const rest = ra(COSMO_IT);
    stub([rest.route, ...NOTHING]);
    await getArtistLinks("5", "Cosmo");
    expect(rest.asked).toHaveLength(3);
    expect((db.state.dossiers.get("5")!.dossier as Dossier).version).toBe(DOSSIER_VERSION);
  });

  it("keeps working before migration 0008: nothing is stored, RA is asked each time, the answer still has a summary", async () => {
    db.state.present = false;
    const rest = ra(PENELOPE);
    stub([rest.route, ["api-v2.soundcloud.com/resolve", () => ({ kind: "user", ...account(1, "Penelope", "penelope_sound") })], ["api-v2.soundcloud.com/users/1/", () => ({ collection: [] })], ...NOTHING]);
    const first = await getArtistLinks("74814", "Penelope (2)");
    await getArtistLinks("74814", "Penelope (2)");
    expect(db.state.dossierWrites).toBe(0);
    expect(rest.asked).toHaveLength(6);
    expect(first.dossier?.basedIn).toBe("Lisbon");
    expect(db.state.linkWrites).toBeGreaterThan(0);
  });

  it("reports the store for /api/health: absent, then present with counts", async () => {
    db.state.present = false;
    expect(await dossierStoreStatus()).toMatchObject({ present: false, reachable: true, rows: null });
    db.state.present = true;
    db.state.dossiers.set("1", { complete: true, dossier: {} });
    db.state.dossiers.set("2", { complete: false, dossier: {} });
    expect(await dossierStoreStatus()).toMatchObject({ present: true, rows: 2, complete: 1, version: DOSSIER_VERSION });
  });

  it("does not store a dossier built while RA was failing, and leans on the old one", async () => {
    const old = { ...build("74814", PENELOPE), builtAt: "2026-01-01T00:00:00.000Z" };
    db.state.dossiers.set("74814", { complete: true, dossier: old });
    stub([ra(null, { status: 503 }).route, ...NOTHING]);
    const { degraded, dossier } = await getArtistLinks("74814", "Penelope (2)");
    expect(degraded).toBe(true);
    expect(db.state.dossierWrites).toBe(0);
    expect(db.state.linkWrites).toBe(0);
    expect(dossier?.basedIn).toBe("Lisbon");
    expect(dossier?.complete).toBe(false);
  });

  it("does not store a dossier at all when RA failed and nothing was known", async () => {
    stub([ra(null, { status: 503 }).route, ...NOTHING]);
    const { dossier } = await getArtistLinks("77", "Nobody");
    expect(db.state.dossierWrites).toBe(0);
    expect(dossier?.complete).toBe(false);
  });

  it("keeps a partly answered dossier as incomplete, for a day, and never over a complete one", async () => {
    // RA renamed a field: the group fails, the fields are asked one by one, and one is missing.
    const rest = ra(COSMO_IT);
    const broken: [string, Handler] = [
      "ra.co/graphql",
      (url, init) => ((JSON.parse(init?.body ?? "{}").query as string).includes("website") ? json({ errors: [{ message: 'Cannot query field "website"' }] }, 400) : (rest.route[1] as Handler)(url, init)),
    ];
    stub([broken, ...NOTHING]);
    await getArtistLinks("4421", "Cosmo");
    const stored = db.state.dossiers.get("4421")!;
    expect(stored.complete).toBe(false);
    expect((stored.dossier as Dossier).missing).toEqual(["website"]);
    // The labels and country that did arrive are in it.
    expect((stored.dossier as Dossier).based.map((p) => p.name)).toContain("Italy");

    db.state.dossiers.set("9", { complete: true, dossier: { v: "complete" } });
    stub([broken, ...NOTHING]);
    await getArtistLinks("9", "Cosmo");
    expect(db.state.dossiers.get("9")!.dossier).toEqual({ v: "complete" });
  });

  it("merges what is learned without letting it grow without bound", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ name: `Label number ${i}`, kind: "named" as const, source: "account" as const, confidence: "low" as const }));
    const merged = mergeLearned({ affiliations: items.slice(10), based: [] }, { affiliations: items.slice(0, 10), based: [] });
    expect(merged.affiliations).toHaveLength(12);
    expect(merged.affiliations[0]!.name).toBe("Label number 0");
  });

  it("never confirms an account from what an earlier resolve learned", () => {
    const d = build("1", COSMO_IT, [], { learned: { affiliations: [{ name: "Wrong Person Records", kind: "label", source: "account", confidence: "low" }], based: [] } });
    const ctx = contextFromDossier(d);
    expect(ctx.learned).toContain("Wrong Person Records");
    expect(ctx.evidence).not.toContain("Wrong Person Records");
    expect(ctx.affiliations).not.toContain("Wrong Person Records");
  });
});

// ─── Who may write ──────────────────────────────────────────────────────────

describe("WRITES: only when RA's own name for the id agrees with the request", () => {
  const route = (artist: Record<string, unknown> | null, status?: number) => {
    const rest = ra(artist, { status });
    stub([rest.route, ["api-v2.soundcloud.com/search/users", () => ({ collection: [account(2, "Cosmo", "cosmo_slowmotion", { country_code: "IT" })] })], ["api-v2.soundcloud.com/users/2/tracks", () => ({ collection: [track(20, "Cosmo live set")] })], ...NOTHING]);
    return rest;
  };

  it("persists when the names agree, whatever the case, accents or RA suffix", async () => {
    route(COSMO_IT);
    const out = await getArtistLinks("4421", "COSMO");
    expect(out.links.sets).toHaveLength(1);
    expect(db.state.linkWrites).toBe(1);
    expect(db.state.dossierWrites).toBeGreaterThan(0);
    expect(scLog()!.persist).toBe("yes");
  });

  it("answers but writes nothing when RA says the id belongs to someone else", async () => {
    route({ ...COSMO_IT, name: "Someone Else (2)" });
    const out = await getArtistLinks("4421", "Cosmo");
    expect(out.links.sets).toHaveLength(1);
    expect(out.degraded).toBe(false);
    expect(db.state.linkWrites).toBe(0);
    expect(db.state.dossierWrites).toBe(0);
    expect(scLog()!.persist).toBe("no (differs)");
  });

  it("writes nothing when RA cannot be asked", async () => {
    route(null, 503);
    await getArtistLinks("4421", "Cosmo");
    expect(db.state.linkWrites).toBe(0);
    expect(db.state.dossierWrites).toBe(0);
    expect(scLog()!.persist).toBe("no (unavailable)");
  });

  it("writes nothing for an id RA does not know", async () => {
    route(null);
    await getArtistLinks("999999999", "Cosmo");
    expect(db.state.linkWrites).toBe(0);
    expect(db.state.dossierWrites).toBe(0);
    expect(scLog()!.persist).toBe("no (unknown-id)");
  });

  it("does not need a request of its own: the name rides in the first of the three", async () => {
    const rest = route(COSMO_IT);
    await getArtistLinks("4421", "Cosmo");
    expect(rest.asked).toHaveLength(3);
    expect(rest.asked[0]!.startsWith("name ")).toBe(true);
  });

  it("is the matcher's notion of the same name, and two disambiguated namesakes are two people", () => {
    expect(sameArtistName("Penelope", "Penelope (2)")).toBe(true);
    expect(sameArtistName("penelope (2)", "Penelope (2)")).toBe(true);
    expect(sameArtistName("Björk", "Bjork")).toBe(true);
    expect(sameArtistName("H0l0", "Holo")).toBe(true);
    expect(sameArtistName("Cosmo (NY)", "Cosmo (IT)")).toBe(false);
    expect(sameArtistName("Hugo (US)", "Hugo C")).toBe(false);
    expect(sameArtistName("", "Cosmo")).toBe(false);
    expect(persistVerdict("Cosmo", { name: null }, "ok").persist).toBe(false);
  });
});

// ─── The edge ───────────────────────────────────────────────────────────────

describe("EDGE: the rules version is part of the cache key", () => {
  it("accepts the current one, tolerates an old client, and refuses anything else", () => {
    // `src` cannot import from `api`, so the client keeps its own copy.
    expect(CLIENT_RULES_VERSION).toBe(ARTIST_RULES_VERSION);
    expect(checkRulesVersion(ARTIST_RULES_VERSION)).toBe("current");
    expect(checkRulesVersion(null)).toBe("absent");
    // An older number is a phone still running last week's copy of the app:
    // answered, with a short edge lifetime, never refused.
    expect(checkRulesVersion("3")).toBe("absent");
    expect(checkRulesVersion("1")).toBe("absent");
    // Anything this build could never have issued is refused, so the
    // parameter cannot mint cache keys.
    expect(checkRulesVersion("5")).toBe("wrong");
    expect(checkRulesVersion("03")).toBe("wrong");
    expect(checkRulesVersion("0")).toBe("wrong");
    expect(checkRulesVersion("99999")).toBe("wrong");
    expect(checkRulesVersion("")).toBe("wrong");
    expect(checkRulesVersion(`${ARTIST_RULES_VERSION}x`)).toBe("wrong");
  });

  it("is a short token, so the URL stays readable", () => {
    expect(ARTIST_RULES_VERSION).toMatch(/^[a-z0-9]{1,4}$/);
  });
});
