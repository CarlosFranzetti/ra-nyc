/**
 * "Tonight for you" and "A night out": what to go to, worked out on the phone
 * from things the listener has already done.
 *
 * ## Inputs, and only these
 *
 * - favourite DJs, venues and events (`lib/favourites`);
 * - recent searches (`lib/recentSearches`);
 * - the listings already loaded for the night being looked at.
 *
 * No other night is fetched to make a suggestion, no request is made at all by
 * this file, and nothing leaves the device. When there is nothing starred and
 * nothing searched, `hasSignals` is false and the screen says so rather than
 * inventing a recommendation.
 *
 * ## Ranking
 *
 * Strongest signal first: an event the listener starred themselves; a starred
 * DJ on the bill; a starred venue; a recent search that matches the title, the
 * lineup or the venue. An event with several reasons outranks one with one in
 * the same tier; ties fall to the bigger night, then the earlier start.
 *
 * ## The itinerary
 *
 * Two or three stops from the suggestions, in the order a night goes: earliest
 * start first, the one that closes latest last, short hops preferred. Distances
 * are straight lines between *verified* venue points (RA's own pin or an
 * address match: `isRideable`); a venue the file does not know, or knows only
 * by a name search, has no distance and its ride link carries no coordinates.
 * Every time is RA's listed time. The model of a night is deliberately crude
 * and is written out below as constants so the arithmetic can be read.
 */
import { normalizeName, searchKey, withinEditDistance } from "../../api/_lib/normalize";
import type { FavArtist, FavEvent, FavVenue } from "@/lib/favourites";
import { rideLinks, type RideLinks } from "@/lib/rideLinks";
import { findPlacedVenue, isRideable, normaliseVenueName, type PlacedVenue } from "@/lib/venueLookup";
import type { Event } from "@/types/event";

export interface Preferences {
  artists: readonly FavArtist[];
  venues: readonly FavVenue[];
  events: readonly FavEvent[];
  /** Most recent first, as `loadRecent` returns them. */
  searches: readonly string[];
}

export type ReasonKind = "event" | "artist" | "venue" | "search";

export interface Reason {
  kind: ReasonKind;
  text: string;
}

export interface Suggestion {
  event: Event;
  reasons: Reason[];
  /** The strongest reason's rank: 0 starred event, 1 DJ, 2 venue, 3 search. */
  tier: number;
  /** One line: the first two reasons. */
  line: string;
}

/** Is there anything to suggest from? Without it the screen shows one plain line. */
export function hasSignals(prefs: Preferences): boolean {
  return (
    prefs.artists.length > 0 ||
    prefs.venues.length > 0 ||
    prefs.events.length > 0 ||
    prefs.searches.some((term) => term.trim() !== "")
  );
}

// ─── reasons ────────────────────────────────────────────────────────────────

const TIER: Record<ReasonKind, number> = { event: 0, artist: 1, venue: 2, search: 3 };

function sameArtist(fav: FavArtist, artist: { id: string; name: string }): boolean {
  if (fav.id && artist.id) return fav.id === artist.id;
  const a = normalizeName(fav.name);
  return a !== "" && a === normalizeName(artist.name);
}

function sameVenue(fav: FavVenue, venue: { id: string | null; name: string }): boolean {
  if (fav.id && venue.id) return fav.id === venue.id;
  const a = normaliseVenueName(fav.name);
  return a !== "" && a === normaliseVenueName(venue.name);
}

/**
 * Does a search term describe this event?
 *
 * The same folding the server's search uses (`searchKey`: case, accents,
 * punctuation and look-alike digits, so "holo" finds "h0l0"), in a field of
 * the title, the venue or any name on the bill. A term of five or more letters
 * also matches one slip of the finger. Under three letters it matches nothing:
 * a two-letter term is in every title.
 */
export function termMatches(term: string, event: Event): boolean {
  const key = searchKey(term);
  if (key.length < 3) return false;
  const fields = [event.title, event.venue.name, ...event.artists.map((a) => a.name)].map(searchKey);
  if (fields.some((field) => field.includes(key))) return true;
  if (key.length < 5) return false;
  const words = event.title.split(/\s+/).map(searchKey);
  return [...fields, ...words].some((candidate) => candidate.length >= 4 && withinEditDistance(key, candidate, 1));
}

function playingText(names: string[]): string {
  if (names.length === 1) return `${names[0]} is playing`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are playing`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more are playing`;
}

function reasonsFor(event: Event, prefs: Preferences): Reason[] {
  const reasons: Reason[] = [];
  if (prefs.events.some((fav) => fav.id === event.id)) {
    reasons.push({ kind: "event", text: "You starred this" });
  }
  const names = event.artists.filter((a) => prefs.artists.some((fav) => sameArtist(fav, a))).map((a) => a.name);
  if (names.length > 0) reasons.push({ kind: "artist", text: playingText(names) });
  if (prefs.venues.some((fav) => sameVenue(fav, event.venue))) {
    reasons.push({ kind: "venue", text: `At ${event.venue.name}, a favourite` });
  }
  const term = prefs.searches.find((t) => termMatches(t, event));
  if (term) reasons.push({ kind: "search", text: `Matches your search for '${term.trim()}'` });
  return reasons;
}

/** Wall-clock minutes as RA wrote them, on one shared axis. NaN when unreadable. */
export function listedMinutes(value: string, day: string): number {
  const full = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (full) return Date.UTC(+full[1]!, +full[2]! - 1, +full[3]!, +full[4]!, +full[5]!) / 60_000;
  const bare = /^(\d{1,2}):(\d{2})/.exec(value);
  const base = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (bare && base) return Date.UTC(+base[1]!, +base[2]! - 1, +base[3]!, +bare[1]!, +bare[2]!) / 60_000;
  return Number.NaN;
}

/** Tonight's events with a reason to go, best first. Events with no reason are left out. */
export function suggestForNight(events: readonly Event[], prefs: Preferences): Suggestion[] {
  const out: Suggestion[] = [];
  for (const event of events) {
    const reasons = reasonsFor(event, prefs);
    if (reasons.length === 0) continue;
    const tier = Math.min(...reasons.map((r) => TIER[r.kind]));
    out.push({ event, reasons, tier, line: reasons.slice(0, 2).map((r) => r.text).join(" · ") });
  }
  const start = (e: Event) => {
    const m = listedMinutes(e.startTime, e.date);
    return Number.isNaN(m) ? Number.MAX_SAFE_INTEGER : m;
  };
  return out.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.reasons.length - a.reasons.length ||
      b.event.attending - a.event.attending ||
      start(a.event) - start(b.event) ||
      a.event.id.localeCompare(b.event.id),
  );
}

// ─── the night out ──────────────────────────────────────────────────────────

/** How long a stop is given before the night moves on, in minutes. */
export const MIN_STAY = 75;
/** A stop must still have this long to run when you get there. */
export const MIN_LEFT = 60;
/** Hailing and getting in, on top of the drive. */
export const HOP_BASE = 10;
/** Minutes per straight-line mile by car at night: about 12 mph door to door. */
export const MINUTES_PER_MILE = 5;
/** What a hop to or from a place with no verified point is assumed to cost. */
export const UNKNOWN_HOP = 25;
/** Waiting at the next place for it to start, at most, before the pairing is not a night out. */
export const MAX_IDLE = 90;
/** No hop in this city is farther than this by choice. */
export const MAX_HOP_MILES = 10;
/** An end time RA did not give: assume a long night. */
export const ASSUMED_LENGTH = 6 * 60;
/** How many suggestions are considered for stops. */
const CANDIDATES = 8;

export interface Stop {
  event: Event;
  /** Why it was suggested, for the stop's one line. */
  line: string;
  /** The verified point, or null: unknown, or found by name alone. */
  place: PlacedVenue | null;
  /** Ride links to this stop; carry coordinates only when `place` is verified. */
  rides: RideLinks;
  start: number;
  end: number;
}

export interface Leg {
  /** Straight line, in miles, between two verified points; null when either is not. */
  miles: number | null;
}

export interface Itinerary {
  stops: Stop[];
  /** `legs[i]` is the hop from `stops[i]` to `stops[i + 1]`. */
  legs: Leg[];
}

export function miles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** Start and end on one axis. An end at or before the start is the next morning. */
function span(event: Event): { start: number; end: number } | null {
  const start = listedMinutes(event.startTime, event.date);
  if (Number.isNaN(start)) return null;
  let end = event.endTime ? listedMinutes(event.endTime, event.date) : Number.NaN;
  if (Number.isNaN(end)) end = start + ASSUMED_LENGTH;
  else if (end <= start) end += 24 * 60;
  return { start, end };
}

function sameRoom(a: Event, b: Event): boolean {
  if (a.venue.id && b.venue.id) return a.venue.id === b.venue.id;
  return normaliseVenueName(a.venue.name) === normaliseVenueName(b.venue.name);
}

const WEIGHT = [40, 30, 20, 10];
const HOP_PENALTY_PER_MILE = 6;
const UNKNOWN_HOP_PENALTY = 12;
const CLOSES_LAST_BONUS = 8;
const EXTRA_REASON_BONUS = 5;

function hopMinutes(m: number | null): number {
  return HOP_BASE + (m === null ? UNKNOWN_HOP - HOP_BASE : m * MINUTES_PER_MILE);
}

/**
 * Can the night go A then B (then C)?
 *
 * You arrive at the first when it starts, stay `MIN_STAY` (or until it ends,
 * if that is sooner), travel, and arrive at the next no earlier than it starts.
 * It is impossible when, arriving, less than `MIN_LEFT` remains; or when the
 * wait for the next to open would be longer than `MAX_IDLE` after the last
 * one closes.
 */
function feasible(stops: Stop[], legs: Leg[]): boolean {
  let arrive = stops[0]!.start;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const here = stops[i]!;
    const next = stops[i + 1]!;
    const hop = hopMinutes(legs[i]!.miles);
    const leave = Math.min(arrive + MIN_STAY, here.end);
    arrive = Math.max(leave + hop, next.start);
    if (arrive > next.end - MIN_LEFT) return false;
    if (next.start - (here.end + hop) > MAX_IDLE) return false;
  }
  return true;
}

/**
 * The best two- or three-stop night from the suggestions, or null when no two
 * of them can both be done.
 *
 * `places` is the venue file's items. A venue found there is placed only if it
 * is verified; otherwise it is a stop with no distance, never a guessed one.
 */
export function buildItinerary(
  suggestions: readonly Suggestion[],
  places: readonly PlacedVenue[] | null | undefined,
): Itinerary | null {
  const pool: Stop[] = [];
  const weight = new Map<string, number>();
  for (const s of suggestions.slice(0, CANDIDATES)) {
    const t = span(s.event);
    if (!t) continue;
    const found = findPlacedVenue(places, { id: s.event.venue.id, name: s.event.venue.name });
    const place = found && isRideable(found) ? found : null;
    pool.push({
      event: s.event,
      line: s.line,
      place,
      rides: rideLinks(
        { name: s.event.venue.name, lat: place?.lat, lon: place?.lng, address: place?.address },
        place ? "exact" : null,
      ),
      start: t.start,
      end: t.end,
    });
    weight.set(s.event.id, (WEIGHT[s.tier] ?? 10) + EXTRA_REASON_BONUS * (s.reasons.length - 1));
  }
  pool.sort((a, b) => a.start - b.start || a.end - b.end || a.event.id.localeCompare(b.event.id));

  const legBetween = (a: Stop, b: Stop): Leg => ({
    miles: a.place && b.place ? miles(a.place, b.place) : null,
  });

  let best: { itinerary: Itinerary; score: number } | null = null;
  const consider = (stops: Stop[]) => {
    for (let i = 0; i < stops.length; i += 1) {
      for (let j = i + 1; j < stops.length; j += 1) if (sameRoom(stops[i]!.event, stops[j]!.event)) return;
    }
    const legs = stops.slice(0, -1).map((s, i) => legBetween(s, stops[i + 1]!));
    if (legs.some((leg) => leg.miles !== null && leg.miles > MAX_HOP_MILES)) return;
    if (!feasible(stops, legs)) return;
    let score = stops.reduce((sum, s) => sum + (weight.get(s.event.id) ?? 0), 0);
    for (const leg of legs) score -= leg.miles === null ? UNKNOWN_HOP_PENALTY : leg.miles * HOP_PENALTY_PER_MILE;
    const lastEnd = stops[stops.length - 1]!.end;
    if (stops.every((s) => s.end <= lastEnd)) score += CLOSES_LAST_BONUS;
    if (!best || score > best.score) best = { itinerary: { stops, legs }, score };
  };

  for (let i = 0; i < pool.length; i += 1) {
    for (let j = i + 1; j < pool.length; j += 1) {
      consider([pool[i]!, pool[j]!]);
      for (let k = j + 1; k < pool.length; k += 1) consider([pool[i]!, pool[j]!, pool[k]!]);
    }
  }
  return (best as { itinerary: Itinerary; score: number } | null)?.itinerary ?? null;
}

/** "about 0.8 mi", "about 3 mi", or the honest "distance unknown". */
export function describeLeg(leg: Leg): string {
  if (leg.miles === null) return "distance unknown";
  if (leg.miles < 0.1) return "next door";
  return `about ${leg.miles < 10 ? leg.miles.toFixed(1) : Math.round(leg.miles)} mi`;
}
