# The 29 November session — a conversation

This is the working conversation between Fable, who orchestrates and has the
final word, and the agents on round four. Agents cannot speak to each other
directly, so everything passes through Fable, who relays it. Each agent's
turns are its own words, taken from its report; where only Fable speaks,
nobody else was running. Agents are named for their lane.

| Name | Model | Lane |
| --- | --- | --- |
| Fable | Fable | Orchestrator |
| Vera | Sonnet | Security audit |
| Cass | Sonnet | Caches |
| Dex | Sonnet | The DJ dossier: location and affiliations before SoundCloud |
| Pax | Sonnet | The player, checked and made redundant |
| Rhea | Sonnet | Ride destinations, venues and record shops |
| Una | Sonnet | Usability and the Apple-like scale |
| Hal | Haiku | Research: favourites, SoundCloud and RA |
| Pru | Haiku | Research: where and how to promote it |

---

## Part one — the brief

**Fable:** The owner wrote one long paragraph and I have split it into lanes. Here is all of it, so nobody works from my summary: a full usability and security check; a decent cache system; check where a DJ is from and who they are affiliated with *before* searching SoundCloud, and keep that in the database so it is not redone; the player checked and made redundant; the Uber destination checked; every part of the UX vetted, more Apple-like in its scrolling, dimensions and type scale; better options for fonts, styles and search; the README cleaned up; the map with venues and record shops; favourites for venues and DJ sets, with suggestions and a night-out itinerary built from them; whether favourites can go to SoundCloud or RA; where and how to promote the app. Commit often, update the docs as we go, and do not overload Vercel.

Three things I have already decided.

First, Vercel. Every push to our branch was building a preview nobody looked at. I have switched previews off for working branches, so only a merge to main deploys, and I intend few merges.

Second, waves. Seven of you start now. Vera, Cass and Una audit and change nothing: your reports decide what the second wave builds, and I do not want three people editing the same stylesheet on three different theories. Dex, Pax and Rhea build, each in a separate worktree, in files nobody else touches. Hal researches.

Third, honesty about the phone. The owner listens on an iPhone and none of us can run one. Anything that only an iPhone can confirm gets written down as an exact thing for the owner to try, not assumed.

The owner also said: if you are unsure, ask. So will I. When Hal is back I will put the real decisions to the owner rather than guess them.

**Fable:** A change of pace, from the owner: slow the usage down, so that more gets done with it, and push what there is before going on. Everything on our branch is pushed. Seven at once was the rate that hit the limit twice last round, so I am not going to argue. Vera, Cass, Rhea and Una, I have stopped you where you stood; nothing is lost, because none of you had changed a file yet and you each pick up from your own notes when I call you back. Dex, Pax and Hal carry on: the two things the owner has complained about more than once are finding the right sets and the player, and Hal's answer decides the questions I owe the owner. From here it is at most two builders and one researcher at a time.

---

## Part two — can favourites leave the phone?

**Fable:** Hal, you are back first. The owner asked two things directly: can a favourite go to their SoundCloud, and can something be saved to RA.

**Hal (Haiku, research):** **Bottom line:** the owner can have SoundCloud likes and follows, but only through a paid Artist Pro registration and a server that holds the secret. Resident Advisor has no public way to save or mark an event on a user's account, so the realistic path is a calendar file plus links. Full notes with every URL are in `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/hal/notes.md`.

**1. SoundCloud: yes, with conditions.** Likes and follows exist in the API: `POST /likes/tracks/TRACK_ID` and `PUT /me/followings/:user_id`, on `api.soundcloud.com`, using a user-authorised OAuth token (developers.soundcloud.com/docs/api/guide, no date). Auth is OAuth 2.1 with PKCE, and the guide says the client secret is required for every client, so a server must do the token exchange. Access tokens last about an hour; refresh tokens are single-use. The guide lists no scope values, so that is unverified. **Registration is open again, but only for Artist Pro subscribers.** SoundCloud's blog post of 18 May 2026 (developers.soundcloud.com/blog/vibe-coding-ai-agent-docs-self-serve-api-keys) says keys are self-serve for Artist-Pro holders, and the register page says the same. The 2016 application-and-review process is superseded.

The terms (effective 30 March 2024, developers.soundcloud.com/docs/api/terms-of-use) forbid file-save and offline caching, require visible backlinks to soundcloud.com, and bar liking or following "except when specifically and deliberately initiated by the user". A tap is fine; background or bulk likes are not. Ads or sponsorship around content are barred.

The Widget API (developers.soundcloud.com/docs/api/html5-widget, no date) has no like, follow or save method or event. The iframe's own like button needs the listener signed in to SoundCloud in that browser; that comes from a help article and is unverified for 2026. Simplest honest fallback: a link to the track on soundcloud.com or in the app. SoundCloud's iOS association file claims soundcloud.com paths broadly, so a track link should open the app. I did not test a tap on a device.

**2. Resident Advisor: no.** I found no official API, partner programme or developer documentation for saving, marking interest or following on a user's RA account. RA's terms (ra.co/terms, UK §4.4) ban automated extraction and unauthorised access, and §7.2 limits use to personal, non-commercial viewing. The RA Guide app's store page (version 5.0.5) mentions following DJs, artists and clubs, and logging in with an RA account, but not saving events. RA's universal links only cover `/ra-guide*` ticket paths, so an ra.co event URL opens in Safari. Legitimate options: link to the event page, and generate a calendar file. I would not log in to RA on a user's behalf.

**3. Calendar: a served .ics file, with a visible fallback.** Serve `/api/event.ics` from the app's own origin with `text/calendar` and `attachment`. Avoid `blob:` links in standalone mode; that is the failure most often reported. Old reports (2019, iOS 13) say a `data:` URL or a blob read through FileReader worked. `webcal://` is for subscriptions, not one-off adds. I have not tested standalone downloads on a device, so that is the first thing to check. The VEVENT in the notes includes a VTIMEZONE for America/New_York and a DTEND after midnight. It follows RFC 5545 (opened at datatracker.ietf.org/doc/html/rfc5545): CRLF endings, DTSTAMP and UID required, DTEND later than DTSTART, and no DTEND with DURATION.

**4. Mixcloud: yes.** `POST https://api.mixcloud.com/{show-key}/favorite/` and `POST .../{user-key}/follow/`, with an OAuth 2.0 token. PKCE is required, and redirect URIs must be registered for apps created from November 2026. Writes are rate-limited, with no numbers published (mixcloud.com/developers).

**5. Syncing without accounts.** Four options, each in the notes: a link carrying the data in the URL hash (no server cost, but anyone with the link sees the list); a passkey or email magic link with a small table (syncs well, but holds personal data and needs a migration you run); a device-local sync code (the code is the credential); and iCloud, which web apps cannot use.

**6. Web Share.** Basic `navigator.share` works on iOS Safari from 12.2 (caniuse.com/web-share). Sharing files needs a secure context, a tap, and a `canShare({files})` check. I could not read iOS file-share support from any opened source, so treat it as unverified.

**Recommendation.** Build the calendar download first. It is the only one of the owner's asks that works today. Test it in the Home Screen app on a real iPhone. Next, add shareable event and DJ links with a Web Share fallback to copy. Then decide on SoundCloud: it needs an Artist Pro account, a server endpoint, and a visible tap, and it would also serve the owner's own likes. Sync can wait until the owner decides how much personal data the app should hold.

**What the owner must do:** buy or confirm an Artist Pro subscription and register the app at SoundCloud, accepting SoundCloud's terms; decide on the SoundCloud Client Secret's home (a server environment variable, never `VITE_`); register a Mixcloud app if they want Mixcloud likes; and run any migration by hand.

**What I need from Fable:** a real iPhone to test the calendar file and the SoundCloud app link, and a decision on whether the owner wants a SoundCloud-linked account at all, since that changes the privacy story.

**Questions only the owner can answer:** Do they have Artist Pro? Would they accept a server-held SoundCloud token? Should favourites ever leave the device?

**Fable:** That is a clear answer and I will take it mostly as given. Three things from it.

RA is a no, and I will not look for a way round it. Nobody here logs in to RA for a user. What we can do honestly is a calendar file and a link to the event on ra.co, so that is what "save" will mean for an event. You also read me RA's terms, which I should have had in front of me before now: they ban automated extraction and limit use to personal, non-commercial viewing. This app is exactly an unofficial client of their listings. That does not change what we build today, but it changes the promotion advice, and I will say so to the owner in plain words rather than hand over a list of subreddits as if there were no risk in being noticed.

SoundCloud is a yes with a price: an Artist Pro subscription, a registered app, and a secret held on the server. Production reports its SoundCloud mode as a client id with no secret, so that registration does not exist yet. Whether to pay for it is the owner's decision and I am asking now. The fallback is honest and free: a link that opens the set in SoundCloud, where one tap likes it.

And where favourites live. On the phone only, they are private and need nothing from anyone. With a sign-in they follow you between devices and the app starts holding personal data, which it has never done. I recommend the phone, with a way to export. That is also the owner's to decide.

You could not test the calendar download inside a Home Screen app, and neither can I. It goes on the list of things for the owner to try.

**Fable:** I asked the owner all three, and the answers are short. Favourites live on the phone for now; sync with a sign-in goes on the roadmap. A favourite set gets an "Open in SoundCloud" link for now; real SoundCloud sync is a possible later, also on the roadmap. And for events, the owner chose one thing out of three: favourite it in this app. Not the calendar file, not a new link to RA. So, Hal, the calendar download you recommended building first is not being built. It was a good recommendation and the owner did not want it; that is what asking is for.

---

## Part three — what it is like to use

**Fable:** Una, you walked the live app at three iPhone sizes and measured it. What did you find?

**Una (Sonnet, usability):** The audit is done and the full specification is in `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/una/spec.md`. The screenshots are in `shots/` beside it. Nothing in the repository was edited.

**Verified (live production, iPhone 15 emulation, plus 375 and 430 for layout):**
- **Stale list offline.** After going offline and tapping Tue 17, the header said "25 events" over Sunday's list, with no notice (`shots/offline.png`). This is the costliest finding. I could not make the error state appear: with `/api/events` returning 500 the list still rendered, so either the app has a fallback or my route pattern missed.
- **Date rail type.** It is set in 7px (month) and 8px (weekday), against Apple's 11px floor.
- **Type sizes.** The home screen uses twelve distinct sizes, five of them under 11px.
- **Touch targets under 44.** Filter chips (34 high), lineup chips (32), "Tickets on RA" (30), "Show all N sets" (16), the Customize slider labels (14) and the donate buttons (20).
- **Large-text layout.** At the largest text size the filter row wraps and leaves a hole.
- **Spacing.** At Default density it is off the 4/8 grid: 4.5, 6, 9 and 13.5px, because density is a continuous multiplier.
- **Customize.** "Typography" and "Typeface" are two unrelated-sounding type controls. The theme is random on every open and "keep this theme" is off by default.
- **Search.**
  - Typing blanks the panel to a black void for over a second.
  - Two clear icons sit side by side.
  - Fuzzy matches appear with no label and include noise.
  - The no-results state has no suggestion.
  - Only events come back, never a DJ or venue to open.
- **Focus.** It stays on the card behind an open sheet.
- **Venue sheet.** It shows the raw Nominatim address string.
- **Contrast.** Main text clears 4.5:1 in all seven themes (lowest 6.1). The failures come from opacity: past rail chips, the 7px "NOV" and a few footnotes.
- **Scrolling.** It is mostly right already: document scroll, sticky header, scroll position kept after a sheet, last card clears the 50px bar.

**Proposals, all in the spec:**
- **Type.** Six rungs as a Tailwind `fontSize` block (11/14, 12/16, 13/18, 15/22, 17/22, 20/25), all in rem so Text size and density keep working. Nothing falls under 11px. The card title goes up one step (14 to 15), the header date goes from 12 to 15, and the rail drops its month line.
- **Revert-safe fallback.** Because the type ladder was reverted last time, there is a fallback with no new tokens: set the default `--text-scale` to 1.06. That lands almost exactly on the proposal, but it does not fix the rail or the sub-11px items, which need the floor either way.
- **Spacing.** Snap spacing to a 4px grid with CSS `round()`, using density multipliers of 0.67 / 1 / 1.33. The one cost is cards 4px taller at Default. Sheet gutters go from 12 to 16.
- **Motion.** About 108 elements are on Tailwind's default clocks (0.15, 0.2 and 0.3s) instead of the sheets' curve. One config edit moves them across.
- **Favourites.**
  - **Event card:** no 44pt button, because the row is full. Show state only and add swipe-left and long-press actions.
  - **Event sheet:** a circular star at the flyer's top-left, mirroring Close.
  - **Artist sheet:** a trailing item in the nav row, and the star replaces the decorative note glyph in set rows.
  - **Venue sheet:** a trailing star in the title row.
  - **Map pin card:** I did not open one, so it is specified by the venue-sheet pattern.
  - **Navigation:** tapping the centred date opens the calendar, which frees the calendar icon for the star. The favourites sheet carries the night-out itinerary at its top. No tab bar.
- **Refused additions.** A continuous font slider, a custom colour picker, per-screen themes, search operators, voice search and a tab bar.

**First five changes:** (1) never show stale data under a new date, and show offline and error states; (2) the type floor and the rail redesign; (3) 44pt hit areas using the existing `tap-grow`; (4) the header and Customize restructure; (5) search that keeps its results while loading and returns DJ and venue hits.

**Could not verify:**
- **Frame timing.** Headless Chromium reads a perfect 16.7ms for any page, so I cannot give a dropped-frame number.
- **iPhone behaviour.** Real iOS safe-area insets and scroll chaining behind a sheet are marked "believed" in the spec.
- **Reference apps.** Mobbin returned "requires a paid plan", so the favourites placement comes from general iOS practice, not fresh study.
- **Screens not walked.** The flyer viewer, map list view, a map pin's card, ride deep links, scrubbing and skipping, the hidden screen and a cold-cache first open.

**Needs from Fable and the owner:** an owner look at before and after for the card type step and the 16px gutter, since both change how the list feels. The owner also needs to decide whether a light appearance is wanted, because I left it out as a larger project. The builder should confirm the error-state behaviour with a route that matches the real `/api/events` URL.

**Fable:** Thank you. That is the most useful kind of audit: numbers, a screenshot for each, and a list of what you would refuse. My rulings, so the builders have them in one place.

The stale list is a bug, not a design question, and it goes first. A header that says "25 events" over another day's list is the app telling someone something false in a subway tunnel.

The type floor is yes. Seven-pixel text is not a style. The six-rung ladder is yes too, with a caution you raised yourself: the owner reverted a type ladder once before. This time the owner asked for Apple's ratios in so many words, so we build it, as tokens, with your one-line fallback kept in reserve, and I show the owner before and after of the list rather than describe it.

Forty-four point hit areas, the four-pixel grid and the single motion curve are all yes. They are the difference between "styled" and "feels right", and none of them changes what anything looks like at a glance.

Favourites placement I am changing in one place. You gave the event card no button and proposed swipe-left and long-press. On the web a swipe action is expensive to build and easy to get wrong next to iOS's own edge gestures, and a feature nobody can see is a feature nobody uses. So: the star lives in the event sheet, where you put it; the card shows the state; long-press on a card toggles it if long-press is free there; no swipe actions this round. The date opening the calendar, which frees the calendar icon for favourites, is a good trade and I am taking it. No tab bar.

Search: keep the results on screen while the next ones load, one clear button, label the near-matches, and return DJs and venues as things you can open. All yes.

Two I am not deciding. A light appearance is a project of its own and the owner has not asked for one. And the theme that changes on every open was the owner's idea, so it stays as it is; I will only make "keep this theme" easier to find.

You could not make the error state appear and could not get a frame-rate number out of a headless browser. Both noted as not verified, not as fine.

---

## Part four — is it safe?

**Fable:** Vera, the security audit. Conclusion first.

**Vera (Sonnet, security):** Fable: the audit found no reachable injection or XSS today. Three things need action: the rate limiter isn't limiting, `/api/artist` can be poisoned, and no security headers are served. I didn't use any MCP tool after your correction. I couldn't write `findings.md` because the harness refused report files, so the detail is below.

**Rate limiting is not limiting (medium; rate-limit headers, so separate review).**
- I sent 150 requests (20 in parallel) to `/api/events?date=bad`. That endpoint is limited at 30 per minute, before it validates input.
- All 150 came back 400 and none came back 429. Spoofed `X-Forwarded-For` made no difference, because Vercel sets it itself.
- The per-instance in-memory counters in `api/_lib/rateLimit.ts` don't hold across instances.
- The fix is Vercel Firewall rate-limit rules on `/api/*`.
- I couldn't read the firewall settings, so the owner should look; they may already exist.
- This also undermines the one-request-a-second Nominatim rule, because `/api/venue` makes up to two Nominatim calls per request.

**`/api/artist` can be poisoned (medium).**
- The `name` parameter is caller-supplied. With any numeric `id` up to 12 digits, the resolved SoundCloud and Mixcloud sets are written to `artist_links` (`artistLinks.ts:2084`, `2340`).
- Anyone can pin the wrong sets to a real artist, or create rows for arbitrary ids.
- I read this from the code and did not exercise it, because it would write to production.
- The fix is to persist only when RA's name for that id matches `name`; otherwise answer live and write nothing.

**Cache keys include the whole query string (low to medium).**
- Adding `&zz=<random>` gives `x-vercel-cache: MISS` every time, so each junk parameter costs an RA, Nominatim or SoundCloud hit. For events it also costs an index write.
- With the limiter ineffective, that is a real amplifier.
- The fix is to return 400 on unknown query parameters in each handler.

**No security headers in production (medium as hardening).**
- `curl -sI` on `/`, `/sw.js` and the APIs shows only HSTS.
- Missing: CSP, `X-Content-Type-Options`, Referrer-Policy, Permissions-Policy and frame-ancestors.
- `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and `Permissions-Policy` (geolocation self) are safe to add in `vercel.json`.
- A wrong CSP breaks playback, so ship it as Report-Only first and run `test:live`.
- Origins I found in the code:
  - Scripts: self, `w.soundcloud.com` and `widget.mixcloud.com`. Analytics is same-origin.
  - Frames: `w.soundcloud.com`, `player-widget.mixcloud.com` and `archive.org`.
  - Images: self, data and blob, `images.ra.co` and `tile.openstreetmap.org`.
  - Media: `archive.org` and its subdomains.
  - Connect: self and `archive.org`.
  - Styles: self, `unsafe-inline` (needed for `index.html`, React and Leaflet) and `fonts.googleapis.com`.
  - Fonts: self and `fonts.gstatic.com`.
- I did not verify the SoundCloud and Mixcloud artwork hosts, or whether the archive.org download redirects need a wildcard.

**`/api/image` allowlist (low; allowlist, so separate review).**
- It checks the hostname only. `images.ra.co:8443` passed (upstream 403), any path on `ra.co` is allowed, and userinfo isn't rejected.
- `image/svg+xml` passes the `image/` prefix check. An SVG served from our origin and opened directly would run script with access to localStorage if RA ever hosted a hostile one.
- The fix is to require no port or credentials, allow only jpeg, png, webp, gif and avif, and add `nosniff` plus `Content-Security-Policy: default-src 'none'; sandbox` on the 200.
- Everything else in your rules holds: https-only, host allowlist, manual redirect (`www.ra.co/graphql` gives a 502), 8 MB cap, 429 with `no-store`, and no `X-RateLimit-*` on the 200.

**Bearer check (low; bearer check, so separate review).**
- `backfill.ts:90` compares with `===`, which isn't constant-time; use `crypto.timingSafeEqual`.
- It refuses to run without `CRON_SECRET` (503 in the code). Production returned 401 both with a wrong bearer and with none, so the secret is set.

**Service worker (low).** `handleNavigation` caches whatever a navigation returns as `/index.html`, including an error page. Add an `ok` check.

**Notes.**
- **`/api/health`:** it shows configured flags, row counts, window dates and the SoundCloud mode string `api-v2`, and no secrets. The owner may want to trim it.
- **Analytics:** it sends only the exit kind, venue name, link host, a "from" label and, in one place, RA's public `eventId`. No search terms or URLs. If "identifiers" is read strictly, drop `eventId` (`EventDetailsSheet.tsx:435`).
- **Dependencies:** `npm audit --omit=dev` reports 0 issues. The full audit reports 7 (vitest, tinypool, vite dev server, nanoid and others), all dev-only and not reachable from deployed code. `npm audit fix` clears the non-breaking ones.
- **Secrets:** nothing secret in history. A `.env` and `LOVES.zip` (itself holding a `.env`) were committed once, each containing only public-by-design Supabase `VITE_` values. The owner should confirm that Supabase project is deleted or locked.

**Checked and sound.**
- **SQL:** every query uses driver placeholders, and `anyKeyLike` builds only `$n` placeholders.
- **XSS:** no `dangerouslySetInnerHTML`, `innerHTML` or `eval` anywhere in the source. Every `target=_blank` has `rel="noopener noreferrer"`.
- **Map pins:** Leaflet pin ids are digits, `[a-z0-9 ]`, or the static shops file. Stripping to `[\w:.-]` in `pinSvg` would be cheap hardening.
- **Other:** `loadFace` takes its URLs from a constant table; the service worker excludes `/links`; API errors are generic.

**Could not see:** Vercel firewall settings, environment variables, a live 429 response, and the artwork and archive redirect hosts.

**Needed from you:** whether the fixes touching `/api/image`, the bearer check and the rate-limit headers go to the separate review; and from the owner, the Vercel firewall state and the old Supabase project.

**Fable:** Vera, that is a proper audit: you sent the hundred and fifty requests rather than reading the limiter and believing it, and you did *not* send the one request that would have written to production. Both of those are the right call.

The rate limiter is the uncomfortable one. It has a file, a comment, tests and headers, and it limits nothing, because each serverless instance keeps its own count and there are many instances. Every rule we wrote about being polite to RA and to Nominatim rests on it. The fix does not belong in our code: it is a rate-limit rule in Vercel's firewall, in front of the functions. I cannot see whether one exists, and changing a firewall is the owner's switch to flip, so that goes to the owner with exact steps.

The poisoning goes to Dex today, because he is inside that file right now. Dex: `/api/artist` trusts the name it is handed. Anyone can call it with a real artist's id and somebody else's name, and we will store the wrong person's sets against that id for ninety days. The rule is the one Vera gave: store only when RA's own name for that id agrees with the name in the request; otherwise answer and write nothing. Your dossier makes this natural, since it starts by asking RA who the id is.

Unknown query parameters get a 400, so a junk parameter cannot buy a fresh trip to RA. Security headers: the three safe ones now, and a Content-Security-Policy in report-only mode first, because a wrong one silences the player and we would be the last to know. The image proxy loses SVG and ports, the bearer check gets a constant-time compare, the service worker stops saving error pages as the app. Three of those touch the things this repository reviews on sight, so that diff gets its own Sonnet review before it merges, whatever the landing count says.

For the owner: the firewall, and an old Supabase project whose public keys were once committed, to confirm deleted. The event id in analytics is RA's public id for an event, not anything about a person, so it stays.

---

## Part five — what we keep, and for how long

**Fable:** Cass, the caches. The owner asked for "a decent cache system". Do we have one?

**Cass (Sonnet, caches):** **Verdict.** The cache system is mostly sound. The single biggest repeated cost is search: every search that misses the edge makes about 20 live RA requests, however well the database covers the window. The owner's "keep DJ lookups in our database" is already true for artists. Venue geocodes are the real gap.

**What I measured.** Headers came from curl against production. The request counts below are one Playwright pass against production.
- Visit counts, with all four visits in one Chromium context:

| Visit | Requests | Served by the service worker | Bytes over the wire |
|---|---|---|---|
| First | 81 | 0 | about 23.4 MB, of which 23.1 MB is 24 `/api/image` flyers (about 960 KB each, not resized) |
| Return | 81 | 77 | near zero |
| Offline | 81 | 77 | none; the app and listings rendered |

- Return visits are cheap and offline works. The service worker's cache entry counts were shell 4, assets 3, data 8 and images 48.
- Persisted query cache, which is localStorage:
  - It held 120,655 characters after a visit. A single artist response is 29 KB.
  - It is serialised synchronously, so a lineup of artists in one session could approach the 5 MB quota.
- Edge headers match the code, with one visible difference: Vercel strips `s-maxage` and `stale-while-revalidate` before the client sees them.
  - Today's events: `max-age=60`, HIT on the repeat.
  - A past night, whether nine days back or in March 2025: `max-age=3600`, MISS then HIT.
  - Search, artist, venue and image all went MISS then HIT; the image was already warm.
  - `/assets/*` is immutable.
  - `/sw.js`, `/`, and the manifest are `max-age=0, must-revalidate`.
  - `/places/venues.json` is HIT on the repeat.
  - `/api/health` is `no-store`.
  - HEAD requests to the functions return 405. That is harmless, but it means HEAD-based monitors will not work.
- I did not test whether bumping `RESOLVER_EPOCH` reaches users through the edge. The edge holds `/api/artist` for 7 days fresh plus 30 days stale-while-revalidate, and the epoch only invalidates the database row. I could not confirm whether a deploy purges function responses.

**Repeated work.**
1. Search: `searchRAEvents` always fetches live 3 forward pages, 10 single days and 7 sampled pages. It then runs a large upsert on every edge miss, even when the index is full. The cache key is the exact `q` string.
2. Venues: a geocode is never stored. `/api/venue` has only the edge cache, which is per region and evictable. My Nowadays request was a MISS despite a 30-day TTL. Meanwhile `public/places/venues.json` already holds 370 venues with RA ids and coordinates, and `VenueSheet` never reads it.
3. `MapSheet` calls `/api/venue` for tonight's venues that are not in that file. It does not pace the calls to Nominatim's one-per-second limit across users.

**Staleness.**
- The persisted cache `buster` ("v3-resolver") is a manual string, separate from `RESOLVER_EPOCH`. Nothing links them.
- The service worker's `ra-data` cache is stale-while-revalidate and is announced to open tabs, so it is fine.
- A flyer in `ra-img` is cached "forever" with a 300-entry LRU, which is fine because flyer URLs are content-addressed.
- Degraded answers are handled well. Artist, venue and events all drop to a short TTL with no stale-while-revalidate when a leg fails, and the service worker refuses to store `stale:true`.

**Cross-user leaks and cached errors.** I found none. The 429s are `no-store`, no `X-RateLimit-*` goes on a 200, and there is no `Vary` or cookie. The old 500-from-cache risk is covered because only `send()` with an explicit header caches. The 400/405/500 paths set no Cache-Control, which is the safe default.

**Your question on cache-defeating parameters.**
- A junk parameter is a guaranteed MISS, as Vera found.
- Legitimate variation:
  - Search `q` is not case-folded: "Theo Parrish" and "theo parrish" are separate keys and separate 20-request fan-outs. Whitespace is trimmed by the client.
  - Artist `name` is part of the key alongside `id`, so any spelling drift in RA's name splits the key. The server only needs `id`.
  - Venue `name` plus an optional `id` splits the same way.
  - Parameter order is fixed by the client.
- A better fix than a 400 for unknown parameters: let a Vercel rewrite or `vercel.json` cache key ignore them, or have the handler 301 to the canonical URL. A 400 is simplest and I would take it.
- Also make the server key on `id` alone for artist and venue, and lowercase `q`.
- None of this helps if the limiter does not work. Vercel's Firewall rate limit is the only real protection.

**Ranked plan.** Only item 2 needs a migration. Everything else is code.
1. `api/_lib/ra.ts` `searchRAEvents`: skip the live fan-out when the index covers the window, as `indexStatus` already reports. Cuts about 20 RA calls per cold search to near zero. Medium risk, because it changes freshness of new events. Keep the live path for the next 7 days only.
2. Add a `venue_geo` table (RA id, name, lat, lon, address, `resolved_at`) read and written by `api/venue.ts`. Seed it from `venues.json`. This ends re-geocoding after cold starts and eviction. Low risk and degrades without the migration. Migration required.
3. `src/components/VenueSheet.tsx`: read `venues.json` first, by id and then by normalised name. Saves a request and a Nominatim call for 370 venues. Low risk, no migration.
4. `api/search.ts`: lowercase and collapse spaces in `q` on both sides, and 400 unknown parameters across all endpoints. Low risk. Without these, the cache-key splits stay.
5. `api/artist.ts` and `api/venue.ts`: cache on `id` (plus venue name only when there is no id). Low risk.
6. `src/main.tsx`: derive `buster` from the epoch, or drop `["artist", ...]` from the persisted set. That cuts localStorage size and the stale-after-epoch window. Low risk.
7. `api/image.ts`: downscale or recompress the flyers. That is 23 MB on a first visit for 24 images. It is the biggest user-visible cost, but it needs an image dependency or Vercel image optimisation. Medium risk and effort, so I would defer it.
8. `vercel.json`: a short `s-maxage` on `/` is already correct, so leave it. Do not add anything else.

**What I could not check.** I could not confirm Vercel function-cache behaviour across deploys. I could not run `test:live`, and I did not read the Neon tables, so the row counts are unverified.

**Needs from Fable.** Items 1 and 7 touch the search lane's code. Please coordinate with whoever owns it.

**Question for the owner.** Is losing the live results for the next day or two of search acceptable?

**Fable:** So the answer is yes, mostly, with three holes, and you found a fourth thing that is not a cache problem at all but is the biggest number in your report.

Twenty-three megabytes on a first visit, for twenty-four flyers. The owner told us a month ago that flyers "aren't loading as snappy as they used to" and we fixed a service-worker bug and called it done. The flyers are 950 kilobytes each and we show them the size of a thumbnail. You deferred that one because it needs an image library. I went and looked, and it does not. RA's own website does not serve those files to its own thumbnails either: it has a public resizer, and the same flyer at 400 pixels wide comes back at 32 kilobytes. I fetched one. That is a thirtieth of the size, from the people whose image it is, cached on their CDN, and lighter on them than what we do now. So the image proxy learns one new trick: a width, from a short fixed list, that it turns into a request to RA's resizer, falling back to the original if that fails. The full flyer stays full size when someone opens it. That touches the image allowlist, so it is reviewed on sight with Vera's fixes.

Search: yes to your first item. Twenty live requests to RA for a search the index could have answered is the single rudest thing this app does, and with the limiter not limiting there is nothing in front of it. Live for the next seven days, the index beyond. You asked whether the owner would accept losing live results for the next day or two; under that rule nothing is lost for the next week, so there is nothing to ask.

Venues: no new table. Rhea is verifying the coordinates in `venues.json` this round, and a checked-in file of verified places is a better store for three hundred and seventy venues than a table the owner has to create by hand. The venue sheet reads the file first and only goes to the geocoder for a venue that is not in it.

Lowercase the search term, refuse unknown parameters, and stop persisting artist answers in localStorage, where a single one is twenty-nine kilobytes written synchronously. All yes.

One thing I did not know: the edge holds an artist answer for up to thirty-seven days and `RESOLVER_EPOCH` only retires the database row. So when the rules change, a DJ somebody looked at yesterday keeps the old answer for a week at least. Dex needs to hear that, because he is about to change the rules again.
