/**
 * Everything RA tells us about an artist beyond their name, turned into signals
 * that can pick between same-named accounts.
 *
 * Name matching alone cannot separate two people called Cosmo. It never will:
 * the strings are identical, so no amount of tightening `isPlausibleMatch`
 * helps. What separates them is context — one is from New York and plays
 * Resolute parties, the other is not — and RA already publishes that in the
 * biography we fetch for the artist sheet and then use for nothing else.
 *
 * Two kinds of signal come out of here, and they are not equally strong:
 *
 * - **Handles.** A bio containing `soundcloud.com/objekt` is not corroboration,
 *   it is the answer. Nothing else in this file can outrank it.
 * - **Terms.** Places, labels, collectives and residencies. These only ever
 *   *rank* candidates that already passed the name test — never rescue one that
 *   failed it. Loosening matching in exchange for a keyword overlap would trade
 *   a rare wrong answer for a common one.
 *
 * The bio is often missing (RA's `biography` field is a guess at their schema,
 * and plenty of artists have no prose). With no bio this yields an empty
 * context and resolution behaves exactly as it did before — the parenthetical
 * signal below is the one part that always works.
 */

import { normalizeName } from "./normalize.js";

/** What RA says about where an artist is from. Every field is optional upstream. */
export interface RaOrigin {
  /** Two-letter code, only when RA's `urlCode` actually looks like one. */
  iso2: string | null;
  countryName: string | null;
}

export interface ArtistContext {
  /**
   * Profile handles. Decisive when present, but see `handleSource`: one lifted
   * out of free text is only as trustworthy as the sentence it came from.
   */
  handles: {
    soundcloud: string | null;
    mixcloud: string | null;
    /**
     * Read out of a biography and used only as evidence: an account whose own
     * description names the same Instagram is very probably the same person.
     * Never shown, never searched for.
     */
    instagram?: string | null;
  };
  /**
   * Where the SoundCloud handle came from. A structured RA field is the
   * artist's own statement; a handle regexed out of a biography can as easily
   * be a collaborator, a label or a mix host.
   */
  handleSource: { soundcloud: "structured" | "bio" | null };
  /**
   * Normalised corroborating terms — places, labels, collectives, radio shows.
   * Ranking only.
   */
  terms: string[];
  /**
   * Named things the biography ties the artist to, in display form: a party, a
   * label, a radio show. A set's title or uploader that carries one of these
   * next to the artist's name is a set, whoever uploaded it. Places are left
   * out on purpose (see `bioEvidence`); the lineup index adds venues to this
   * list in the resolver.
   */
  evidence?: string[];
  /**
   * What to put beside the name in a track search, best first and varied (a
   * label, a radio show, a venue) rather than three of one kind. Absent means
   * the first of `evidence`, which is what the resolver did before the dossier.
   */
  queryTerms?: string[];
  /**
   * Where the artist is from, as far as anything says. Absent when nothing does,
   * so every consumer has to cope with it missing — which is the normal case
   * until RA's schema is confirmed.
   */
  origin?: {
    iso2: string | null;
    places: string[];
    /**
     * Countries the artist is placed in by something structured (RA's resident
     * and home country, the countries of the cities their bio says they live
     * in). Empty when only a name suffix such as "(US)" says anything, because
     * that is a tiebreaker RA wrote, not a statement about where they live.
     */
    countries?: string[];
  };
  /**
   * The strongest named things the artist is tied to - labels, parties, radio
   * shows, residencies - as display strings, best first. An account whose own
   * description names one is very probably theirs, so scoring rewards it. This
   * is a subset of `evidence` and never contains a learned or index-only term.
   */
  affiliations?: string[];
  /**
   * Terms learned from an account or a set found on an earlier resolve. They
   * may help *keep a track*; they never help *confirm an account*, because the
   * account they came from may have been the wrong one.
   */
  learned?: string[];
}

export const EMPTY_CONTEXT: ArtistContext = {
  handles: { soundcloud: null, mixcloud: null, instagram: null },
  handleSource: { soundcloud: null },
  terms: [],
  evidence: [],
};

/**
 * Paths on those hosts that are site furniture rather than someone's account.
 * `soundcloud.com/search?q=…` in a bio would otherwise resolve the artist to a
 * user called "search".
 */
const RESERVED_HANDLES = new Set([
  "search", "discover", "stream", "upload", "settings", "you", "pages", "tags",
  "charts", "popular", "categories", "people", "terms", "privacy", "imprint",
  "jobs", "mobile", "premium", "pro", "signin", "login", "logout", "about",
  // Instagram furniture: a post or a reel is not someone's account.
  "p", "reel", "reels", "explore", "accounts", "stories", "tv",
]);

/**
 * The leading group is doing real work in both directions: `(?:[\w-]+\.)*`
 * admits the `www.` a bio is far more likely to contain than a bare host, while
 * requiring a literal dot in front of the host keeps `notsoundcloud.com` — and
 * every other lookalike domain — out.
 */
const HANDLE_PATTERNS = {
  soundcloud: /(?:^|[^\w.-])(?:[\w-]+\.)*soundcloud\.com\/([a-zA-Z0-9_-]{2,40})/g,
  mixcloud: /(?:^|[^\w.-])(?:[\w-]+\.)*mixcloud\.com\/([a-zA-Z0-9_-]{2,40})/g,
  // Instagram handles may carry dots and a leading underscore pair.
  instagram: /(?:^|[^\w.-])(?:[\w-]+\.)*instagram\.com\/([a-zA-Z0-9_.]{2,30})/g,
} as const;

function firstHandle(text: string, pattern: RegExp): string | null {
  // Fresh lastIndex per call: these are module-level /g regexes and would
  // otherwise resume mid-string on the second artist resolved by an instance.
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const handle = match[1];
    if (handle && !RESERVED_HANDLES.has(handle.toLowerCase())) return handle;
  }
  return null;
}

/**
 * Words that get a capital because a sentence started, not because they name
 * anything. Without this the proper-noun sweep below returns "Since", "After"
 * and "Born" for half the bios on RA.
 */
const SENTENCE_WORDS = new Set([
  "the", "this", "that", "these", "those", "his", "her", "their", "its",
  "he", "she", "they", "it", "one", "two", "both", "after", "since", "while",
  "with", "from", "for", "and", "but", "als", "now", "today", "born", "based",
  "having", "over", "under", "before", "during", "through", "between", "when",
  "where", "what", "who", "why", "how", "there", "here", "then", "than",
  "also", "however", "although", "though", "despite", "across", "alongside",
  "his", "not", "such", "much", "many", "most", "more", "less", "first",
  "second", "third", "next", "last", "early", "late", "new", "old", "own",
  "music", "musician", "artist", "producer", "label", "records", "record",
  "dj", "set", "sets", "album", "ep", "release", "releases", "track", "tracks",
  "club", "night", "nights", "party", "parties", "sound", "sounds", "style",
]);

/**
 * Places worth corroborating on.
 *
 * Not an attempt at a gazetteer — these are the scenes whose names actually
 * recur in RA bios, and a location is the single most discriminating fact about
 * two DJs with the same name. Multi-word entries are matched before the sweep
 * runs so "New York" survives as one term.
 */
const PLACES: readonly string[] = [
  "new york", "new york city", "nyc", "brooklyn", "queens", "manhattan",
  "bronx", "ridgewood", "bushwick", "united states", "america", "usa",
  "berlin", "london", "paris", "amsterdam", "rotterdam", "detroit", "chicago",
  "los angeles", "san francisco", "montreal", "toronto", "mexico city",
  "bogota", "tokyo", "osaka", "seoul", "shanghai", "melbourne", "sydney",
  "glasgow", "manchester", "bristol", "leeds", "dublin", "lisbon", "madrid",
  "barcelona", "milan", "rome", "naples", "athens", "istanbul", "tel aviv",
  "johannesburg", "cape town", "lagos", "nairobi", "kampala", "durban",
  "copenhagen", "stockholm", "oslo", "helsinki", "reykjavik", "warsaw",
  "krakow", "prague", "budapest", "vienna", "zurich", "geneva", "brussels",
  "antwerp", "hamburg", "cologne", "frankfurt", "leipzig", "munich",
  "buenos aires", "sao paulo", "rio de janeiro", "santiago", "lima",
  // US cities and states. The list above was Europe-heavy, so a bio saying
  // "Southwest Florida-based" never registered as the contradiction it is when
  // the artist is "(NY)" — and that exact bio was shown as a New York DJ's.
  "miami", "houston", "atlanta", "dallas", "austin", "seattle", "portland",
  "denver", "boston", "philadelphia", "baltimore", "washington", "new orleans",
  "las vegas", "phoenix", "san diego", "minneapolis", "pittsburgh", "cleveland",
  "columbus", "nashville", "charlotte", "oakland", "honolulu", "san jose",
  "sacramento", "st louis", "kansas city", "salt lake city", "providence",
  "hollywood", "florida", "california", "texas", "new jersey", "massachusetts",
  "illinois", "michigan", "ohio", "pennsylvania", "colorado", "oregon",
  "nevada", "arizona", "louisiana", "tennessee", "north carolina", "virginia",
  "maryland", "connecticut", "hawaii", "new mexico", "minnesota", "wisconsin",
  // Added with the dossier, which compares a candidate's city with the DJ's
  // country, so a city has to be known to be placed. Cities that are also
  // ordinary words or common names (Venice, Central, Orange) are left out.
  "porto", "lyon", "marseille", "toulouse", "nantes", "brighton", "cardiff",
  "edinburgh", "belfast", "sheffield", "newcastle", "nottingham", "liverpool",
  "gothenburg", "malmo", "bergen", "tallinn", "riga", "vilnius",
  "kyiv", "bucharest", "sofia", "belgrade", "zagreb", "ljubljana", "sarajevo",
  "tbilisi", "beirut", "cairo", "casablanca", "dakar", "accra", "mumbai",
  "delhi", "bangalore", "bangkok", "jakarta", "manila", "singapore",
  "hong kong", "taipei", "kuala lumpur", "hanoi", "auckland", "wellington",
  "perth", "brisbane", "vancouver", "calgary", "ottawa", "havana", "san juan",
  "medellin", "quito", "montevideo", "guadalajara", "monterrey", "benidorm",
  "ibiza", "seville", "bilbao", "lisboa", "turin", "bologna",
  "palermo", "dusseldorf", "stuttgart", "dresden", "bonn",
  "ghent", "bruges", "lausanne", "basel", "salzburg", "graz", "bratislava",
  "buffalo", "rochester", "albany", "raleigh", "orlando", "tampa",
  "memphis", "louisville", "indianapolis", "milwaukee", "tucson",
  "albuquerque", "anchorage", "new haven", "long island", "jersey city",
  "hoboken", "staten island", "harlem",
];

/**
 * Where a place is, as an ISO country code. Only the curated places above, and
 * only so a candidate's city can be tested against the DJ's *country*: a DJ
 * whose RA profile says Italy is not the one whose SoundCloud says Brooklyn,
 * and nothing finer than a country is claimed here. Regions that span countries
 * ("america") are the country they mean in this scene.
 */
const PLACE_COUNTRY: Record<string, string> = Object.fromEntries(
  (
    [
      ["US", "new york|new york city|nyc|brooklyn|queens|manhattan|bronx|ridgewood|bushwick|united states|america|usa|detroit|chicago|los angeles|san francisco|miami|houston|atlanta|dallas|austin|seattle|portland|denver|boston|philadelphia|baltimore|washington|new orleans|las vegas|phoenix|san diego|minneapolis|pittsburgh|cleveland|columbus|nashville|charlotte|oakland|honolulu|san jose|sacramento|st louis|kansas city|salt lake city|providence|hollywood|florida|california|texas|new jersey|massachusetts|illinois|michigan|ohio|pennsylvania|colorado|oregon|nevada|arizona|louisiana|tennessee|north carolina|virginia|maryland|connecticut|hawaii|new mexico|minnesota|wisconsin|buffalo|rochester|albany|raleigh|orlando|tampa|memphis|louisville|indianapolis|milwaukee|tucson|albuquerque|anchorage|new haven|long island|jersey city|hoboken|staten island|harlem"],
      ["DE", "berlin|hamburg|cologne|frankfurt|leipzig|munich|dusseldorf|stuttgart|dresden|bonn"],
      ["GB", "london|manchester|bristol|leeds|glasgow|brighton|cardiff|edinburgh|belfast|sheffield|newcastle|nottingham|liverpool"],
      ["IE", "dublin"],
      ["FR", "paris|lyon|marseille|toulouse|nantes"],
      ["NL", "amsterdam|rotterdam"],
      ["BE", "brussels|antwerp|ghent|bruges"],
      ["PT", "lisbon|lisboa|porto"],
      ["ES", "madrid|barcelona|benidorm|ibiza|seville|bilbao"],
      ["IT", "milan|rome|naples|turin|bologna|palermo"],
      ["GR", "athens"],
      ["TR", "istanbul"],
      ["IL", "tel aviv"],
      ["ZA", "johannesburg|cape town|durban"],
      ["NG", "lagos"],
      ["KE", "nairobi"],
      ["UG", "kampala"],
      ["DK", "copenhagen"],
      ["SE", "stockholm|gothenburg|malmo"],
      ["NO", "oslo|bergen"],
      ["FI", "helsinki"],
      ["IS", "reykjavik"],
      ["PL", "warsaw|krakow"],
      ["CZ", "prague"],
      ["HU", "budapest"],
      ["AT", "vienna|salzburg|graz"],
      ["CH", "zurich|geneva|lausanne|basel"],
      ["SK", "bratislava"],
      ["EE", "tallinn"],
      ["LV", "riga"],
      ["LT", "vilnius"],
      ["UA", "kyiv"],
      ["RO", "bucharest"],
      ["BG", "sofia"],
      ["RS", "belgrade"],
      ["HR", "zagreb"],
      ["SI", "ljubljana"],
      ["BA", "sarajevo"],
      ["GE", "tbilisi"],
      ["LB", "beirut"],
      ["EG", "cairo"],
      ["MA", "casablanca"],
      ["SN", "dakar"],
      ["GH", "accra"],
      ["IN", "mumbai|delhi|bangalore"],
      ["TH", "bangkok"],
      ["ID", "jakarta"],
      ["PH", "manila"],
      ["SG", "singapore"],
      ["HK", "hong kong"],
      ["TW", "taipei"],
      ["MY", "kuala lumpur"],
      ["VN", "hanoi"],
      ["NZ", "auckland|wellington"],
      ["AU", "melbourne|sydney|perth|brisbane"],
      ["CA", "montreal|toronto|vancouver|calgary|ottawa"],
      ["JP", "tokyo|osaka"],
      ["KR", "seoul"],
      ["CN", "shanghai"],
      ["MX", "mexico city|guadalajara|monterrey"],
      ["CO", "bogota|medellin"],
      ["AR", "buenos aires"],
      ["BR", "sao paulo|rio de janeiro"],
      ["CL", "santiago"],
      ["PE", "lima"],
      ["CU", "havana"],
      ["PR", "san juan"],
      ["EC", "quito"],
      ["UY", "montevideo"],
    ] as [string, string][]
  ).flatMap(([iso, names]) =>
    names.split("|").map((n) => [normalizeName(n), iso] as const),
  ),
);

/** Countries by name, for a candidate that names one instead of a city. */
const COUNTRY_NAMES: Record<string, string> = Object.fromEntries(
  (
    [
      ["US", "united states|united states of america|usa|america"],
      ["GB", "united kingdom|uk|england|scotland|wales|great britain|britain"],
      ["DE", "germany|deutschland"], ["FR", "france"], ["IT", "italy|italia"],
      ["ES", "spain|espana"], ["PT", "portugal"], ["NL", "netherlands|holland"],
      ["BE", "belgium"], ["CH", "switzerland"], ["AT", "austria"], ["IE", "ireland"],
      ["SE", "sweden"], ["NO", "norway"], ["DK", "denmark"], ["FI", "finland"],
      ["PL", "poland"], ["GR", "greece"], ["TR", "turkey"], ["JP", "japan"],
      ["AU", "australia"], ["CA", "canada"], ["MX", "mexico"], ["BR", "brazil"],
      ["AR", "argentina"], ["ZA", "south africa"], ["IL", "israel"],
    ] as [string, string][]
  ).flatMap(([iso, names]) => names.split("|").map((n) => [normalizeName(n), iso] as const)),
);

/** Longest first, so "new york city" wins over "new york" over "york". */
const PLACES_BY_LENGTH = [...PLACES].sort((a, b) => b.length - a.length);

const PLACE_KEYS = new Set(PLACES.map((p) => compact(p)));

/**
 * Places that are countries rather than somewhere you could be "from" in the
 * sense that tells two same-named DJs apart. An artist whose only known origin
 * is "US" is not contradicted by a bio that says Miami — Miami is in the US.
 */
const COUNTRY_LEVEL = new Set(
  ["united states", "usa", "america", "us", "united kingdom", "uk", "england",
    "scotland", "wales", "great britain", "britain"].map((p) => compact(p)),
);

/**
 * Short region codes, and what a bio or a profile says instead of them.
 *
 * RA disambiguates with "Cosmo (NY)", but nobody writes "NY" in a SoundCloud
 * bio; they write Brooklyn, or New York, or NYC. Without this the one signal
 * that survives an artist having no biography matched "company" and missed
 * "Brooklyn / New York resident".
 *
 * `metro` regions are small enough that knowing one place means knowing the
 * rest: a Brooklyn DJ is a New York DJ. Country-sized ones are not — a London
 * DJ has not told us they are from Glasgow.
 *
 * `codeIsWord` marks codes that are also ordinary English or Romance words, so
 * the bare code only counts when written in capitals: "join us" is not a claim
 * about the United States, "LA-based" is a claim about Los Angeles.
 */
const REGIONS: Record<string, { aliases: string[]; metro: boolean; codeIsWord?: boolean }> = {
  ny: {
    aliases: ["new york", "new york city", "nyc", "brooklyn", "queens", "manhattan", "bronx"],
    metro: true,
  },
  la: { aliases: ["los angeles", "hollywood"], metro: true, codeIsWord: true },
  sf: { aliases: ["san francisco", "oakland", "bay area"], metro: true },
  dc: { aliases: ["washington dc", "washington"], metro: true },
  us: { aliases: ["united states", "usa", "america"], metro: false, codeIsWord: true },
  uk: {
    aliases: [
      "united kingdom", "great britain", "britain", "england", "scotland", "wales",
      "london", "manchester", "glasgow", "bristol", "leeds",
    ],
    metro: false,
  },
};

const REGION_ALIASES: Record<string, string[]> = Object.fromEntries(
  Object.entries(REGIONS).map(([code, r]) => [code, r.aliases.map(compact)]),
);

/** `normalizeName` for one phrase, hoisted so the tables above can use it. */
function compact(value: string): string {
  return normalizeName(value);
}

/**
 * Everything a region code stands for, itself included, or just `[place]` when
 * it is not one. Metro-level places pull in their whole region (see above).
 */
function expandPlace(place: string, viaCode: boolean): string[] {
  const key = compact(place);
  if (REGION_ALIASES[key]) return [key, ...REGION_ALIASES[key]!];
  for (const [code, region] of Object.entries(REGIONS)) {
    if (!viaCode && !region.metro) continue;
    const aliases = REGION_ALIASES[code]!;
    if (aliases.includes(key)) return [code, ...aliases];
  }
  return [key];
}

/** Bounds the work done per candidate later; bios can be several paragraphs. */
const MAX_TERMS = 24;

/** Below this a "term" is too generic to corroborate anything. */
const MIN_TERM_LENGTH = 4;

/**
 * Runs of adjacent capitalised words — how labels, collectives, venues and
 * radio shows appear in prose. "Underground Resistance", "RA Podcast",
 * "Tresor", "Resolute" all come out of this without being listed anywhere.
 *
 * Deliberately broken by lowercase words. An earlier version stepped over
 * "and" to catch names like "Rush Hour", and "played Tresor and Berghain"
 * became the single term `tresorandberghain` — matching nothing, and losing
 * both real ones.
 */
const PROPER_NOUN = /\b([A-Z][\w&'’-]+(?:\s+[A-Z][\w&'’-]+){0,3})\b/g;

function addTerm(
  into: Set<string>,
  raw: string,
  exclude: string,
  minLength = MIN_TERM_LENGTH,
): void {
  const term = normalizeName(raw);
  if (term.length < minLength) return;
  if (term === exclude) return;
  if (SENTENCE_WORDS.has(term)) return;
  into.add(term);
}

/**
 * A multi-word run contributes both itself and its parts: "The Bunker New York"
 * is worth having whole, but a candidate that only says "Bunker" should still
 * score. Single words add nothing extra, so they skip the second pass.
 */
function addRun(into: Set<string>, run: string, exclude: string): void {
  addTerm(into, run, exclude);
  const words = run.split(/\s+/);
  if (words.length < 2) return;
  for (const word of words) addTerm(into, word, exclude);
}

// ─── Word-boundary matching ─────────────────────────────────────────────────

/** Longest multi-word term we ever look for; PROPER_NOUN tops out at four words. */
const MAX_GRAM_WORDS = 5;

interface Haystack {
  /** Every run of 1..5 adjacent words, each joined with no separator. */
  grams: Set<string>;
  /** Two-letter tokens written in capitals, lowercased — see `codeIsWord`. */
  capitals: Set<string>;
}

/**
 * Terms are compared as whole words, never as substrings.
 *
 * The old test was `haystack.includes(term)` over a string with every space and
 * punctuation mark removed — which is how "ny" matched inside "company", "many",
 * "funny" and "sunny" (1 point each) while "Brooklyn / New York resident"
 * scored 0. Tokenising first and joining *runs of whole tokens* keeps the one
 * property the old approach had on purpose: the term `newyork` still finds
 * "New York", and `rapodcast` still finds "RA Podcast", because both normalise
 * to the same run of tokens. What it can no longer do is find a term in the
 * middle of a word.
 */
function haystackOf(texts: (string | null | undefined)[]): Haystack {
  const grams = new Set<string>();
  const capitals = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    const tokens = text
      .split(/[^\p{L}\p{N}]+/u)
      .map((t) => normalizeName(t))
      .filter(Boolean);
    for (let i = 0; i < tokens.length; i += 1) {
      let gram = "";
      for (let n = 0; n < MAX_GRAM_WORDS && i + n < tokens.length; n += 1) {
        gram += tokens[i + n];
        grams.add(gram);
      }
    }
    for (const m of text.matchAll(/(?<![A-Za-z0-9])[A-Z]{2}(?![A-Za-z0-9])/g)) {
      capitals.add(m[0].toLowerCase());
    }
  }
  return { grams, capitals };
}

function termHit(term: string, hay: Haystack): boolean {
  const region = REGIONS[term];
  if (region?.codeIsWord ? hay.capitals.has(term) : hay.grams.has(term)) return true;
  return REGION_ALIASES[term]?.some((alias) => hay.grams.has(alias)) ?? false;
}

/** Which curated places a text names, as normalised terms. */
export function placesMentioned(...texts: (string | null | undefined)[]): string[] {
  const hay = haystackOf(texts);
  const found: string[] = [];
  for (const place of PLACES_BY_LENGTH) {
    const key = compact(place);
    if (hay.grams.has(key) && !found.includes(key)) found.push(key);
  }
  return found;
}

/**
 * Every normalised name a country goes by in this scene, for the two that
 * have several: `US` is also "united states", "usa" and "america". Others are
 * their own name only, which the caller already has.
 */
export function countryAliases(iso2: string): string[] {
  const code = iso2.toUpperCase() === "GB" ? "uk" : iso2.toLowerCase();
  return REGION_ALIASES[code] ? [code, ...REGION_ALIASES[code]!] : [];
}

/** The ISO country a curated place is in, when we know. */
export function countryOfPlace(place: string): string | null {
  return PLACE_COUNTRY[compact(place)] ?? null;
}

/** Countries named, or implied by a curated city, in a text: `["PT"]` for "Lisbon-based". */
export function countriesIn(...texts: (string | null | undefined)[]): string[] {
  const hay = haystackOf(texts);
  const found = new Set<string>();
  for (const place of placesMentioned(...texts)) {
    const iso = PLACE_COUNTRY[place];
    if (iso) found.add(iso);
  }
  for (const [name, iso] of Object.entries(COUNTRY_NAMES)) {
    if (hay.grams.has(name)) found.add(iso);
  }
  return [...found];
}

/** The display form of a curated place key: "newyork" is not what a person reads. */
const PLACE_DISPLAY = new Map<string, string>(PLACES.map((p) => [compact(p), p] as const));

export function placeDisplay(key: string): string {
  const plain = PLACE_DISPLAY.get(compact(key)) ?? key;
  if (/^(?:nyc|usa|uk)$/i.test(plain)) return plain.toUpperCase();
  return plain.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/** What a bio says about the relation between the artist and one place. */
export type PlaceRole = "based" | "moved" | "origin" | "mentioned";

export interface PlaceMention {
  /** Normalised key, as `placesMentioned` returns. */
  place: string;
  role: PlaceRole;
  /** Where in the text, so a later claim can outrank an earlier one. */
  at: number;
}

const BASED_BEFORE =
  /(?:based|living|lives|live|residing|resides|resident|settled|home|now|currently)\s+(?:(?:out of|in|at|near)\s+)?$/;
const MOVED_BEFORE = /(?:moved|relocated|moving|migrated|returned|went)\s+(?:back\s+)?(?:to|in)\s+$/;
const ORIGIN_BEFORE =
  /(?:born|raised|grew up|brought up|from|native of|hails from|originally from|originally|roots in|bred)\s+(?:and\s+(?:raised|bred|brought up)\s+)?(?:in|by|from)?\s*$/;
const BASED_AFTER = /^\s*[-–]?\s*(?:based|resident|dwelling|bound)\b/;
const ORIGIN_AFTER = /^\s*[-–]?\s*(?:born|raised|native|bred)\b/;

/**
 * Every curated place a text names, with how the text uses it. Plain words
 * around the mention decide: "based in Lisbon", "Lisbon-based" and "currently
 * residing in Brooklyn" say where someone lives; "born in Ohio" and "Paris-born"
 * say where they are from; "moved to Berlin" says where they went, not that
 * they are still there. Anything else is a mention and nothing more.
 *
 * Reads a lowercased, accent-stripped copy, so "Zürich" and "zurich" are one.
 */
export function placeMentions(text: string | null | undefined): PlaceMention[] {
  if (!text) return [];
  const translit: Record<string, string> = { ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ħ: "h", ı: "i" };
  const plain = text
    .toLowerCase()
    .replace(/[øæœßłđðþħı]/g, (c) => translit[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const out: PlaceMention[] = [];
  const taken: [number, number][] = [];
  for (const place of PLACES_BY_LENGTH) {
    const re = new RegExp(`(?<![a-z0-9])${place.replace(/ /g, "\\s+")}(?![a-z0-9])`, "g");
    for (const m of plain.matchAll(re)) {
      const at = m.index ?? 0;
      const end = at + m[0].length;
      // "new york city" was found first; "new york" inside it is the same mention.
      if (taken.some(([s0, e0]) => at >= s0 && end <= e0)) continue;
      taken.push([at, end]);
      const before = plain.slice(Math.max(0, at - 48), at);
      const after = plain.slice(end, end + 24);
      const role: PlaceRole =
        ORIGIN_BEFORE.test(before) || ORIGIN_AFTER.test(after)
          ? "origin"
          : BASED_BEFORE.test(before) || BASED_AFTER.test(after)
            ? "based"
            : MOVED_BEFORE.test(before)
              ? "moved"
              : "mentioned";
      out.push({ place: compact(place), role, at });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// ─── Evidence terms ─────────────────────────────────────────────────────────

/**
 * Words a biography is full of that tie the artist to nothing: brands, months,
 * nationalities. `SENTENCE_WORDS` already keeps out the sentence-initial
 * capitals; these are the capitalised ones that survive it.
 */
const NOT_EVIDENCE = new Set([
  "soundcloud", "mixcloud", "youtube", "bandcamp", "instagram", "facebook",
  "twitter", "spotify", "beatport", "discogs", "resident", "advisor",
  "january", "february", "march", "april", "june", "july", "august",
  "september", "october", "november", "december", "monday", "tuesday",
  "wednesday", "thursday", "friday", "saturday", "sunday", "french", "german",
  "british", "american", "italian", "spanish", "dutch", "english", "european",
  // Demonyms and regions that survive the proper-noun sweep and name nothing.
  "parisian", "african", "asian", "latin", "brazilian", "portuguese", "japanese",
  "chinese", "korean", "caribbean", "scandinavian", "nordic", "midwest", "mexican",
  "russian", "polish", "turkish", "greek", "swedish", "belgian", "irish",
  "scottish", "australian", "canadian", "eastcoast", "westcoast", "originating",
  // Roles and verbs a bio opens a sentence with.
  "founder", "founders", "cofounder", "curator", "promoter", "member", "owner",
  "host", "hosts", "based", "raised", "regular", "resident", "residents",
  "bookings", "booking", "contact", "management", "releases", "release", "email",
]);

/**
 * Words that name a kind of thing, not a particular one. A title that carries
 * "the name" and "club" is no more the artist's than one carrying the name and
 * "house", so these never count as evidence by themselves: a term has to hold
 * at least one word that is not on this list and not a place.
 */
const GENERIC_WORDS = new Set([
  "house", "techno", "live", "club", "mix", "music", "records", "record",
  "recordings", "festival", "party", "parties", "radio", "studio", "sound",
  "sounds", "session", "sessions", "podcast", "series", "show", "warehouse",
  "lounge", "bar", "hall", "room", "night", "nights", "disco", "electronic",
  "dance", "bass", "trance", "ambient", "set", "sets", "dj", "djs", "official",
  "presents", "label", "collective", "crew", "events", "event", "theatre",
  "theater", "gallery", "space", "garden", "rooftop", "basement", "terrace",
  "stage", "tour", "vol", "volume", "guest", "mixtape", "the", "and", "with",
  "world", "city", "underground", "audio", "productions", "entertainment",
  // Genres and scenes: a title that carries the name and "ghetto tech" is no
  // more the artist's than one that carries the name and "house".
  "hiphop", "hip", "hop", "jungle", "percussion", "genres", "genre", "ghetto",
  "tech", "afro", "deep", "soul", "funk", "jazz", "reggae", "dub", "dubstep",
  "grime", "garage", "breaks", "breakbeat", "drum", "amapiano", "gqom",
  "afrobeat", "cumbia", "reggaeton", "dancehall", "hardcore", "gabber",
  "industrial", "minimal", "acid", "electro", "balearic", "experimental",
  "vocal", "classic", "downtempo", "pop", "rock", "punk", "synth", "bossa",
  "nova", "southern", "northern", "eastern", "western", "latin",
]);

/**
 * Whether a term is specific enough to tie a title to one artist.
 *
 * Not a country or region code ("US", "UK", "NY": all shorter than the floor
 * below, and the RA suffix is never read as evidence anyway), not a genre or
 * a generic word, and not a place on its own: "Lisbon" is in half the titles
 * of every set recorded there. A place may still help *choose an account*; it
 * does not, alone, make a track the artist's.
 */
export function isDistinctiveTerm(term: string, self = ""): boolean {
  const key = compact(term);
  if (key.length < 5 || key === self || (self && key.includes(self))) return false;
  if (PLACE_KEYS.has(key)) return false;
  const words = term.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.some((w) => w.length >= 3 && !GENERIC_WORDS.has(w) && !PLACE_KEYS.has(compact(w)));
}

/**
 * The named things a biography ties an artist to, in display form, best first:
 * a party, a label, a radio show. "founder of the oDYSea parties, releases on
 * Tresydos" yields `oDYSea` and `Tresydos`.
 *
 * Three shapes, in this order, because the earlier ones are the more specific:
 * a word with a capital in the middle (`oDYSea`, which the proper-noun sweep
 * cannot see because it needs a capital at a word boundary), a multi-word run
 * of capitals, and a lone capitalised word of six letters or more.
 *
 * **Places are excluded.** "Lisbon" is in half the bios on RA and half the
 * titles of every boiler-room set filmed there; a title carrying the name and
 * a city is not thereby the artist's set. Places still reach the matcher
 * through `terms` and `origin`, which is where they are weighed.
 */
export function bioEvidence(name: string, biography: string | null | undefined): string[] {
  if (!biography) return [];
  const self = normalizeName(name);
  const seen = new Set<string>();
  const mixed: string[] = [];
  const runs: string[] = [];
  const singles: string[] = [];

  const push = (into: string[], raw: string): void => {
    const text = raw.replace(/['\u2019]s?$/i, "").trim();
    const key = compact(text);
    if (key.length < 4 || key === self || seen.has(key)) return;
    if (SENTENCE_WORDS.has(key) || NOT_EVIDENCE.has(key) || PLACE_KEYS.has(key)) return;
    if (!isDistinctiveTerm(text, self)) return;
    seen.add(key);
    into.push(text);
  };

  for (const match of biography.matchAll(/\b[a-z]+[A-Z][A-Za-z]*\b/g)) push(mixed, match[0]);

  for (const match of biography.matchAll(PROPER_NOUN)) {
    // "New York City" is a place; with its "New" taken for a sentence's first
    // word it would be "York City", which is nothing.
    if (PLACE_KEYS.has(compact(match[1] ?? ""))) continue;
    const words = (match[1] ?? "").split(/\s+/);
    // A capital that opened a sentence is not part of a name: "For Playful
    // Manners" is "Playful Manners" with a preposition in front.
    while (words.length > 0 && SENTENCE_WORDS.has(compact(words[0]!))) words.shift();
    // The artist's own name inside a run ("Find Cosmo") is not a name of anything else.
    for (let i = words.length - 1; i >= 0; i -= 1) if (compact(words[i]!) === self) words.splice(i, 1);
    // "French-born" is an adjective with a hyphen in it, not a name.
    const kept = words.filter((w) => !/-[a-z]/.test(w));
    if (kept.length !== words.length || kept.length === 0) continue;
    if (kept.length > 1) push(runs, kept.join(" "));
    else if (compact(kept[0]!).length >= 6) push(singles, kept[0]!);
  }

  return [...mixed, ...runs, ...singles].slice(0, 8);
}

/** Mail hosts that say nothing about who owns the address. */
const MAIL_PROVIDERS = new Set([
  "gmail", "googlemail", "hotmail", "outlook", "yahoo", "icloud", "me", "live",
  "msn", "aol", "proton", "protonmail", "gmx", "web", "mail", "yandex", "qq",
]);

/** `odysearecords` is the label `odysea`: the suffix is what bandcamp subdomains add. */
const LABEL_SUFFIX = /(?:records|recordings|recs|rec|music|label|audio|sound)$/i;

/**
 * The named things an account says about itself, for an account we already
 * believe is the artist's: an `@handle` ("@odysea-lisboa" gives `odysea`), the
 * domain of an email address ("stijn@headsup.brussels" gives `headsup`), a
 * bandcamp subdomain ("odysearecords.bandcamp.com" gives `odysea`) and the
 * capitalised names the description carries. These are the artist's
 * collective, booking agency and labels, which is exactly what a radio show's
 * title says next to her name: "Heads Up w/ Penelope".
 *
 * Only ever called with a *confirmed* account's description. An unconfirmed one
 * may be someone else, and its words would then be evidence for the wrong
 * person.
 */
export function accountEvidence(name: string, description: string | null | undefined): string[] {
  if (!description) return [];
  const self = normalizeName(name);
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string | undefined): void => {
    const text = raw?.trim();
    const key = text ? compact(text) : "";
    if (!text || seen.has(key) || !isDistinctiveTerm(text, self)) return;
    seen.add(key);
    out.push(text);
  };

  // Preceded by neither a word character nor a dot, or it is an email's `@`.
  for (const m of description.matchAll(/(?<![\w.])@([A-Za-z0-9][A-Za-z0-9_.-]{2,})/g)) {
    add(m[1]?.split(/[-_.]/)[0]);
  }
  for (const m of description.matchAll(/[\w.+-]+@([a-z0-9-]+)\.[a-z.]{2,}/gi)) {
    const host = m[1]?.toLowerCase();
    if (host && !MAIL_PROVIDERS.has(host)) add(host);
  }
  for (const m of description.matchAll(/https?:\/\/([a-z0-9-]+)\.bandcamp\.com/gi)) {
    add(m[1]?.replace(LABEL_SUFFIX, ""));
  }
  for (const m of description.matchAll(/(?:soundcloud|mixcloud)\.com\/([a-z0-9][a-z0-9_-]{2,})/gi)) {
    add(m[1]?.split(/[-_]/)[0]);
  }
  for (const term of bioEvidence(name, description)) add(term);
  return out.slice(0, 8);
}

/**
 * Whether an account's own words about itself fit what we know of the artist,
 * without counting its popularity: a country that agrees, a city the artist is
 * from, a context term echoed, or the artist's own Instagram. Followers and
 * verification are deliberately absent. They say how big an account is, not
 * whose, and the question here is whether a bare display-name match has been
 * corroborated.
 */
export function isCorroborated(
  context: ArtistContext,
  candidate: Pick<CandidateProfile, "description" | "city" | "countryCode">,
): boolean {
  if (countryAgrees(context, candidate as CandidateProfile) === true) return true;
  const places = context.origin?.places ?? [];
  if (places.length > 0 && placesMentioned(candidate.description, candidate.city).some((p) => places.includes(p))) {
    return true;
  }
  if (contextScore(context, candidate.description, candidate.city) > 0) return true;
  const insta = context.handles.instagram?.toLowerCase();
  return Boolean(insta && insta.length >= 4 && candidate.description?.toLowerCase().includes(insta));
}

// ─── Building a context ─────────────────────────────────────────────────────

/** The same for RA's `instagram` field: a profile URL, `@name` or a bare name. */
export function instagramHandleFrom(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/instagram\.com\//i.test(value)) return firstHandle(value, HANDLE_PATTERNS.instagram);
  const bare = value.replace(/^@/, "");
  return /^[a-zA-Z0-9_.]{2,30}$/.test(bare) && !RESERVED_HANDLES.has(bare.toLowerCase()) ? bare : null;
}

/**
 * What a two-letter name suffix such as RA's "(NY)" or "(US)" says about where
 * an artist is: a region RA's own bios abbreviate, or an ISO country. The
 * number in "(2)" says nothing and returns null. A tiebreaker RA chose, so the
 * caller gives it medium confidence at best.
 */
export function suffixPlace(
  code: string,
): { name: string; kind: "region" | "country"; iso2: string | null } | null {
  const key = code.trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(key)) return null;
  const region = REGIONS[key];
  if (region) {
    const display = region.aliases[0] ?? key;
    if (key === "us") return { name: "United States", kind: "country", iso2: "US" };
    if (key === "uk") return { name: "United Kingdom", kind: "country", iso2: "GB" };
    return { name: placeDisplay(display), kind: "region", iso2: key === "ny" || key === "la" || key === "sf" || key === "dc" ? "US" : null };
  }
  if (["dj", "mc", "vs", "ii", "iv", "jr", "sr"].includes(key)) return null;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "region" }).of(key.toUpperCase());
    if (name && name.toLowerCase() !== key) return { name, kind: "country", iso2: key.toUpperCase() };
  } catch {
    // Not a region code.
  }
  return null;
}

/**
 * Reads a SoundCloud handle out of whatever RA's structured `soundcloud` field
 * holds, which is not something we have seen: a URL, `@name` or a bare name are
 * all plausible, so all three are accepted and anything else is ignored.
 */
export function soundcloudHandleFrom(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/soundcloud\.com\//i.test(value)) {
    return firstHandle(value, HANDLE_PATTERNS.soundcloud);
  }
  const bare = value.replace(/^@/, "");
  if (!/^[a-zA-Z0-9_-]{2,40}$/.test(bare)) return null;
  return RESERVED_HANDLES.has(bare.toLowerCase()) ? null : bare;
}

export interface ArtistContextExtras {
  /** From RA's `country` / `residentCountry`, when RA exposes them. */
  origin?: RaOrigin | null;
  /** From RA's `soundcloud` field, when RA exposes it. */
  soundcloud?: string | null;
}

/**
 * Builds the corroborating context for one artist.
 *
 * `name` is the raw RA name, not a normalised one — RA disambiguates same-named
 * artists with a parenthetical, "Cosmo (NY)" and "SRI (1)", and `normalizeName`
 * throws that away before matching ever sees it. It is the only signal here
 * that survives an artist having no biography at all, which makes it worth
 * reading off the name before anything else.
 *
 * `extras` is everything RA might tell us that is not the name or the
 * biography. All of it is optional and none of it is required downstream: with
 * every field absent this behaves as it did before they existed.
 */
export function buildArtistContext(
  name: string,
  biography: string | null,
  extras: ArtistContextExtras = {},
): ArtistContext {
  const self = normalizeName(name);
  const terms = new Set<string>();
  const places = new Set<string>();

  for (const match of name.matchAll(/\(([^)]+)\)/g)) {
    const inner = match[1];
    // "(1)" and "(2)" are RA's tiebreakers, not facts about the artist.
    if (!inner || /^\s*\d+\s*$/.test(inner)) continue;
    // Exempt from the length floor: this parenthetical is almost always a
    // country or state code, and "NY" is both two characters and the single
    // most useful thing RA will ever tell us about which Cosmo this is.
    addTerm(terms, inner, self, 2);
    for (const place of expandPlace(inner, true)) places.add(place);
  }

  if (biography) {
    for (const place of placesMentioned(biography)) {
      if (terms.size >= MAX_TERMS) break;
      // Exempt from the length floor, which exists to throw out *accidental*
      // short tokens from the proper-noun sweep below. Nothing arrives here by
      // accident — every entry is on a curated list. Applying the floor here
      // silently dropped "nyc" and "usa", so a bio reading "based in NYC"
      // contributed nothing at all on an app named ra-nyc.
      addTerm(terms, place, self, 2);
      for (const p of expandPlace(place, false)) places.add(p);
    }

    for (const match of biography.matchAll(PROPER_NOUN)) {
      if (terms.size >= MAX_TERMS) break;
      if (match[1]) addRun(terms, match[1], self);
    }
  }

  const countryName = extras.origin?.countryName ? compact(extras.origin.countryName) : "";
  if (countryName) places.add(countryName);
  const iso2 = extras.origin?.iso2 ? extras.origin.iso2.toUpperCase() : null;

  const structured = soundcloudHandleFrom(extras.soundcloud);
  const fromBio = biography ? firstHandle(biography, HANDLE_PATTERNS.soundcloud) : null;

  return {
    handles: {
      // A structured field is the artist's own statement and outranks anything
      // regexed out of prose.
      soundcloud: structured ?? fromBio,
      mixcloud: biography ? firstHandle(biography, HANDLE_PATTERNS.mixcloud) : null,
      instagram: biography ? firstHandle(biography, HANDLE_PATTERNS.instagram) : null,
    },
    handleSource: { soundcloud: structured ? "structured" : fromBio ? "bio" : null },
    terms: [...terms],
    evidence: bioEvidence(name, biography),
    ...(iso2 || places.size > 0 ? { origin: { iso2, places: [...places] } } : {}),
  };
}

// ─── Scoring ────────────────────────────────────────────────────────────────

/**
 * How much of the artist's context a candidate account echoes back.
 *
 * Whole words only (see `haystackOf`). Cheap enough at a handful of candidates
 * times a couple of dozen terms; nowhere near hot.
 *
 * Zero is the common answer and carries no information: most SoundCloud bios
 * say nothing useful. It is a tie-break, not a gate.
 */
export function contextScore(
  context: ArtistContext,
  ...texts: (string | null | undefined)[]
): number {
  if (context.terms.length === 0) return 0;
  const hay = haystackOf(texts);
  if (hay.grams.size === 0) return 0;
  return context.terms.reduce((score, term) => (termHit(term, hay) ? score + 1 : score), 0);
}

/**
 * Picks the candidate an artist's context best supports.
 *
 * `candidates` must already have passed the name test — this only re-orders
 * them. Ties keep the upstream provider's own relevance ranking, which is what
 * the previous `.find()` did for every case and is still the right answer when
 * there is nothing to go on.
 *
 * No longer used by artist resolution, which ranks with `scoreCandidate`;
 * kept because it is the simple form of the same idea.
 */
export function pickByContext<T>(
  candidates: T[],
  context: ArtistContext,
  describe: (candidate: T) => (string | null | undefined)[],
): T | undefined {
  if (candidates.length <= 1) return candidates[0];

  let best = candidates[0];
  let bestScore = contextScore(context, ...describe(candidates[0]!));
  for (let i = 1; i < candidates.length; i += 1) {
    const score = contextScore(context, ...describe(candidates[i]!));
    if (score > bestScore) {
      best = candidates[i];
      bestScore = score;
    }
  }
  return best;
}

/** What a provider's search result says about an account. Every field optional. */
export interface CandidateProfile {
  /** The account's real handle, as opposed to its freely-chosen display name. */
  permalink?: string | null;
  description?: string | null;
  city?: string | null;
  countryCode?: string | null;
  followers?: number | null;
  trackCount?: number | null;
  verified?: boolean | null;
}

/**
 * Whether a candidate describes itself somewhere the artist is not from.
 *
 * Only fires when the artist's origin is *specific* (a city or a state, not
 * just a country), and only when *every* place the candidate names is outside
 * it: a New York DJ whose bio says "NYC / Berlin" has not contradicted
 * anything. Nothing named, nothing known → not contradicted, because absence
 * of evidence is the common case and must not count against anyone.
 */
export function contradictsOrigin(
  context: ArtistContext,
  candidate: Pick<CandidateProfile, "description" | "city">,
): boolean {
  const origin = context.origin?.places ?? [];
  if (!origin.some((p) => !COUNTRY_LEVEL.has(p) && PLACE_KEYS.has(p))) {
    // No city to hold the candidate to. A country can still be: an artist RA
    // places in Italy is not the account that says it is in Brooklyn, though
    // one RA places in the US is not contradicted by Miami.
    const known = context.origin?.countries ?? [];
    if (known.length === 0) return false;
    const theirs = countriesIn(candidate.description, candidate.city);
    if (theirs.length === 0) return false;
    return theirs.every((iso) => !known.includes(iso));
  }
  const mentioned = placesMentioned(candidate.description, candidate.city);
  if (mentioned.length === 0) return false;
  return mentioned.every((p) => !origin.includes(p));
}

function countryAgrees(context: ArtistContext, candidate: CandidateProfile): boolean | null {
  const mine = context.origin?.iso2;
  const theirs = candidate.countryCode?.trim().toUpperCase();
  if (!mine || !theirs) return null;
  return mine === theirs;
}

/**
 * Scores an account that has already passed the name test.
 *
 * Every term applies only when the field it reads is present, because none of
 * these fields has been confirmed against a live response from this sandbox: an
 * absent field must score as "no information", never as a penalty.
 *
 * | Signal | Score |
 * | --- | --- |
 * | country matches RA's | +6 |
 * | country conflicts (soft — DJs relocate) | -4 |
 * | city is one of the artist's places | +5 |
 * | context terms echoed, capped | +min(hits, 4) |
 * | names a known label, party or show (dossier) | +2 each, up to +6 |
 * | names only places outside the artist's origin | -4 |
 * | permalink is exactly the artist's name | +3 |
 * | follower count, log-scaled | up to +3 |
 * | verified | +2 |
 * | no uploads and under ten followers | -8 |
 */
export function scoreCandidate(
  artistName: string,
  context: ArtistContext,
  candidate: CandidateProfile,
): number {
  let score = 0;

  const agrees = countryAgrees(context, candidate);
  if (agrees === true) score += 6;
  if (agrees === false) score -= 4;

  const places = context.origin?.places ?? [];
  if (candidate.city && places.length > 0) {
    const city = compact(candidate.city);
    const named = placesMentioned(candidate.city);
    if (places.includes(city) || named.some((p) => places.includes(p))) score += 5;
  }

  score += Math.min(contextScore(context, candidate.description, candidate.city), 4);
  // A description that names a label, a party or a radio show we know the DJ
  // is tied to says more than a place does: two Cosmos can share a city, not a
  // label.
  const affiliations = context.affiliations ?? [];
  if (affiliations.length > 0 && candidate.description) {
    const hay = haystackOf([candidate.description, candidate.city]);
    const named = affiliations.filter((term) => hay.grams.has(compact(term))).length;
    score += Math.min(named * 2, 6);
  }
  if (contradictsOrigin(context, candidate)) score -= 4;

  const self = normalizeName(artistName);
  if (self && candidate.permalink && normalizeName(candidate.permalink) === self) score += 3;

  const followers = typeof candidate.followers === "number" ? candidate.followers : null;
  if (followers !== null) score += Math.min(3, Math.log10(Math.max(followers, 0) + 1));
  if (candidate.verified) score += 2;
  if (candidate.trackCount === 0 && followers !== null && followers < 10) score -= 8;

  return score;
}

/**
 * Whether a candidate should be dropped on the evidence even when it is the
 * only one left: it names somewhere else and nothing corroborates it. This is
 * what separates "Cosmo (NY)" from a Southwest Florida DJ called Cosmo when
 * the Florida account is the sole name match and there is nothing to out-rank.
 */
export function isContradicted(context: ArtistContext, candidate: CandidateProfile): boolean {
  return countryAgrees(context, candidate) !== true && contradictsOrigin(context, candidate);
}
