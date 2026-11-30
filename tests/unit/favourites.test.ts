import { describe, expect, it } from "vitest";
import {
  FAVOURITES_KEY,
  MAX_PER_KIND,
  addFavourite,
  artistFavourite,
  countFavourites,
  emptyDoc,
  eventFavourite,
  exportFavourites,
  favouriteToEvent,
  favouriteToSet,
  hasFavourite,
  importFavourites,
  listFavourites,
  parseDoc,
  readFavourites,
  removeFavourite,
  setFavourite,
  toggleFavourite,
  venueFavourite,
  writeFavourites,
} from "../../src/lib/favourites";
import type { ArtistSet } from "../../src/types/artist";
import type { Event } from "../../src/types/event";

const EVENT: Event = {
  id: "e1",
  title: "Theo Parrish All Day",
  date: "2026-11-29T00:00:00.000",
  startTime: "2026-11-29T21:00:00.000",
  endTime: "2026-11-30T04:00:00.000",
  url: "https://ra.co/events/1",
  imageUrl: "https://images.ra.co/a.jpg",
  venue: { id: "v1", name: "Nowadays", area: "Queens" },
  artists: [
    { id: "a1", name: "Theo Parrish" },
    { id: "a2", name: "Objekt" },
  ],
  attending: 120,
  isPick: true,
  pickBlurb: "x",
};

const SET: ArtistSet = {
  provider: "soundcloud",
  id: "s1",
  title: "Boiler Room",
  url: "https://soundcloud.com/x/boiler",
  embedUrl: "https://w.soundcloud.com/player/?url=x",
  duration: 3600,
  plays: 10,
  createdAt: null,
  artwork: "https://i1.sndcdn.com/a.jpg",
};

/** A localStorage stand-in that can be told to fail. */
function fakeStorage(initial?: string, fail = false) {
  let value = initial;
  return {
    getItem: () => {
      if (fail) throw new Error("denied");
      return value ?? null;
    },
    setItem: (_k: string, next: string) => {
      if (fail) throw new Error("quota");
      value = next;
    },
    peek: () => value,
  };
}

describe("add, has, remove, toggle", () => {
  it("stars an event and finds it again by id", () => {
    const doc = addFavourite(emptyDoc(), "events", eventFavourite(EVENT), 100);
    expect(hasFavourite(doc, "events", { id: "e1" })).toBe(true);
    expect(hasFavourite(doc, "events", { id: "e2" })).toBe(false);
    expect(listFavourites(doc, "events")[0]).toMatchObject({
      id: "e1",
      title: "Theo Parrish All Day",
      date: "2026-11-29",
      venueName: "Nowadays",
      venueId: "v1",
      savedAt: 100,
    });
  });

  it("does not change the document it was given", () => {
    const before = emptyDoc();
    addFavourite(before, "events", eventFavourite(EVENT), 1);
    expect(countFavourites(before)).toBe(0);
  });

  it("starring something already starred keeps the first star", () => {
    const one = addFavourite(emptyDoc(), "artists", { id: "a1", name: "Objekt" }, 100);
    const two = addFavourite(one, "artists", { id: "a1", name: "Objekt" }, 900);
    expect(two).toBe(one);
    expect(listFavourites(two, "artists")[0]!.savedAt).toBe(100);
  });

  it("toggles on and off", () => {
    const on = toggleFavourite(emptyDoc(), "artists", artistFavourite({ id: "a1", name: "Objekt" }), 5);
    expect(hasFavourite(on, "artists", { id: "a1" })).toBe(true);
    const off = toggleFavourite(on, "artists", artistFavourite({ id: "a1", name: "Objekt" }), 6);
    expect(hasFavourite(off, "artists", { id: "a1" })).toBe(false);
    expect(countFavourites(off)).toBe(0);
  });

  it("removing what is not there is a no-op", () => {
    const doc = emptyDoc();
    expect(removeFavourite(doc, "venues", { id: "nope" })).toBe(doc);
  });

  it("an artist with no id is identified by name, folded for case and spacing", () => {
    const doc = addFavourite(emptyDoc(), "artists", { id: "", name: "Theo Parrish" }, 1);
    expect(hasFavourite(doc, "artists", { id: "", name: "theo  PARRISH" })).toBe(true);
    expect(hasFavourite(doc, "artists", { id: "", name: "Objekt" })).toBe(false);
  });

  it("a venue starred by name is found from the same venue with an id", () => {
    const doc = addFavourite(emptyDoc(), "venues", venueFavourite({ id: null, name: "Nowadays" }), 1);
    expect(hasFavourite(doc, "venues", { id: "v1", name: "NOWADAYS" })).toBe(true);
    const off = removeFavourite(doc, "venues", { id: "v1", name: "Nowadays" });
    expect(countFavourites(off)).toBe(0);
  });

  it("two venues with one name and different ids are two venues (RA reuses names)", () => {
    const doc = addFavourite(emptyDoc(), "venues", venueFavourite({ id: "v1", name: "The Loft" }), 1);
    expect(hasFavourite(doc, "venues", { id: "v1", name: "The Loft" })).toBe(true);
    expect(hasFavourite(doc, "venues", { id: "v2", name: "The Loft" })).toBe(false);
    expect(hasFavourite(doc, "venues", { id: "v2", name: "Elsewhere" })).toBe(false);
  });

  it("a set is identified by provider and id", () => {
    const doc = addFavourite(emptyDoc(), "sets", setFavourite(SET, { id: "a1", name: "Objekt" }), 1);
    expect(hasFavourite(doc, "sets", { provider: "soundcloud", id: "s1" })).toBe(true);
    expect(hasFavourite(doc, "sets", { provider: "mixcloud", id: "s1" })).toBe(false);
    expect(listFavourites(doc, "sets")[0]).toMatchObject({ artistName: "Objekt", artistId: "a1" });
  });

  it("lists most recently starred first", () => {
    let doc = addFavourite(emptyDoc(), "artists", { id: "a", name: "A" }, 1);
    doc = addFavourite(doc, "artists", { id: "b", name: "B" }, 3);
    doc = addFavourite(doc, "artists", { id: "c", name: "C" }, 2);
    expect(listFavourites(doc, "artists").map((a) => a.name)).toEqual(["B", "C", "A"]);
  });

  it("an id called __proto__ is a key, not a prototype", () => {
    const doc = addFavourite(emptyDoc(), "events", { ...eventFavourite(EVENT), id: "__proto__" }, 1);
    expect(hasFavourite(doc, "events", { id: "__proto__" })).toBe(true);
    expect(({} as Record<string, unknown>).title).toBeUndefined();
  });
});

describe("the cap", () => {
  it("keeps 500 per kind and drops the oldest", () => {
    let doc = emptyDoc();
    for (let i = 0; i < MAX_PER_KIND + 5; i += 1) {
      doc = addFavourite(doc, "artists", { id: `a${i}`, name: `Artist ${i}` }, 1000 + i);
    }
    expect(listFavourites(doc, "artists")).toHaveLength(MAX_PER_KIND);
    expect(hasFavourite(doc, "artists", { id: "a0" })).toBe(false);
    expect(hasFavourite(doc, "artists", { id: "a4" })).toBe(false);
    expect(hasFavourite(doc, "artists", { id: "a5" })).toBe(true);
    expect(hasFavourite(doc, "artists", { id: `a${MAX_PER_KIND + 4}` })).toBe(true);
  });

  it("a cap on one kind leaves the others alone", () => {
    let doc = addFavourite(emptyDoc(), "venues", { id: "v", name: "Nowadays" }, 1);
    for (let i = 0; i < MAX_PER_KIND + 1; i += 1) doc = addFavourite(doc, "artists", { id: `a${i}`, name: `A${i}` }, 10 + i);
    expect(hasFavourite(doc, "venues", { id: "v" })).toBe(true);
  });
});

describe("reading what storage holds", () => {
  it("round-trips through storage", () => {
    const store = fakeStorage();
    let doc = addFavourite(emptyDoc(), "events", eventFavourite(EVENT), 7);
    doc = addFavourite(doc, "sets", setFavourite(SET, null), 8);
    expect(writeFavourites(store, doc)).toBe(true);
    const back = readFavourites(store);
    expect(listFavourites(back, "events")[0]).toMatchObject({ id: "e1", savedAt: 7 });
    expect(listFavourites(back, "sets")[0]).toMatchObject({ id: "s1", artistName: null });
    expect(JSON.parse(store.peek()!).v).toBe(1);
  });

  it("an empty or missing store is an empty document", () => {
    expect(countFavourites(readFavourites(fakeStorage()))).toBe(0);
    expect(countFavourites(readFavourites(null))).toBe(0);
  });

  it("text that is not JSON is ignored, never thrown on", () => {
    expect(countFavourites(readFavourites(fakeStorage("{not json")))).toBe(0);
  });

  it("a foreign document is ignored", () => {
    for (const foreign of ['"hello"', "[1,2]", "null", "42", '{"events":{}}', '{"v":2,"events":{}}', '{"v":"1"}']) {
      expect(countFavourites(readFavourites(fakeStorage(foreign)))).toBe(0);
    }
  });

  it("a storage that throws on read is an empty document", () => {
    expect(countFavourites(readFavourites(fakeStorage("x", true)))).toBe(0);
  });

  it("a storage that refuses a write says so", () => {
    expect(writeFavourites(fakeStorage(undefined, true), emptyDoc())).toBe(false);
    expect(writeFavourites(null, emptyDoc())).toBe(false);
  });

  it("keeps the good entries and drops the bad ones in the same document", () => {
    const raw = {
      v: 1,
      events: {
        good: eventFavourite(EVENT),
        noTitle: { ...eventFavourite(EVENT), id: "e2", title: "" },
        badDate: { ...eventFavourite(EVENT), id: "e3", date: "tomorrow" },
        notObject: 7,
      },
      artists: { x: { id: "a1", name: "Objekt", savedAt: 5 }, y: { id: "a2" }, z: "Objekt" },
      venues: "nope",
      sets: {},
    };
    const doc = parseDoc(raw)!;
    expect(listFavourites(doc, "events").map((e) => e.id)).toEqual(["e1"]);
    expect(listFavourites(doc, "artists").map((a) => a.name)).toEqual(["Objekt"]);
    expect(countFavourites(doc)).toBe(2);
  });

  it("refuses any URL that is not https, so an imported entry cannot become a script link", () => {
    const evil = {
      v: 1,
      events: {
        a: { ...eventFavourite(EVENT), url: "javascript:alert(1)" },
        b: { ...eventFavourite(EVENT), id: "e2", url: "http://ra.co/events/2" },
        c: { ...eventFavourite(EVENT), id: "e3", imageUrl: "javascript:alert(1)" },
      },
      sets: {
        s: { ...setFavourite(SET, null), url: "data:text/html,x" },
        t: { ...setFavourite(SET, null), id: "s2", embedUrl: "javascript:alert(1)" },
        u: { ...setFavourite(SET, null), id: "s3", artwork: "http://x/y.jpg" },
      },
    };
    const doc = parseDoc(evil)!;
    expect(listFavourites(doc, "events").map((e) => e.id)).toEqual(["e3"]);
    expect(listFavourites(doc, "events")[0]!.imageUrl).toBeNull();
    expect(listFavourites(doc, "sets").map((s) => s.id)).toEqual(["s3"]);
    expect(listFavourites(doc, "sets")[0]!.artwork).toBeNull();
  });

  it("re-keys entries from their content, not from the key they arrived under", () => {
    const doc = parseDoc({ v: 1, artists: { "someone-elses-id": { id: "a1", name: "Objekt", savedAt: 1 } } })!;
    expect(hasFavourite(doc, "artists", { id: "a1" })).toBe(true);
    expect(hasFavourite(doc, "artists", { id: "someone-elses-id" })).toBe(false);
  });

  it("clamps a long lineup and a silly timestamp", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `${i}`, name: `DJ ${i}` }));
    const doc = parseDoc({ v: 1, events: { x: { ...eventFavourite(EVENT), artists: many, savedAt: "yesterday" } } })!;
    const [event] = listFavourites(doc, "events");
    expect(event!.artists).toHaveLength(30);
    expect(event!.savedAt).toBe(0);
  });
});

describe("converting back to what the app shows", () => {
  it("a starred event becomes an event the sheet can open", () => {
    const doc = addFavourite(emptyDoc(), "events", eventFavourite(EVENT), 1);
    const event = favouriteToEvent(listFavourites(doc, "events")[0]!);
    expect(event).toMatchObject({
      id: "e1",
      title: "Theo Parrish All Day",
      url: "https://ra.co/events/1",
      venue: { id: "v1", name: "Nowadays", area: "Queens" },
      attending: 0,
      isPick: false,
    });
    expect(event.date.slice(0, 10)).toBe("2026-11-29");
    expect(event.artists.map((a) => a.name)).toEqual(["Theo Parrish", "Objekt"]);
  });

  it("a starred set becomes a set the player can load", () => {
    const doc = addFavourite(emptyDoc(), "sets", setFavourite(SET, null), 1);
    const set = favouriteToSet(listFavourites(doc, "sets")[0]!);
    expect(set).toMatchObject({ provider: "soundcloud", id: "s1", url: SET.url, embedUrl: SET.embedUrl, plays: null });
  });
});

describe("export and import", () => {
  it("exports versioned JSON", () => {
    const doc = addFavourite(emptyDoc(), "venues", { id: "v1", name: "Nowadays" }, 1);
    const parsed = JSON.parse(exportFavourites(doc));
    expect(parsed.v).toBe(1);
    expect(Object.values(parsed.venues)).toHaveLength(1);
  });

  it("imports its own export into an empty document", () => {
    let doc = addFavourite(emptyDoc(), "events", eventFavourite(EVENT), 1);
    doc = addFavourite(doc, "artists", { id: "a1", name: "Objekt" }, 2);
    doc = addFavourite(doc, "sets", setFavourite(SET, { id: "a1", name: "Objekt" }), 3);
    doc = addFavourite(doc, "venues", { id: "v1", name: "Nowadays" }, 4);
    const result = importFavourites(emptyDoc(), exportFavourites(doc));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.added).toBe(4);
    expect(exportFavourites(result.doc)).toBe(exportFavourites(doc));
  });

  it("merges rather than replaces, and the newer star wins", () => {
    const mine = addFavourite(addFavourite(emptyDoc(), "artists", { id: "a1", name: "Objekt" }, 10), "artists", { id: "a2", name: "Mine only" }, 11);
    const theirs = addFavourite(addFavourite(emptyDoc(), "artists", { id: "a1", name: "Objekt (new)" }, 50), "artists", { id: "a3", name: "Theirs only" }, 12);
    const result = importFavourites(mine, exportFavourites(theirs));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.added).toBe(1);
    expect(listFavourites(result.doc, "artists").map((a) => a.name).sort()).toEqual(["Mine only", "Objekt (new)", "Theirs only"]);
  });

  it("says why when the text is not a favourites file", () => {
    for (const bad of ["", "hello", "[]", '{"v":1', '{"a":1}']) {
      const result = importFavourites(emptyDoc(), bad);
      expect(result.ok).toBe(false);
    }
    const newer = importFavourites(emptyDoc(), '{"v":2,"events":{}}');
    expect(newer).toEqual({ ok: false, error: expect.stringContaining("newer") });
  });

  it("an import cannot push a kind past the cap", () => {
    const big: Record<string, unknown> = {};
    for (let i = 0; i < MAX_PER_KIND + 20; i += 1) big[`a${i}`] = { id: `a${i}`, name: `A${i}`, savedAt: i + 1 };
    const result = importFavourites(emptyDoc(), JSON.stringify({ v: 1, artists: big }));
    expect(result.ok && listFavourites(result.doc, "artists")).toHaveLength(MAX_PER_KIND);
  });
});

it("the storage key is the one the brief names", () => {
  expect(FAVOURITES_KEY).toBe("ra-nyc:favourites");
});
