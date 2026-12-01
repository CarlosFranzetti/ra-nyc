import type { Artist, Event } from "@/types/event";

/**
 * Helpers for the search sheet that need no React: how a result matched, which
 * DJs and venues the results name, and how far back a range reaches in words.
 *
 * All of it is computed from the answer already on screen. The API does not say
 * how a result matched, and nothing here asks it to: no request, no new field.
 */

/**
 * Lowercase, accents stripped, everything that is not a letter or digit turned
 * into one space. The same folding `MapSheet` and `venueLookup` use, so "Nick
 * León" and "nick leon" are one string whichever side typed them.
 */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(text: string): string[] {
  const folded = fold(text);
  return folded ? folded.split(" ") : [];
}

/** What a search is matched against: the title, the lineup and the venue. */
function haystack(event: Event): string {
  return fold([event.title, event.venue.name, ...event.artists.map((a) => a.name)].join(" "));
}

/**
 * Whether the words of the query all appear, as written, in the event.
 *
 * Substring rather than whole-word, because that is what typing is: "lak"
 * means Lakuti. What this is *not* is forgiving. The server finds "thoe parish"
 * a Theo Parrish night and a Paris café; neither contains "thoe", so neither is
 * an exact match, and the sheet says so.
 */
export function matchesExactly(event: Event, query: string): boolean {
  const wanted = tokens(query);
  if (wanted.length === 0) return true;
  const hay = haystack(event);
  return wanted.every((word) => hay.includes(word));
}

export interface SplitResults {
  exactUpcoming: Event[];
  exactPast: Event[];
  /** Upcoming first, then past, each in the order the server ranked them. */
  close: Event[];
}

export function splitMatches(upcoming: Event[], past: Event[], query: string): SplitResults {
  const exactUpcoming: Event[] = [];
  const exactPast: Event[] = [];
  const closeUpcoming: Event[] = [];
  const closePast: Event[] = [];
  for (const event of upcoming) (matchesExactly(event, query) ? exactUpcoming : closeUpcoming).push(event);
  for (const event of past) (matchesExactly(event, query) ? exactPast : closePast).push(event);
  return { exactUpcoming, exactPast, close: [...closeUpcoming, ...closePast] };
}

/** Edit distance, capped: this only ever asks "is it at most two?". */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  // Optimal string alignment: a swap of two neighbours ("thoe" for "theo") is
  // one slip, because it is the commonest one a thumb makes.
  let beforeLast: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      let cost = Math.min(
        previous[j]! + 1,
        row[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, beforeLast[j - 2]! + 1);
      }
      row[j] = cost;
    }
    beforeLast = previous;
    previous = row;
  }
  return previous[b.length]! <= max;
}

/** A typo's worth of slack for a word long enough to survive one. */
function slack(word: string): number {
  return word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
}

/**
 * Whether a name is what the query was reaching for: every word of the query
 * is inside some word of the name, or one slip away from it.
 *
 * The slip is why "thoe parish" offers Theo Parrish as a DJ, and the bound on it
 * is why it does not also offer every Paris in the lineup: a word under four
 * letters must match exactly, and one slip is all a word under eight gets.
 */
export function nameMatches(name: string, query: string): boolean {
  const wanted = tokens(query);
  const have = tokens(name);
  if (wanted.length === 0 || have.length === 0) return false;
  return wanted.every((word) =>
    have.some((part) => part.includes(word) || within(word, part, slack(word))),
  );
}

export interface Entities {
  djs: { artist: Artist; events: number }[];
  venues: { name: string; events: number }[];
}

/**
 * The DJs and venues the results name that the query is about, most-present
 * first. A person who turns up in four of the results is the answer; one who
 * turns up in one lineup out of a list of twenty is a co-bill.
 *
 * Counted once per event, deduplicated by the DJ's id (or, lacking one, the
 * folded name) and by the venue's folded name.
 */
export function entitiesIn(events: Event[], query: string, limits = { djs: 3, venues: 2 }): Entities {
  const djs = new Map<string, { artist: Artist; events: number }>();
  const venues = new Map<string, { name: string; events: number }>();

  for (const event of events) {
    const seen = new Set<string>();
    for (const artist of event.artists) {
      const key = artist.id || fold(artist.name);
      if (!key || seen.has(key) || !nameMatches(artist.name, query)) continue;
      seen.add(key);
      const row = djs.get(key);
      if (row) row.events += 1;
      else djs.set(key, { artist, events: 1 });
    }
    const venueKey = fold(event.venue.name);
    if (venueKey && nameMatches(event.venue.name, query)) {
      const row = venues.get(venueKey);
      if (row) row.events += 1;
      else venues.set(venueKey, { name: event.venue.name, events: 1 });
    }
  }

  const byCount = <T extends { events: number }>(a: T, b: T) => b.events - a.events;

  // Two rows that read exactly the same are one answer to the person looking
  // at them, whatever ids lie behind them: a listing that names a DJ without an
  // id beside one that has it, or the same act entered twice. (RA tells two
  // different artists apart in the name itself, "Cosmo (NY)" and "Cosmo (IT)",
  // and those stay two rows.) The better-attested row keeps the tap.
  const byName = new Map<string, { artist: Artist; events: number }>();
  for (const row of [...djs.values()].sort(byCount)) {
    const name = fold(row.artist.name);
    const kept = byName.get(name);
    if (kept) kept.events += row.events;
    else byName.set(name, { ...row });
  }

  return {
    djs: [...byName.values()].sort(byCount).slice(0, limits.djs),
    venues: [...venues.values()].sort(byCount).slice(0, limits.venues),
  };
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number) => WORDS[n] ?? String(n);

/** "four months", "a year", "five years": how far `days` reaches, as a person says it. */
export function spanWords(days: number): string {
  if (days < 60) return `${days} days`;
  if (days < 365) return `${word(Math.round(days / 30.4))} months`;
  const years = Math.round(days / 365);
  return years <= 1 ? "a year" : `${word(years)} years`;
}

/** The quiet line under the field: what the results on screen cover. */
export function rangeLine(back: number): string {
  return `Upcoming and the last ${spanWords(back)}`;
}
