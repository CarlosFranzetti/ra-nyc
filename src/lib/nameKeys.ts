/**
 * The search's name folding, for the browser.
 *
 * These are copies of `normalizeName`, `searchKey` and `withinEditDistance` in
 * `api/_lib/normalize.ts`, which is what the server folds a search with. They
 * are copies rather than imports because nothing under `src/` may import from
 * `api/`: in the dev server that path is a URL the suites stub as an API
 * route, and in the build it would drag server code into the client's module
 * graph. `tests/unit/nameKeys.test.ts` runs both versions over the same
 * inputs, so the two cannot drift without a test going red.
 */

const TRANSLITERATIONS: Record<string, string> = {
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ħ: "h",
  ı: "i",
};

/** Strips accents, punctuation, case and RA's "(NY)" disambiguators. */
export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/&/g, "and")
    .replace(/[øæœßłđðþħı]/g, (c) => TRANSLITERATIONS[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "@": "a",
  $: "s",
  "!": "i",
};

/** Search-only key: `normalizeName`, then digits folded to the letters they ape. */
export function searchKey(value: string): string {
  return normalizeName(value.replace(/[0134578@$!]/g, (c) => LEET[c] ?? c));
}

/** Levenshtein distance, abandoned once it exceeds `max`. */
export function withinEditDistance(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  if (a === b) return true;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
      current.push(value);
      if (value < best) best = value;
    }
    if (best > max) return false;
    previous = current;
  }
  return previous[b.length]! <= max;
}
