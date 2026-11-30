/**
 * Offline support.
 *
 * This is a phone app people open on the way out, and the walk to the venue is
 * mostly underground. The query cache already persists to localStorage, so a
 * returning visitor sees their last day painted from disk — but that only works
 * if the *app itself* loads, and with no signal it did not load at all.
 *
 * Hand-written rather than a Workbox build. The whole policy is a handful of
 * rules, and a plugin would add a build step and ~15 kB to save writing them.
 *
 * ## The rules
 *
 * - **Navigations** — network first, falling back to the cached shell. A stale
 *   shell that renders beats a dinosaur.
 * - **Hashed assets** (`/assets/*`) — cache first. Vite content-hashes them, so
 *   a given URL's bytes never change and revalidating is pure waste.
 * - **`/api/events`** — stale-while-revalidate, retained for roughly a
 *   5-months-back / 1-month-ahead window of days (see `MAX_DATA_ENTRIES`). The
 *   listings you looked at last are the listings you want on the platform; the
 *   network updates them if it can. This is the rule that actually makes the
 *   app usable offline. A day with no saved copy at all degrades to a
 *   well-formed empty response rather than an error — see `handleEvents`.
 *   When the refreshed copy differs from the one that was served, every open
 *   tab is told so it can show it — see `announceUpdate`, and the note there
 *   about the bug that came from not doing it. A degraded answer (`stale:
 *   true`, which the API serves as a plain 200 when RA is down) is handed to the
 *   page but never saved.
 * - **`/api/events` for a night more than a month back** — cache first, with no
 *   revalidation, in its own cache (`ra-history`). A past night does not
 *   change, so asking again would be pure waste, and the index now reaches five
 *   years back: those nights must not compete with the live window for
 *   `ra-data`'s 200 places, nor be evicted by it. See `handleHistory`.
 * - **RA flyers via `/api/image`** (our own same-origin proxy) — cache first,
 *   only a 2xx that says it is an image, in two caches: resized (`ra-img-v2`,
 *   capped at `MAX_IMG_ENTRIES`, oldest *touch* evicted first) and full size
 *   (`ra-full-v1`). Flyers fetched directly from RA's hosts are left to the
 *   browser's HTTP cache: their responses are opaque here, so a refusal could
 *   not be told from a flyer (see the note at `imageCacheFor`).
 *
 * Everything else — search, artist resolution, venue geocoding, tiles, and
 * every third-party request a set's player makes — is left alone entirely.
 * They are answers to questions asked *now* (a stale one is worse than an
 * honest failure), or bytes this file has no business touching.
 *
 * ## What this can't do: keep a playing set alive offline
 *
 * The transport plays sets through each provider's own iframe/widget (see
 * `src/lib/players/soundcloud.ts` and friends) — a separate browsing context
 * on the provider's origin, streaming through *their* infrastructure with
 * *their* own request patterns (chunked, ranged, token-signed). This worker's
 * scope is this origin; it never sees those requests and has no way to make
 * them replayable offline. Saying otherwise here would be exactly the kind of
 * claim nobody could verify until the signal actually drops. If SoundCloud
 * (etc.) buffered ahead, playback survives a short dropout on its own — that's
 * their player, not something built here.
 *
 * ## Versioning
 *
 * `skipWaiting` is deliberately NOT called. A new worker taking over mid-session
 * would leave a page holding old hashed asset URLs that the new cache no longer
 * has, and lazy chunks would start 404ing under someone's fingers. It activates
 * on the next load instead, which is one visit slower and cannot break a live
 * one.
 */

const VERSION = "v1";
const SHELL_CACHE = `ra-shell-${VERSION}`;
const ASSET_CACHE = `ra-assets-${VERSION}`;
const DATA_CACHE = `ra-data-${VERSION}`;
// Resized flyers (thumbnails, the sheet's hero) and full-size originals are
// different animals — ~15 KB against ~950 KB — so they live in different caches
// with different caps. `ra-img-v2` replaced `ra-img-v1`, which held originals
// only: those were the slow path, up to 300 of them, hundreds of megabytes. The
// old name is not in the `keep` set below, so `activate` deletes it.
const IMG_CACHE = "ra-img-v2";
const FULL_CACHE = "ra-full-v1";
const HISTORY_CACHE = `ra-history-${VERSION}`;

/** Enough to render the app with no network at all. */
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/ra-favicon.svg"];

/**
 * Bounds the data cache. One entry per `date=` visited, and the ask is for
 * roughly five months back and a month ahead to survive — ~150 + ~30 days —
 * so 200 gives that room without being "cache every day anyone ever looked
 * at". Oldest-*fetched*-first eviction (see `trim`), which in practice means
 * the window that survives is whatever the person actually browsed, not a
 * literal date cutoff — nothing here can look at a query string date and
 * decide it's "too old to keep" without also running the risk of evicting a
 * day someone deliberately jumped back to five minutes ago.
 */
const MAX_DATA_ENTRIES = 200;

/**
 * Bounds the history cache: one entry per past night someone has opened.
 *
 * Four hundred is about thirteen months of nights, which is more than anyone
 * pages through in practice and a few megabytes at most — a day's listings are
 * a few tens of kilobytes. It is a bound against a person who scrolls the
 * calendar for an afternoon, not a window to be tuned. Oldest-fetched-first
 * (see `trim`), like `ra-data`.
 */
const MAX_HISTORY_ENTRIES = 400;

/**
 * How far back a night must be before it is history rather than live.
 *
 * A month, because that is comfortably past anything RA still edits: a lineup
 * announced late, a venue change, a cancellation all land well inside it. Inside
 * a month a day is served stale-while-revalidate like any other; beyond it,
 * revalidating would be asking whether the past has changed.
 */
const HISTORY_AFTER_DAYS = 30;

/**
 * Bounds the flyer cache. Sized off the priority window product design asked
 * for — 3 weeks back to 1 week ahead, ~28 nights, at maybe ten-ish flyers a
 * night — rounded up so that window comfortably fits with slack left over for
 * whatever opportunistic caching happens outside it. Eviction is a *touch*
 * order (see `handleImage`), not insertion order, so a flyer from outside the
 * window that nobody has reopened is what ages out first — the priority
 * window stays warm for free, by virtue of being what people keep reopening,
 * with no per-entry date bookkeeping required to enforce it.
 */
const MAX_IMG_ENTRIES = 600;

/**
 * Full-size originals — only what the full-screen viewer asked for. A handful:
 * each is about a megabyte, and nobody opens more than a few in a sitting.
 */
const MAX_FULL_ENTRIES = 20;

/**
 * RA's own hosts (`images.ra.co`, `imgproxy.ra.co`) are NOT handled here, and
 * that is deliberate. A direct `<img>` request is `no-cors`, so the worker sees
 * an opaque response: status 0, body unreadable. A refusal (the CDN answers a
 * client it dislikes with a 403) is indistinguishable from a flyer, so storing
 * "opaque or ok" stored the refusal and replayed it from cache for as long as
 * the entry lived. Neither host sends CORS headers (checked with an Origin
 * header), so a `mode: "cors"` request cannot inspect them either. They are
 * left to the browser's HTTP cache, which the resizer's one-year `max-age`
 * feeds. Only `/api/image`, same-origin and checkable, goes through
 * `handleImage`.
 */

/**
 * Which flyer cache a request belongs to. RA's resizer and `/api/image` with a
 * `w` are resized; everything else (the original on RA's CDN, `/api/image`
 * with no `w`) is full size. A flyer at a width is one URL (see
 * `src/lib/images.ts`), so the cache key is stable.
 */
function imageCacheFor(request) {
  const url = new URL(request.url);
  const resized = url.hostname === "imgproxy.ra.co" || url.searchParams.has("w");
  return resized
    ? { name: IMG_CACHE, max: MAX_IMG_ENTRIES }
    : { name: FULL_CACHE, max: MAX_FULL_ENTRIES };
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // Individually, not addAll: addAll rejects the whole install if any one
      // request fails, and an install that fails leaves no worker at all.
      .then((cache) =>
        Promise.all(SHELL.map((url) => cache.add(url).catch(() => undefined))),
      ),
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([SHELL_CACHE, ASSET_CACHE, DATA_CACHE, IMG_CACHE, FULL_CACHE, HISTORY_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

/** Oldest-first eviction, so the cache cannot grow without bound. */
async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= max) return;
  await Promise.all(keys.slice(0, keys.length - max).map((key) => cache.delete(key)));
}

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    // Only the shell is worth keeping; a navigation response *is* the shell,
    // because every route rewrites to index.html.
    //
    // Only a real one. A 500 or a proxy's error page is also "what the
    // navigation returned", and storing it would replace the working shell with
    // an error page that then loads offline, every time, until the next good
    // visit. So it must be a 2xx and `text/html`; anything else is handed to the
    // page and not kept.
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && type.toLowerCase().includes("text/html")) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put("/index.html", response.clone());
    }
    return response;
  } catch {
    const cached = (await caches.match("/index.html")) ?? (await caches.match("/"));
    if (cached) return cached;
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

async function handleAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(ASSET_CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

/**
 * Tells every open tab that a day it may be looking at has changed.
 *
 * This is the other half of stale-while-revalidate, and it was missing.
 * Returning the cached copy and refreshing in the background is right — it is
 * what makes a day you have opened before appear instantly — but *only* if
 * something eventually shows you the refreshed copy. Without this the fresh
 * answer sat in the cache, unseen, until the app happened to fetch that day
 * again, which with a five-minute staleTime and no refetch-on-focus could be
 * the next session.
 *
 * The symptom was a new event missing from a day that search could find: search
 * reads the database, the day listing read a cached copy from before the party
 * was announced, and the two disagreed for as long as the cache survived.
 */
async function announceUpdate(request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  const clients = await self.clients.matchAll({ type: "window" });
  for (const client of clients) {
    client.postMessage({ type: "events-updated", date });
  }
}

/**
 * The answer for a day with nothing saved and no network to ask.
 *
 * A 503 with a bare error body used to land here, which the app renders as the
 * same red "failed to load" screen a real RA outage produces — indistinguishable
 * from an actual bug while just being offline. The app already has a rendering
 * for "nothing here, and here's why" (the `stale` banner over an empty list —
 * see `EventsResponse` / `HomePage`), so answer in that shape instead: a
 * normal 200, not fabricated events, just an honest zero. `stale` here means
 * exactly what it always means to the UI — don't trust this as current —
 * it's just this file saying it instead of the API.
 */
function emptyDay(request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  return new Response(
    JSON.stringify({ date, events: [], count: 0, stale: true }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

/**
 * Whether a response body is the API's degraded answer.
 *
 * When RA is down the API serves what it has with `stale: true` — as a plain
 * HTTP 200, because the page can render it. That is the problem: `response.ok`
 * cannot tell it from a good day, so the check that was meant to keep the
 * degraded answer out of the cache (see the comment in `handleEvents`) never
 * could. It pinned a half-empty day in place until something evicted it. The
 * only place the flag lives is the body, so the body is read.
 */
function isDegraded(text) {
  try {
    return JSON.parse(text)?.stale === true;
  } catch {
    // Not JSON at all — an HTML error page from a proxy, say — is no more
    // worth keeping than a degraded answer.
    return true;
  }
}

/** The last `yyyy-MM-dd` that still counts as live, in the device's own zone. */
function liveSince() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - HISTORY_AFTER_DAYS);
  const pad = (n) => String(n).padStart(2, "0");
  return `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}`;
}

/**
 * True for a request for a night more than `HISTORY_AFTER_DAYS` ago.
 *
 * Strings compared as strings: both sides are zero-padded ISO dates. A request
 * with no date, or one that is not shaped like one, is not history — it falls
 * through to the live branch, which is what it did before this existed.
 */
function isHistory(request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < liveSince();
}

/**
 * `settled` is called when the background refresh finishes.
 *
 * The refresh runs *after* the cached response has been handed back, so by then
 * the browser is free to kill the worker, and a dangling promise is not a
 * reason to keep it alive. `event.waitUntil` is — but it has to be called while
 * the event is still being dispatched, and by the time this function has
 * awaited `caches.open` that moment has passed. So the fetch listener opens a
 * lifetime promise synchronously and hands the resolver down here to close.
 *
 * This is belt-and-braces rather than the fix for the bug that prompted it: the
 * refresh was failing for a different reason (see the note on cloning below),
 * and a killed worker would have been the next thing to go wrong.
 */
async function handleEvents(request, settled) {
  const cache = await caches.open(DATA_CACHE);
  const cached = await cache.match(request);

  // Cloned here, not later, and this is the subtle one.
  //
  // `cached` is about to be handed to the page, which reads its body — and a
  // Response whose body has been read cannot be cloned. The comparison below
  // runs after that, so cloning there raced the page and lost, throwing
  // "Response body is already used" into a `.catch` that returns null. The
  // refresh then silently did nothing, which looked exactly like the refresh
  // never being attempted.
  const previous = cached ? cached.clone() : null;

  // `cache: "no-store"`, and it is the difference between this working and not.
  //
  // `/api/events` is served `public, max-age=60`, so a plain `fetch` here can
  // be answered by the *browser's* HTTP cache — with the very bytes this
  // revalidation exists to replace. The refresh then quietly confirms the stale
  // copy is current, and nothing ever changes. That is the whole bug reproduced
  // one layer down, and it is what made the test for it fail.
  //
  // It costs a real request, which is what a revalidation is supposed to be,
  // and it still lands on Vercel's edge cache rather than on RA.
  const network = fetch(request, { cache: "no-store" })
    .then(async (response) => {
      // Never cache the degraded answer the API serves when RA is down — it
      // would pin a stale day in place long after RA recovered. An error status
      // is caught here; the degraded answer is a 200, so it is caught below,
      // once the body has been read (see `isDegraded`). This line alone was all
      // the check there used to be, and it let the degraded answer through.
      if (!response.ok) return response;

      // Read once, then rebuild — rather than cloning twice.
      //
      // A Response may only be cloned while its body is untouched, and this
      // needs the bytes twice: once to compare against what was cached, once to
      // store. Two clones plus a read is a trap, because reading the first
      // locks the original and the second `clone()` throws "Response body is
      // already used" — into a `.catch` that returns null, so the refresh
      // silently stopped happening and looked exactly like a refresh that was
      // never attempted. This cost several rounds to find. One clone, taken
      // before anything reads it, and everything downstream works from text.
      const text = await response.clone().text();

      // The degraded answer goes to the page and no further. Neither stored nor
      // announced: it would overwrite a good copy with a worse one, and then
      // tell every tab to go and show it.
      if (isDegraded(text)) return response;

      const before = previous ? await previous.text().catch(() => null) : null;
      // Only wake the page when the answer actually changed. Most revalidations
      // return identical listings, and a message on every one would invalidate
      // a query — and re-render the list under a thumb — for nothing.
      const changed = before !== null && before !== text;

      await cache.put(
        request,
        new Response(text, {
          status: response.status,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        }),
      );
      void trim(DATA_CACHE, MAX_DATA_ENTRIES);
      if (changed) await announceUpdate(request);

      return response;
    })
    .catch(() => null)
    .finally(settled);

  if (cached) {
    // Refresh behind the scenes; the caller gets the cached copy immediately.
    // The worker is held open for it by the lifetime promise — see above.
    void network;
    return cached;
  }

  const response = await network;
  if (response) return response;

  // Nothing saved for this day and no network to ask — see `emptyDay`.
  return emptyDay(request);
}

/**
 * Cache-first for a night more than a month back, with no revalidation.
 *
 * A past night does not change, so a saved copy is the answer and asking the
 * network whether it is still the answer is a request spent on nothing. That is
 * the opposite of `handleEvents`, and it is the reason these nights have a
 * cache of their own rather than a different eviction rule in `ra-data`.
 *
 * Only a good day is saved. The degraded answer (`stale: true`) is returned to
 * the page and forgotten, as in the live branch — and here the stakes are
 * higher, because with no revalidation a bad copy would never be replaced.
 *
 * On a network failure the old `ra-data` entry is tried before giving up:
 * a night browsed before this cache existed was saved there, and an offline
 * visit should not find it suddenly gone.
 *
 * The save happens *after* the response has been handed back, not before it:
 * a cold history day should cost the page one network wait, not a network
 * wait plus a disk write plus a walk of the cache's keys. `close` is the
 * `waitUntil` resolver (see the fetch listener), and it is what keeps the
 * worker alive for that trailing work once the page has its answer.
 */
async function handleHistory(request, close = () => {}) {
  const cache = await caches.open(HISTORY_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    close();
    return cached;
  }

  let response;
  try {
    response = await fetch(request);
  } catch {
    close();
    const older = await caches.match(request, { cacheName: DATA_CACHE });
    return older ?? emptyDay(request);
  }
  if (!response.ok) {
    close();
    return response;
  }

  // The clone is taken before the return, for the same reason as in
  // `handleImage`: once the page starts reading the body it cannot be cloned.
  // Saving is best effort: a full disk must cost the next visit a request, not
  // this one its answer.
  const copy = response.clone();
  void (async () => {
    try {
      const text = await copy.text();
      if (isDegraded(text)) return;
      await cache.put(
        request,
        new Response(text, {
          status: response.status,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        }),
      );
      await trim(HISTORY_CACHE, MAX_HISTORY_ENTRIES);
    } catch {
      /* not saved; served all the same */
    }
  })().finally(close);
  return response;
}

/**
 * Cache-first for RA flyers, whichever of the two paths a request took to get
 * here (the `/api/image` match in `fetch`).
 *
 * A cache hit is returned immediately and, in the background, re-inserted —
 * delete then put — so its position in `cache.keys()` moves to the end. That
 * turns the plain insertion-order `trim` above into an actual LRU for this
 * cache: what gets evicted is whatever has gone longest *unopened*, not
 * whatever merely arrived first. A flyer inside the priority window is, by
 * definition, one people keep reopening, so this is what keeps it resident
 * without this file ever having to compute what the window is.
 *
 * The clone is taken *before* the hit is returned, and that order is the whole
 * fix for a bug this cache had from the day it was born (5027de2): it used to
 * delete, then clone inside the `.then` — by which time the page was already
 * reading the body, so the clone threw "Response body is already used" with
 * the delete already done. Every flyer was evicted the moment it was served,
 * and cached again only on the next view, so it lived in here on alternate
 * visits only. The offline suite checked a first hit and never a second. Same
 * bug class as the data branch's note above; the fix is the same shape.
 *
 * `close` is the `waitUntil` resolver (see the fetch listener): without it the
 * re-insert raced the worker going idle, which on a cold phone is a coin toss.
 */
async function handleImage(request, close = () => {}) {
  const { name, max } = imageCacheFor(request);
  const cache = await caches.open(name);
  const cached = await cache.match(request);
  if (cached) {
    const keep = cached.clone();
    cache
      .delete(request)
      .then(() => cache.put(request, keep))
      .catch(() => {})
      .finally(close);
    return cached;
  }
  close();

  try {
    const response = await fetch(request);
    // Same-origin, so the response can be read and checked: a real 2xx that
    // says it is an image. Never an opaque response, never an error body.
    const cacheable =
      response.type !== "opaque" &&
      response.ok &&
      (response.headers.get("content-type") ?? "").startsWith("image/");
    if (cacheable) {
      await cache.put(request, response.clone());
      void trim(name, max);
    }
    return response;
  } catch {
    // No cache, no network: let the caller's own fallback (EventThumb's
    // proxied retry, or its venue-initial placeholder) handle it — a flyer is
    // never worth blocking on, so this never throws past `respondWith`.
    return new Response(null, { status: 504, statusText: "Offline" });
  }
}

/**
 * A listing the page already has, handed to the worker to keep.
 *
 * On a first visit the page asks for tonight before this worker controls it,
 * so that request never passes through `fetch` below and the night was never
 * saved here. Nobody noticed, because the app then fetched the days either
 * side "to feel instant" and those did pass through; when the speculative
 * fetches were removed (nothing is downloaded that the listener has not asked
 * for), a first visit followed by a tunnel two days later, after the page's own
 * one-day copy has expired, would have had nothing to show. So the page hands
 * over what it has. It costs no request.
 *
 * It is checked as strictly as a response from the network would be, because a
 * message is something the page chose to send: one date, nothing else in the
 * query, a body that is a listing and not the degraded answer, a size nobody
 * would call a listing above. And it never replaces a copy the network gave.
 */
const MAX_SEED_BYTES = 2 * 1024 * 1024;
async function seedEvents(path, body) {
  let url;
  try {
    url = new URL(path, self.location.origin);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin || url.pathname !== "/api/events") return;
  const keys = [...url.searchParams.keys()];
  const date = url.searchParams.get("date") ?? "";
  if (keys.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  if (body.length > MAX_SEED_BYTES || isDegraded(body)) return;
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return;
  }
  if (!parsed || !Array.isArray(parsed.events) || parsed.date !== date) return;

  const request = new Request(url.toString());
  const history = isHistory(request);
  const name = history ? HISTORY_CACHE : DATA_CACHE;
  const cache = await caches.open(name);
  if (await cache.match(request)) return;
  await cache.put(
    request,
    new Response(body, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }),
  );
  await trim(name, history ? MAX_HISTORY_ENTRIES : MAX_DATA_ENTRIES);
}

self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || message.type !== "seed-events") return;
  if (typeof message.url !== "string" || typeof message.body !== "string") return;
  event.waitUntil(seedEvents(message.url, message.body).catch(() => undefined));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Third-party requests — tiles, players, fonts — are left entirely alone.
  // Caching another origin's bytes here would be both wasteful and a quiet
  // way to break their own cache policy.
  if (url.origin !== self.location.origin) return;

  // `/links` is a real page, not a route of the app, and it is the one
  // navigation that must not be treated as the shell. `handleNavigation` saves
  // whatever a navigation returns as `/index.html`, on the stated assumption
  // that "every route rewrites to index.html". The day a second real page
  // existed, a visit to it from someone with the app installed would have
  // replaced their offline shell with a list of links. Left to the network,
  // it is simply a page.
  if (request.mode === "navigate" && (url.pathname === "/links" || url.pathname.startsWith("/links/"))) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(handleAsset(request));
    return;
  }

  if (url.pathname === "/api/events" && isHistory(request)) {
    event.respondWith(handleHistory(request, hold(event)));
    return;
  }

  if (url.pathname === "/api/events") {
    // Opened *synchronously*, while this listener is still on the stack, which
    // is the only point at which `waitUntil` may be called. It resolves when
    // the background refresh settles, and until then the worker stays alive to
    // finish it.
    let close;
    event.waitUntil(new Promise((resolve) => {
      close = resolve;
    }));
    event.respondWith(handleEvents(request, close));
    return;
  }

  if (url.pathname === "/api/image") {
    event.respondWith(handleImage(request, hold(event)));
  }
});

/**
 * Keeps the worker alive until the returned function is called.
 *
 * `waitUntil` may only be called while the fetch listener is on the stack, so
 * the promise is opened here, synchronously, and resolved by whoever finishes
 * the background work — the same pattern the events branch writes out inline.
 */
function hold(event) {
  let close;
  event.waitUntil(new Promise((resolve) => {
    close = resolve;
  }));
  return close;
}
