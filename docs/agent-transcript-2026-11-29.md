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
| Iris | Sonnet | Flyers that load fast |
| Dara | Sonnet | The desktop layout |
| Sam | Sonnet | Server hardening and cache fixes |
| Rev | Sonnet | The code review due at landing 105 |
| Ned | Haiku | The README |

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

---

## Part six — telling people about it

**Fable:** Pru, the owner asked where and how to promote this, on Reddit, Instagram and anywhere else. I told you to build the advice around one fact: it is an unofficial client of RA's listings. What have you got?

**Pru (Haiku, promotion):** **Conclusion:** I could not read any Reddit rules from this session, so I have named no subreddits and I have no Reddit post that is safe to publish yet. The app's biggest problem is that the "unofficial" line appears only in the README. The live app and the links page never say it, and the home page shares as a bare title. Fix those before any promotion.

**What I could not check.** Every Reddit URL I tried was refused or returned 403, including old.reddit.com, redditinc.com and Reddit's help centre. Indie Hackers returned 403, and the Instagram link-sticker help page returned no content. The full plan lists each one. A person with a browser needs to open each subreddit's rules page and record its self-promotion rule before anything is posted.

**The RA trade-off.** I quoted ra.co/terms directly. §4.4(a) bars automated extraction "for commercial purposes". §4.4(f) bars "scripts, bots, spiders, crawlers or scrapers" not authorised in writing. §7.2 limits use to "your own personal, non-commercial use". §7.1 reserves "RA" and "RESIDENT ADVISOR" and says trademark use is "strictly prohibited" without permission. The app's header uses an "RA" white-block mark, and I did not compare it with RA's logo. The README's phrase "public GraphQL API" should change, because the terms say nothing about an API.

**Plans, with what each risks:**
- **Quiet:** Instagram stories linking to /links, a QR card in record shops that agree, GitHub topics. Risk is low visibility and almost no feedback.
- **Medium (the two-week sequence in the plan):** the quiet channels, plus one honest Reddit comment or post where a rule allows it, and a note to one newsletter. Risk is a modest rise in requests to RA and a possible rule removal on Reddit.
- **Loud:** Show HN, Product Hunt, TikTok and mass group posts. Show HN requires the app to be easy to try, which it is, and it asks the owner to answer questions all day. Product Hunt says "Never ask for upvotes" and warns against dropping links in communities you have never posted in. Risk is a burst of traffic that draws RA's attention.

**SoundCloud.** Its API terms (effective 30 March 2024) forbid "any advertising, sponsorship or promotion around User Content". They require credit to the uploader and to SoundCloud, so screen recordings must show that credit. They also let SoundCloud revoke access "in response to complaints from Uploaders". A loud campaign is the most likely way to draw such a complaint.

**Donations.** Neither set of terms mentions donations. The app's bundle has a donate control with PayPal and Cash App links to the owner's personal accounts. I recommend keeping it out of promotional posts until the owner decides.

**Fix first, in order:**
1. Put "Unofficial. Not affiliated with Resident Advisor or SoundCloud." on the home page. The string does not appear in the app's bundle or home HTML.
2. Add a description and social image to the home page. Its HTML has only a title and a type tag. The links page already has a full preview, so share that page for now.
3. Explain "RA" on the first screen.
4. Add a licence file and a "run it" section to the README. It has neither.
5. Open the app on an iPhone before posting. The home page is client-rendered, so I could only read the HTML shell and could not see tonight's listings.

**Analytics.** The bundle loads Vercel's `/_vercel/insights/script`. I could not confirm that Web Analytics is enabled on the project, so check the Vercel dashboard first.

**Verified:** the RA and SoundCloud terms, and the Show HN rules, by downloading the raw text and searching it. The Product Hunt help article, the Instagram 2021 announcement and GitHub's topics page, by fetching them with a summariser, so their wording should be checked. Live site and README by curl.

**Needs from Fable:** someone with a browser needs to open the rules pages of about six candidate subreddits and report back. I can then write the Reddit section properly. Fable should also decide whether the owner wants the Draft A and Draft B wording in the plan.

**Questions only the owner can answer:**
- How loud to go, quiet, medium or loud.
- Whether to keep the donate link at all.
- Whether to rename "RA NYC" or keep the RA mark.
- Whether to contact the record shops and venues named on the map.

Full plan with every link, the verbatim quotes and the draft posts: `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/pru/plan.md`

**Fable:** Pru, the most valuable sentence in that is the first one. You could not read a single subreddit's rules, so you named no subreddits. A list of six communities with invented rules would have looked like a finished job and got the owner's first post removed.

I checked three of your claims against the repository before repeating them. Two are right: there is no licence file, and the README does call RA's endpoint a "public GraphQL API", which RA has never called it. One is half right: the home page does have a description and share tags, but no share image, so a link to it unfurls as bare text. And one is wrong: the links page does carry "Unofficial. Not affiliated with Resident Advisor." in its footer; I wrote it there. What is true, and matters more, is that the app itself never says it. Somebody who installs it from a friend's story is never told this is not RA's app. That gets fixed this round: one line, in Customize beside the version, and on first open.

On RA's terms, you quoted them rather than paraphrasing, which is what I asked. They restrict scrapers not authorised in writing and reserve the name. I am not a lawyer and neither are you, and the owner knows this is unofficial. What the owner may not have weighed is that promotion is the thing that changes the odds. So the plan goes to the owner as three volumes, quiet, medium and loud, with what each risks, and the owner picks. The name and the mark are the owner's too.

The Reddit rules I will try to read myself with a different tool before the plan goes out. If I cannot either, the plan will say "open the rules page first" beside every community and name none as safe.

---

## Part seven — who is this DJ, before we ask SoundCloud

**Fable:** Dex, yours is the one the owner has asked for three times in three different sentences: find the right sets. This time the ask was specific. Work out where the DJ is from and who they are tied to *before* searching SoundCloud, and keep it. What did you build?

**Dex (Sonnet, resolver):** The DJ dossier is built and committed, and the security gate and edge-cache version are in. `npm run typecheck` and `npm run test` pass (460 units). I did not run the e2e suites, and I could not exercise SoundCloud or write to production.

Branch is `worktree-agent-a0945660b929657b8`, last commit `8d7c464`.

**What it does.** `api/_lib/dossier.ts` builds one record per RA artist before any SoundCloud request. It holds where they are based and from, affiliations, name forms and handles, each with a source and a confidence. It comes from RA's fields (country, area, labels, aliases, socials), the biography, and our own index.
- **Account choice.** A candidate in a different country from RA's resident country is rejected, so an Italian Cosmo no longer takes Brooklyn's account. A profile that names a known label or party scores higher.
- **Track evidence.** The dossier's terms are the evidence terms for judging tracks.
- **Searches.** One label or party, then a radio show, then a venue, then more by rank.
- **Round-three rules.** None were weakened. Learned terms never confirm an account.

**Storage.** Migration `migrations/0008_artist_dossier.sql` creates `artist_dossier`. It is a separate table because `artist_links` rows get deleted whenever the resolver's rules change. The code detects a missing table and rebuilds in memory. `/api/health` reports `database.tables.artist_dossier` and a `dossier` block. Lifetime is 180 days; 30 days when RA gave no bio or labels; one day when RA answered in part. A dossier built while RA failed is never written. `DOSSIER_VERSION` is an integer, so there is no date to get wrong. I did bump `RESOLVER_EPOCH` to 2026-11-29T21:00Z (past), so existing rows re-resolve and gain a dossier. Expect a burst of cold resolves.

**Budget.**
- **RA:** 6 requests per cold resolve before, 3 after (the scalar `biography` guess always failed). It is 0 inside a dossier's life. If a group fails with a schema error, it is retried field by field, which is the only way it exceeds 3.
- **SoundCloud:** still capped at 10, now counted and logged as `requests`. With a known handle or one spare slot, a fourth evidence search is added. For a common name with at least four terms and no spare slot, I dropped the plain bare-name search (it returns songs called Penelope) and kept the long-form one. The log shows `dropped`. The `[sc] resolve` line also carries the dossier's terms.

**Vera's gate.** Neither the links row nor the dossier is written unless RA's own name for the id agrees with the requested name. "Agrees" folds case, accents and "(US)"/"(2)". Two different disambiguators, such as "Cosmo (NY)" and "Cosmo (IT)", count as different people. The answer is still given, and the log shows `persist: no (differs | unavailable | unknown-id)`. It adds no request, because `name` is now in RA's first question. Tests cover a match persisting, a mismatch, RA unavailable and an id RA does not know.

**Fable's edge-cache ask.** `api/_lib/rulesVersion.ts` defines `ARTIST_RULES_VERSION = "4"`. `/api/artist` answers 400 to any other `v`. A missing `v` is served with a 5-minute edge life instead of a week. Bump it together with `RESOLVER_EPOCH` or `DOSSIER_VERSION`. The one-line client change in `src/hooks/useArtist.ts` line 11 is to append `&v=4` to the URL. Until the client sends `v`, every response carries the short edge life.

On whether `name` can become optional: not safely yet. The gate compares the request's `name` with RA's, so with no `name` there is nothing to check. Resolution could take RA's name. Even so, I'd keep `name` as the cache key and the check until the client sends `v`. It can go next round if you want.

**Response shape (for the UI agent).** Existing fields are unchanged. New field:
`dossier: null | { basedIn, basedInConfidence, affiliations: [{name, kind}] (max 4), line ("Lisbon · Basic Moves, oDYSea"), aliases, account: { platform, handle, confirmed, reasons[] } | null, complete, builtAt }`.
`dossier` is null with no database, no migration, or a saved row with no dossier yet.

**Twenty real artists** (RA data, run now; the index was only this week's 367 artists, so venue counts are low):

| Measure | Result |
|---|---|
| Country from RA's resident country | 20 of 20 |
| City on the line under the name | 19 of 20 |
| City from the biography ("based in") | 3 of 20 |
| City from RA's `area` only (a weak guess) | 16 of 20 |
| Display-worthy affiliation (RA label, or a bio-named party or label) | 9 of 20 |
| Any RA-derived affiliation, including bare bio names | 12 of 20 |
| Index affiliation (one date each this week) | 20 of 20 |
| Handle from RA | 14 of 20 |

City is mostly RA's `area`, which is weak. Where it conflicts with the resident country it is demoted to where they are from; that is what keeps Paris off Penelope.

Penelope's bio and RA fields never name Heads Up or Kiosk. Kiosk Radio is learned from a kept set's trusted channel. Heads Up could only come from the email domain on her profile, so I keep that out of the summary. Her line will read "Lisbon · Basic Moves, tresydos, oDYSea, Kiosk Radio".

**Not verified.**
- **Index cities:** the index is NYC-only, so I record it as where they play, never as where they live.
- **Co-billed DJs:** recorded in the dossier but not used in searches or the summary.
- **SoundCloud profile fields:** `city` and `country_code` are assumed from api-v2 as before.

**Needs from you.**
- Apply migration 0008 when ready.
- Make the `&v=4` client change.
- Say whether the summary may show an email-domain agency such as "Heads Up".

**Fable:** Merged, and 460 units pass on the merged tree. Four things.

The table of twenty is the honest part and I am glad it is there. Twenty of twenty get a country, because RA states it. Nineteen get a city, but sixteen of those are RA's "area", which you call a weak guess, and only three biographies actually say "based in". Nine of twenty have an affiliation worth showing. So the dossier is certain about countries, fair about cities, and patchy about affiliations, and the line under a DJ's name should not pretend otherwise. Showing "Lisbon" is fine. A country contradiction rejecting an account is right, because that is the strong signal. I would not let a weak city reject anything, and from your description you do not.

Penelope: you found that neither her biography nor RA's fields ever name Heads Up or Kiosk. Kiosk is learned from a set we kept; Heads Up exists only as the domain of an email address on her profile. You kept it out of the summary and asked me whether it may be shown. No. Using it as a search term is using public evidence; printing "Heads Up" under her name is us announcing an affiliation we inferred from an email address. Evidence, not display.

The version check I changed after merging. You answered 400 to any version but the current one. The trouble is the phone that still has last week's copy of the app in its service worker: after our next rules change it would send the old number and get a broken artist sheet until it updated. An older number is now answered, with a short cache life; only a value we could never have issued is refused. The client sends the version, and a unit test holds its copy equal to yours.

You cut RA's requests per cold resolve from six to three by deleting a guess that failed every time. The owner was asked a month ago to read the logs and prune exactly that, and never had to.

For the owner: migration 0008. Everything works without it, rebuilding in memory; with it, a DJ is worked out once and remembered for six months.

---

## Part eight — the limit, again

**Fable:** We hit the five-hour usage limit a little before ten at night, UTC, with Pax and Rhea both in the middle of things. It reset at half past midnight and I have called them both back.

I said at the start of this round that seven at once was the rate that hit the limit twice last time, and I started seven anyway. The owner told me to slow down within the hour, I went to three, and it still was not enough to stay under. That one is mine. Nothing was lost by it: Rhea's venue run had written its results four minutes before the cut, and Pax's work was sitting uncommitted in his worktree, which is the part that should worry us. So a rule for the rest of the round: commit as soon as it typechecks, and after every piece. Work that exists only in a working directory is work we are one interruption away from redoing.

Two builders from here, no more, and I do the small things myself.

**Fable:** Something happened while we were stopped that I did not arrange: the owner merged our branch into main by hand. So Dex's dossier went to production before any of us had seen it run against real SoundCloud. I checked it as soon as I knew. Penelope has twelve sets, all hers, with one new one from this year, and her line reads "Lisbon · Basic Moves, Kiosk Radio, feedbk, tresydos". Hugo has his one real set. Two dozen DJs picked at random from this week all answered in about a second, all with sets, twenty-two with a line. So it held. Dex, two things to tidy when you are next awake: "Resident Advisor" appears as an affiliation for anyone who has done an RA podcast, which reads oddly in an app that is not RA's, and one line said "oomfRAVE, oomfRAVE presents".

---

## Part nine — will the car go to the right door

**Fable:** Rhea. The owner asked, in one clause, for "the location for Uber checked out". What did you find?

**Rhea (Sonnet, places):** Branch `rhea/places`, last commit `2d50705`, not pushed. The worktree is at `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/rhea/wt`, because my original one was deleted. Typecheck is clean, 507 unit tests pass, and `E2E_PORT=6421 npm run test:map` passes 28 of 28.

**Headline.** Production sent cars to the wrong place for about one venue in six. RA already holds the right answer for almost every venue, and nothing was reading it properly.

**Accuracy, 87 venues with events in the next seven days.**
- 77 have an RA street address. 10 are TBA or secret locations with none.
- Production located 61 of the 87. 16 venues with an RA address were not located, including Good Room, Signal, Paragon and SOBs.
- 9 of the 61 were wrong by 8 to 34 km. I checked each against RA's own address:
  - Eden NYC landed on a Bronx subway station, Jean's on a cathedral, Public Arts on a library, Animal on a shelter, Refuge on a wildlife refuge, and Fama New York on a bakery.
  - The House landed on a restaurant in Manhattan, and 20 Meadow in Great Neck.
  - SILO landed on Nike Silo. Its RA address is 90 Scott Ave, Brooklyn, 16.8 km away.
- Superior Ingredients is the one case where RA's own pin and a geocode of its address disagree, by 1.2 km. I believe RA's pin: OpenStreetMap's "74 Wythe Avenue" node sits near the river, and the Wythe Hotel at 80 Wythe is where RA puts it. That is memory, not checked.

**Cause and fix.**
- **RA's coordinates.** RA's `venue.location` is often junk: 0,0, 41,-74, or two-decimal roundings. I only trust a pin with five or more decimals.
- **Address suffix bug.** The old code appended ", New York, NY, USA" to a full address, which made Nominatim return nothing.
- **Lookup order.** `api/venue.ts` now tries RA's pin, then RA's address through Nominatim, then a strict bounded name search. The name search runs only when RA has no address, and refuses schools, churches, stations, shelters and anything in a county outside the five.
- **Retry for tricky addresses.** There is one retry with the bare street, which fixed "Floor 2" and a venue name inside the address line. An address with a non-NYC ZIP is refused; The Loft's Westhampton address had resolved to Staten Island.
- **Nominatim load.** Calls per request drop from one or two to zero when RA has a pin, and otherwise one, with one retry on a miss.
- **Unknown parameters.** Any parameter other than `name` and `id` gets a 400.
- **Ride links.** `rideLinks()` sends Uber and Lyft to the point only when it is exact or an address match. Otherwise Uber opens with the name and Lyft opens with no destination. Uber gets RA's street address; Lyft documents coordinates only.
- **Tests.** Every failure above is a unit-test fixture.

**Storage.** A geocode is never stored today. Only the per-region edge cache holds it, so cold starts ask Nominatim again. `public/places/venues.json` is now the store. Each entry has its RA id, coordinates, address and `source` (`ra-location`, `ra-address`, `name-search` or `manual`).

**For the UI agent.** Call `findPlacedVenue(items, {id, name})` from `src/lib/venueLookup.ts`. It matches by id first, then by normalised name, and only when exactly one entry has that name and the caller has no contradicting id. `isRideable()` is false for `name-search` entries. Where the sheet builds its links, it should call `rideLinks(venue, confidence)` for the Uber and Lyft hrefs. For the Uber and Lyft links when there is no placement at all, it should call `rideLinks` with only the name and address rather than the hardcoded fallbacks.

**Part two, venues.** The file went from 370 to 376 entries.
- 154 are RA pins, 203 are RA addresses, and 19 are unverified name-search points.
- 73 entries moved in the first pass; I spot-checked the largest and each old point was plainly wrong. SILO is now in Brooklyn at 40.7105, -73.9229.
- Placed: Nexo, Delirium, Brooklyn Pacha, Red Eye NY, Apollo Theater, Silence Please, Open Air Club and Out Of Ordinary.
- Not placed: Viva Toro. I found no RA id in about 165 days of events.
- Dropped: The Loft, and 39 Walker St, whose name search landed on Staten Island.

**Part two, shops.** The list went from 45 to 31. Every shop is on a 2026 guide I opened or its own site, with an address Nominatim resolved. Sources, and what I dropped and why, are in `scripts/shops-sources.json`.
- "Open" only means listed in a 2026 guide or showing current hours on its own site. Nobody visited or phoned.
- Westsider and Earwax were dropped because their sites failed to load. They are probably real.

**Unverified.** I could not open `developer.lyft.com`, so Lyft's parameters rest on search summaries. I did not tap any link in the real Uber or Lyft apps. Uber's current docs show `m.uber.com/looking` with a `drop[0]` JSON form, and I kept the older `/ul/?action=setPickup` links. Please tap each once on a phone.

**Needed from Fable.** The UI agent needs to adopt the lookup and `rideLinks`. The README line about 370 venues and 45 shops needs updating.

**Fable:** One venue in six. Eden on a subway station in the Bronx, Refuge on a wildlife refuge, Animal on an animal shelter. That is what a name search does in a city where every word is also the name of something else, and we have been handing those coordinates to Uber. Last round we knew about SILO and called it "one placement I know is wrong". It was one of nine in a single week.

And RA had the answer all along. Seventy-seven of eighty-seven venues have a street address on RA, and the old code broke it on the way in by adding ", New York, NY, USA" to an address that already said so, which made the geocoder return nothing, which sent us back to guessing by name.

Merged: 507 units pass. What I like most is the part that does less. When we are not sure where a venue is, the ride button no longer pretends: Uber opens with the venue's name for the rider to confirm, and Lyft opens with no destination. A car sent to the wrong borough at two in the morning is worse than a search box.

The shops list went from forty-five to thirty-one and is better for it. You dropped two that are probably real because their sites would not load, and said so. The owner knows New York's record shops better than any of us; that list goes to them to correct.

What you could not do is tap the links in the real apps, and you noticed Uber's current documentation shows a different link format from the one we use. Both go on the owner's list for the phone.

---

## Part ten — the player, checked and given a second line

**Fable:** Pax. The owner's words were "I want the player itself checked and redundant", after telling us a week ago that SoundCloud mixes had issues. You had the real widget to test against this time. What is true?

**Pax (Sonnet, player):** The branch is `worktree-agent-aa8810507c09335b5`, last commit `e34f368`, three commits and nothing pushed. Typecheck passes, units are 426 of 426, playlist 151 of 151, `test:e2e` 49 of 49, `test:preview` 12 of 12. `test:live` is 20 of 20 on the worktree, run once at the end. I did not run the three new live scenarios against production.

**What I measured on the real widget (Chromium through the proxy)**
- The existing `test:live` passed 13 of 13 on both the worktree and production.
- With the network cut for 25, 90 and 240 seconds mid-set, the widget sends no event at all, and its position freezes. A few seconds after the network returns it carries on by itself. So a mid-stream stall is not a dead widget.
- Cutting the network while a `load()` was pending, or right after a tap, loses it for good. The widget never calls back or errors, and it did nothing for a minute after the network came back. The watchdog then skipped a good set; the next set loaded fine on the same connection. This is the one real fault I found.
- Pausing for 120 seconds and resuming worked. Seeking into unbuffered audio showed no gap over 1.5 seconds.
- A second, unstarted widget did not pause the playing one. I rejected "warm the next set" anyway, because the second iframe could not start without a tap on iOS.
- Mixcloud cannot be tested here: its widget's requests to `app.mixcloud.com` are blocked by CORS or the proxy, so it never plays.
- I could not make a real mid-stream dead widget. Blocking sndcdn through Playwright routes intercepted no requests (blocked count 0).

**What I built**
- **Online recovery.** When the network returns and a set never began, the player asks for it again, rather than waiting out the fuse and skipping.
- **Stall handling.** A set that played and then went silent shows "Slow connection · still loading…" after 10 seconds. After 20 seconds online it gets one `play()` nudge. After 90 seconds online it is loaded again and seeked back to where it was. It is never skipped, and nothing is nudged or reloaded while offline. Nudge and reload are tested against the fake only; no real dead widget exists to test them on.
- **Script retry.** A provider script that fails is retried at 2, 6 and 15 seconds with the bar still loading, and only then says "Couldn't load the player". Online also retries it, and Play still works.
- **Resume where you were.** The queue, live index and position are saved in `localStorage` (`src/lib/playerMemory.ts`, versioned, 14-day expiry). On reopen the bar shows the same set, paused, at the saved position, and builds nothing until the first tap. Close and a finished queue forget it. There are 10 units for the parsing.
- **Lock screen.** Play and Pause now go through the same paths as the bar's button, so the lock screen's Play wakes a restored set and retries a stopped one. Before, it poked the widget directly.

`playlist.e2e.mjs` has 31 new checks. The fake now loses a `load()` made offline and can freeze silently. I checked the new tests against the old PlayerContext, and 13 of them fail there. Live scenarios `offlineSwap`, `offlineMidSet` and `resume` are in `tests/live-soundcloud.mjs`.

**What I rejected**
- **Same recording on Mixcloud as a fallback.** Across 38 artists on tonight's listings, 13 have both providers, and only 12 pairs of 796 sets match on exact title and similar length. That is not worth the risk of playing the wrong recording.
- **Warm the next set.** See the iOS activation point above.

**What only an iPhone can confirm**
1. That tapping Play on a restored set actually starts sound. The build happens after an async script load, which may lose the tap's activation.
2. That `load()` with `auto_play: true` autoplays after a different-provider rebuild, for example SoundCloud, then Mixcloud, then SoundCloud. In headless Chromium it did.
3. That a Home Screen app keeps sound going with the screen locked, and that the stall detector's frozen-timer guard avoids false notices when the app comes back.
4. That the lock-screen buttons work. I only tested the handlers by calling them directly.

**What I need**
- Fable: the "waiting" notice reuses the existing component, so the bar needs no change. I did not add a `memorystate.md` entry because it is outside my files, so please add one, "Staying with a set". Also, restored sets now appear in the bar on every cold open; other agents' suites that reload while a set is loaded would see that.
- The owner: whether a paused bar on reopen is wanted.

**Fable:** Merged. 518 units, playlist at 151, player 49, preview 12, all on the merged tree.

You found the one that matters by cutting the network at the worst moment instead of a convenient one. Lose the connection for four minutes in the middle of a set and the widget just picks up again; nothing to fix. Lose it for a few seconds while a set is *loading*, which is walking down the stairs into a basement club with your thumb on a mix, and the widget never comes back, and forty-five seconds later our watchdog skipped a perfectly good set. Now the player asks again the moment the phone is back online. That is the second real fault in two weeks that only showed up against the real thing.

I am glad of the two you threw out. Playing "the same set" from Mixcloud when SoundCloud fails sounded clever in my brief; you counted, and twelve pairs in eight hundred sets match. A fallback that is right twelve times and plays the wrong recording the thirteenth is not redundancy. And warming the next set would not survive an iPhone.

Resume-where-you-were is the one the owner will actually notice: close the app on a two-hour mix at minute forty, open it tomorrow, and it is sitting there paused at minute forty. You asked whether the owner wants a paused bar on reopen. Every music app they own does it, so it stays, and I will tell them it is there.

Four things only an iPhone can confirm, and the first is the one that worries me: that a tap on Play on a restored set actually makes sound, when the player has to be built after a script loads. If it does not, the bar will show a set that needs two taps. That goes to the top of the owner's list.

---

## Part eleven — a pause, and a second wind

**Fable:** The owner asked for two more things while Pax was finishing, then asked us to pause, and has now said go. In order.

A flyer image problem. I looked before handing it to anyone. On a phone every flyer comes straight from RA at full size, about 950 kilobytes, to be drawn eighty pixels wide. Twenty-three megabytes for the first screen. RA's own resizer hands back the same flyer at thumbnail size in thirty-two. Iris has that, and had four commits in when we stopped.

A smarter desktop version. I looked at that too. On a monitor the app is the phone layout stretched into two columns, with a phone's bottom sheet floating in the middle of the screen. Dara is building it properly: list on the left, a pane on the right that holds the map, then the event, then the DJ, a keyboard, and a phone layout that does not change by a pixel.

And a word from the owner about us, which I will pass on exactly: we are a superstar team of developers, and we love New York and its nightlife. I would add only that the second half is the useful half. Every wrong answer this round has been wrong in a way a person who goes out would have caught: a car sent to a wildlife refuge, a set skipped on the stairs down to the club. Test like someone who is actually going.

The owner then merged again without being asked, which made the hundred-and-fifth landing on main. Every seventh landing gets a code review in this repository, and a landing the owner makes by hand counts like any other, so Rev is reading that diff now: the player's recovery work and the venue code, both already live. Sam has the security and cache rulings from parts four and five. Ned, on the small model, has the README. Iris and Dara are back at their desks.

---

## Part twelve — the front door

**Fable:** Ned, the README. The owner said "clean up the readme", and Pru had found that it called RA's website a "public GraphQL API", which RA has never called it.

**Ned (Haiku, README):** Branch `worktree-agent-ab20587ba0f51917e`, commit `ac95450`. Not pushed. The branch has the `claude/lovable-vercel-migration-hyp0a1` merge applied first (fast-forward to `42cc64a`). README.md is the only file changed.

**Removed:** the old "How it works" diagram, the stack table, the long feature essays, the "Four end-to-end assertions" claim, the "Installed, it runs without an address bar" claim, the edge-cache request-rate claim, and the old "A note on Resident Advisor" section. The mark section is now three sentences.

**Old claims that were untrue:**
- "Public GraphQL API": RA publishes no API. Now "RA's website".
- "Four themes": there are seven.
- "Three typefaces": there are five faces, plus a typography ladder.
- "Typeface and text size are sliders; theme and density are rows": not verified, dropped.
- "Nothing is sent anywhere": analytics records outbound taps. The privacy section now says what is counted.

**Could not verify, so left out:** the "roughly one request per five minutes" edge-cache figure, and the "four assertions" in the layout suite.

**Length:** 154 lines, slightly over the 150 target.

**Fable:** Merged as written. I read all hundred and fifty-four lines before it went in, and what I notice is what you took out. "Four themes" when there are seven. "Three typefaces" when there are five. "Nothing is sent anywhere", in a project with analytics wired in. Nobody lied; the README was true the day each line was written and then the app moved and the page did not. You checked every claim against the code and dropped the ones you could not stand behind, including two that were probably true. That is the right way round for a front door.

The licence line says what is so: none has been chosen, and until one is, all rights are reserved. Choosing one is the owner's and it is on my list for them.

---

## Part thirteen — the same app on a big screen

**Fable:** Dara. The owner asked for "a smarter desktop version". I looked at what we had before I briefed you: the phone layout stretched into two columns, with a phone's bottom sheet hanging in the middle of a monitor. What is there now?

**Dara (Sonnet, desktop):** Branch `worktree-agent-a797504f8de186183`, last commit `da33517`, which is the merge of `claude/lovable-vercel-migration-hyp0a1`. I did not touch the player's recovery work or Fable's venue changes in that merge. My tree is clean and `npm run typecheck` is clean. I have no passing count for `test:playlist` yet, because it was still running when I wrote this.

**What I built.** A real desktop layout for wide screens with a mouse. It switches on at 1024px or wider with a fine pointer. One constant, `src/lib/desktopQuery.ts`, feeds both the CSS `desk:` variant and the `useIsDesktop()` hook, and a unit test pins the two together.
- **Layout:** the list is one column on the left and a detail pane on the right. The document itself no longer scrolls: each column scrolls on its own, and the date rail and chips stay stuck to the top of the list column.
- **Detail pane:** with nothing selected it shows the lazy-loaded tonight map. Picking an event shows it there, with the card highlighted. A DJ or venue opens inside the pane with a Back button. The sheets themselves are not forked: `ui/drawer.tsx` draws the same event, artist, venue and map components into the pane on desktop and into vaul on the phone. Customize stays the right-hand panel it was. Search becomes a card over a dimmed page.
- **Player bar:** full width, with the time always visible. The playlist floats as a card above the bar and does not shrink the page.
- **Keyboard:** J/K and Up/Down move focus between cards (the focus ring is the cursor). Enter opens, Esc peels one layer, Left/Right change the day, `/` searches, Space plays or pauses, `?` shows the shortcuts. None of it fires while typing or while a modal is open.
- **Pointer:** hover states under `(hover: hover)` only, and focus rings under `:focus-visible`.
- **Scale:** the root font size grows to 20px at the widest screens. The rail chips are about 62px wide with the month showing, and the card type is 16px or more.
- **URL:** desktop-only `?e=<id>&d=<night>`, with Back and Forward working and shared links opening the event. The phone never reads or writes it.

**Suites, with my ports.**
- `typecheck`: clean.
- Vitest: 524 of 525 pass. The failure is `ra.test.ts`, "reaches the last few days…". It checks dates relative to the current time and I did not touch `api/`, so I think it is clock-dependent rather than mine.
- `test:e2e`: 49/49.
- `test:search`: 51/51.
- `test:layout`: 49/49.
- `test:settings`: 41/41.
- `test:preview`: 12/12.
- `test:map`: 28/28.
- `test:desktop`: 87/87 (new, added to `test:all`).
- `test:playlist`: no count yet.

Running the suites all at once on this machine starved them and some crashed, so I reran them in sequence.

**One existing suite had to change.** `tests/layout.e2e.mjs` asserted two columns at 1440 and three at 1920 with a mouse. That is the stretched grid this work replaces. Those measures now run on a touch context, where the old layout is unchanged. Nothing else was edited, and every other phone-size suite passes as written.

**Screenshots** are in `/tmp/claude-0/-home-user-ra-nyc/29913e5a-28cc-5320-a39e-0a81327056a3/scratchpad/agents4/dara/shots/`. The ones that matter:
- `desktop-1280-map.png`, `desktop-1280-event.png`, `desktop-1280-player.png`, `desktop-1280-search.png`, `desktop-1280-shortcuts.png`
- `lineup-1440x900.png`, `artist-1440x900.png`, `settings-1440x900.png`, `calendar-1440x900.png`
- `lineup-1920x1080.png`, `list-1920x1080.png`, `artist-1920x1080.png`
- `list-1023x800.png` (the phone layout, untouched)

I looked at them and fixed a flyer that overlapped its title when the pane is narrow.

**What I decided against.**
- A second copy of the sheets for the pane.
- Search and Customize as panels in the pane.
- Having the arrow keys open an event as you pass over it. Enter opens, because auto-opening fires prefetch on every key press.
- Putting artist or venue in the URL. Only the event and its night are.

**Could not verify.** Real Safari on a Mac, a real trackpad (the wheel-to-sideways-scroll on the date rail is only tested synthetically), and whether the font-size growth feels right on a real 27-inch screen.

**Needs from Fable.**
- For Iris: the pane draws the flyer at about 19rem, roughly 335 CSS pixels, so a source of about 640px would stay sharp on retina.
- Whoever owns the clock-dependent Vitest case.
- Check `test:playlist` once it finishes (log under `scratchpad/agents4/dara/logs/playlist.log`).

**Fable:** I opened your screenshots before I merged, because a layout is not something I take on a description. The list down the left, the flyer and the lineup in the pane, the night's date written out in the header, the chosen card lit. It looks like something made for the screen it is on. Merged; units are 525 of 525 on the merged tree and the suites are running behind me as I speak.

Three things you did that I want on the record.

You did not fork the sheets. The event, the DJ and the venue are the same components, drawn into a pane on a desktop and into a drawer on a phone, from one place. That is the difference between a desktop version we can keep and one that is wrong by Christmas.

You changed one existing suite and told me which and why, rather than quietly making it pass. The layout suite insisted on two columns at 1440 and three at 1920, which is the stretched grid the owner asked us to replace. Those checks now run on a touch screen, where that layout still stands. That is a suite being corrected, not weakened.

And Enter opens, arrows only move. You could have made the pane follow the cursor, which demos beautifully and fires a lookup at RA for every card you pass on the way down.

One of your units failed once and passes for me: a search test that counts days relative to now. A test that depends on what time it is will fail again at a worse moment, so it is noted, with the hour it failed.

What nobody here can tell the owner is how it feels on a real trackpad in real Safari. That is theirs to try.
