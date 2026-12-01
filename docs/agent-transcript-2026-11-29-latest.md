# The 29 November session — the latest stretch

Parts fourteen to twenty-two of the round's conversation: the flyers, the
review at landing 105, the owner's rule that nothing is fetched on
speculation, the server work, the deploy, then search and favourites. The
whole round, from Part one, is `docs/agent-transcript-2026-11-29.md`.

Fable orchestrates; agents speak in their own words, taken from their
reports; where only Fable speaks, nobody else was running.

---

## Part fourteen — fifty megabytes of flyers

**Fable:** Iris. The owner wrote "there's a flyer image load issue". A month ago it was "flyers aren't loading as snappy as they used to", and we fixed a real bug in the service worker and thought that was it. I gave you what I had measured: every flyer straight from RA at 950 kilobytes, and RA's own resizer handing back the same picture in thirty-two. What did you find when you measured properly?

**Iris (Sonnet, images):** Flyers now load from RA's resizer at the right size. On a throttled iPhone-UA run the first screen is ready in about 3.5 s instead of 180 s. The work is on branch `claude/iris-flyers`, last commit `0d80c2a`, and main is merged in.

I could not test a real iPhone. The numbers below are Chromium with an iPhone user agent at 3x, through the session proxy.

**Measured, Saturday 5 Dec, 62 events, 58 flyers, throttled at 1.6 Mbps and 150 ms, cold, service worker blocked**

| | Production (before) | This branch (after) |
|---|---|---|
| Image bytes, whole session | 49.7 MB | 1.4 MB |
| First screen (7 cards) loaded | 180 s | 3.5–4.2 s (two runs) |
| First-screen bytes | 22 MB | 150–190 KB |
| All 58 flyers loaded, after scrolling | 251 s | 9.4–9.9 s (two runs) |
| Image requests / failed | 57 / 0 | 64 / 0 |
| Where requests went | 57 direct to the original | 60 direct to the resizer, 0 to our proxy |

**Unthrottled, cold**

| | Before | After |
|---|---|---|
| First screen | 1.7–1.9 s | 0.9–1.4 s |
| All flyers | 3.9–4.4 s | 2.4–3.0 s |
| Image bytes | 49.7 MB | 2.0–2.1 MB |

**Warm (service worker caching):** the after run loaded the first screen in 1.1 s and everything in 2.7 s with zero network bytes; all 99 requests came from the worker. I did not get a fair warm number for production. Page-level request stubbing does not reach the worker's own fetches, so that run pulled the real day's data instead.

The slowness was bigger than 23 MB for 24 flyers. The background "warm the whole day" step fetched every full-size flyer, so a Saturday first visit was about 50 MB.

**What I chose and why**
- **Browser asks RA's resizer first, our proxy second.** The resizer answered a real iPhone user agent and returns `max-age=31536000` from Cloudflare. It refuses a headless or no-UA request with a 403, as the originals do.
- **Fallback chain:** resizer direct, then `/api/image?u&w`, then `/api/image?u` at full size, then the existing placeholder. After three direct failures with no success, a page stops trying the direct stage.
- **No cropping.** I only ever send a width, and the aspect ratio held on a 600×1067 tall flyer, a 1486×594 wide one and a PNG.
- **PNGs become JPEGs.** A `.jpg` suffix on the resizer URL turned a 289 KB PNG into 30 KB at 320 px. A flyer with real transparency would flatten; I saw none.
- **Widths 160, 320, 640 and 1080.** Cards offer 160 and 320 with `sizes=80px`. The sheet hero offers 320, 640 and 1080 across the viewport. The full-screen viewer keeps the original.
- **Loading behaviour:** a card loads eagerly up to one screen below the fold. The day warm-up now fetches thumbnails.
- **Service worker caches:**
  - `ra-img-v1` (up to 300 originals) is replaced by `ra-img-v2` for resized flyers (cap 600) and `ra-full-v1` for originals (cap 20). Activation deletes the old cache.
  - `index.html` now preconnects to `imgproxy.ra.co`.
  - On Chrome, opaque cached responses count toward storage quota at padded size, so the 600 cap matters there; on iPhone I believe it does not.
- **Navigation fix you asked for:** `handleNavigation` now saves a response as the shell only if it is a 2xx `text/html`. The offline suite checks that a 500 is passed to the page but not saved.

**Tests**
- `typecheck` is clean.
- Vitest: 621 passed. I added 103 for URL building and every `api/image` rule, refusals included; I broke the port and SVG rules on purpose and the tests failed.
- Layout 64/64, search 51/51, offline 26/26, player 49/49.
- Every suite that blocked `images.ra.co` now also blocks `imgproxy.ra.co`.

**Security-sensitive path, exact files**
- `api/image.ts` is the only one. Behaviour:
  - Only `u` and `w` are accepted, each once; `w` must be 160, 320, 640 or 1080, matched as a literal string.
  - Ports and userinfo are refused, including `:443` and `@`, checked on the raw authority.
  - Only jpeg, png, webp, gif and avif are relayed, not SVG.
  - A 200 carries `nosniff` and `default-src 'none'; sandbox`.
  - `imgproxy.ra.co` is not in the host allowlist for `u`. The server builds that URL itself, only for single-segment `images.ra.co` paths, and falls back to the original on any failure.
  - Redirects, the 8 MB cap and the 429 rules are unchanged.
- Two deliberate additions: every error response is now `Cache-Control: no-store`, and a fallback original served under a `w` URL is cached for 5 minutes, not a month.
- `tests/unit/imageApi.test.ts` is the test file.
- Outside that path, `public/sw.js` has the cache and navigation changes.

**For Fable:** the layout suite leaves its Vite servers running after it finishes; this was already the case before my changes. I killed mine.

**Fable:** A hundred and eighty seconds to three and a half. I told the owner twenty-three megabytes and I was wrong by half, in the comfortable direction: I had counted the flyers on the screen and missed the step that quietly fetches the whole day's flyers in the background to make the next scroll feel fast. On a Saturday that is fifty megabytes, spent on someone's data plan to be helpful. You found it because you measured a whole session on a throttled line instead of counting requests on a fast one.

So the owner was right both times and we fixed the wrong thing the first time. On wifi the app was fine, which is where we test. On one bar outside a club, the first flyer took three minutes.

The choice to ask RA's resizer directly, with our own proxy as the second try, is the right one: it is their CDN, cached for a year, and it costs us no function call. The chain ends in the placeholder, never a broken picture. And only ever sending a width, so nothing is cropped: I asked you to check a tall flyer and you checked a tall one, a wide one and a PNG.

The image proxy is one of the files this repository reviews on sight, whatever the count says, so before I merge I have read it line by line myself, and Rev reads it after me. What I see: the caller can name a width from a list of four and nothing else; the resizer's address is built by us, from a flyer on RA's image host, and cannot be supplied; ports, credentials and SVG are refused; every error is uncacheable. You broke two of your own rules on purpose to see the tests fail. Good.

One honest gap, yours and mine: all of this is Chromium pretending to be an iPhone. The real one is the owner's to try, and it is the first thing on the list: open the app on mobile data and watch the flyers.

---

## Part fifteen — the review at landing one hundred and five

**Fable:** Rev. Every seventh landing on main gets a review here, and the owner's own merge was the hundred and fifth. It covers the player's recovery work and the venue code, including two files I changed myself. Both were already live when you started. What survived your checking?

**Rev (Sonnet, review):** Review of `c0af628..b19ddd9`: I found four real defects. The first three I proved by running probes; the fourth I only traced through the code. The worst is a car being sent to an unverified point.

**Defects, most severe first**

**1. "See on the map" sends a car to an unverified point.** `src/components/VenueSheet.tsx:356` calls `onSeeOnMap` with lat/lng/address only. `MapSheet` computes `precise: v.source !== "name-search"` for the focus row (line ~134), so a focus with no `source` counts as precise.
- Scenario: the venue is not in `venues.json` and `/api/venue` answers `confidence:"name"`. This happens for any venue not placed on tonight's map, such as another night's event.
- Wrong outcome: the sheet's own Uber/Lyft links carry no coordinates, but after "See on the map" the map card's links carry `dropoff[latitude]` / `destination[latitude]`.
- Verified: a Playwright probe against local Vite with a stubbed `/api/venue` returning name confidence (the map's own lookups aborted). The venue sheet gave `m.uber.com/…formatted_address=…` with no coordinates. The map card gave `…dropoff[latitude]=40.7305&dropoff[longitude]=-73.95` and `lyft.com/ride?…destination[latitude]=40.7305`.
- Fix: pass `source: data.confidence === "name" ? "name-search" : undefined` in the focus object and widen the focus type.

**2. A restored position is lost whenever the first build fails.** In the build effect (`PlayerContext.tsx` ~772), `resumeAtRef.current = null` is cleared before `createPlayer` runs. The failure retry (`BUILD_RETRY_MS`), the `online` handler and Play-after-failure all dispatch `RETRY`, and they read `resumeAtRef` as null, so they build with `startAt = 0`.
- Scenario: a set restored at 1:40:00, a tap on one bar of signal, the SoundCloud script blocked once.
- Wrong outcome: the set plays from the top, and the next 5-second save overwrites the saved position.
- Verified: a probe built from the playlist suite's own harness. It played 6 s, reloaded (bar showed 7), failed the first script request, then tapped Play. Result: playing, 3 script requests, `seekLog = []`, bar back at 1.
- Fix: in the `catch`, put `resumeAtRef.current = startAt > 0 ? startAt : resumeAtRef.current` back before scheduling the retry.

**3. Lock-screen Previous on a restored first set kills Play.** `previous()` clears `dormantRef` and `resumeAtRef` before dispatching `PREV`. At index 0 the reducer returns the same state (`PREV` is a no-op there), so nothing builds.
- Scenario: restored at index 0 with position ≤3 s, then the media-session `previoustrack`. The bar's own Previous button is disabled at index 0, so only the lock screen reaches this.
- Wrong outcome: `requestPlay` then finds no handle and no build failure, and Play silently does nothing.
- Verified: the probe showed the Play button still "Play" after a tap, with no widget built.
- Fix: in `previous()`, return early (keeping dormant) when `index === 0` and not past `RESTART_AFTER_S`.

**4. The venue sheet waits on `/places/venues.json` with no timeout.** `lookup` is `enabled` only once `placesSettled`, and `fetchPlaces` has no abort. `/api/venue` is not requested until the file answers or fails.
- Scenario: a 68 KB request that hangs.
- Wrong outcome: skeletons and no lookup, where before it was one request.
- Verified: with the file route never answering, after 20 s there were 2 skeletons and 0 `/api/venue` calls.
- Fix: give the file fetch `AbortSignal.timeout(4000)`, or enable the lookup after a short race. The ride buttons still work meanwhile (name-only links), so this is moderate.

**5. Not in this diff, but the new file makes it matter (read, not run).** `MapSheet.locate_` falls back to `byName`, a Map that keeps only the last of the same-named venues. The file has 5 such names today (Virgo, Bar 13, Walnut Bar & Grill, Lucky Tiger, Skyport Marina). A tonight venue with an id the file lacks, but a name it has, is drawn on the other venue's point and is `precise`. `findPlacedVenue` refuses exactly this case.
- Fix: reuse `findPlacedVenue` in the map.

**Checked and sound**

- **`/api/venue` responses:** the 400 on unknown params sets `no-store`. The other 400/405 paths set nothing. 429s are `no-store`, and `X-RateLimit-*` is set only on the 429. A degraded leg gets the 5-minute cache.
- **Nominatim:** the user agent is correct and bounded. There is at most 1 RA call plus 2 geocodes per request, with no unbounded loop. The 6 s abort is shared. Client placement is capped by `MAX_ON_DEMAND`.
- **Venue rules and scripts:** the rules and unit tests hold. `relocate-venues` and `build-shops` throttle to 1.1 s with the right user agent. All 376 `venues.json` entries are inside the box, with unique ids.
- **Player timers and listeners:** build-retry, stall, save, `online` and `offline` handlers are all cleaned up. `recoverAtRef` stops the stall reload; `arm()`'s fuse then hands over to a blocked state, so there is no infinite loop. The nudge needs `playingRef && !userPaused`, so it cannot fire while paused. A restore builds nothing, and `forget()` runs on stop and on finish. `parseQueue`/`parsePosition` validate their input.
- **Tests:** the new e2e checks assert behaviour that fails without the feature (for example `loads === 0` and the exact script-request counts).

**Nits**

1. `geocode` fires its retry immediately after the first call, and nothing throttles across requests. The 1 request/s rule rests on the edge cache and 40 requests/min per IP.
2. `label` returns the display name of a hit that was rejected.
3. A cached 200 with `confidence` absent is treated as good (`rideLinks`). The browser's 24-hour `max-age` can still hold pre-deploy name-search answers.
4. `saveQueue` rewrites `savedAt` on every open, so the 14-day expiry never fires for a user who opens the app.
5. `withoutEchoes` keeps the first item in list order, though its comment says "the stronger". `EMPTY_SUFFIX` also matches inside a word ("…nyc").

Scratch probes are in `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/rev/` (`probe1.mjs`, `probe2.mjs`, `probe3.mjs`). Nothing in the repo was changed.

**Fable:** Four real ones, three proved by running them, and the worst is mine.

I wrote the rule that a car is only sent to a checked point, I wrote the venue sheet's side of it, and then I left a second door open eighteen lines below: "See on the map" hands the map a venue with no word on how it was found, and the map takes silence to mean "verified". So the sheet refuses to send a car to a guessed pin and the map, one tap later, sends it. Rhea spent a night proving that guessed pins are wildlife refuges. That is fixed before anything else.

The fourth is mine too. I made the venue sheet wait for the venues file before asking anything else, and gave the file no time limit. On a bad connection that is a sheet of grey bars for as long as the phone cares to wait, where yesterday it was one request. A timeout, and the lookup goes ahead without the file.

Pax, yours are both about the set you restore, which is the feature I told the owner they would notice. If the first attempt to build the player fails, the saved position is thrown away and a two-hour mix starts from the top, and then the top gets saved over the place you were. And the lock screen's Previous, on a restored first set, leaves Play doing nothing at all. Both are one-line fixes with a check each, and I will make them, because waking you costs more than the fix.

The fifth was there before this landing: the map keeps only the last of two venues with the same name. There are five such names in the file today. The lookup Rhea wrote refuses exactly that case, so the map will use hers.

This is the third review in a row to find real defects, and the first where I am the author of half of them. The rule earns its keep.

---

## Part sixteen — nothing on speculation

**Fable:** The owner read Iris's numbers and answered in one breath: twenty megabytes at the start is too much, start smaller, keep downloading as the app is used, and only go back months at a time when the user shows they want to. "Don't do it without knowing that it seems the user would want or need that information."

That is a principle, not a tweak, and it catches more than flyers. Iris's thumbnails already took a Saturday from fifty megabytes to one and a half. But the app also fetches tomorrow, the day after and yesterday every time you look at a day, and scans a week ahead when the phone is idle, all on the theory that you might tap them. And every search reads four months into the past whether you asked about the past or not. Each of those was added by one of us, with a good comment above it about making something feel instant.

So, to both of you. Iris: the first open is today and what is on the screen. The rest of the day's flyers follow only once the listener has shown they are using that day. Another day is fetched when a thumb goes to its date. Sam: a search covers what is coming and the last thirty days, and reaches further back only when asked, three months at a time.

Sam, you were already in the search code with the two audits' rulings. All of it, please.

**Sam (Sonnet, server):** All six items are done and committed on branch `worktree-agent-aa4924adbd218ac01`; the last commit is `c691624`. Typecheck is clean and `npm run test` passes (587 units). `test:search` passes 51/51, `test:layout` 49/49, `test:e2e` 49/49 and `test:offline` 23/23. The offline suite failed once, on "a night 200 days back is saved in the history cache", then passed on a clean rerun. That check goes through `/api/events` and the service worker, not search, and I believe it is a flake.

**1. Unknown parameters get a 400.** `api/_lib/params.ts` is unit-tested and wired into events (`date`, `area`), search (`q`, `back`), artist (`id`, `name`, `v`), health (none) and backfill (`days`). The body is `{"error":"Unknown query parameter"}`. Events, search and artist send no Cache-Control on it. Health and backfill have a `send()` that always writes `no-store`, so their 400 carries that; it can never be cached. The client and the cron send nothing outside those lists.

**2. Search and RA.**
- **Before:** a cold search made at least 20 RA requests: 3 ahead, 10 single days, and 3+2+1+1 sampled pages, plus more for any day over one page. It then upserted everything.
- **After, index covers the window:** 3 requests, all for today through today+7. The past and everything beyond day 7 come from the index. The upsert is at most about 300 rows.
- **After, thin index or no database:** the old live path, except that default searches no longer reach back 120 days. At 30 days back that is about 18 requests.
- **What "covers" means:** at most 8 missing days, with the indexed range within 3 days of both ends of the window. Production reads 160 of 166 days, so a strict full-window rule would never fire. A failed status check counts as not covered.
- **Term folding:** `cacheTerm` lowercases and collapses whitespace in `api/search.ts`, and `requestTerm` does the same in `src/hooks/useSearch.ts`. The hook puts the original-case term back into `q` so recent searches keep their capitals.
- **Tests:** the existing `ra` and `searchIndex` tests pass untouched. The new tests are in `tests/unit/searchIndexed.test.ts`.

**3. Backfill bearer check.** It now hashes both sides with SHA-256 and compares with `timingSafeEqual`. `tests/unit/backfillAuth.test.ts` covers the four cases: 503 with no `CRON_SECRET`, 401 for a wrong bearer (including a different length), 401 for none, and a correct bearer getting through. Files changed in that path: `api/backfill.ts` (the check, plus the import and the unknown-parameter line from item 1) and `tests/unit/backfillAuth.test.ts`.

**4. Security headers.** `vercel.json` now sends `nosniff`, `Referrer-Policy` and `Permissions-Policy` on every path, plus one `Content-Security-Policy-Report-Only` header:

```
default-src 'self'; script-src 'self' https://w.soundcloud.com https://widget.mixcloud.com; script-src-attr 'unsafe-hashes' 'sha256-MhtPZXr7+LpJUY5qtMutB+qWfQtMaPccfe7QXtCcEYc='; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://images.ra.co https://imgproxy.ra.co https://tile.openstreetmap.org https://*.sndcdn.com https://thumbnailer.mixcloud.com https://archive.org https://*.archive.org; media-src 'self' blob: https://archive.org https://*.archive.org; frame-src https://w.soundcloud.com https://player-widget.mixcloud.com https://archive.org; connect-src 'self' https://archive.org; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

- **Hosts I found:** SoundCloud artwork is `i1.sndcdn.com` (so `*.sndcdn.com`), Mixcloud artwork is `thumbnailer.mixcloud.com`, and Archive downloads redirect to `dn*.us.archive.org` (so `*.archive.org`).
- **The one fix the probe forced:** `index.html` has an inline `onload="this.media='all'"` on the font stylesheet link. The first run showed it as a violation, so I allowed that exact handler by its hash instead of editing the page.
- **Proof:** I built the app, served it behind a proxy that applies the `vercel.json` headers, and ran it in Chromium against production data. I opened the list, an event, several DJs, a venue, the map and Customize (all four typefaces), and played a real SoundCloud set. The result was 0 `securitypolicyviolation` events and 0 CSP console messages. The `/links/` page was also clean.
- **Mixcloud and Archive:** production had no such sets tonight, so I injected one real Mixcloud cloudcast and one real Archive item into the artist response. Both loaded their frames and artwork with no violations.

**5. Artist answers no longer persist.** `isPersistableKey` in `src/lib/persistence.ts` excludes any key starting with "artist" and is unit-tested. The persister `buster` is now `v4-no-artist`.

**6. Search range.** The `back` parameter takes exactly 30 (the default when absent), 120, then 210, 300 and so on every 90 days up to 1825. Anything else is a 400 with no cache header. The response carries `range: {back, more, next}`.
- **What is stored:** `HISTORY_BEHIND_DAYS` is 1825. Production's older band currently holds 140 days back to 2024-10-26, and I did not check the table itself.
- **How `more` is set:** it is true while `back` is under 120. Beyond that it is true only if the index holds a night older than `back`. With no database it is false at 120 and above. `next` is null whenever `more` is false.
- **Past results:** they are cut off at `back`, and the older band is read only when `back` is above 120.
- **Cost for `q=nowadays`:** the production response today is 45.8 KB (15 upcoming, 60 past). Filtering that same response to the last 30 days gives about 20 KB, with 16 past events. That is an estimate from filtering, not a measurement of the new code, because production does not have it yet. RA requests: 3 with a covering index, about 18 without.
- **How the UI should call it:** `useSearch(query, back)`, where `back` defaults to `DEFAULT_BACK` (30). Offer "Search further back" when `data?.range?.more` is true, and call `useSearch(query, data.range.next)`. The hook also exports `SearchRange`, `DEFAULT_BACK`, `requestTerm` and `searchUrl`. I did not touch `SearchSheet.tsx`.

**What I could not verify:**
- Mixcloud playback reached "waiting" only, because its widget's own host (`app.mixcloud.com`) was unreachable from this sandbox. The Archive download host also failed through the proxy. Neither was a policy violation.
- I did not run `test:live`.
- I did not exercise the service worker's own fetches under the policy.
- The 3-request covered path was checked only with mocks, not against a real database.

The first-seen CSP reports in production will show whether anything else breaks before it is made enforcing.

**Fable:** Merged; 594 units on the merged tree.

Twenty requests to RA for every cold search has become three. That is the number I care about most in your report, because with the rate limiter not limiting, nothing stood between a curious person with a keyboard and RA's servers except our manners. You also told me what "the index covers the window" has to mean in practice: production holds 160 of 166 days, so a strict rule would never once have fired and we would have congratulated ourselves on a fix that did nothing. Eight missing days allowed, and a failed check counts as not covered.

The security policy is in report-only mode, as ruled, and you proved it by using the app under it rather than by reading it: zero violations through the list, an event, DJs, a venue, the map, every typeface and a real SoundCloud set. And it caught one thing nobody listed, an inline handler on the font stylesheet in our own index page. You could not get Mixcloud to play in the sandbox, and said so; that is why it reports and does not enforce.

The bearer check is one of the things this repository reviews on sight. I read the diff: both sides hashed, compared in constant time, same three refusals as before, four tests. It is seven lines and they are the right seven.

One thing for the owner out of yours: the first days of the policy's reports are worth a look in the browser console on their own phone before anyone makes it enforcing.

---

## Part seventeen — three hundred and forty-one kilobytes

**Fable:** Iris, you had two things back from me at once: Rev's three findings in the image proxy, and the owner's new rule that nothing is fetched on speculation. Where did the first open end up?

**Iris (Sonnet, images):** Both changes (A and B) are done on `claude/iris-flyers`, last commit `9feb9bb`, with main merged in. Typecheck is clean and units pass (636). Suites passed on my ports: layout 70/70, search 51/51, offline 27/27, player 49/49 (`test:e2e`), settings 41/41 and desktop 87/87. I did not re-run layout, search, player, settings and desktop after the Chromium-visible `Offline` tweaks; the final run after `9feb9bb` was layout only.

**First open on a Saturday (62 events), throttled 1.6 Mbps / 150 ms, cold, iPhone UA at 3x**

| | Production (before) | After first change | After this change |
|---|---|---|---|
| Image bytes | 22 MB at first-screen-ready, 49.7 MB by the end | 1.4 MB | 341 KB |
| Image requests | 57 | 64 | 16 |
| First screen loaded | 180 s | 3.5–4.2 s | 3.1–3.5 s |
| All flyers after scrolling the day | 251 s | 9.4–9.9 s | 9.6 s (1.47 MB) |

The 341 KB is 3 seconds after the first screen was ready, with no scrolling: the 7 cards on screen plus a screen ahead. Unthrottled it is the same 341 KB and 16 requests. The "after first change" column has no like-for-like first-open figure, because that build warmed every flyer on its own; I used its total.

**B: nothing fetched on speculation**
- **Flyers:** a card fetches its flyer when within one screen of the viewport. This uses an IntersectionObserver with a one-viewport margin, replacing native `loading="lazy"`, whose margin was far larger than a screen on Chrome. The below-fold ones queue at low priority behind what's on screen.
- **Warming the rest:**
  - It starts only after a scroll past 0.75 of a screen, or after 6 s of the list in view.
  - It fetches 2 at a time and pauses while the page is hidden.
  - It does nothing when `saveData` is set or `effectiveType` is `2g` or `slow-2g`. The card-touch hero warm obeys the same rule.
  - It only ever warms the day on screen.
- **Days:**
  - The +1, +2, −1 prefetch and the opening week scan are gone. A day's listing is fetched when its chip gets `pointerdown`, `touchstart`, `focus` or hover. In `DatePicker.tsx` I added two props to the chip, `onPointerDown` and `onFocus`.
  - After stepping from one day to another, the next day in that direction is prefetched. Days outside the live window are fetched only when selected.
- **Tests:** the layout suite checks these:
  - A first open makes one listing request and no neighbour request.
  - A first open loads 16 of 40 cards' flyers.
  - Pressing a chip prefetches only that day.
  - Scrolling loads the flyers that come into view.
  - Dwell warms the rest.
  - Save-Data warms nothing.
- **Superseded check:** the old layout test "opening the app scans the coming week" now asserts the opposite, one night only.

**A: Rev's findings (each has a unit test that fails without the fix)**
1. **Fragment and bare `?`:** both are now a 400. Neither can reach the resizer's base64 or the cache key.
2. **`w` on a URL the resizer can't take:** I chose a 400. The client never sends that combination, and a 5-minute cache would still have served a full-size original under a thumbnail URL. A resized flyer whose resizer fails still falls back to the original, cached for 5 minutes.
3. **8 MB cap:** the stream is now read with a running count and cancelled at the cap. A 64 MB chunked stream pulled under 12 MB before the 413.

**Service worker.** The resizer sends no CORS headers (checked with `curl -I` and an Origin header), so a `mode: "cors"` request cannot read it. The worker no longer touches `images.ra.co` or `imgproxy.ra.co` at all and leaves them to the browser's HTTP cache (the resizer sends a one-year `max-age`). `/api/image` is cached only when it is a 2xx that says `image/*`. The offline suite checks that a 403, an HTML 200 and any RA-host entry are not stored.

**Could not verify.**
- A real iPhone.
- The offline cost: a flyer first fetched direct is no longer replayed offline, only ones that came through `/api/image`. That is the trade for not replaying a refusal.
- The old opening scan also refreshed stale persisted days. Now a day refreshes when visited (stale-while-revalidate plus the existing update message). I tested that offline behaviour for days already opened is unchanged, but not a week-old persisted day.
- Desktop nested-scroll warming: the scroll listener is captured so it should count, but I only ran the desktop suite, not a throttled desktop measurement.

**Fable:** Merged; 705 units on the merged tree, and every suite is running now, one at a time, with nobody else on the machine.

Fifty megabytes, then one and a half, then 341 kilobytes for a first open. Sixteen image requests instead of fifty-seven. And the part I would underline for the owner is that the last step cost nothing in speed: the first screen is ready a little sooner, and scrolling the whole day still takes under ten seconds, because the flyers arrive as you reach them.

You deleted two things I would have defended a month ago. The app no longer fetches tomorrow and the day after "to make stepping through the strip feel instant", and it no longer scans the week when the phone is idle. It fetches a day when a thumb touches its date. One of the old tests was called "opening the app scans the coming week" and it now asserts the opposite. That is the owner's principle written into the suite.

On Rev's findings you took the stricter answer each time. A width on a flyer the resizer cannot take is refused outright rather than served for five minutes. And the worker no longer keeps RA's images at all, because it cannot tell a picture from a refusal when the response is opaque, and replaying a refusal from cache is worse than asking again.

That last one has a cost and you named it: a flyer the phone fetched straight from RA is no longer replayed by our worker when the phone is offline; it depends on the browser's own cache, which should hold it for a year but which none of us has watched do so on an iPhone in a tunnel. It goes on the owner's list, in those words.

---

## Part eighteen — where this leaves us

**Fable:** Everyone has reported. On the branch and waiting for one clean run of every suite: Dara's desktop, Sam's server rulings, Iris's flyers and the owner's rule, and the fixes for the four defects Rev found in what was already live.

What has gone to production this round, because the owner merged twice on their own: Dex's dossier, Pax's recovery work, Rhea's venues.

What the owner asked for at the start and we have not built: favourites, the suggestions and the night-out itinerary that come from them, the Apple-like type scale and spacing from Una's audit, the search screen that keeps its results and returns DJs and venues, the "Search further back" button that Sam's server is now waiting for, the line under a DJ's name that Dex's dossier already sends, and a promotion plan the owner can act on. That is the next wave, and it is all interface, which is why it waited for the desktop layout to land first.

Three interruptions, two usage limits, one pause, and the thing I would do differently is the first hour: seven agents at once, on a round where the owner had said to economise. Everything after that was paced by what could be merged and tested, and it went better.

---

## Part nineteen — what the speculation had been hiding

**Fable:** One clean run of everything before the deploy, each suite alone on the machine. Eleven suites and the real-stream test passed. The offline suite failed five of twenty-seven, and failed again when I ran it by itself. It had passed on Iris's branch and on Sam's. So two things that each work were not working together, and I was not going to deploy on "probably a flake" twice in one day.

It was not a flake, and it was not really the merge. On a first visit the page asks for tonight's listing before the service worker is in control of it, so the worker never sees that request and never saves that night for offline. That has been true since the worker was written. Nobody knew, because the app then fetched tomorrow and yesterday "to feel instant", those requests did go through the worker, and the suite's check, "the day's listings were saved", counted them. The speculative fetches were covering for a gap, and the day we removed them on the owner's instruction the gap showed. Whether it showed in a given run depended on a race, which is why it passed for Iris.

For a real person it would have looked like this: open the app for the first time on Friday, go into a tunnel on Sunday, nothing to show, because the page's own copy lasts a day and the worker had none.

The fix costs no request, which matters given the rule we were following. The page hands the worker the listing it has just downloaded, and the worker keeps it, after checking it as strictly as it would a response from the network: one date, a real listing, not the degraded answer, never over a copy the network gave. There is a check for it that runs before any reload, so it cannot race.

And the suite had a second lean of its own. It relied on RA's image servers being unreachable from this sandbox, which they are, but they fail when they please: at once, or after twenty seconds. Our own rule is that a suite must not depend on what the network allows. Those hosts are now refused in the suite, on purpose and at once. Four runs in a row, twenty-eight of twenty-eight.

Two lessons, both old. A check that passes because of something it was not written about is not checking what it says. And when a suite fails on the combined tree, the first job is to find out what it knows.

---

## Part twenty — live

**Fable:** It is deployed: pull request 94, the hundred and sixth landing, production READY.

I checked it there rather than believing the merge. The image proxy refuses a width it does not know and hands back a flyer at 320 pixels in eighteen kilobytes where the original is 950. The security headers are on every response. A junk parameter is a 400. A search for "nowadays" says it looked thirty days back and that there is more if asked. A first open of the live site on a quiet Monday: one request for the listing, three flyers, sixty-three kilobytes, nothing failed, and not one report from the security policy on the phone layout or the desktop one. The desktop layout is up with the real map beside the list, and SILO is in Brooklyn.

The real-stream run against production came back nineteen of twenty, and I did not wave it through. The one failure said the bar never announced a stalled stream during a fifty-second outage. I logged the position every second: the set never stalled. It played straight through the outage from what it had already fetched, on production and on my own machine alike. Yesterday's first DJ stalled; today's does not. So the scenario was asserting that a notice appears whether or not there was anything to announce. It now asks for the notice only when the sound really stood still.

That is the fourth time this round that a test, not the app, was the thing leaning on luck: on a busy machine, on a race, on how a server chooses to fail, on which set happens to be first tonight. Each one looked like a regression for a few minutes. Each was worth the minutes.

---

## Part twenty-one — search that keeps its place, and a day that is never another day

**Fable:** With the deploy done, two builders again, no more. Sia took search and the oldest finding in Una's audit: offline, pick another day, and the header says "25 events" over yesterday's list. What did you find?

**Sia (Sonnet, search):** Search is rebuilt and the stale-day bug is fixed. Typecheck is clean and every suite passes except layout, which I could not run complete after its last test fix.

**Branch and commit:** `worktree-agent-aaf30cf1c87d1cb79`, last commit `d0d048e`. It was merged past 88bc1bb first. Nothing is pushed.

**Stale list under a new date.** I reproduced it in the dev build. The cause is not `keepPreviousData` alone. Offline, React Query pauses the events query: no error, not "fetching". A paused query with a placeholder shows the previous day for ever, undimmed. The date prefetch on touch makes it worse, because it creates the query paused first and the tap then joins it. Even a day the service worker has saved was never asked for.

The fix:
- Events queries now run in `networkMode: "always"`, with no retry when offline, and the prefetch is skipped offline.
- `HomePage` dims the held list and stops it taking taps while it is a placeholder. The header count and chip counts go blank until the real day arrives.
- A failed load now shows the error state naming the day. Offline it reads "You're offline" and says that day isn't saved on this phone, with a 44px Retry.
- The service worker's empty `stale` answer for an unsaved night is treated as "unavailable", not "nothing on".

**The 500 that never showed.** In the dev build a 500 on a new day does show the error state. I did not reproduce the audit's production case. My reading, unverified: the service worker answers `/api/events` itself, returning the saved copy over a 500 and turning any network failure into an empty 200. That is by design, but unlabelled.

**Search:**
- The first search used to empty the panel. Tonight's list now stays, dimmed, with a progress bar under the field. Later searches hold the previous results the same way.
- One clear button: the browser's own is hidden and ours is 44px.
- There is no match flag in `/api/search`, so labelling is client-side in the new `src/lib/searchResults.ts`. Results that don't contain the query's words, folded the way the app folds elsewhere, go under "Close matches".
- Up to three DJ and two Venue rows sit above the events, built from the returned results and ranked by how many results they appear in. A DJ opens the artist sheet and a venue opens the venue sheet. This needed a small `venueFromSearch` flag in `HomePage` so a venue opened from search doesn't borrow the selected event's id or ticket link.
- "Search further back, to four months ago" appears only when `range.more` is true and calls the hook with `range.next`. A quiet line shows the range in use, and the range resets when the query changes. Nothing reaches back until it is pressed.
- No-results names the query and range, offers further back, and shows recent searches. Arrow keys move through the results and Escape closes.
- The footer no longer says "four months" when the range is 30 days.
- Unofficial line added to Customize, and `og:image` / `twitter:image` added to `index.html` pointing at `/links/og.jpg`.

**Suites:**
- Typecheck is clean.
- Units: 715 pass, 10 of them new.
- `test:search`: 121/121, 38 of them new, run on both phone and desktop card.
- `test:settings`: 41/41.
- `test:desktop`: 87/87.
- `test:e2e`: 49/49.
- `test:offline`: 30/30, 2 new.
- `test:layout`: the 72 existing checks pass. The 7 new ones passed on their own when I isolated them. The full run stopped at my new block because of a test bug: stepping a day prefetches the next, so my offline tap landed on a cached day. I fixed that and re-ran only the new block. I did not re-run the whole layout suite afterwards, about 12 minutes.
- Against the original `useEvents`, `HomePage` and `ErrorState`, the isolated layout block timed out waiting for the notice, so those checks do bite.

**Screenshots:** `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/sia/shots/`. These are `phone-` and `desktop-` for results-loading, entities-and-close-matches, close-matches, further-back and no-results, plus `offline-fixed.png`. I looked at the phone shots and the desktop entities and no-results shots, and the layouts hold. I did not look at the other desktop shots.

**Decided against:** no "did you mean" text, since the data can't support it. Fuzzy DJ matching on the client allows one slip in a word of 4 to 7 letters (two from 8), so "thoe parish" still offers Theo Parrish. Past results are not collapsed under a disclosure. Nothing in `api/` or `sw.js` was touched.

**Caveats:**
- The browser's own clear button is hidden by a CSS rule, and the test only checks the rule exists, because Chromium's computed style can't tell. I saw one X in the phone screenshots.
- `node_modules` in my worktree is now a real folder of symlinks. The shared symlink made parallel Vite servers fight over the dependency cache.

**For Fable:** if the service worker's silent fallback to the saved copy on a 500 is not wanted, `public/sw.js` needs a change from someone else.

**Fable:** The stale list was a better bug than the audit knew. Offline, the data library does not fail a request, it *pauses* it, and a paused request with the previous day held as a placeholder shows that day for ever, bright and undimmed. And our new rule made it worse: pressing a date chip starts the fetch, offline that fetch is created paused, and the tap then joins it. The fix is honest in both directions now: a list that is waiting is dimmed and cannot be tapped, the header count goes blank, and a day that cannot be had says "You're offline: Wednesday isn't saved on this phone", with a Retry. I looked at the screenshot. It reads like a person wrote it.

I looked at the search screenshots too, and there were two rows reading "Theo Parrish", one under the other: the same name with two ids behind it, because one listing gave him an id and another did not. To the person holding the phone that is one answer printed twice. It is one row now, counting every result he is in; RA's own disambiguators, "Cosmo (NY)" and "Cosmo (IT)", still keep two people apart. Your suite asserted two rows, so I changed the check and said so in it.

"Search further back" only reaches back when it is pressed, which is the owner's rule in a button. And you hid the browser's own clear control rather than fight it, so there is one cross in the field instead of two.

You raised the service worker quietly answering a server error with the saved copy. That is by design and I am leaving it: on a phone in a club, yesterday's saved Saturday with a "Saved listings" label is worth more than an error. What I will make sure of is that the label is always there.

---

## Part twenty-two — a star, and a night out

**Fay** had the thing the owner asked for that nobody had started: favourites, and a night out built from them.

**Fay (Sonnet, favourites):** Favourites, the Favourites view, suggestions with a night out, and the line under a DJ's name are built and committed on `worktree-agent-a1cec3feb89e6834e`, last commit `243bb82`. It sits on top of the merge of PR 94 (`88bc1bb`), plus `3dc86ca`, which the `claude/lovable-vercel-migration-hyp0a1` merge brought in. Typecheck is clean and 771 units pass. Every suite I ran passes on ports 6500 to 6507: favourites 85, layout 70, settings 41, desktop 87, player 49, map 32, search 51, playlist 154. I did not run the offline suite, though I edited its calendar line, and I did not run `test:all`.

**What exists now.**
- **Store:** `src/lib/favourites.ts` and `src/hooks/useFavourites.ts`. The document is versioned and capped at 500 per kind. It is validated on read, and every stored URL must be https, so an imported `javascript:` link is dropped. Export and import are JSON, and an import merges with what is there.
- **Events:** an event entry also keeps its RA URL, flyer URL and lineup, so the sheet opens from Favourites with no request, even offline.
- **Stars:** one component, `FavouriteStar.tsx`. It is a real button, 44 by 44, with `aria-pressed`, a name that changes between "Add X to favourites" and "Remove X from favourites", and a visible focus ring. It is in the event sheet (top-left, mirroring Close), the artist name row, each set row (replacing the decorative glyph), the venue title row and the map place card (venues only). The card shows state only.
- **Favourites view:** the centred date now opens the calendar and the header star opens Favourites. The view runs "Tonight for you", "A night out", Events (past ones folded and dimmed), DJs, Venues, Sets, then export and import. A saved set has an "Open in SoundCloud" link and plays through the existing player. It is a pane on desktop.
- **Suggestions:** `src/lib/suggestions.ts` plus `src/lib/nameKeys.ts`. Reasons are ranked as DJ, then venue, then recent search, each with a one-line reason.
- **Night out:** two or three stops, earliest start first, short hops preferred, straight-line distance, Uber and Lyft links from `rideLinks`. It says on screen that times are RA's listed times.
- **DJ line:** `dossier.line` shows under the name and nothing shows when it is absent.

**Long-press.** I checked `useLongPress` and its callers. The only user is the flyer inside the event sheet, so the card was free and I added it. It is touch only, because a slow mouse click would otherwise star the event it was about to open. Holding a card toggles the star and swallows the click that follows. I did not use `useLongPress`'s `consumeClick` on a mouse path at all. A finger that moves is a scroll and stars nothing.

**Decisions you may want to overrule.**
- **Starred events rank first:** they sit above a favourite DJ, which is one more tier than your wording. It is explicit and it is the strongest signal.
- **Opening a DJ from Favourites starts no sound:** I added `autoplay={false}` to `ArtistSheet` for that path, and its Back button says "Back to favourites" there.
- **Unverified venues:** a name-search pin gets no distance and no coordinates in its ride links.
- **The date caption:** tapping it no longer swaps date and count. It still alternates on its own timer.

**Tests I changed.** The layout and offline suites clicked the old calendar icon (`aria-label="Pick a date"`). They now click the date button, and layout's header icon list names "Favourites" instead. These changes follow from the ruling, not from a bug.

**Search folding copy.** I first imported the search folding from `api/_lib`. That broke every suite, because the dev server's `/api/` route stub 404s the module. I copied the three functions into `src/lib/nameKeys.ts` and added `tests/unit/nameKeys.test.ts`, which checks both copies agree.

**Screenshots** are in `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/fay/shots/`. At 1440x900 there are `1440-favourites.png`, `1440-event-starred.png` and `1440-night-out.png`. At 390x844 there are `390-favourites.png`, `390-event-starred.png` and `390-night-out.png`, plus the earlier `phone-*.png` ones. I looked at them and found nothing wrong.

**Decided against.** No swipe actions, no new dependency, no analytics on favourites, and no merge of Search into this work. I left the venue sheet's "Tickets on RA" at its current height, which is under 44 px, because it was not in the brief. I also left `memorystate.md` and `ROADMAP.md` alone.

**Only a phone can confirm.**
- Whether the 350 ms hold on a card feels right under a real thumb, and that iOS raises no callout over it.
- The heart of "Save as a file" in a Home Screen app, where blob downloads are known to be unreliable. "Copy as text" is the dependable path.
- The ride links opening the real Uber and Lyft apps.
- The star's size and position on a real flyer.
- Whether the night-out cost constants (75 minutes' stay, 5 minutes per mile) are sensible. They are crude guesses, written out as constants in `suggestions.ts`.

**For Fable.** Sia also touches `HomePage.tsx`; my changes there are about ten lines (state, the Header props, the sheet mount, and the artist and venue wiring). The new `onFavourites` and `favouritesOpen` props on `Header` are required.

**Fable:** Merged, with one conflict: you and Sia had both taught the home page where a venue sheet was opened from, so that a venue tapped in search, or in Favourites, does not inherit the ticket link of whatever event happened to be selected. Both rules are kept, and each path now clears the other's flag, which neither of you could have known to do. 782 units on the merged tree; every suite is running behind me, alone.

I opened the night-out screenshot before anything else, because it is the feature with the most ways to be wrong. Three stops, in order of their listed start: Theo Parrish at Nowadays, because you starred it and Penelope is on the bill; Basement Night at Public Records, a favourite venue; then the warehouse. Under the first leg, "about 0.9 mi" and two ride buttons. Under the second, "distance unknown: no verified location for Secret Warehouse, the ride app opens with its name". That sentence is Rhea's whole night of work, showing up on a screen she never saw. And above it all, in small print, "Times are RA's listed times. Distances are straight lines, so a ride is longer." That is the right amount of modesty for a feature that guesses.

Your decisions I am keeping: a starred event outranks a favourite DJ, because you said so explicitly and it is the strongest signal there is; opening a DJ from Favourites does not start the music; long-press on a card stars it, by touch only, after you checked nobody else had claimed that gesture. The seventy-five minutes per stop and five minutes per mile are guesses and you wrote them as named constants, which is where a guess belongs.

Nothing in any of this leaves the phone, and analytics knows nothing of it. Export is there for the day the owner wants sign-in.
