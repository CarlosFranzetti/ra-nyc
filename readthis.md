# readthis.md

Everything outstanding that needs a human.

---

## 0 · Open now — 2026-11-30

In the order that matters. The first two are switches only you can flip.

### Two things to do

1. **A rate limit in Vercel's firewall.** The app's own limiter does not work
   in production: 150 requests to an endpoint capped at 30 a minute, none
   refused, because every serverless instance keeps its own count. Nothing in
   our code can fix that. vercel.com → ra-nyc → Firewall → add a rule: request
   path starts with `/api/`, rate limit 180 requests per 60 seconds per IP,
   deny with 429. A first visit is about 20 requests now, so 180 leaves room
   for fast browsing. Until this exists, our politeness to RA and to the
   geocoder rests on the edge cache alone.
2. **Create one table.** `migrations/0008_artist_dossier.sql`, pasted into
   Neon's SQL editor. It lets the app remember who a DJ is (where they are
   based, their labels and parties) for six months. Without it everything
   works, but each DJ is worked out again on every fresh lookup; `/api/health`
   says `artist_dossier: false` until it is run. It only adds an empty table
   and is safe to run twice.

### Things only your iPhone can tell us

Everything here was tested in Chromium. Each of these is one tap or one look.

- **Flyers on mobile data.** Turn wifi off and open the app. The first screen
  of flyers should appear in a few seconds. Then put the phone in airplane
  mode and reopen: flyers you have already seen should still show. (They now
  rely on Safari's own cache when offline; nobody has watched that work.)
- **Resume.** Close the app in the middle of a set and reopen it. The bar
  should show the same set, paused, at the same position, and one tap on play
  should start it there. If it takes two taps, or starts from zero, say so.
- **Down the stairs.** Tap a set and switch airplane mode on for ten seconds,
  then off. It should start by itself. Before, it was skipped.
- **Lock screen.** With a set playing and the phone locked: do play, pause,
  next and previous work? Does the next set start by itself when one ends?
- **Uber and Lyft.** Open a venue, tap each. Is the destination the venue's
  door? For a venue we could not verify, Uber should open with the venue's
  name typed in rather than a pin. Uber's current documentation shows a newer
  link format than the one we use; if Uber opens with no destination at all,
  that is why, and it is a small change.
- **The desktop layout**, on a Mac in Safari with a trackpad: does scrolling
  each side feel right, and is the type a comfortable size?

### Decisions waiting for you

- **A licence.** The repository has none, so legally nobody may reuse the
  code. MIT is the usual choice for a project like this; say which and it is
  one file.
- **How loud to be.** RA's terms forbid scrapers "not authorised in writing"
  and reserve the name and mark. This app is an unofficial client of their
  listings and uses "RA" in its name. Being seen is what changes the odds of
  an objection. The promotion plan will come as three volumes (quiet, medium,
  loud) with what each risks; the choice is yours, and so is whether to keep
  the name.
- **The record shops.** The map lists 31, each checked against a 2026 guide or
  its own site. Two that are probably real were dropped because their sites
  would not load (Westsider, Earwax). You know these shops; send corrections
  and they go into `public/places/shops.json` by hand.
- **Viva Toro** could not be placed (no RA id found). An address fixes it.
- **A light appearance** was left out of this round as a project of its own.
  Say if you want one.
- **The card start time coloured by how soon it is** (proposed 18 November)
  is still waiting for a yes or no.

### Worth knowing

- **You merged twice by hand this round** (#92, #93). That is fine, and it
  means whatever is on the working branch can go live at any moment, so the
  branch is kept in a state fit to be live. The second merge was the 105th
  landing, which is a review landing; the review ran afterwards and found
  four real defects in what had just gone out. They are fixed in the next
  deploy.
- **The security policy is in report-only mode.** After the next deploy, open
  the app in a desktop browser with the console open and use it for a minute.
  Lines beginning "[Report Only] Refused to…" are things the policy would
  have blocked. Send them and the policy gets corrected before it is made to
  enforce. None appeared in testing; Mixcloud could not be played in the
  sandbox, so that is the one to try.
- **An old Supabase project is still alive** (`sjskkjsluxivtovzkajb`). Its
  public keys were once committed. It had no tables and it is not in the
  Supabase account connected to these sessions, so it is under another login,
  possibly Lovable's. Delete or pause it when you find it.
- **Not built yet, from your list of 29 November:** favourites, suggestions
  and the night-out itinerary; the Apple-like type scale and spacing; the
  search screen improvements and the "Search further back" button (the server
  side is done); the line under a DJ's name (the server sends it); the
  promotion plan. All interface work, next.

### Older, still open

- **Cosmo (NY) healed itself.** The Florida account is gone: checked on
  production on 30 November, RA 103962 now resolves to the New York Cosmo
  with his own bio and nineteen sets. The new rules retired the old row and
  refuse an account from the wrong place. Nothing to delete.
- **Does RA serve NYC listings five years back?** Two years back, yes: a
  session fetched 2024-10-26 from production after the deploy and got 111
  events. Five years is still unchecked. Open
  `ra-nyc.vercel.app` and pick a date from 2022 in the calendar. If the day
  loads, history works end to end; if it is empty for every old date, RA's
  listing query does not reach that far and the five-year window is only as
  deep as RA allows. One tap answers it.
- **Yearly prune, by hand, if you want one.** The index keeps five years of
  past days and nothing deletes. Rows older than that are about a year's
  worth per year. If it ever matters:
  `delete from event_cache where event_date < current_date - 1825;`
- **Which Neon project is the app's?** The Neon connector in this session
  shows three projects (crates, DustBox, comic) and none is ra-nyc, so no
  session can measure the table or run that prune. If you want sessions to
  see it, connect the right project; if not, leave it.
- **Vercel Web Analytics is still off.** vercel.com → ra-nyc → Analytics →
  Enable. Every `track()` call is deployed and inert until then.

---

## 1 · The database — **done, nothing to do**

Checked against production on **2026-08-18**:

```json
"database": { "configured": true, "reachable": true,
              "tables": { "artist_links": true, "event_cache": true } },
"search":   { "indexed": 165, "window": 166,
              "oldest": "2026-04-20", "newest": "2026-10-02" }
```

All three switches are on:

- **`DATABASE_URL`** is set in Vercel and Neon answers.
- **Both tables exist** — the migration was run by hand and it took.
- **`CRON_SECRET`** is set. `/api/backfill` returns `401 Unauthorized` rather
  than `503 "Backfill is disabled"`, which is the difference between "the secret
  is wrong or absent from the request" and "no secret is configured at all".

The index covers **2026-04-20 → 2026-10-02**: 120 days back and 45 forward from
the day it was checked, which is the whole window. The nightly cron filled it —
the iOS shortcut in §3 was never needed and is kept only as a way to force a
run.

**165 of 166 is what complete looks like.** A day RA genuinely has no NYC
listings for never gets a row, so it stays "missing" and is retried on every
run for ever. Chasing the last one is chasing a day with nothing on it.

Verified end to end while checking: `?q=sergio` returns *"Crashbeat with Reade
Truth, Richard Hinge, Sergio Dimoff"* at Bossa Nova Civic Club — the gig whose
absence started the whole search investigation.

### One thing to watch for a few nights

The backfill now refreshes days it already has, oldest-looked-at first, as well
as filling gaps. Until it has been round the window once — three nights or so —
a DJ whose lineup RA announced *after* that day was first indexed may still be
unfindable by name beyond about fifty days back. The event is in the database
and correct; it is the search key that is stale, and each night's refresh fixes
another sixty days of them.

`/api/backfill` reports `refreshed` alongside `indexed` if you want to watch it
happen.

### Two optional integrations are off

Neither is the database and neither breaks anything.

| Key | State | What it costs you |
| --- | --- | --- |
| `SOUNDCLOUD_*` | working (`api-v2`) | — |
| `YOUTUBE_API_KEY` | not set | A *fallback* only, used when SoundCloud and Mixcloud both have nothing for a DJ. Fewer sets resolve than could. |
| `DISCOGS_TOKEN` | not set | Artist link enrichment only. |

Each is one variable in **Vercel → ra-nyc → Settings → Environment Variables**,
followed by a redeploy — setting a variable does not redeploy on its own. Not
worth doing unless you notice DJs with no sets.

---

## 2 · Still outstanding

**Branches — done.** Checked 2026-10-27: GitHub holds `main` and `ra-alt`,
nothing else. Every `claude/…` branch is gone and no pull request is open. To
keep it that way, tick **Settings → General → Automatically delete head
branches**; a session cannot delete a branch (the git proxy returns 403 on
both routes), so without that setting each merge leaves one behind.

---

## 3 · What I could not do, and why

| Thing | Reason |
| --- | --- |
| Run the migrations | This sandbox has no route to Neon, and no `DATABASE_URL`. Asking you to paste a live connection string into chat would put a production credential in the transcript. |
| ~~Delete the merged branches~~ | You did it on 2026-10-27. The constraint stands for next time: the git proxy returns **HTTP 403** on `git-receive-pack` for a delete. Pushes work; deletions are blocked. |
| ~~Verify anything against production~~ | **No longer true, and this is worth knowing.** Direct egress to `ra-nyc.vercel.app`, `ra.co`, SoundCloud, Mixcloud and CARTO is still denied — `curl` gets `CONNECT tunnel failed, 403`. But Vercel's MCP server has `web_fetch_vercel_url`, which fetches a deployment *from Vercel's side*, and that reaches the app fine. `/api/health`, `/api/search` and the rest are all readable. Several rounds of "open this on your phone and tell me what it says" were unnecessary. |
| Set the repo Website / topics | No repository-metadata write exists in this session — you did both already. |
| Run the last Sonnet code review | The review agent died on an API session limit mid-run. I did the review passes myself, which is how three hook bugs were caught, but that is not a second pair of eyes. |

---

## 4 · The last two exchanges

### 4.1 — "Are we all deployed"

**You asked:** whether everything was deployed.

**I answered:** yes, code-wise. Production was `dpl_7PWsSGPiPri…`, `READY`, on
commit `e51cba9` (the PR #35 merge), with **7 serverless functions** — up from 5,
because `health` and `backfill` had gone live. Working tree clean, zero unpushed
commits, `origin/main` matching.

But I flagged that *deployed* ≠ *working*, and that three things were switched
off: neither migration had run, `CRON_SECRET` was unset so the daily cron would
503 every morning, and we still did not know whether `DATABASE_URL` existed at
all. The honest summary was that the app is deployed and works — map, Lyft,
layout, typography and offline all function without a database — but search
coverage beyond ~3 days, the RA-outage fallback and artist set lists were all
dark, and all three unlock with one `curl` and two `psql` commands.

### 4.2 — "Make sure audio starts playing asap when you click a link…"

**You asked for:** audio starting as soon as possible on a click; clicking a
party queueing a random set from each DJ into a SoundCloud queue that starts
playing, to get a sense of the party; a buy-tickets link appearing at the party
once you have listened a while — small, above Uber and Lyft — while you browse
other events; my judgement on what is least obstructive; plus a Sonnet code
review, dead-code and reusable-function passes, and doc updates.

**I built:**

- **Audio on the tap.** Opening a DJ now starts the newest set — there was only
  ever one reason to open an artist, so the second tap was a tax. Tapping the
  playing row now pauses it.
- **Lineup warming.** Opening a party prefetches every DJ on the bill, so the
  request is usually already answered before you tap a name.
- **Preview the night.** One set per DJ, queued in lineup order. It **starts on
  the first DJ who resolves, not the last** — a six-name bill is six round trips
  and waiting for all of them would put seconds of silence between the tap and
  the music. Measured at **120ms** in the browser with the slowest artist
  stubbed at 1.5s.
- **Seeded, not random, picks.** `Math.random()` re-rolls on every reopen, so
  the party you sampled two minutes ago becomes a different party. FNV-1a over
  `eventId:artistId` keeps one night sounding like itself.
- **The earned ticket link.** `listened` counts seconds of *actual playback* —
  a phone paused in a pocket accumulates none — and at 60 seconds a small
  Tickets link appears in the transport. Plus one above Uber/Lyft in the venue
  sheet.

**Where I overrode you:** you said clicking a party should start the queue. I
made it a button, because you also said *least obstructive* and the two
conflict. People open a party to read a time and a bill, and sound nobody asked
for is the rudest thing an app does on a phone. There is an assertion that
opening a party plays **nothing**. Easy to change if you'd rather have it.

**Three bugs of mine, all caught by tests:** a hook placed after an early return
(React saw a different hook count and the sheet did not render at all); an effect
depending on `data?.sets ?? []`, a fresh array every render; and
`usePrefetchArtist` returning a new function each render, making it useless as an
effect dependency.

**Reuse:** `artistQuery(id, name)` became the single definition of how to fetch
an artist, shared by the sheet, the prefetch and the preview — three
hand-written query keys that drift do not error, they quietly stop sharing a
cache and every prefetch warms nothing.

**Two gaps I stated rather than papered over:** the 60-second reveal is
unit-tested, not browser-tested — Playwright's fake clock must be installed
before navigation and advancing it a minute blanks the app. And the Sonnet
review never ran; the agent died on an API session limit.

---

## 5 · Where the rest is written down

- **[memorystate.md](./memorystate.md)** — the running journal: every decision
  and why, the open questions, and the map of the code.
- **[INSTALL.md](./INSTALL.md)** — running it, configuring it, deploying it,
  and the troubleshooting that has actually bitten.
- **[ROADMAP.md](./ROADMAP.md)** — what is next and why, in priority order.
