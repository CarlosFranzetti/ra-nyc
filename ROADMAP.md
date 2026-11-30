# Roadmap

Legend: **P1** = next up · **P2** = after that · **P3** = nice to have.

---

## What's next

Ordered by what actually costs a user something today.

### ~~Repair the player, playlist and artist resolution~~ — shipped 2026-10-26

All nine items from the bug hunt (`docs/agent-transcript-2026-10-26.md`)
landed in one PR: late resolutions can no longer restart or replace the
player; duplicate sets no longer stall the queue; every set carries its own
DJ and night; pause survives a track swap; play keeps the playlist; a night's
slow DJ stays in its night; the timeline no longer flashes, skips or sticks;
a null listing no longer 500s search; and artist resolution refuses to cache
a degraded answer, scores accounts against where RA says the DJ is from, and
asks RA for biography and country logging-first. What is left of that work
is in `readthis.md` §0: read the logs once after deploy and prune the RA
field guesses that never answer.

Deferred from the plan, each with a reason in the transcript: a `refresh=1`
on `/api/artist` (touches the bearer check, so it gets its own reviewed
change); `load()` on the Mixcloud and Archive adapters; fuzzy-4 matching;
relevance tiers; non-Latin names; a Skip affordance for an unplayable set.

### Next: the interface wave — P1

Everything the owner asked for on 29 November that is not built yet. It is
all interface work and waited for the desktop layout to land, because every
item touches components the desktop work reshaped. The specification is
`docs/ux-audit-2026-11-29.md`; the rulings on it are in
`docs/agent-transcript-2026-11-29.md`, Part three.

1. **Never show stale data under a new date.** Offline, picking another day
   leaves the header saying "25 events" over the previous day's list.
2. **Favourites, on the phone only.** A star on events (in the event sheet;
   the card shows the state), DJs, sets and venues. The calendar icon
   becomes Favourites and tapping the centred date opens the calendar. A
   favourite set carries "Open in SoundCloud". Versioned storage, so a later
   sync can adopt it. No swipe actions, no tab bar.
3. **Suggestions and a night out.** From favourites and recent searches,
   on the device: tonight's events with a favourite DJ or venue first, then
   an itinerary (start somewhere early and near, end where the favourite
   plays late) using the verified venue coordinates.
4. **The type scale and the 4 px grid.** Six sizes, none under 11 px, as
   tokens, with the one-line fallback kept in reserve; 44 pt hit areas; one
   motion curve. The owner reverted a type ladder once: show before and
   after of the list before it ships.
5. **Search.** Keep results on screen while the next load; one clear
   button; label near-matches; DJs and venues as results you can open; and
   "Search further back", which the server already supports
   (`useSearch(query, back)`, `data.range.more`, `data.range.next`).
6. **The line under a DJ's name.** `/api/artist` already returns
   `dossier.line` ("Lisbon · Basic Moves, Kiosk Radio").
7. **Customize.** Merge the two type controls; make "keep this theme" easy
   to find. Refused: a font slider, a colour picker, per-screen themes.
8. **Say it is unofficial, in the app.** One line in Customize and on first
   open; a share image for the home page.

### After that

- **The promotion plan — owner's choice of volume.** Notes so far are in
  `docs/promotion-notes-2026-11-29.md`. No subreddit is named in them
  because their rules could not be read from a session; that has to be done
  by someone with a browser before anything is posted.
- **Make the security policy enforce — P2.** It is report-only. Enforce
  once a week of real use shows no reports, Mixcloud included.
- **A real rate limit — owner.** Vercel's firewall; see `readthis.md` §0.
- **Venue clustering at city zoom, and the last unplaced venues — P2.**
- **WebKit in the suites — P2.** Still everything is tested in Chromium.

### Shipped in the round of 29 and 30 November

The DJ dossier and the name check before anything is stored; the player's
recovery when the network returns, stall handling and resume-where-you-were;
venues placed from RA's own address and ride links that refuse a guessed
point; flyers at the size they are drawn and nothing fetched on speculation
(a first open is 341 KB where it was tens of megabytes); search that asks RA
for a week instead of a season and reaches back only when asked; junk
parameters refused, security headers, a constant-time bearer check; the
desktop layout; the README. Dropped as not worth building, with the numbers
in the transcript: a Mixcloud fallback for a failed SoundCloud set, warming
the next set, a venue table in the database, a playability filter.

### Decided by the owner, 2026-11-29 — later, not now

- **Favourites that follow you between devices — P2.** Favourites (venues,
  DJs, sets, events) are stored on the phone only for now. Sync needs a
  sign-in (an email link or a passkey), a small table and a migration, and it
  would be the first personal data this app holds; that is why it waits. The
  on-device format is versioned so a later sync can adopt it.
- **Real SoundCloud likes and follows — P3, possibly.** For now a favourite
  set carries an "Open in SoundCloud" link. A real like from inside the app
  needs three things only the owner can provide: an Artist Pro subscription
  (SoundCloud's app registration is self-serve for Artist Pro holders as of
  May 2026), an app registered with SoundCloud, and its client secret in
  Vercel's environment (never behind `VITE_`). The token exchange must happen
  on the server, and SoundCloud's terms require every like to be a deliberate
  tap. Mixcloud's API allows favourites and follows on similar terms.
- **Saving to RA — not possible, not planned.** RA publishes no way for
  another app to mark an event or follow an artist on a user's account, and
  this app does not log in to RA for anyone. The owner chose favouriting in
  this app over a calendar export or a new RA link.

Sources for all three are in `docs/agent-transcript-2026-11-29.md`.

### From the 2026-11-18 round — what shipped and what was left

Shipped: the resolver that finds sets on other people's channels, the player
watchdog (corrected on 2026-11-22: slow is not dead), the scrubber, the
typeface and theme options, the map, the links page. Left, each with its
reason in `docs/agent-transcript-2026-11-18.md`:

- **Warm the next set — P1.** Start loading the next set in the queue a few
  seconds before the current one ends, so hand-over is not a second and a
  half of silence. Needs a second hidden widget, and two SoundCloud widgets
  in one page pause each other, so it needs care and `test:live`.
- **Venues on the map, properly — P2.** Cluster at city zoom; place the
  venues the geocoder missed (Silence Please, Nexo and the rest are in
  `readthis.md`); move SILO; fill the shops list by hand. Longer term a
  `venues` table filled by cron rather than a built JSON file.
- **Tonight near me / neighbourhood filter / open now — P2.** The research
  round's most-wanted trio; all three need venue coordinates on the event
  rows, which the map's data now makes possible.
- **Play the neighbourhood, last-call mode, a now-playing share card — P3.**
- **Often on bills with…, shops and the DJs who play them — P3.** Both need
  co-billing data from the index, which is also the best unused evidence for
  telling two DJs with one name apart.
- **Start time coloured by how soon it is — awaiting the owner's yes.**
- **WebKit in the suites — P2.** Everything is tested in Chromium and the
  owner listens on an iPhone. Playwright's WebKit is not installed in the
  cloud container; on a laptop it is one install and `test:live` would be the
  first thing to run under it.

### Candidates from the 2026-10-28 research — unranked, owner to pick

Two Opus researchers and one Haiku looked for what this app is overlooking
(`docs/agent-transcript-2026-10-28.md`, sections 02, 03 and 05). Nothing
here is committed to; it is the shortlist, with the researchers' cost
estimates. Everything needing an account was rejected on sight.

Listener-facing (R1):

1. **Links that open a night or an event, plus Share.** `?date=` and
   `?event=` in the address bar and `navigator.share` in the event sheet.
   Today every URL opens tonight, so the P3 Open Graph item below has nothing
   to preview. Keep the search term out of the URL. S–M.
2. **After midnight, show what is still going.** `endTime` is fetched and
   never shown; ended parties dim and sink, running ones read "until 6am".
   Needs the New York timezone fix first. S.
3. **"Also in NYC" on the artist and venue sheets.** The next dates for this
   DJ or room, from the index, which already holds the ids. Brushes
   `/api/search`'s rate-limit headers, so it is reviewed on sight. S–M.
4. **Starred nights, on the device.** A star in the sheet, a mark on the rail
   chip and the card. Safari may erase it after seven days unless installed;
   say so. M.
5. **The playlist survives the app being closed.** Save queue and position;
   reopen paused, play on one tap, never autoplay. M.
6. **DJs you have listened to, remembered without a button.** Earned from
   the minute-listened counter the ticket rule already keeps; a quiet mark
   on their name elsewhere; a "forget" row in Settings; never in analytics. M.
7. **Subway directions** next to Uber and Lyft. S.
8. **Add to calendar** (`.ics`, `TZID=America/New_York`). S.
9. **Sleep timer** behind a long-press on pause; "end of this set" is the
   reliable option. S.

Platform and data (R2); RA field names are guesses from scrapers until
probed the way `artistLinks.ts` probes them:

10. **Ticket state on the card** — sold out, ticketed, price text. Display
    only, hands off to RA. S–M.
11. **A DJ's NYC history** — "23 NYC dates since 2021", debut, "back after
    three years" — once the index holds five years. GIN index on the
    `artists` jsonb. M.
12. **A venue's calendar and history.** The index drops the venue id today;
    add it. M.
13. **Health reporting for the index** — a row per backfill run, RA errors
    per field, `totalResults` versus rows stored. S.
14. **Genres and promoters as data.** Would give the genre chip real data. M.
15. **Trigram index on `search_key`** — needed if a five-year search ever
    exceeds about 300 ms; a hand-run extension. S.
16. **Calendar feeds per DJ or venue** (`webcal`) — "tell me when X plays"
    with no login, no push, works on iOS. S–M.
17. **Link previews per event** (`/e/:id` with `og:` tags from the index) —
    the OG item below, without rendering images. M.
18. Manifest shortcuts and share target (Chromium only); attendance over
    time; a party's lineage; web push (L, and calendar feeds get most of it).

Local versions (L1): NYC is baked into about thirty places, all listed in
the transcript with file and line, and the data layer is already keyed by
RA's area id. One deployment with a city switcher is the cheapest path,
about 8–12 developer-days; one deployment per city gets its own install
name and icon for 4–6 days plus a day per city. The RA area ids for Berlin,
London, Ibiza and Detroit could not be verified from a session (Berlin is
probably 34, London 13; Ibiza and Detroit unknown). "The name is the scope"
still stands below until the owner says otherwise.

### Anchor dates to New York time — P1

**Half done.** The rollover question is answered: `src/lib/night.ts` puts the
boundary at 3:30am, so a 2am set belongs to the night it started on and the
strip and the listings agree about it.

The timezone half is still open and is the part that is actually *wrong* rather
than merely arguable. `currentNight()` reads the visitor's clock, so someone in
London opening the app at 01:00 gets NYC's tomorrow — and at 08:00 London,
which is 03:00 in New York, they get the wrong night entirely. The app is
silently incorrect for anyone outside the eastern US and gives no hint of it.

The fix is to evaluate the rollover in `America/New_York` rather than in local
time — `Intl.DateTimeFormat` with a `timeZone` option, not a fixed offset,
because the offset changes twice a year and hardcoding −5 breaks for eight
months. Everything downstream already routes through `currentNight()`, so this
is one function.

Worth deciding at the same time: whether a visitor abroad should be *told*
they are seeing New York time, or whether that is noise for a listings app
whose name says NYC.

### Error boundary — P1

A render crash currently blanks the page. Small change, and it converts the
worst failure mode into a retry button.

### Pagination past RA's first 50 — P2

Busy Saturdays are being truncated with no indication. Either page on scroll or
say "showing the first 50 of N".

### Score sets independently of the profile — P2

Matching a SoundCloud profile sets `ownUploads`, which switches off per-track
filtering entirely. Right when the match is right, total when it is wrong. The
matcher and the RA-bio context narrow how often that happens but don't bound the
consequence. Scoring each track on its own would.

### A manual-correction route — P2

`link_source = 'manual'` already exists and every automated write already
refuses to clobber it — the column has been waiting for this since the schema
was written. What's missing is any way to *set* it. The trigger to build it is
the first wrong artist match worth fixing by hand.

### Make cache invalidation possible at all — P2

`readCached` never reads `resolved_at`, and nothing passes `refresh: true`, so
the only way to invalidate an artist row is to delete it. Four migrations were
written believing otherwise. Either honour `resolved_at` as a TTL in
`readCached`, or drop the column so nobody writes another migration against it.

### Listings beyond Resident Advisor — P3, maybe

RA is one promoter's view of the city and misses whole scenes — anything
ticketed elsewhere, and most of what never gets listed at all. Candidates, in
rough order of how tractable each looks:

| Source | Shape | Notes |
| --- | --- | --- |
| **Dice** | Has a public API surface behind the web app | Closest to RA's model; strong NYC electronic coverage |
| **Shotgun** | Web app with a JSON backend | Good on the underground end |
| **Posh** | Web app with a JSON backend | Heavy on the party/loft end RA ignores |
| **Eventbrite** | Documented public API | Widest net, lowest signal-to-noise — needs hard category filters |
| **Instagram** | No usable API for this | Realistically out of reach; login-walled and hostile to scraping, and the data is in flyer JPEGs rather than in text |

All of these are *maybes*, and the reason to be cautious is not technical. Two
sources means two ids for the same party, and a de-duplicated listing needs a
match on venue + night + lineup that is at least as careful as the DJ matcher —
which took four rounds to get right on names alone. The failure mode is the
same night appearing twice with different head counts, which is worse than not
having the second source.

Sequence if it happens: one source at a time, behind the existing
`event_cache` shape, with de-duplication proved on a week of real data before
the second one is added.

### Full-size flyer on a second tap — P2, needs a decision

Double-tapping a card's thumbnail would open the flyer full-screen. The flyer is
the one piece of a listing that is genuinely worth looking at large — it carries
the lineup, the times and the door price that RA's own fields often do not — and
`/api/image` already proxies and caches the full-resolution file, so nothing new
has to be fetched.

Raised by the owner and explicitly deferred: *"maybe this is for roadmap and you
should ask me later"*. **Ask before building it.** The open question is the
gesture rather than the viewer. A double-tap on a card whose single tap already
opens the event sheet means every single tap now waits ~250ms to find out
whether a second one is coming, which makes the whole list feel laggy to
everyone who never double-taps. The alternatives are a long-press, a tap on the
flyer *inside* the event sheet (where nothing else competes for it), or a small
expand affordance on the thumbnail.

### Bring YouTube and Discogs back, properly — P3

Both were removed rather than left dormant. Each sat behind an API key nobody
had set, so YouTube contributed **no sets at all** and Discogs contributed no
profile — while the Discogs *link* was shown regardless, pointing at a keyless
search URL. "Search releases" is a link that hands the work back to the reader
on a page whose whole premise is that it already did it.

Dead paths behind unset environment variables are the ones nobody notices have
rotted, which is why they are gone rather than disabled. The `discogs_url`
column stays in `artist_links`: dropping it needs a migration run by hand, and
an unused nullable column costs nothing.

**YouTube** would need to clear a bar the other providers do not. It is a video
host, so a "DJ set" there is as often a fan-uploaded rip, a tracklist slideshow
or an hour of a festival stream as it is the artist's own upload — and the Data
API gives no way to tell those apart beyond the title, which is exactly the
signal `titleMentions` already found too weak on its own. A daily quota on top.
Worth revisiting only with a matching rule that can distinguish an artist's
channel from a channel that mentions them; the embed and player adapter were
straightforward and are the easy half.

**Discogs** is the better bet of the two, and for a different job than it had.
Its value is not a link — nobody browsing tonight's listings wants a
discography — it is the *identity graph*: aliases, group memberships, name
variations. That is the hard problem in `isPlausibleMatch`, where "Anthony
Naples" and "AN" and "DJ Ushi" are the same person and nothing in the current
pipeline knows it. Wire it into name resolution rather than into the link list,
and the token starts paying for itself.

### Search over dates — P3

`matchesTerm` covers titles, venues and lineups. A date query (`aug 15`,
`friday`) finds nothing unless the word happens to be in a title.

Left undone deliberately: a weekday matches a seventh of a 166-day window, which
is worse than no answer, and "what is on the 15th" is what the date rail and the
calendar are already for. Only worth doing for unambiguous forms — ISO dates and
month-plus-day — and only if anyone actually types them.

### Smaller things — P3

- **Filter chips** — genre, RA Pick only, free, before-midnight.
- **City switcher.** `api/events.ts` already accepts `?area=`; the UI just
  doesn't expose it. RA area ids are stable (8 = NYC).
- **Offline.** The manifest is in place and the query cache already persists to
  `localStorage`; a service worker would make the current week readable on the
  subway with no signal. This is the one that best fits how the app is used.
- **Open Graph images** per day, so shared links look like something.
- **Tailwind v4 upgrade.** Pinned to v3 during the hosting migration. Its own
  PR, never alongside a feature.

---

## Shipped

Kept below as a record of the original plan, which differs from how these
actually landed — see ARCHITECTURE.md and memorystate.md for what was built.

Testing, listed here as a prerequisite and long unbuilt, now stands at 86 Vitest
units and 71 Playwright assertions across four suites.

---

## 1 · Event search — P1

> *"Search bar to search for events."*

### Phase 1a — filter the loaded day (no database)

A search input pinned under the header that filters the events already fetched
for the selected date. Matches against **event title, venue name, and artist
names** — searching "Nowadays" or "Move D" should both work.

```
src/components/SearchBar.tsx      controlled input, clear button, ⌘K focus
src/hooks/useEventSearch.ts       useMemo filter over the current day's events
src/lib/search.ts                 normalise() + matches() — shared with 1b
```

Details that matter:

- **Normalise before comparing.** Lowercase, strip diacritics
  (`"Bjørn"` → `"bjorn"`), collapse whitespace. DJ names are full of accents,
  and nobody types them.
- **Debounce ~150 ms.** Even filtering in memory, re-rendering 50 cards on every
  keystroke is visibly janky on a phone.
- **Highlight the match** in the card so it's obvious *why* a result matched —
  especially when the hit was an artist name buried in a long lineup.
- **Empty state** must distinguish "no events this day" from "no events match
  your search", with a one-tap way to clear the query.
- **Put the query in the URL** (`/?q=move+d&date=2026-08-01`) so a search is
  shareable and survives refresh. `App.tsx` already has React Router; this is
  `useSearchParams`.
- **Preserve the query when the date changes** — the natural next move after
  "no results today" is checking tomorrow.

Roughly a day's work. No backend changes at all.

### Phase 1b — search across all upcoming events (needs a database)

The genuinely useful version: *"when is this DJ playing in NYC next?"* Requires
an index of the next N days, which requires
[the database](./DATABASE.md#trigger-1--search-across-more-than-the-current-day).

- Nightly Vercel Cron job populating `events` / `artists` / `event_artists`.
- `GET /api/search?q=…` backed by Postgres full-text over title + venue, plus
  `pg_trgm` similarity on artist names so `"movid"` still finds `"Move D"`.
- Results grouped by date, not a flat list.
- Rank by date ascending (soonest first) — recency beats relevance for
  listings, and a perfect match three months out is less useful than a decent
  match on Friday.

Ship 1a first and see whether 1b is actually wanted. It may not be.

---

## 2 · DJ sets + artist bios — **steps 1–2 shipped 2026-07-30**

**Built:** `/api/artist` (Mixcloud search + cloudcasts, RA artist lookup, Discogs
with optional token, SoundCloud search link), the `/artist/:id` page with a
Mixcloud player and switchable set list, tappable lineup chips in the details
drawer, and the `artist_links` table with `link_source` so hand corrections
survive a re-resolve.

**Still to do from this section:** the manual-correction admin route (step 4),
confidence scoring beyond the current strict name match, and SoundCloud playback
if their API ever reopens. The original plan follows.

> *"Clicking a dj will play SoundCloud or Mixcloud or other available dj sets
> and if available a link to their bio is also available."*

The most valuable feature on this list — hear the artist before you buy a
ticket — and the most involved, because RA gives you a name and nothing else.

### UX

Artist names in `EventCard` become tappable. Tapping opens a **bottom sheet**
(not a new page — you should not lose your place in the listings) containing:

1. Artist name + RA profile link.
2. An embedded player, if a set was found.
3. A **bio link**, if one exists — RA's artist page first; Discogs, Bandcamp, or
   the artist's own site as fallbacks.
4. An honest empty state when nothing resolves: *"No sets found — search
   SoundCloud"* with a pre-filled query link. Better than a spinner that never
   resolves.

Keep playback in the sheet and let it continue while the sheet is dismissed, so
you can keep browsing with a set running. That's the whole point.

### The hard part: name → account

RA exposes an artist `id` and `name`. It does not expose social links. So:

| Source | Notes |
| --- | --- |
| **Mixcloud** | Public API, no key, `GET /search/?q=…&type=user`. Long DJ sets are its native content. **Start here.** |
| **SoundCloud** | Best content, worst access — API registration has been effectively closed for years. The `oEmbed` endpoint works without a key if you already know the URL, so it's usable *once resolved*, but not for search. |
| **Bandcamp / YouTube** | Fallbacks. YouTube's Data API has a quota but is easy to get. |
| **RA artist page** | Scrape-of-last-resort for the bio link. Fragile; prefer linking out. |

Fuzzy matching is unavoidable and will be wrong sometimes. Guardrails:

- Require a similarity threshold before auto-linking; below it, show nothing
  rather than the wrong artist. A confidently wrong link is worse than none.
- Prefer accounts with a plausible follower count and recent uploads.
- Store `link_source = 'auto' | 'manual'` so a nightly re-resolve **never
  overwrites a hand correction** — see
  [DATABASE.md](./DATABASE.md#ifwhen-you-add-it-the-schema).
- Add a tiny admin route to correct a mapping by hand. This is the point at
  which the project genuinely acquires its own data.

### Player embeds

Both platforms provide iframe embeds — no SDK, no bundle cost:

- Mixcloud: `https://player-widget.mixcloud.com/widget/iframe/?feed=<url>`
- SoundCloud: `https://w.soundcloud.com/player/?url=<url>&color=%23ffffff`

Load the iframe **only after the sheet opens** (a third-party player per card
would wreck scroll performance), set `loading="lazy"`, and add a
`sandbox`/`referrerpolicy` attribute. Both platforms set their own CSP; check
they render inside the sheet on iOS Safari specifically, which is where
autoplay policy is strictest — assume the user must tap play once.

### Build order

1. `GET /api/artists/:id/sets` — Mixcloud only, no DB, cache hard at the edge.
2. Bottom sheet + embed in the UI. Ship it; see if it's used.
3. Add the database, backfill job, and confidence scoring.
4. SoundCloud, then the manual-correction admin route.

Steps 1–2 are a weekend and answer the only question that matters: does anyone
tap the DJ names?

---

## 3 · Smaller items

Everything still open from this section has moved up to **What's next** at the
top of the file, where it is ordered against the rest of the work rather than
sitting in a bucket.

**Done** (rebuilt 2026-07-29 from the lost original's feature manifest):
themes, densities, navigation modes, swipe, details sheet, skeletons,
adjacent-day prefetch. **Analytics** — Vercel Analytics is wired up in
`App.tsx`. **Installable** — the manifest landed 2026-08-03; the offline half is
still open and listed above.

---

## Explicitly not planned

- User accounts, or anything requiring a login.
- Ticket sales — always hand off to RA.
- Cities beyond NYC as a default. The name is the scope.
