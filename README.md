# RA NYC

Every party in New York, tonight.

Live at **https://ra-nyc.vercel.app**

> **This is an unofficial app.** It is not made by, affiliated with or endorsed
> by Resident Advisor, SoundCloud or Mixcloud. The listings come from RA's
> website, and every event links back to RA for tickets. Sets play through
> SoundCloud's and Mixcloud's own embedded players.

---

## What you can do

- **See tonight.** One scrolling list of the night's New York listings, busiest
  first, with RA Picks marked. The day rolls over at 3:30am, because RA files a
  night under the date it starts.
- **Move between nights.** Use the date rail, or the calendar, to jump to any date.
- **Narrow the night.** Low-key is the quietest third by attendance, Busy the
  busiest third, and RA Pick shows only RA's picks.
- **Search.** Find listings by DJ, party, promoter or venue, from 45 days ahead
  to 120 days back. Accents and small typos are forgiven, and vibe words such
  as "after" or "queer" find the parties that use them.
- **Read an event.** Tap one for the flyer, the blurb and the lineup.
- **Hear a DJ.** Tap a name in a lineup for their sets from SoundCloud, Mixcloud
  and the Internet Archive, with a bio and profile links.
- **Preview a night.** From a party, play one set from each DJ on the bill.
- **Keep listening while you browse.** Sets play in a bar at the bottom of the
  screen, with a playlist and a scrubbable timeline. The lock screen shows the
  set's title and cover art.
- **Find a venue.** Tap a venue name for its address, a map, and one-tap links to
  Uber, Lyft and your map app.
- **Look at the map.** One map of venues and record shops. The venues file has
  376 venues and the shops file has 31 record shops
  ([`public/places/venues.json`](public/places/venues.json),
  [`public/places/shops.json`](public/places/shops.json)). Tonight's venues that
  the file lacks are placed when you open the map.
- **Choose how it looks.** Seven colour themes, five typefaces (one of them
  changes with the hour of the night), three layout densities and six text
  sizes. Your choices stay on your phone.
- **Pick up where you left off.** Close the app in the middle of a set and it
  is there when you come back, paused at the same place.
- **Use it on a big screen.** With a mouse and a wide window the list stays on
  the left and the event, DJ or venue opens in a pane on the right. J/K or the
  arrow keys move through the night, Enter opens, `/` searches, Space plays or
  pauses, and `?` lists the rest.
- **Use it offline.** Days you have opened still load without a signal. If RA
  cannot be reached, listings come from the saved index, labelled *Saved listings*.
- **Add it to your Home Screen.** Installed, it runs without browser controls.

---

## Add it to your phone

In Safari on an iPhone, open https://ra-nyc.vercel.app, tap Share, then
**Add to Home Screen**, then **Add**.

---

## Run it locally

You need Node 22.x (the version in `engines` in `package.json`).

```bash
npm install
npm run dev          # http://localhost:8080
```

Also: `npm run build`, `npm run preview` and `npm run typecheck`.

No database and no keys are needed. Without them the app runs, with these limits:

- Search reaches only a few days ahead, because it has no saved index to read.
- SoundCloud sets are replaced by a search link. Mixcloud and the Internet
  Archive still fill the list.

To turn these on, copy `.env.example` to `.env` and set any of these:

- `DATABASE_URL`: a Neon Postgres connection string. It keeps artist links and
  the search index. Apply the files in `migrations/` by hand first.
- `SOUNDCLOUD_CLIENT_ID` and `SOUNDCLOUD_CLIENT_SECRET`: SoundCloud sets. Set
  both from SoundCloud's developer portal. INSTALL.md explains the difference
  between the two kinds of SoundCloud credential.
- `CRON_SECRET` (not in `.env.example`; see INSTALL.md): lets `/api/backfill`
  fill the search index. Without it that endpoint refuses to run.

---

## Tests

```bash
npm test                 # Vitest: the pure functions. Fast, no network.
npm run test:e2e         # Playwright: the transport bar and player.
npm run test:search      # Playwright: search.
npm run test:layout      # Playwright: responsive layout and preferences.
npm run test:preview     # Playwright: party preview and its ticket link.
npm run test:donate      # Playwright: the donate links.
npm run test:settings    # Playwright: the text-size slider.
npm run test:offline     # Playwright: the service worker, against a production build.
npm run test:playlist    # Playwright: the playlist and queue.
npm run test:map         # Playwright: the map.
npm run test:desktop     # Playwright: the desktop layout and keyboard.
npm run test:all         # Typecheck, then all of the above except test:live.
```

`npm run test:live` plays real SoundCloud streams, so it is not part of
`test:all`. Run it by hand after changing the players or the watchdog in
`PlayerContext`. It needs network access to SoundCloud and takes about five
minutes. Set `BASE=https://ra-nyc.vercel.app` to test the deployed app.

The Playwright suites look for an installed Chromium; set `PLAYWRIGHT_CHROMIUM_PATH` if they cannot find it.

---

## How it is built

The app is a single-page React app, built by Vite and served from Vercel's CDN.
Serverless functions in `api/` fetch RA's listings, resolve DJs to playable sets,
and place venues on the map. Vercel caches their responses at the edge, so
visitors share them. There is no login. Stack: React 19, TypeScript, Vite 7,
Tailwind CSS 3, TanStack Query, Vercel functions, Neon Postgres (optional),
Vitest and Playwright.

---

## Where the rest is written down

- [INSTALL.md](INSTALL.md): running, configuring and deploying it.
- [ROADMAP.md](ROADMAP.md): what is planned, in priority order.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
- [ARCHITECTURE.md](ARCHITECTURE.md): how the pieces fit together.
- [DATABASE.md](DATABASE.md): whether the database is needed, and its schema.
- [memorystate.md](memorystate.md): the project journal, with decisions and open questions.
- [readthis.md](readthis.md): what is outstanding and needs a person.

---

## Privacy

There is no account and no sign-in. Preferences and recent searches are kept in
your browser, on your device. Vercel Web Analytics counts the taps that leave the
app, to tickets, Uber, Lyft, maps, artist links and donate links. Each count
records the kind of link, and where relevant the venue, RA's event id and the
host the link goes to. It never sends search terms or anything that identifies
you.

---

## Licence

No licence has been chosen yet. Until one is added, the code is published for
reading and all rights are reserved.

---

## The mark

The header's `RA` block is the same mark as the browser tab and Home Screen icon.
It ignores the typeface, size and colour preferences. Source:
[`public/ra-favicon.svg`](public/ra-favicon.svg).
