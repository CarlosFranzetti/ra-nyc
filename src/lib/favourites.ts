/**
 * Favourites: what a listener has starred, kept on the phone and nowhere else.
 *
 * Four kinds of thing can be starred — an event, a DJ, a venue and a set — and
 * the whole lot is one small JSON document in localStorage, `ra-nyc:favourites`:
 *
 *     { v: 1, events: {...}, artists: {...}, venues: {...}, sets: {...} }
 *
 * ## Why it looks like this
 *
 * - **Versioned.** `v` is the shape of the document. A later sign-in sync will
 *   want to adopt it, and a document it cannot read must be recognised as such
 *   rather than guessed at: anything but `v: 1` is ignored, never "repaired".
 * - **Self-contained entries.** Each one holds what is needed to show the thing
 *   again with no request: a favourite event carries its title, night, venue,
 *   lineup and RA link, so the Favourites view opens in a tunnel; a set carries
 *   its provider and URL so "Open in SoundCloud" is a plain link.
 * - **Validated on read.** localStorage is shared with other tabs, older builds
 *   and the owner's hands (there is an import box), so its contents are input.
 *   A document that is not JSON, not an object or from another version is
 *   treated as empty; a bad entry inside a good document is dropped on its own.
 *   Every URL must be `https:` — an entry is rendered as a link, and a
 *   `javascript:` URL in an imported file must never become a clickable one.
 * - **Capped.** 500 per kind, oldest dropped. Nobody stars 500 DJs, and a
 *   document that can grow without bound is a localStorage quota error waiting
 *   for the one phone that hits it.
 * - **Nothing leaves the device.** No function here sends anything anywhere,
 *   and none of them is called from analytics: favourite names and ids are
 *   private to the phone.
 *
 * The functions are pure over a document (`addFavourite` returns a new one), so
 * every rule is a unit test. The only impure part is the small store at the
 * bottom, which `useFavourites` subscribes to.
 */
import { normaliseVenueName } from "@/lib/venueLookup";
import type { ArtistSet, SetProvider } from "@/types/artist";
import type { Artist, Event } from "@/types/event";

export const FAVOURITES_KEY = "ra-nyc:favourites";
export const FAVOURITES_VERSION = 1;
/** Per kind. Past it the oldest are dropped. */
export const MAX_PER_KIND = 500;

export type FavouriteKind = "events" | "artists" | "venues" | "sets";
export const FAVOURITE_KINDS: readonly FavouriteKind[] = ["events", "artists", "venues", "sets"];

export interface FavEvent {
  id: string;
  title: string;
  /** The night, `yyyy-MM-dd`. */
  date: string;
  /** RA's listed start, as RA wrote it. May be empty. */
  startTime: string;
  endTime: string;
  /** The RA page. https only. */
  url: string;
  imageUrl: string | null;
  venueId: string | null;
  venueName: string;
  venueArea: string;
  artists: Artist[];
  savedAt: number;
}

export interface FavArtist {
  /** RA's artist id; empty when RA gave none (the name is then the identity). */
  id: string;
  name: string;
  savedAt: number;
}

export interface FavVenue {
  id: string | null;
  name: string;
  savedAt: number;
}

export interface FavSet {
  provider: SetProvider;
  id: string;
  title: string;
  /** The set's own page, for "Open in SoundCloud". https only. */
  url: string;
  /** What the player loads. https or empty. */
  embedUrl: string;
  artistName: string | null;
  artistId: string | null;
  duration: number | null;
  artwork: string | null;
  savedAt: number;
}

export interface KindMap {
  events: FavEvent;
  artists: FavArtist;
  venues: FavVenue;
  sets: FavSet;
}

type Bag<T> = Record<string, T>;

export interface FavouritesDoc {
  v: typeof FAVOURITES_VERSION;
  events: Bag<FavEvent>;
  artists: Bag<FavArtist>;
  venues: Bag<FavVenue>;
  sets: Bag<FavSet>;
}

/** What `addFavourite` takes: an entry without its timestamp. */
export type FavouriteInput<K extends FavouriteKind> = Omit<KindMap[K], "savedAt">;

/**
 * A record with no prototype, so an id of "__proto__" or "constructor" is just
 * a key. Every bag in a document is made here.
 */
function bag<T>(): Bag<T> {
  return Object.create(null) as Bag<T>;
}

export function emptyDoc(): FavouritesDoc {
  return { v: FAVOURITES_VERSION, events: bag(), artists: bag(), venues: bag(), sets: bag() };
}

// ─── keys ───────────────────────────────────────────────────────────────────

const nameKey = (name: string) => `n:${normaliseVenueName(name)}`;

/**
 * The keys an entry may be stored under, best first.
 *
 * An id is the identity when there is one; a name is the identity when there is
 * not, and also the fallback for lookup — a venue starred from the map (which
 * has no RA id for some places) must still be found from the event sheet, which
 * does.
 */
function keysFor(kind: FavouriteKind, ref: { id?: string | null; name?: string | null; provider?: string }): string[] {
  const out: string[] = [];
  if (kind === "events") {
    if (ref.id) out.push(ref.id);
  } else if (kind === "sets") {
    if (ref.provider && ref.id) out.push(`${ref.provider}:${ref.id}`);
  } else {
    if (ref.id) out.push(ref.id);
    if (ref.name && normaliseVenueName(ref.name)) out.push(nameKey(ref.name));
  }
  return out;
}

/** The one key a new entry is stored under. */
function primaryKey(kind: FavouriteKind, entry: { id?: string | null; name?: string | null; provider?: string }): string | null {
  return keysFor(kind, entry)[0] ?? null;
}

/** A reference to something that may be starred: enough to find it. */
export interface FavouriteRef {
  id?: string | null;
  name?: string | null;
  provider?: string;
}

function findKey(doc: FavouritesDoc, kind: FavouriteKind, ref: FavouriteRef): string | null {
  const entries = doc[kind] as Bag<unknown>;
  for (const key of keysFor(kind, ref)) {
    if (key in entries) return key;
  }
  return null;
}

// ─── operations (pure) ──────────────────────────────────────────────────────

export function hasFavourite(doc: FavouritesDoc, kind: FavouriteKind, ref: FavouriteRef): boolean {
  return findKey(doc, kind, ref) !== null;
}

function cap<T extends { savedAt: number }>(entries: Bag<T>): Bag<T> {
  const keys = Object.keys(entries);
  if (keys.length <= MAX_PER_KIND) return entries;
  const keep = keys
    .sort((a, b) => entries[b]!.savedAt - entries[a]!.savedAt)
    .slice(0, MAX_PER_KIND);
  const out = bag<T>();
  for (const key of keep) out[key] = entries[key]!;
  return out;
}

/** Stars something. Starring what is already starred leaves it where it was. */
export function addFavourite<K extends FavouriteKind>(
  doc: FavouritesDoc,
  kind: K,
  input: FavouriteInput<K>,
  now: number = Date.now(),
): FavouritesDoc {
  const key = primaryKey(kind, input as FavouriteRef);
  if (!key) return doc;
  if (findKey(doc, kind, input as FavouriteRef)) return doc;
  const entries = { ...(doc[kind] as Bag<unknown>) } as Bag<{ savedAt: number }>;
  entries[key] = { ...(input as object), savedAt: now } as { savedAt: number };
  return { ...doc, [kind]: cap(entries) };
}

export function removeFavourite(doc: FavouritesDoc, kind: FavouriteKind, ref: FavouriteRef): FavouritesDoc {
  const entries = doc[kind] as Bag<unknown>;
  const drop = keysFor(kind, ref).filter((key) => key in entries);
  if (drop.length === 0) return doc;
  const next = { ...entries };
  for (const key of drop) delete next[key];
  return { ...doc, [kind]: next };
}

export function toggleFavourite<K extends FavouriteKind>(
  doc: FavouritesDoc,
  kind: K,
  input: FavouriteInput<K>,
  now: number = Date.now(),
): FavouritesDoc {
  return hasFavourite(doc, kind, input as FavouriteRef)
    ? removeFavourite(doc, kind, input as FavouriteRef)
    : addFavourite(doc, kind, input, now);
}

/** Most recently starred first. */
export function listFavourites<K extends FavouriteKind>(doc: FavouritesDoc, kind: K): KindMap[K][] {
  const entries = doc[kind] as Bag<KindMap[K]>;
  return Object.keys(entries)
    .map((key) => entries[key]!)
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function countFavourites(doc: FavouritesDoc): number {
  return FAVOURITE_KINDS.reduce((sum, kind) => sum + Object.keys(doc[kind]).length, 0);
}

// ─── building entries from what the app already holds ───────────────────────

export function eventFavourite(event: Event): FavouriteInput<"events"> {
  return {
    id: event.id,
    title: event.title,
    date: event.date.slice(0, 10),
    startTime: event.startTime ?? "",
    endTime: event.endTime ?? "",
    url: event.url,
    imageUrl: event.imageUrl,
    venueId: event.venue.id,
    venueName: event.venue.name,
    venueArea: event.venue.area ?? "",
    artists: event.artists.slice(0, MAX_ARTISTS_PER_EVENT).map((a) => ({ id: a.id, name: a.name })),
  };
}

export function artistFavourite(artist: Artist): FavouriteInput<"artists"> {
  return { id: artist.id ?? "", name: artist.name };
}

export function venueFavourite(venue: { id?: string | null; name: string }): FavouriteInput<"venues"> {
  return { id: venue.id ?? null, name: venue.name };
}

export function setFavourite(set: ArtistSet, artist: Artist | null): FavouriteInput<"sets"> {
  return {
    provider: set.provider,
    id: set.id,
    title: set.title,
    url: set.url,
    embedUrl: set.embedUrl,
    artistName: artist?.name ?? null,
    artistId: artist?.id || null,
    duration: set.duration,
    artwork: set.artwork,
  };
}

/** A starred event as the sheet wants it. What was not kept (head count, pick) is left blank. */
export function favouriteToEvent(fav: FavEvent): Event {
  return {
    id: fav.id,
    title: fav.title,
    date: `${fav.date}T00:00:00.000`,
    startTime: fav.startTime,
    endTime: fav.endTime,
    url: fav.url,
    imageUrl: fav.imageUrl,
    venue: { id: fav.venueId, name: fav.venueName, area: fav.venueArea },
    artists: fav.artists,
    attending: 0,
    isPick: false,
    pickBlurb: null,
  };
}

/** A starred set as the player wants it. */
export function favouriteToSet(fav: FavSet): ArtistSet {
  return {
    provider: fav.provider,
    id: fav.id,
    title: fav.title,
    url: fav.url,
    embedUrl: fav.embedUrl,
    duration: fav.duration,
    plays: null,
    createdAt: null,
    artwork: fav.artwork,
  };
}

const MAX_ARTISTS_PER_EVENT = 30;

// ─── validation ─────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function text(value: unknown, max = 300): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return clean && clean.length <= max ? clean : null;
}

/** Only https. An entry becomes a link, and a link must not be able to run script. */
function httpsUrl(value: unknown): string | null {
  const raw = text(value, 2000);
  if (!raw) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

function stamp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

const PROVIDERS: readonly SetProvider[] = ["soundcloud", "mixcloud", "archive"];

function readArtists(value: unknown): Artist[] {
  if (!Array.isArray(value)) return [];
  const out: Artist[] = [];
  for (const item of value.slice(0, MAX_ARTISTS_PER_EVENT)) {
    if (!isRecord(item)) continue;
    const name = text(item.name);
    if (!name) continue;
    out.push({ id: typeof item.id === "string" ? item.id.slice(0, 40) : "", name });
  }
  return out;
}

function readEvent(raw: unknown): FavEvent | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id, 80);
  const title = text(raw.title);
  const url = httpsUrl(raw.url);
  const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
  const venueName = text(raw.venueName);
  if (!id || !title || !url || !date || !venueName) return null;
  return {
    id,
    title,
    date,
    startTime: typeof raw.startTime === "string" ? raw.startTime.slice(0, 40) : "",
    endTime: typeof raw.endTime === "string" ? raw.endTime.slice(0, 40) : "",
    url,
    imageUrl: httpsUrl(raw.imageUrl),
    venueId: text(raw.venueId, 80),
    venueName,
    venueArea: typeof raw.venueArea === "string" ? raw.venueArea.slice(0, 80) : "",
    artists: readArtists(raw.artists),
    savedAt: stamp(raw.savedAt),
  };
}

function readArtist(raw: unknown): FavArtist | null {
  if (!isRecord(raw)) return null;
  const name = text(raw.name);
  if (!name) return null;
  return { id: typeof raw.id === "string" ? raw.id.slice(0, 40) : "", name, savedAt: stamp(raw.savedAt) };
}

function readVenue(raw: unknown): FavVenue | null {
  if (!isRecord(raw)) return null;
  const name = text(raw.name);
  if (!name) return null;
  return { id: text(raw.id, 80), name, savedAt: stamp(raw.savedAt) };
}

function readSet(raw: unknown): FavSet | null {
  if (!isRecord(raw)) return null;
  const provider = PROVIDERS.find((p) => p === raw.provider);
  const id = text(raw.id, 200);
  const title = text(raw.title);
  const url = httpsUrl(raw.url);
  if (!provider || !id || !title || !url) return null;
  const embedUrl = raw.embedUrl === "" ? "" : httpsUrl(raw.embedUrl);
  if (embedUrl === null) return null;
  return {
    provider,
    id,
    title,
    url,
    embedUrl,
    artistName: text(raw.artistName),
    artistId: text(raw.artistId, 80),
    duration: typeof raw.duration === "number" && Number.isFinite(raw.duration) && raw.duration > 0 ? raw.duration : null,
    artwork: httpsUrl(raw.artwork),
    savedAt: stamp(raw.savedAt),
  };
}

const READERS: { [K in FavouriteKind]: (raw: unknown) => KindMap[K] | null } = {
  events: readEvent,
  artists: readArtist,
  venues: readVenue,
  sets: readSet,
};

/**
 * A document from anywhere, made safe. Null when it is not one of ours.
 *
 * Entries are re-keyed from their own validated content rather than trusting
 * the keys they arrived under, so a document cannot smuggle an entry in under
 * somebody else's id.
 */
export function parseDoc(raw: unknown): FavouritesDoc | null {
  if (!isRecord(raw) || raw.v !== FAVOURITES_VERSION) return null;
  const doc = emptyDoc();
  for (const kind of FAVOURITE_KINDS) {
    const source = raw[kind];
    if (!isRecord(source)) continue;
    const target = doc[kind] as Bag<{ savedAt: number }>;
    for (const entry of Object.values(source)) {
      const read = READERS[kind](entry);
      if (!read) continue;
      const key = primaryKey(kind, read as FavouriteRef);
      if (key) target[key] = read as { savedAt: number };
    }
    doc[kind] = cap(target) as never;
  }
  return doc;
}

// ─── storage ────────────────────────────────────────────────────────────────

type ReadStorage = Pick<Storage, "getItem"> | null | undefined;
type WriteStorage = Pick<Storage, "setItem"> | null | undefined;

/** Reads the saved document. Anything wrong with it is an empty one. */
export function readFavourites(storage: ReadStorage): FavouritesDoc {
  try {
    const raw = storage?.getItem(FAVOURITES_KEY);
    if (!raw) return emptyDoc();
    return parseDoc(JSON.parse(raw)) ?? emptyDoc();
  } catch {
    return emptyDoc();
  }
}

/** Writes it. False when the device would not take it (private mode, quota). */
export function writeFavourites(storage: WriteStorage, doc: FavouritesDoc): boolean {
  try {
    if (!storage) return false;
    storage.setItem(FAVOURITES_KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

// ─── export and import ──────────────────────────────────────────────────────

/** The document as text a person can save or paste. */
export function exportFavourites(doc: FavouritesDoc): string {
  return JSON.stringify(doc, null, 2);
}

export type ImportResult =
  | { ok: true; doc: FavouritesDoc; added: number }
  | { ok: false; error: string };

/**
 * Merges exported text into a document. Nothing already starred is lost; where
 * both sides have an entry the more recent star wins.
 */
export function importFavourites(doc: FavouritesDoc, input: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return { ok: false, error: "That is not a favourites file: it is not readable text." };
  }
  if (isRecord(parsed) && typeof parsed.v === "number" && parsed.v > FAVOURITES_VERSION) {
    return { ok: false, error: "That file comes from a newer version of the app." };
  }
  const incoming = parseDoc(parsed);
  if (!incoming) return { ok: false, error: "That is not a favourites file from this app." };

  const before = countFavourites(doc);
  const merged = emptyDoc();
  for (const kind of FAVOURITE_KINDS) {
    const target = merged[kind] as Bag<{ savedAt: number }>;
    const a = doc[kind] as Bag<{ savedAt: number }>;
    const b = incoming[kind] as Bag<{ savedAt: number }>;
    for (const key of Object.keys(a)) target[key] = a[key]!;
    for (const key of Object.keys(b)) {
      const mine = target[key];
      if (!mine || b[key]!.savedAt > mine.savedAt) target[key] = b[key]!;
    }
    merged[kind] = cap(target) as never;
  }
  return { ok: true, doc: merged, added: Math.max(0, countFavourites(merged) - before) };
}

// ─── the store the hook subscribes to ───────────────────────────────────────

let current: FavouritesDoc | null = null;
let writeFailed = false;
const listeners = new Set<() => void>();
let watching = false;

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function emit() {
  for (const listener of listeners) listener();
}

/** The current document. The same object until something changes. */
export function getFavourites(): FavouritesDoc {
  if (!current) current = readFavourites(browserStorage());
  return current;
}

/** True when the last save did not reach the device's storage. */
export function favouritesNotSaved(): boolean {
  return writeFailed;
}

/** Replaces the document, saves it and tells every subscriber. */
export function setFavourites(next: FavouritesDoc): void {
  if (next === current) return;
  current = next;
  writeFailed = !writeFavourites(browserStorage(), next);
  emit();
}

/** Another tab wrote it: take its version. */
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== FAVOURITES_KEY) return;
  current = readFavourites(browserStorage());
  emit();
}

export function subscribeFavourites(listener: () => void): () => void {
  listeners.add(listener);
  if (!watching && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
    watching = true;
  }
  return () => {
    listeners.delete(listener);
  };
}

/** For tests: forget the in-memory copy so the next read goes to storage. */
export function resetFavouritesStore(): void {
  current = null;
  writeFailed = false;
}
