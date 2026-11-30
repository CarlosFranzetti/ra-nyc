import {
  bioEvidence,
  buildArtistContext,
  countriesIn,
  countryAliases,
  countryOfPlace,
  instagramHandleFrom,
  isDistinctiveTerm,
  placeDisplay,
  placeMentions,
  placesMentioned,
  soundcloudHandleFrom,
  suffixPlace,
  type ArtistContext,
  type RaOrigin,
} from "./artistContext.js";
import { getSql } from "./db.js";
import type { ArtistAppearance } from "./eventCache.js";
import { bareName, fold } from "./fuzzy.js";
import { normalizeName } from "./normalize.js";

/**
 * The DJ dossier: what we know about one RA artist *before* anyone asks
 * SoundCloud about them.
 *
 * ## Why it exists
 *
 * Until now the resolver gathered its evidence (the RA biography, the venues in
 * our own index, a country) inside one resolve, used it to choose an account
 * and judge tracks, and threw it away. Only the *outcome* was stored. Two things
 * followed. Every cold resolve paid for the same RA questions again, and the
 * facts could not be inspected or reused: nothing could say, in one place, that
 * Penelope is a Lisbon DJ tied to Tresydos and oDYSea, which is the thing that
 * separates her from the Penelope in Benidorm.
 *
 * The dossier is that one place. It is assembled from RA and our index, stored
 * under its own lifetime (who a DJ is changes slowly; what they uploaded last
 * week does not), and everything downstream reads it: which account is
 * accepted, what is searched for, which tracks are kept.
 *
 * ## Shape of the evidence
 *
 * Every item carries where it came from and how far to trust it. A structured
 * RA field (the label list, the resident country, the SoundCloud address the
 * artist entered) is `high`. A claim in the biography is `medium`, because bios
 * go stale and "moved to Berlin" is not "lives in Berlin". What the index
 * infers (a venue they play often) is `low` for *where they live* and `medium`
 * for *who they work with*, once it recurs. What we learned from an account or
 * a set on an earlier resolve is `low` and, deliberately, can help keep a
 * track but never confirm an account: the account it came from may have been
 * the wrong one.
 *
 * ## Persistence
 *
 * `artist_dossier` (migration 0008). It is a separate table, not a column on
 * `artist_links`, because the two have different lifetimes and different ways
 * of dying: `artist_links` rows are the resolver's answer and are deleted
 * whenever its judgement changes (migration 0006 deleted them all), while a
 * dossier is mostly RA's own facts and should survive that. Migrations are run
 * by hand, so everything here works without the table: it is detected, and a
 * missing table means the dossier is rebuilt in memory each time.
 */

/**
 * The shape of the stored dossier. Bump it when a change of rules should retire
 * every stored dossier (an item is read differently, a field means something
 * else), the way `RESOLVER_EPOCH` retires resolved rows. It is a counter and
 * not a date on purpose: a date has to be in the past at deploy, and the one
 * time that was got wrong every fresh row was stale for an evening.
 */
export const DOSSIER_VERSION = 1;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A dossier built from RA's answers and believed. */
export const DOSSIER_TTL_MS = 180 * DAY_MS;
/** One where RA had nothing to say (no bio, no labels): a DJ's profile gets filled in. */
export const THIN_DOSSIER_TTL_MS = 30 * DAY_MS;
/** One RA only partly answered: retried tomorrow, never trusted for months. */
export const INCOMPLETE_DOSSIER_TTL_MS = DAY_MS;

export type Confidence = "high" | "medium" | "low";
export type DossierSource = "ra-field" | "ra-bio" | "ra-name" | "index" | "account" | "sets";
export type AffiliationKind =
  | "label"
  | "party"
  | "crew"
  | "residency"
  | "radio"
  | "agency"
  | "venue"
  | "named"
  /** Another artist the biography mentions: a collaborator or a hero, not a tie. */
  | "associate";

export interface PlaceItem {
  /** Display form: "Lisbon", "Portugal". */
  name: string;
  kind: "city" | "region" | "country";
  iso2: string | null;
  source: DossierSource;
  confidence: Confidence;
}

export interface Affiliation {
  name: string;
  kind: AffiliationKind;
  source: DossierSource;
  confidence: Confidence;
  /** How many dates in the index showed it, for index-derived items. */
  count?: number;
  /**
   * Read out of an email address. Useful as evidence, never shown: the domain
   * of a booking address is not something a stranger's profile should repeat.
   */
  private?: boolean;
}

export interface NameForm {
  value: string;
  kind: "ra" | "bare" | "variant" | "alias" | "b2b" | "disambiguator";
  source: DossierSource;
  confidence: Confidence;
}

export interface HandleItem {
  value: string;
  source: DossierSource;
  confidence: Confidence;
}

/** What RA said, kept so a dossier within its lifetime needs no RA request at all. */
export interface RaSnapshot {
  /** RA's own name for the id. What a request's `name` is checked against. */
  name: string | null;
  url: string | null;
  biography: string | null;
  residentCountry: RaOrigin | null;
  homeCountry: RaOrigin | null;
  area: string | null;
  labels: string[];
  aliases: string[];
  profiles: {
    soundcloud: string | null;
    instagram: string | null;
    website: string | null;
    bandcamp: string | null;
  };
  fetchedAt: string;
}

/** What a resolve learned and keeps, so the next one starts further on. */
export interface Learned {
  affiliations: Affiliation[];
  based: PlaceItem[];
}

export interface Selection {
  soundcloud: {
    handle: string | null;
    name: string | null;
    confirmed: boolean;
    reasons: string[];
  } | null;
  at: string;
}

export interface Dossier {
  version: number;
  id: string;
  name: string;
  bare: string;
  builtAt: string;
  /** True only when every RA question was answered. An incomplete one is never kept for long. */
  complete: boolean;
  /** The RA questions that were not, for the log and for the health page. */
  missing: string[];
  /** RA gave nothing to reason from: no biography, no labels. */
  thin: boolean;
  based: PlaceItem[];
  origin: PlaceItem[];
  /** Countries placed by something structured. Never from a name suffix. */
  countries: string[];
  /** Where the index has seen them play, with how often. Not where they live. */
  playsIn: { name: string; count: number }[];
  affiliations: Affiliation[];
  coBilled: { id: string; name: string; count: number }[];
  names: NameForm[];
  handles: Partial<Record<"soundcloud" | "mixcloud" | "bandcamp" | "instagram" | "website", HandleItem>>;
  /** The evidence terms, best first: what a track is held against. */
  terms: string[];
  learned: Learned;
  selection?: Selection;
  ra: RaSnapshot;
}

// ─── Affiliations ───────────────────────────────────────────────────────────

const CONFIDENCE_WEIGHT: Record<Confidence, number> = { high: 30, medium: 20, low: 10 };
const KIND_WEIGHT: Record<AffiliationKind, number> = {
  label: 6,
  party: 6,
  residency: 6,
  crew: 5,
  radio: 5,
  agency: 3,
  named: 3,
  venue: 2,
  associate: 1,
};

/** Higher is stronger. Confidence first, then what kind of thing, then how often. */
export function affiliationRank(a: Affiliation): number {
  return CONFIDENCE_WEIGHT[a.confidence] + KIND_WEIGHT[a.kind] + Math.min(a.count ?? 0, 5);
}

/**
 * What kind of thing a named term is, from the few words either side of it in
 * the bio. Tight on purpose: a window of a sentence called Ron Hardy a radio
 * show because "radio" was somewhere near. "with Wata Igarashi" and "influences
 * such as Miles Davis" are other artists, not ties.
 */
export function classifyAffiliation(term: string, bio: string | null | undefined): AffiliationKind {
  if (!bio) return "named";
  const at = bio.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0) return "named";
  const before = bio.slice(Math.max(0, at - 36), at).toLowerCase();
  const after = bio.slice(at + term.length, at + term.length + 28).toLowerCase();
  const near = `${before} ${after}`;
  if (/\b(?:with|alongside|opened for|opening for|including|such as|featuring|feat\.?|ft\.?|influenced by|inspired by|mentored by|taught by|heroes like|artists like|like)\s*$/.test(before)) {
    return "associate";
  }
  if (/\b(?:label|imprint|sub[- ]label|released? on|releases? on)\s+(?:for\s+|called\s+|named\s+)?$/.test(before) || /^[\s']*(?:s\s+)?(?:imprint|label|records|recordings)\b/.test(after)) return "label";
  if (/\b(?:radio|podcast|broadcast)\b/.test(near) || /^\s*(?:radio|fm)\b/.test(after)) return "radio";
  if (/\b(?:resident|residency)\b/.test(before)) return "residency";
  if (/\b(?:crew|collective|family|soundsystem)\b/.test(near)) return "crew";
  if (/\b(?:agency|booking|bookings|management|represented|managed)\b/.test(before)) return "agency";
  if (/\b(?:founder|co-founder|founded|promoter|runs|host)\b/.test(before) || /^\s*(?:parties|party|nights?|series|platform)\b/.test(after)) return "party";
  return "named";
}

/** Where a listing title stops being the party's name: "feedbk with Borja S, Hugo". */
const PARTY_BREAK = /\s[-–—]\s|[:,/+|@&]|\s(?:with|w\/|presents|feat\.?|ft\.?|x|b2b|vs\.?)\s/i;

export function partyName(title: string): string | null {
  const head = title.split(PARTY_BREAK)[0]?.trim() ?? "";
  const count = head.split(/\s+/).filter(Boolean).length;
  return count >= 1 && count <= 4 ? head : null;
}

/**
 * Venues and party names from the artist's own dates in our index, most
 * frequent first, with how often. The point is that the index knows things the
 * biography does not: nothing on RA says Hugo plays feedbk, but he has played
 * it every other week since September, and a set titled "feedbk w/ Hugo" is
 * therefore his.
 *
 * Anything containing the artist's own name is dropped ("Laurel Halo All
 * Night" would otherwise make the name its own evidence), as is a TBA venue
 * and anything too generic to say whose set it is.
 */
export function indexAffiliations(name: string, appearances: ArtistAppearance[]): Affiliation[] {
  const self = fold(bareName(name));
  const tally = new Map<string, { text: string; kind: AffiliationKind; count: number }>();
  const add = (raw: string | null, kind: AffiliationKind): void => {
    const text = raw?.replace(/\s+/g, " ").trim();
    if (!text || /^tba\b/i.test(text)) return;
    const key = fold(text);
    // A venue called "Basement" or "The Room" says nothing about whose set it is.
    if (key.length < 4 || (self && key.includes(self)) || !isDistinctiveTerm(text)) return;
    const seen = tally.get(key);
    if (seen) seen.count += 1;
    else tally.set(key, { text, kind, count: 1 });
  };
  for (const row of appearances) {
    add(row.venue, "venue");
    add(partyName(row.title), "party");
  }
  return [...tally.values()]
    .sort((a, b) => b.count - a.count)
    .map((entry) => ({
      name: entry.text,
      kind: entry.kind,
      source: "index" as const,
      // Once is a coincidence; twice is a habit.
      confidence: entry.count >= 2 ? ("medium" as const) : ("low" as const),
      count: entry.count,
    }));
}

/** The old shape of the same thing: the six strongest names, no counts. */
export function indexEvidence(name: string, appearances: ArtistAppearance[]): string[] {
  return indexAffiliations(name, appearances)
    .map((a) => a.name)
    .slice(0, 6);
}

/** Merges by folded name, keeping the strongest reading of each. */
function mergeAffiliations(lists: Affiliation[][], self: string): Affiliation[] {
  const best = new Map<string, Affiliation>();
  for (const list of lists) {
    for (const item of list) {
      const key = fold(item.name);
      if (key.length < 4 || key === self || !isDistinctiveTerm(item.name, self)) continue;
      const seen = best.get(key);
      if (!seen) {
        best.set(key, item);
        continue;
      }
      const stronger = affiliationRank(item) > affiliationRank(seen) ? item : seen;
      const count = Math.max(item.count ?? 0, seen.count ?? 0);
      best.set(key, count ? { ...stronger, count } : stronger);
    }
  }
  // Stable sort: equal rank keeps the order the sources were given in, which is
  // RA's own words before anything inferred.
  return [...best.values()]
    .map((item, index) => ({ item, index }))
    .sort((a, b) => affiliationRank(b.item) - affiliationRank(a.item) || a.index - b.index)
    .map((entry) => entry.item);
}

const MAX_TERMS = 10;

/** The evidence terms a track is held against, strongest first. */
export function dossierTerms(affiliations: Affiliation[], max = MAX_TERMS): string[] {
  return affiliations.slice(0, max).map((a) => a.name);
}

/**
 * What to search beside the name, `count` of it: the strongest label or party,
 * then a radio show if one is known, then a venue the index has seen them at,
 * and only then more of whatever ranks next. Three labels would be three
 * searches for the same corner of the scene; a radio show and a venue find
 * what a label cannot.
 */
export function queryTerms(affiliations: Affiliation[], count: number): string[] {
  return pickVaried(affiliations, count).map((a) => a.name);
}

/** The same choice, as the items: used for the search terms and for the line under a name. */
function pickVaried(affiliations: Affiliation[], count: number): Affiliation[] {
  const usable = affiliations.filter((a) => fold(a.name).length >= 4 && a.kind !== "associate");
  const picked: Affiliation[] = [];
  const take = (pick: (a: Affiliation) => boolean): void => {
    const found = usable.find((a) => !picked.includes(a) && pick(a));
    if (found && picked.length < count) picked.push(found);
  };
  take((a) => a.kind !== "radio" && a.kind !== "venue");
  take((a) => a.kind === "radio");
  take((a) => a.kind === "venue" && (a.count ?? 0) >= 2);
  for (const a of usable) if (picked.length < count && !picked.includes(a)) picked.push(a);
  return picked;
}

// ─── Places ─────────────────────────────────────────────────────────────────

const CONF_ORDER: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
const KIND_ORDER: Record<PlaceItem["kind"], number> = { city: 0, region: 1, country: 2 };

function sortPlaces(items: PlaceItem[]): PlaceItem[] {
  const seen = new Set<string>();
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        CONF_ORDER[a.item.confidence] - CONF_ORDER[b.item.confidence] ||
        KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] ||
        a.index - b.index,
    )
    .map((e) => e.item)
    .filter((item) => {
      const key = normalizeName(item.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function cityItem(key: string, source: DossierSource, confidence: Confidence): PlaceItem {
  return { name: placeDisplay(key), kind: "city", iso2: countryOfPlace(key), source, confidence };
}

function countryItem(origin: RaOrigin, source: DossierSource, confidence: Confidence): PlaceItem | null {
  const name = origin.countryName ?? origin.iso2;
  return name ? { name, kind: "country", iso2: origin.iso2, source, confidence } : null;
}

/**
 * Where the DJ is based and where they are from, out of the structured RA
 * fields, the biography and the name suffix. The order of trust is the order of
 * the code: RA's resident country; a biography that says "based in"; RA's area;
 * "moved to"; a place merely mentioned; a "(NY)" on the name.
 */
function placesFor(
  name: string,
  ra: RaSnapshot,
): { based: PlaceItem[]; origin: PlaceItem[] } {
  const based: PlaceItem[] = [];
  const origin: PlaceItem[] = [];

  if (ra.residentCountry) {
    const item = countryItem(ra.residentCountry, "ra-field", "high");
    if (item) based.push(item);
  }
  const mentions = placeMentions(ra.biography);
  // A later claim in a biography is a more recent one: "moved to Berlin ... Based
  // in Lisbon since 2018". Read last to first.
  for (const m of [...mentions].reverse()) if (m.role === "based") based.push(cityItem(m.place, "ra-bio", "high"));
  const homeArea: PlaceItem[] = [];
  if (ra.area) {
    const [key] = placesMentioned(ra.area);
    if (key) {
      // RA's area is the DJ's home area when they filled the profile in. Where
      // it is in another country from RA's own resident country it is where
      // they were, not where they are (Penelope's says Paris, RA says she
      // lives in Portugal): kept as where they are from, and never as where
      // they are based.
      const area = { ...cityItem(key, "ra-field", "medium"), name: ra.area };
      const iso = area.iso2;
      if (iso && ra.residentCountry?.iso2 && iso !== ra.residentCountry.iso2) {
        homeArea.push({ ...area, confidence: "low" });
      } else based.push(area);
    }
  }
  for (const m of [...mentions].reverse()) if (m.role === "moved") based.push(cityItem(m.place, "ra-bio", "medium"));
  const named = [...new Set(mentions.filter((m) => m.role === "mentioned").map((m) => m.place))];
  if (based.every((b) => b.kind === "country") && named.length > 0 && named.length <= 2) {
    for (const key of named) based.push(cityItem(key, "ra-bio", "low"));
  }
  for (const match of name.matchAll(/\(([^)]+)\)/g)) {
    const place = match[1] ? suffixPlace(match[1]) : null;
    if (place) based.push({ ...place, source: "ra-name", confidence: "medium" });
  }

  origin.push(...homeArea);
  if (ra.homeCountry && ra.homeCountry.iso2 !== ra.residentCountry?.iso2) {
    const item = countryItem(ra.homeCountry, "ra-field", "high");
    if (item) origin.push(item);
  }
  for (const m of mentions) if (m.role === "origin") origin.push(cityItem(m.place, "ra-bio", "medium"));

  return { based: sortPlaces(based), origin: sortPlaces(origin) };
}

// ─── Names, handles ─────────────────────────────────────────────────────────

function nameForms(name: string, variants: string[], aliases: string[]): NameForm[] {
  const out: NameForm[] = [{ value: name, kind: "ra", source: "ra-name", confidence: "high" }];
  const bare = bareName(name);
  if (bare && bare !== name) out.push({ value: bare, kind: "bare", source: "ra-name", confidence: "high" });
  for (const match of name.matchAll(/\(([^)]+)\)/g)) {
    if (match[1]) out.push({ value: match[1].trim(), kind: "disambiguator", source: "ra-name", confidence: "high" });
  }
  for (const v of variants) {
    if (v !== bare && v !== name) out.push({ value: v, kind: "variant", source: "ra-name", confidence: "medium" });
  }
  for (const alias of aliases) out.push({ value: alias, kind: "alias", source: "ra-field", confidence: "high" });
  if (/\s(?:b2b|b3b)\s/i.test(bare)) {
    for (const part of bare.split(/\s+b[23]b\s+/i)) {
      if (part.trim()) out.push({ value: part.trim(), kind: "b2b", source: "ra-name", confidence: "low" });
    }
  }
  const seen = new Set<string>();
  return out.filter((n) => {
    const key = `${n.kind}:${n.value.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function handlesFor(
  ra: RaSnapshot,
  fromBio: ArtistContext["handles"],
  bioSoundcloud: boolean,
): Dossier["handles"] {
  const out: Dossier["handles"] = {};
  const sc = soundcloudHandleFrom(ra.profiles.soundcloud);
  if (sc) out.soundcloud = { value: sc, source: "ra-field", confidence: "high" };
  else if (fromBio.soundcloud && bioSoundcloud) {
    out.soundcloud = { value: fromBio.soundcloud, source: "ra-bio", confidence: "medium" };
  }
  const ig = instagramHandleFrom(ra.profiles.instagram);
  if (ig) out.instagram = { value: ig, source: "ra-field", confidence: "high" };
  else if (fromBio.instagram) out.instagram = { value: fromBio.instagram, source: "ra-bio", confidence: "medium" };
  if (fromBio.mixcloud) out.mixcloud = { value: fromBio.mixcloud, source: "ra-bio", confidence: "medium" };
  if (ra.profiles.bandcamp) out.bandcamp = { value: ra.profiles.bandcamp, source: "ra-field", confidence: "high" };
  if (ra.profiles.website) out.website = { value: ra.profiles.website, source: "ra-field", confidence: "high" };
  return out;
}

// ─── Building ───────────────────────────────────────────────────────────────

export interface BuildInput {
  id: string;
  name: string;
  ra: RaSnapshot;
  appearances: ArtistAppearance[];
  /** `userQueries(name)`: the spellings we would type into a search box. */
  variants: string[];
  /** Whether every RA question was answered. */
  complete: boolean;
  missing: string[];
  learned?: Learned;
  selection?: Selection;
  now?: number;
}

export const NO_LEARNED: Learned = { affiliations: [], based: [] };

/**
 * Assembles a dossier. A pure function of what it is given: the same RA
 * snapshot, the same index rows and the same learned items always give the same
 * dossier, which is what lets the index part be re-read on every resolve while
 * the RA part is read once in a hundred and eighty days.
 */
export function buildDossier(input: BuildInput): Dossier {
  const { name, ra } = input;
  const self = normalizeName(name);
  const learned = input.learned ?? NO_LEARNED;

  const { based: ownBased, origin } = placesFor(name, ra);
  const based = sortPlaces([...ownBased, ...learned.based]);

  const context = buildArtistContext(name, ra.biography, {
    origin: ra.residentCountry ?? ra.homeCountry,
    soundcloud: ra.profiles.soundcloud,
  });

  const fromRa: Affiliation[] = ra.labels.map((label) => ({
    name: label,
    kind: "label" as const,
    source: "ra-field" as const,
    confidence: "high" as const,
  }));
  const fromBio: Affiliation[] = bioEvidence(name, ra.biography).map((term) => {
    const kind = classifyAffiliation(term, ra.biography);
    return {
      name: term,
      kind,
      source: "ra-bio" as const,
      // Another artist's name beside theirs says little about who they are.
      confidence: kind === "associate" ? ("low" as const) : ("medium" as const),
    };
  });
  const fromIndex = indexAffiliations(name, input.appearances);
  const affiliations = mergeAffiliations([fromRa, fromBio, fromIndex, learned.affiliations], self);

  const venues = new Map<string, number>();
  for (const row of input.appearances) {
    if (row.area) venues.set(row.area, (venues.get(row.area) ?? 0) + 1);
  }
  const playsIn = [...venues.entries()]
    .map(([place, count]) => ({ name: place, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  const together = new Map<string, { id: string; name: string; count: number }>();
  for (const row of input.appearances) {
    for (const other of row.coArtists ?? []) {
      const seen = together.get(other.id);
      if (seen) seen.count += 1;
      else together.set(other.id, { id: other.id, name: other.name, count: 1 });
    }
  }
  const coBilled = [...together.values()]
    .filter((c) => c.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const countries = new Set<string>();
  for (const code of [ra.residentCountry?.iso2, ra.homeCountry?.iso2]) if (code) countries.add(code);
  for (const place of [...ownBased, ...origin]) {
    if (place.source === "ra-name" || place.confidence === "low") continue;
    if (place.iso2) countries.add(place.iso2);
  }
  // A place named but never placed ("Lisboa") adds nothing; one the gazetteer
  // knows the country of is a country.
  for (const iso of countriesIn(ra.area)) countries.add(iso);

  return {
    version: DOSSIER_VERSION,
    id: input.id,
    name,
    bare: bareName(name),
    builtAt: new Date(input.now ?? Date.now()).toISOString(),
    complete: input.complete,
    missing: input.missing,
    thin: !ra.biography && ra.labels.length === 0,
    based,
    origin,
    countries: [...countries],
    playsIn,
    affiliations,
    coBilled,
    names: nameForms(name, input.variants, ra.aliases),
    handles: handlesFor(ra, context.handles, context.handleSource.soundcloud === "bio"),
    terms: dossierTerms(affiliations),
    learned,
    ...(input.selection ? { selection: input.selection } : {}),
    ra,
  };
}

/** The dossier as the resolver's existing machinery reads it. */
export function contextFromDossier(d: Dossier): ArtistContext {
  const ra = d.ra;
  const base = buildArtistContext(d.name, ra.biography, {
    origin: ra.residentCountry ?? ra.homeCountry,
    soundcloud: ra.profiles.soundcloud,
  });

  const places = new Set(base.origin?.places ?? []);
  for (const item of [...d.based, ...d.origin]) {
    if (item.confidence === "low" && item.source !== "ra-bio") continue;
    const key = normalizeName(item.name);
    if (key) places.add(key);
  }
  if (ra.area) for (const p of placesMentioned(ra.area)) places.add(p);
  // A country the dossier is sure of is also every name the country goes by.
  for (const iso of d.countries) for (const alias of countryAliases(iso)) places.add(alias);

  // Evidence for choosing an account: everything but what an earlier resolve
  // learned, which may have come from the wrong one.
  const own = d.affiliations.filter((a) => a.source !== "account" && a.source !== "sets");
  const learned = d.affiliations.filter((a) => a.source === "account" || a.source === "sets");

  const handles = { ...base.handles };
  const ig = d.handles.instagram?.value;
  if (ig) handles.instagram = ig;
  const sc = d.handles.soundcloud;

  return {
    ...base,
    handles: { ...handles, soundcloud: sc?.value ?? base.handles.soundcloud },
    handleSource: { soundcloud: sc ? (sc.source === "ra-field" ? "structured" : "bio") : null },
    evidence: dossierTerms(own),
    learned: dossierTerms(learned),
    affiliations: own
      .filter((a) => a.confidence !== "low" && a.kind !== "venue" && !a.private)
      .map((a) => a.name)
      .slice(0, 6),
    queryTerms: queryTerms(d.affiliations, 5),
    origin: {
      // Only ever RA's own field: a country read off a biography is a
      // reason to hold a candidate to it, not to score one for its country code.
      iso2: base.origin?.iso2 ?? null,
      places: [...places],
      countries: d.countries,
    },
  };
}

// ─── What the response may say ──────────────────────────────────────────────

export interface DossierSummary {
  /** "Lisbon", or a country when that is all anything says. */
  basedIn: string | null;
  basedInConfidence: Confidence | null;
  /** At most four, strongest first. Never an address, never anything private. */
  affiliations: { name: string; kind: AffiliationKind }[];
  /** Ready to print under the name: "Lisbon · Tresydos, oDYSea". Null when empty. */
  line: string | null;
  /** Other names this DJ goes by, from RA. */
  aliases: string[];
  /** Why this SoundCloud account was chosen, in plain words. Null when none was. */
  account: { platform: "soundcloud"; handle: string | null; confirmed: boolean; reasons: string[] } | null;
  /** False when RA only partly answered: treat the rest with care. */
  complete: boolean;
  builtAt: string;
}

const SUMMARY_AFFILIATIONS = 4;

function isListingsSite(name: string): boolean {
  const key = fold(name);
  return key === "residentadvisor" || key === "ra" || key === "raguide" || key === "rapodcast";
}

/**
 * Drops a name that only repeats one already listed: "oomfRAVE presents" after
 * "oomfRAVE", "Rinse France" after "Rinse" is NOT that (a different station),
 * so the rule is narrow: the longer name is the shorter one plus a word that
 * says nothing ("presents", "records", "recordings", "music", "nyc").
 * Order is kept, so the stronger of the two is the one that stays.
 */
const EMPTY_SUFFIX = /(presents|records|recordings|music|nyc)$/;
function withoutEchoes<T extends { name: string }>(items: T[]): T[] {
  const kept: T[] = [];
  const stems = new Set<string>();
  for (const item of items) {
    const key = fold(item.name);
    const stem = key.replace(EMPTY_SUFFIX, "") || key;
    if (stems.has(stem)) continue;
    stems.add(stem);
    kept.push(item);
  }
  return kept;
}

export function summarizeDossier(d: Dossier): DossierSummary {
  // Only what is safe to say to a stranger and is a tie: a label RA lists, a
  // party, show or residency the biography names as such, a venue or party the
  // index has seen them at twice, a radio channel a set came from. A bare
  // capitalised name in a biography is evidence for matching and nothing more.
  const eligible = d.affiliations.filter((a) => {
    if (a.private || a.kind === "associate") return false;
    // The listings site itself is where everybody here was found. Printed
    // under a DJ's name in an app that is not RA's, "Resident Advisor" reads
    // as an endorsement; it stays evidence (an RA podcast is a real set) and
    // is never shown.
    if (isListingsSite(a.name)) return false;
    if (a.source === "ra-field") return true;
    if (a.source === "sets") return true;
    if (a.source === "index") return (a.count ?? 0) >= 2;
    return a.source === "ra-bio" && a.kind !== "named";
  });
  const shown = pickVaried(withoutEchoes(eligible), SUMMARY_AFFILIATIONS);
  const place = d.based.find((p) => p.confidence !== "low" && p.kind !== "country") ?? d.based[0] ?? null;
  const line = [place?.name, shown.map((a) => a.name).join(", ")].filter(Boolean).join(" · ");
  const chosen = d.selection?.soundcloud ?? null;
  return {
    basedIn: place?.name ?? null,
    basedInConfidence: place?.confidence ?? null,
    affiliations: shown.map((a) => ({ name: a.name, kind: a.kind })),
    line: line || null,
    aliases: d.names.filter((n) => n.kind === "alias").map((n) => n.value).slice(0, 4),
    account: chosen
      ? { platform: "soundcloud", handle: chosen.handle, confirmed: chosen.confirmed, reasons: chosen.reasons.slice(0, 4) }
      : null,
    complete: d.complete,
    builtAt: d.builtAt,
  };
}

// ─── Learning ───────────────────────────────────────────────────────────────

const MAX_LEARNED = 12;

/**
 * Folds what a resolve learned into what is already known. Deduplicated by
 * folded name, newest first, capped: a dossier that remembers everything an
 * account ever said about itself would soon be remembering someone else.
 */
export function mergeLearned(previous: Learned, found: Learned): Learned {
  const seen = new Set<string>();
  const affiliations = [...found.affiliations, ...previous.affiliations].filter((a) => {
    const key = fold(a.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const places = new Set<string>();
  const based = [...found.based, ...previous.based].filter((p) => {
    const key = normalizeName(p.name);
    if (!key || places.has(key)) return false;
    places.add(key);
    return true;
  });
  return { affiliations: affiliations.slice(0, MAX_LEARNED), based: based.slice(0, 3) };
}

// ─── Persistence ────────────────────────────────────────────────────────────

/**
 * Whether a stored dossier should be rebuilt rather than used. A different
 * `version` is always stale, whatever its age; otherwise the lifetime depends
 * on how much RA gave us (see the TTL constants).
 */
export function isDossierStale(
  row: Pick<Dossier, "version" | "complete" | "thin" | "builtAt">,
  now: number = Date.now(),
): boolean {
  if (row.version !== DOSSIER_VERSION) return true;
  const at = Date.parse(row.builtAt);
  if (Number.isNaN(at)) return true;
  const ttl = !row.complete ? INCOMPLETE_DOSSIER_TTL_MS : row.thin ? THIN_DOSSIER_TTL_MS : DOSSIER_TTL_MS;
  return now - at > ttl;
}

/**
 * Whether the table exists. `to_regclass` is the question that matters (did the
 * migration run?) and costs nothing; the answer is remembered, because a table
 * that exists does not stop existing, while one that does not is asked about
 * again every couple of minutes so that applying the migration takes effect
 * without a deploy.
 */
let storeState: { present: boolean; checkedAt: number } | null = null;
const ABSENT_RECHECK_MS = 2 * 60 * 1000;

export function resetDossierStore(): void {
  storeState = null;
}

async function storePresent(): Promise<boolean> {
  const sql = getSql();
  if (!sql) return false;
  if (storeState && (storeState.present || Date.now() - storeState.checkedAt < ABSENT_RECHECK_MS)) {
    return storeState.present;
  }
  try {
    const rows = (await sql.query(
      "select to_regclass('public.artist_dossier') is not null as present",
    )) as unknown as { present?: boolean }[];
    storeState = { present: rows?.[0]?.present === true, checkedAt: Date.now() };
  } catch (error) {
    console.warn("[dossier] could not check for the store", error);
    storeState = { present: false, checkedAt: Date.now() };
  }
  return storeState.present;
}

export interface StoredDossier {
  dossier: Dossier;
  stale: boolean;
}

/** Reads one. Null for no database, no table, no row or a row that makes no sense. */
export async function readDossier(artistId: string): Promise<StoredDossier | null> {
  const sql = getSql();
  if (!sql || !(await storePresent())) return null;
  try {
    const rows = (await sql.query(
      "select dossier from artist_dossier where ra_artist_id = $1",
      [artistId],
    )) as unknown as { dossier?: unknown }[];
    const raw = rows?.[0]?.dossier;
    const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<Dossier> | null;
    if (!parsed || typeof parsed !== "object" || typeof parsed.ra !== "object" || !parsed.ra) return null;
    const dossier = parsed as Dossier;
    return { dossier, stale: isDossierStale(dossier) };
  } catch (error) {
    console.warn("[dossier] read failed, rebuilding", error);
    return null;
  }
}

/**
 * Writes one, unless it is a worse answer than what is there: an incomplete
 * dossier never replaces a complete one, however old. Never throws.
 */
export async function writeDossier(d: Dossier): Promise<void> {
  const sql = getSql();
  if (!sql || !(await storePresent())) return;
  try {
    await sql.query(
      `insert into artist_dossier (ra_artist_id, name, version, complete, dossier, ra_fetched_at, built_at, updated_at)
       values ($1, $2, $3, $4, $5::jsonb, $6::timestamptz, now(), now())
       on conflict (ra_artist_id) do update set
         name          = excluded.name,
         version       = excluded.version,
         complete      = excluded.complete,
         dossier       = excluded.dossier,
         ra_fetched_at = excluded.ra_fetched_at,
         built_at      = now(),
         updated_at    = now()
       where excluded.complete or not artist_dossier.complete`,
      [d.id, d.name, d.version, d.complete, JSON.stringify(d), d.ra.fetchedAt],
    );
  } catch (error) {
    console.warn("[dossier] write failed, continuing", error);
  }
}

export interface DossierStoreStatus {
  /** Whether the migration has been run. */
  present: boolean;
  reachable: boolean;
  version: number;
  rows: number | null;
  complete: number | null;
}

/** For `/api/health`: is the table there, and what is in it. */
export async function dossierStoreStatus(): Promise<DossierStoreStatus> {
  const sql = getSql();
  const none: DossierStoreStatus = { present: false, reachable: false, version: DOSSIER_VERSION, rows: null, complete: null };
  if (!sql) return none;
  try {
    // Asked afresh: health is the one reader that must not trust a memo.
    const rows = (await sql.query(
      "select to_regclass('public.artist_dossier') is not null as present",
    )) as unknown as { present?: boolean }[];
    const present = rows?.[0]?.present === true;
    storeState = { present, checkedAt: Date.now() };
    if (!present) return { ...none, reachable: true };
    const counts = (await sql.query(
      "select count(*)::int as rows, count(*) filter (where complete and version = $1)::int as complete from artist_dossier",
      [DOSSIER_VERSION],
    )) as unknown as { rows?: number; complete?: number }[];
    return {
      present: true,
      reachable: true,
      version: DOSSIER_VERSION,
      rows: counts?.[0]?.rows ?? 0,
      complete: counts?.[0]?.complete ?? 0,
    };
  } catch (error) {
    console.warn("[dossier] status failed", error);
    return none;
  }
}
