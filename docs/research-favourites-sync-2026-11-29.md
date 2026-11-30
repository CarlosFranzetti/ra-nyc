# Round four, Hal: favourites, sync, calendar, sharing (checked 2026-11-29)

Every claim below cites a page I opened with WebFetch unless marked UNVERIFIED. Page dates are given where the page showed one; "no date" means the page did not show one.

## 1. SoundCloud

**Can a third-party web app like a track or follow a user for a signed-in listener?** Yes in principle, but only with a SoundCloud Artist Pro account behind the app's keys, and only through OAuth with a client secret held on a server. Not a browser-only flow.

- Endpoints (opened https://developers.soundcloud.com/docs/api/guide, no date):
  - Follow a user: `PUT /me/followings/:user_id`
  - Like a track: `POST /likes/tracks/TRACK_ID`
  - Like a playlist: `POST /likes/playlists/PLAYLIST_ID`
  - Both like endpoints and the follow endpoint need a user-authorised token.
  - Base URL `https://api.soundcloud.com`, header `Authorization: OAuth ACCESS_TOKEN`.
- Auth (same page): OAuth 2.1 with PKCE. Authorise at `https://secure.soundcloud.com/authorize`, exchange at `https://secure.soundcloud.com/oauth/token`. The page says the client secret is required for both flows, "all clients are currently treated as confidential". Access tokens last about an hour; refresh tokens are single-use. So a browser-only app cannot hold the secret; a server must do the token exchange.
- Scopes: the guide does not list any scope values. UNVERIFIED: check the OpenAPI definition or API Explorer.
- Rate limits (same guide): Client Credentials tokens are capped at 50 per 12 hours per app and 30 per hour per IP. No per-user like/follow limit is stated.

**Are new apps being registered right now?** Yes, but only for paying Artist Pro accounts.
- Blog "Vibe Coding with SoundCloud: Announcing New Docs for your Agents", https://developers.soundcloud.com/blog/vibe-coding-ai-agent-docs-self-serve-api-keys, dated **18 May 2026** (the page says "May 18th, 2026"). Quote: "you can now instantly generate your own Client ID and Client Secret via our fully self-service portal." Eligibility: "If you have a SoundCloud Artist-Pro subscription". No rate limits or terms in the post.
- Register-app page, https://developers.soundcloud.com/docs/api/register-app (no date). Quote: "You need a SoundCloud Artist Pro subscription to register API applications and receive credentials." Steps: a CLI (Node 18+) using remote pairing, or the browser "Your Apps" page. No approval step is mentioned.
- Old 2016 blog post, https://developers.soundcloud.com/blog/api-sign-up-changes, dated 23 Sep 2016, which switched to an application-and-review process. Superseded for new keys by the May 2026 post; I cite it only to explain the history.
- Third-party claims that registration has been closed since 2021 (DEV Community, FlutterFlow) are older than the May 2026 reopening. Not relied on.

**Terms of use** (https://developers.soundcloud.com/docs/api/terms-of-use, effective 30 March 2024):
- Caching: "Your app must not include file-save functionality." Session caching is allowed only "to the extent reasonably necessary", and cached content "must cease to be available" when the session ends. Offline access is prohibited.
- Playing content: the app must credit the uploader and SoundCloud; web apps must have "clearly visible backlinks" to the sound's soundcloud.com page.
- Commercial use: "permitted for some commercial purposes", but no in-app purchases that unlock content already on SoundCloud, and no app that "features any advertising, sponsorship or promotion around User Content".
- Automation: "You must not use the SoundCloud API to ... add followers, like sounds" except when "specifically and deliberately initiated by the user via an authenticated use of your app". So a button the user taps is fine; background or bulk likes are not.

**Widget API** (https://developers.soundcloud.com/docs/api/html5-widget, no date). Methods: bind, unbind, load, play, pause, toggle, seekTo, setVolume, next, prev, skip, and getters. Events: LOAD_PROGRESS, PLAY_PROGRESS, PLAY, PAUSE, FINISH, SEEK, READY, CLICK_DOWNLOAD, CLICK_BUY, OPEN_SHARE_PANEL, ERROR. **None of them likes, follows or saves.** The page does not mention a like button. SoundCloud help (found in search, not opened): the embedded player cannot sign a listener in, so the in-iframe like button needs the person signed into soundcloud.com in that browser. No 2025-2026 source confirms otherwise. UNVERIFIED for the iframe like button behaviour.

**Connect with SoundCloud**: https://developers.soundcloud.com/docs/api/buttons-logos (no date) says apps "can use a Connect with SoundCloud button for registration and sign-in". This is a sign-in route, not a like route.

**Deep link fallback.** SoundCloud's iOS app association file, https://soundcloud.com/.well-known/apple-app-site-association (opened), claims the app bundle IDs (for example `33KQ7TW725.com.soundcloud.TouchApp`) with path `*` and several `NOT` exclusions (/you/*, /settings, /signin, /pro, and so on). Track paths such as `/artist/track` are not excluded, so a soundcloud.com track link should open the installed app on iOS. INFERENCE: this is standard iOS universal-link behaviour; I did not test a tap on a device, so it is UNVERIFIED end to end. Whether a like occurs on one tap in the app: not verified.

## 2. Resident Advisor

- No official public API or developer documentation found. Search for "Resident Advisor API developer documentation" returned only third-party Apify scrapers. One Apify listing says RA "has no open public events API" (vendor claim, treat as unverified). A SoundCloud press release, https://press.soundcloud.com/239353-resident-advisor-and-soundcloud-announce-strategic-partnership-to-expand-artist-and-fan-connection-digitally-and-physically, mentions an integration of RA's events API into SoundCloud, which suggests a partner-only API. I did not open that page; the snippet came from search. UNVERIFIED.
- RA Terms (opened https://ra.co/terms): UK §4.4(a) bans "any automated system or software to extract content or data" and §4.4(f) bans access "via a means we have not authorised in writing in advance", including scrapers and bots. §7.2 limits use to "your own personal, non-commercial use". Neither version mentions an API. Implication: the app's use of the unofficial GraphQL endpoint is a grey area; a user-triggered save to RA would be a further step beyond the terms.
- RA Guide app store page (https://apps.apple.com/us/app/ra-guide/id981952703, version 5.0.5, dated "Nov 4", year not shown): the description says "Follow your favourite DJs, artists and clubs to get custom listings." and "Log in with your Apple Account or your RA account." It does not mention saving events or calendar export. So: following DJs, artists and clubs exists inside the app; saving or marking an event as interested is not described.
- RA's Apple app-site association (https://ra.co/.well-known/apple-app-site-association, opened): universal links are claimed only for `/ra-guide*` with query items `type=ticket`, `id`, `orderid`, `deeplink=true`, and the legacy `/emailclick/viewtickets*`. **Plain ra.co event and artist URLs are not claimed by the app.** So a link to an ra.co event page opens in Safari, not the RA Guide app. Deep links to the RA app for events are not documented; only the ticket path is.
- A third-party Chrome extension, "RA to Calendar" (https://chromewebstore.google.com/detail/himpieagbkliannnopmjieojlhkjpflk), exports an RA event to .ics. Not an RA product; I did not open it.
- RA support article on event submission (https://support.ra.co/article/12-submitting-events) is about promoters submitting events, not attendee saves.

**Answer for RA**: no official way for a third party to mark interested, attend, save or follow on a user's RA account. Legitimate alternatives: link to the ra.co event page (opens in Safari), a calendar file generated by the app, and (for the RA Guide app only) nothing documented.

## 3. Calendar on iPhone

Sources read: Apple Developer Forums 744029 (created Jan 2024): an iOS PWA "add to apple calendar" with a generated .ics did nothing, with no accepted answer; the thread quotes a library's view that "Apple blocks the dynamic generation of ics files" (this is a forum quote, not Apple documentation). Apple forums 119017 (2019): on iOS 12.1.4 a PWA download did nothing; on iOS 13 `download` on an href worked in Safari, but in a standalone PWA the file was blocked; a Blob plus FileReader `data:` URL workaround was reported (Aug 2019) and an XHR blob plus `createObjectURL` approach was reported "Working for me!" (2021, no iOS version given). WebKit bug 216918 (search result, not opened in full) is about download attribute support.

Assessment, weighing those reports:
- A `blob:` link inside a Home Screen web app is the case most often reported as failing.
- A `data:text/calendar` URL has the most reports of working, but they are old (2019, iOS 13).
- A plain link to a `text/calendar` URL on the app's own server (a real file with `Content-Type: text/calendar; charset=utf-8` and `Content-Disposition: attachment; filename=event.ics`) is the most standard approach; a Safari tap on a `.ics` opens the Calendar import sheet. UNVERIFIED for standalone mode on current iOS: I did not test on a device.
- `webcal://` is a subscription, not a one-off add. Not recommended for a single event.
- Web Share with a file: see section 6.

Recommended approach, and what I could not verify: serve `/api/event.ics?id=...` from the app's own origin with the headers above; in standalone mode test it on a device before relying on it; keep a visible "Add to Calendar" link as the fallback.

**Minimal VEVENT** (RFC 5545 at https://datatracker.ietf.org/doc/html/rfc5545, opened; section numbers from the fetched text):
- Lines end with CRLF (§3.1). Keep lines at or under 75 octets, folding with CRLF plus a space (§3.1).
- DTSTAMP and UID must be present in VEVENT (§3.8.7.2, §3.8.4.7).
- DTSTART is required when there is no METHOD property (§3.6.1).
- DTEND must be later than DTSTART (§3.8.2.2); DTEND and DURATION must not both appear (§3.6.1).
- TZID on DTSTART/DTEND for a local time (§3.2.19), and a VTIMEZONE component must be included for each TZID used (§3.6.5).

```
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//ra-nyc//EN
CALSCALE:GREGORIAN
BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:STANDARD
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
TZNAME:EST
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
TZNAME:EDT
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:ra-123456@ra-nyc
DTSTAMP:20261129T120000Z
DTSTART;TZID=America/New_York:20261205T230000
DTEND;TZID=America/New_York:20261206T060000
SUMMARY:Event name at Venue
LOCATION:Venue, address
URL:https://ra.co/events/123456
DESCRIPTION:Event from RA, via ra-nyc
END:VEVENT
END:VCALENDAR
```

The DTEND on the 6th is after midnight, so the event runs past midnight, as asked. The DST rules above are the current US rules (since 2007) and are my knowledge, not from an opened source: UNVERIFIED.

## 4. Mixcloud

Opened https://www.mixcloud.com/developers/ (no publication date; it names a deadline of November 2026):
- OAuth 2.0 authorisation code grant. PKCE with S256 is required in every application. The client secret must stay on the server.
- Redirect URIs must be registered for apps created from November 2026. Web apps use https.
- Follow: `POST` (or `DELETE`) `https://api.mixcloud.com/{user-key}/follow/`.
- Favourite a show: `POST` (or `DELETE`) `https://api.mixcloud.com/{show-key}/favorite/`.
- Tokens: no refresh token and no expiry; they last until revoked. Scopes: none, a token is read-only or read-write.
- Rate limits: every action is limited; limited requests return 403 with `Retry-After`. No numbers given; higher limits by contacting support.
- So yes, a third party can favourite a show or follow a user through the API, with a user OAuth token.

## 5. Syncing favourites without accounts

- **Export/import file or link with data in it.** Store the favourites as a compact JSON or a base64url string in the URL hash (`#f=...`), not the query string, so it stays out of server logs. Privacy cost: none on the server; the link itself is the data, so anyone with it sees the list. Works on any device the person sends it to.
- **Passkey or email magic link plus a small table.** The server keeps a favourites row per account, so it can sync across devices. Privacy cost: the app now holds an email address or a passkey identifier and a list of tastes; a data-protection and deletion duty comes with it. Neon table migration would need the owner to run it by hand (brief rule).
- **iCloud sync.** Not available to a web app. Noted, not analysed further.
- **Device-local with a sync code.** A random code the user types on the second device, backed by the same server table without an email. Privacy cost: the code is the credential, so it must be long and never logged.

## 6. Web Share API on iOS

- Basic `navigator.share` on iOS Safari: caniuse https://caniuse.com/web-share (opened; no date shown; news banner dated 5 March 2026 on the page) gives iOS Safari 12.2 as the first supported version.
- Sharing files: the MDN page https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share (last modified 16 Jul 2026, opened) says it needs a secure context and transient user activation (a tap), and that `navigator.canShare({files})` should be checked first. The MDN page for `canShare` (last modified 23 Jun 2025) lists "Files are specified but the implementation does not support file sharing" as a reason it returns false, without naming a browser. I could not read the iOS compatibility table on either page. UNVERIFIED: whether iOS Safari and standalone Home Screen apps share files today. Caniuse's Web Share Level 2 page did not load its table.
- Standalone mode: no source opened says otherwise; UNVERIFIED.

## Could not check
- A device test of the calendar download in standalone mode.
- The SoundCloud OpenAPI scope list.
- Whether SoundCloud's register page is currently taking non-Artist-Pro applications (the May 2026 post and the register page both say Artist Pro is required).
- The RA press release's partner API details.
- The iOS compatibility of file sharing via Web Share.
