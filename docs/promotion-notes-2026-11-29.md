# Promoting ra-nyc: research plan (Pru, round four, 29 November 2026)

Scope: where and how to promote https://ra-nyc.vercel.app (source https://github.com/CarlosFranzetti/ra-nyc) on Reddit, Instagram and other channels. Nothing was posted, edited or pushed.

## 0. Read this first: what I could and could not check

- **Reddit was not reachable from this session.** Every Reddit URL I tried was refused by the sandbox proxy or returned 403: https://www.reddit.com/help/contentpolicy/ (WebFetch: "unable to fetch from www.reddit.com"), https://old.reddit.com/r/nyc/about/rules/ (same), https://www.reddit.com/r/nyc/ (same), https://www.reddit.com/r/nyc/about/rules.json (curl, HTTP 403), https://redditinc.com/policies/content-policy (refused), https://support.reddithelp.com/hc/en-us/articles/360043504051-Reddit-content-policy (HTTP 403). **So I read no subreddit's rules.** The brief says not to list a subreddit whose rules I did not read, so this document names no subreddits. Section 1 describes the kinds of community to look for, and lists the exact checks to run once someone can open Reddit in a browser.
- **Indie Hackers guidelines** (https://www.indiehackers.com/guidelines) returned HTTP 403. Not read.
- **Instagram's help article on link stickers** (https://help.instagram.com/1202193683210226) returned no content. Its claims rest on Instagram's own 2021 announcement (below) and on secondary coverage that I did not open.
- **Product Hunt**: I read the help article on promotion (quoted in section 3). The launch guide's index page was the only other part I could reach.
- **Live site and README**: read with curl (production returned HTTP 200; the app is a client-rendered shell, so I read the HTML head, the built JavaScript bundle and the links page, not what a visitor sees after rendering on an iPhone).
- Quotes from ra.co/terms, the SoundCloud API terms, and the Show HN page are verbatim: I downloaded each page with curl and searched the raw text. Quotes from Product Hunt and the Instagram announcement come from a summarising fetch and are marked as such.

## 1. Reddit (no rules read; no draft is safe to post yet)

**Site-wide.** I could not open Reddit's own self-promotion or content-policy text. The one search result I got (WebSearch, 29 Nov 2026) was a set of marketing blogs. They say Reddit's site-wide policy treats accounts whose contributions are mostly links to businesses they own or benefit from as spam, and that subreddit rules are often stricter than the site rule. Several blogs describe a "9:1" ratio; the sources disagree on whether Reddit endorses it, and I could not confirm it from Reddit. Treat that as **unverified**. Sources seen in that search (not opened, so not relied on): https://redship.io/blog/reddit-self-promotion-rules-2026 and https://alexberman.com/reddit-self-promotion-guidelines.

**Kinds of community that fit, with what to check.** For each one a person must open the subreddit's rules page or sidebar in a browser and record: (a) the self-promotion rule (banned / only in a weekly thread / needs a flair / allowed with a limit), (b) any account-age or karma requirement, (c) the subscriber count, (d) whether a "what's on" or "show-off" thread exists and when it is posted.

- *New York nightlife and events communities.* Good fit for a weekly "what's on this weekend" thread, where a comment is the welcome form. Most such communities restrict self-promotion; a comment that says what the app does and links to /links is the likely ceiling.
- *Electronic music / techno / house communities.* The owner's audience. Many ban app promotion outright; some have a Friday or weekly "tools and apps" thread. Check whether the rule covers links to tools.
- *DJing and music-production communities.* Often have a weekly self-promo or "tool share" thread. Check whether tools that play other people's music are allowed.
- *New York City general communities.* Large and strict; assume a ban unless the rules say otherwise.
- *Web and app showcase communities.* Some run a weekly "show what you built" thread. This is where an "I built this" post is most likely to be accepted, if the subreddit allows it at all.
- *Open-source and self-hosted communities.* Sometimes have a monthly showcase thread. The README is the asset to point to.

**Draft A (for a showcase or open-source community whose rules allow a self-post; do not post until the rules are read and the post form is confirmed):**

> Title: I made a free, no-account app for tonight's Resident Advisor listings in NYC, with the DJs' sets one tap away (unofficial)
>
> Body: Hi all. I built a small web app, ra-nyc.vercel.app, that lists the New York events on Resident Advisor for the day you pick. Tap a DJ on the bill and it plays their SoundCloud or Mixcloud sets, so you can hear what the room sounds like before you go. Venues and record shops are on a map, and each event links back to ra.co for tickets.
>
> To be clear about what it is: it is unofficial. I am not affiliated with Resident Advisor, and the app is not endorsed by them or by SoundCloud. It reads RA's listings through a server-side cache so that RA sees far fewer requests than one per visitor, and it links to RA for every event. It has no account and no ads. The code is open source on GitHub: github.com/CarlosFranzetti/ra-nyc.
>
> I would most like feedback from people who go out in the city: which bits are wrong, what is missing, and whether the set-finding is accurate for the DJs you know. Bug reports go in GitHub issues.

Why this draft is written this way: the "unofficial" line is in the first paragraph, not a footnote. It says what the app reads and how it is polite to RA, because a reader from a nightlife subreddit will ask. It asks for feedback and does not ask for upvotes. It avoids the words "public API" (see section 2). It does not mention the donate link, because the terms position on donations is open (section 2).

**Draft B (a comment in a weekly "what's on" or "tools" thread, if one exists and allows it):**

> I built a free, no-account web app for this, unofficial, not affiliated with RA: it lists the day's New York events and lets you hear each DJ's sets before you go. ra-nyc.vercel.app. Feedback welcome; the code is on GitHub. Happy to hear what it gets wrong.

## 2. The RA question, and the trade-off

**What the RA terms say (verbatim, from https://ra.co/terms, downloaded 29 Nov 2026; the page carries no visible "last updated" date in the text I could extract):**

- §4.4(a): "you are not permitted to use, or cause others to use, any automated system or software to extract content or data from our Website for commercial purposes except where you or any applicable third party has entered into a written agreement with us that permits such activity;"
- §4.4(f): "you must not access our Website via a means we have not authorised in writing in advance, including automated devices, scripts, bots, spiders, crawlers or scrapers (except for standard search engine technologies)."
- §7.2: "You may only view, print out, use, quote from and cite our Website and its contents for your own personal, non-commercial use on the condition that you give appropriate acknowledgment to us where appropriate and you do not remove our copyright or other proprietary notices."
- §7.1: "In particular, we reserve all Rights in the name "RESIDENT ADVISOR", "RA", the RA logo, the "www.residentadvisor.net" domain name, the "ra.co" domain name and all related domain names, trade marks, logos, brand names and/or trading names appearing on our Website. ... The use of any trade marks on our Website is strictly prohibited unless you have our prior written permission."
- §10.2: "You must not link to our Website in such a way as to suggest any form of association, approval or endorsement on our part where none exists"

**What this means for the app, plainly:**

- The app is a script that asks RA's GraphQL endpoint for listings. Section 4.4(f) names scripts and bots and forbids them unless RA has authorised them in writing. Section 4.4(a) limits the ban to extraction "for commercial purposes"; the app is free and has no ads, but it has a donate link, so "commercial" is a judgment call, and I cannot say the app is clearly outside it.
- Section 7.2 limits use to "personal, non-commercial" use. A free personal-use viewer fits that wording better than a promoted product does.
- The app's own README says it is "an unofficial client for RA's public GraphQL API". The terms do not mention an API. The brief says RA publishes no API; I did not verify that, and the phrase "public API" could be read as a claim that RA offers one. The wording should be changed to something like "an unofficial client that reads RA's listings".
- The app shows an "RA" mark in a white block in its header and home-screen icon (README, "The mark"). §7.1 reserves "RA" and the RA logo. I did not compare the mark with RA's logo; the owner should weigh this before promoting the app hard.
- §4.4 and §7.1 do not give RA a stated remedy for the app specifically. The honest summary is that the terms are strict on paper, and the app's protections are that it is free, caches responses (README: "roughly one request per day-view per five minutes"; this is the author's claim, not something I measured), and links back to ra.co for every event.
- The README already promises: "If RA publishes formal API terms or asks that this stop, honour that." That is the right commitment. Keep it.

**Trade-off.** The more visible the app is, the more requests it likely makes and the more likely RA's staff or RA's lawyers notice. I have no record of RA acting against small unofficial clients, and I did not search for one, so I cannot say how likely a response is. The owner should choose the loudness knowing that the terms forbid this kind of use on their face, and that a loud launch is the thing most likely to attract attention.

**Donations.** Neither set of terms mentions donations.
- RA: the closest clause is §4.4(a), "for commercial purposes". A donate button is not obviously a commercial purpose, but the terms do not say so.
- SoundCloud: the closest clause is the ban on "any app that features any advertising, sponsorship or promotion around User Content". A donate button sits beside content, so it could be read as promotion; the terms do not say it is allowed or forbidden. Quoted below.
- The app's JavaScript bundle contains a donate control with a PayPal link and a Cash App link, both to the owner's personal accounts. It does not appear on the home page's visible text I could read.
- Recommendation: keep donations out of every promotional post until the owner has decided, and if the donate link stays, do not describe it as sponsorship.

**SoundCloud API terms (verbatim, https://developers.soundcloud.com/docs/api/terms-of-use, "Effective Date: 30 March 2024"):**

- Advertising and promotion: "any app that features any advertising, sponsorship or promotion around User Content or enables User Content ... to be embedded into the third party commercial services."
- Naming and endorsement: "Generally, you must not use any SoundCloud Marks in any advertising, promotional or marketing materials for your app. However, you may use the name "SoundCloud" in a written description of your app in order to describe the fact that your app connects to SoundCloud via the SoundCloud API but not in the name of your app. ... you must not make any suggestion, directly or indirectly, that your app is an official SoundCloud app or is endorsed by SoundCloud in any way."
- Domain: "You must not operate your app from any domain that includes the word "soundcloud" ..." (ra-nyc.vercel.app is fine.)
- Attribution: the app must credit "the Uploader as the creator of that User Content" and "SoundCloud as the source of that User Content". Screen recordings and screenshots that show SoundCloud sets should show the uploader's name and the SoundCloud credit, or they are themselves a breach.
- Downloads: "Your app must not include file-save functionality, or otherwise designed to cache, download or persistently store any User Content." Promotion should not describe offline playback.
- Spam: "You must not use the SoundCloud API to distribute spam or other unsolicited advertising or promotional messages, or to send messages, make comments, or initiate any other direct communication or contact with users of the SoundCloud platform." Promotion must not use SoundCloud's users as a mailing list.
- Termination: SoundCloud "may revoke your API access at any time if ... (iii) SoundCloud decides in its sole discretion that your app does not provide added value to SoundCloud users and/or is not in the best interests of SoundCloud or our users, including without limitation, in response to complaints from Uploaders or third party rights owners".
- Price: "Access to the SoundCloud API is currently provided free of charge, but SoundCloud reserves the right to charge at some point in the future."

The practical reading: a loud campaign is the thing most likely to produce an Uploader complaint, and SoundCloud's stated right to revoke access "in response to complaints from Uploaders" means the SoundCloud dependency is the app's single point of failure. The owner should have a plan for playback that does not depend on SoundCloud (the README says Mixcloud and the Internet Archive are already behind the same player interface).

## 3. Instagram

**Verified:**
- Link stickers in Stories: Instagram's own announcement (https://about.instagram.com/blog/announcements/expanding-sharing-links-in-stories-to-everyone, opened) says: "Today, we're expanding the ability to add links in Stories to all accounts." Dated 27 October 2021. I did not confirm the current 2026 rules.
- Secondary coverage (not opened; from search snippets, treat as unverified): new accounts and accounts that repeatedly break the Community Guidelines may not get the sticker; one link per Story.

**Practical approach for a local nightlife utility with no budget:**
- **Story with the link sticker** pointing to https://ra-nyc.vercel.app/links (not the home page; the links page has a preview image and a "Open in browser" instruction for people arriving from Instagram's in-app browser, which is the thing a first-time visitor would otherwise trip on).
- **Reels showing the app in use:** a 15-second screen capture of a real search, a DJ tap, and the set starting. Show the SoundCloud uploader credit on screen (see section 2).
- **Tagging and collaborating with promoters, venues, DJs:** the etiquette is to tag only when the app actually lists that person's events, to say it is an unofficial listing tool, and to ask before you tag someone in a promotional way. Do not ask anyone to repost. Do not tag a DJ with a message that implies they endorse the app. The owner should not claim any DJ or venue uses or likes the app unless they have said so.
- **NYC nightlife and flyer accounts that repost community things:** I could not verify specific account names and did not name any. The owner should search Instagram for nightlife and flyer accounts in NYC, check each one's recent posts and its stated submission method (many have a DM or form), and send a single, honest DM with the link.
- **Hashtags:** I could not check which hashtags are in active use, so none are named here. Check in Instagram search: a hashtag that shows recent posts from the last week is in use; one with only a few old posts is not worth using. Do not use tags that are not in use.
- **Record shops and venues:** post only with the shop's or venue's permission. A reel that tags a record shop should say what the app does.

## 4. Other channels

Each entry: why it fits, the form to use, and what I verified.

- **Show HN (Hacker News).** Fits because the app is open source, free and needs no account. Form: a post whose title starts with "Show HN". Verified rules (https://news.ycombinator.com/showhn.html, verbatim):
  - "Show HN is for something you've made that other people can play with."
  - "Please make it easy for users to try your thing out, ideally without barriers such as signups or emails."
  - "Don't post quickly-generated one-offs; anybody can do that now."
  - "If your work isn't ready for users to try out, please don't do a Show HN."
  - "Don't post landing pages or fundraisers."
  - "Please don't ask friends to upvote or comment. That's not ok on HN."
  The owner must be ready to answer questions for the day. This is a loud channel: a front-page post brings a large, short burst of traffic, which is exactly the visibility trade-off in section 2.
- **Product Hunt.** Verified from https://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid (opened via WebFetch, summarised; wording to confirm): "Never ask for upvotes." "Communities you've never posted in before are not the place to drop a link." "Inviting your community to Product Hunt only on launch day, instead of weeks before" is a listed mistake. Fit is weak: the app is a local nightlife tool, and a launch there is loud for little gain. Quiet recommendation: skip.
- **Indie Hackers.** Could not read the guidelines (HTTP 403). Form would be a "build in public" post about the project, not a product advert. Unverified rules; check before posting.
- **Bluesky and Threads.** Fit: a small, open-source-friendly audience and a low-key place for a short post and a screen recording. Form: one post, then replies. I did not open either platform's policy on promotional posting; check before automating anything.
- **TikTok.** Fit: 15-second screen recordings of a real search work well. Form: the screen recording, captioned as unofficial, with the SoundCloud credit visible. I did not check TikTok's rules on promotional content for small apps.
- **Discord servers and Telegram groups for NYC dance music.** Fit: strong, but the rules are per server and most ban self-promotion. How to find them without spamming: join, read the rules and the "promo" or "tools" channel, look for a mod who can approve a post, and ask first. Never send the same message to many groups. Unverified; I did not open any server.
- **Dance-music forums.** Same approach: read the forum's self-promotion section before posting; most have a dedicated "tools and apps" subforum.
- **Local newsletters and blogs covering NYC nightlife.** Fit: a short, honest tip ("a free tool for tonight's listings") is the right size. Form: an email to the editor with two sentences and the link. Do not ask for coverage. Unverified; list each one by hand.
- **University radio and club listservs.** Fit: students go out and listen to DJs. Form: a short listserv note, with the owner's name and the "unofficial" line. Check the list's rules first.
- **A QR sticker or card in record shops.** Fit: a map of record shops is already in the app, and the shop owners know the scene. Form: a printed card with the QR code to /links, only with the shop's permission, and a line saying it is unofficial. This is the quietest and most useful channel for a local app.
- **GitHub topics and "awesome" lists.** Verified from https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics (opened via WebFetch): a repository can have up to 20 topics, each up to 50 characters, lowercase letters, numbers and hyphens; topics help discovery. Suggested topics: nyc, event-listings, dj-sets, soundcloud, mixcloud, progressive-web-app, react, vite. Do not add "resident-advisor" as a topic without the owner's decision on the RA name (section 2). An "awesome" list submission is a pull request to someone else's list; check the list's contribution rules first.

## 5. Before posting anywhere: what to have ready

1. **One-line description.** The links page already has one: "Every party in New York tonight, and what the DJs sound like. Free, no ads, open source." Use it.
2. **A 15-second screen recording.** Search "bjork", tap the lineup's DJ, the set starts, the transport bar shows the set title. Show the uploader credit. No donate link on screen.
3. **The unofficial line.** Put "Unofficial. Not affiliated with Resident Advisor or SoundCloud." on the home page, not only in the README. I checked the built JavaScript bundle and the home page HTML: the phrase "unofficial" does not appear in the app. It appears only in README.md, under "A note on Resident Advisor". A visitor from Reddit will not see it.
4. **A place for feedback.** GitHub issues on the repository. Check that the issues tab is enabled and that there is an issue template.
5. **First-run problems a Reddit visitor would hit.** Ranked:
   - **Fix first: no unofficial line in the app** (item 3 above).
   - **Fix first: the home page shares badly.** The home page HTML (https://ra-nyc.vercel.app/, opened with curl) has a title "RA NYC Events" and Open Graph type/title/twitter-card tags, but no description, no og:description, no og:image and no og:url. A Reddit, iMessage or Instagram link preview of the home page is a bare title. The /links page has all of these, including a 1200 by 630 image at /links/og.jpg. Either add the same tags to the home page or share /links for everything.
   - **Fix: "RA" is never explained on the page.** The title is "RA NYC Events". The visitor will not know who "RA" is. The /links page says "RA NYC — links" and "Every party in New York, tonight." The home page should say, in plain words, what it is and that it is unofficial.
   - **Check: the first screen.** The home page is a client-rendered shell (6 KB of HTML; the listings are loaded by JavaScript), so I could not see the first screen a visitor gets. Open it on an iPhone and on a desktop before posting. The README says the first screen is "a single scrolling list"; confirm that tonight's listings load without a sign-in, a date picker or an error.
   - **Check: the README.** It has no install section and no licence section in the headings I found (What it does; Stack; How it works; The mark; A note on Resident Advisor). A reader who wants to run it has no instructions, and a reader who wants to reuse it has no licence. Add a licence file and a short "run it" section before people see the GitHub link.
   - **Check: the "public GraphQL API" wording** in the README (section 2).
   - **Check: the in-app donate control** (section 2). Decide before posting.
6. **Analytics.** The README says "Vercel Analytics (no cookies, no consent banner)", and the built bundle references `/_vercel/insights/script`, so the script is wired into the app. I could not check whether Web Analytics is enabled on the Vercel project. Check the Vercel dashboard, Web Analytics tab, before the sequence starts.

## 6. Two-week sequence (medium plan)

The medium plan: quiet channels every day, one or two honest posts where rules allow, no Show HN or Product Hunt, no paid promotion, no mass messages. Nothing below can start until the subreddit rules and Instagram accounts are checked by hand.

- **Day 0 (before week 1):** Fix section 5 items 3 and 5 (the unofficial line, the share preview, the README licence). Enable Vercel Web Analytics. Make the screen recording. Decide the donate-link question and the "RA" naming question.
- **Week 1, Monday:** Instagram story with the link sticker to /links, plus a 15-second reel. Post on your own account only.
- **Week 1, Tuesday:** Print a QR card for two or three record shops; visit them only if they have said yes in advance.
- **Week 1, Wednesday:** Comment in one New York nightlife weekly "what's on" thread, if the rules allow it (Draft B). Otherwise skip.
- **Week 1, Thursday:** Add GitHub topics. Open a GitHub issue to collect feedback from yourself as a test.
- **Week 1, Friday:** Bluesky and Threads: one short post with the recording.
- **Week 1, weekend:** Watch analytics and GitHub issues. Reply to anyone who asked a question.
- **Week 2, Monday:** Send one honest note to a single NYC newsletter or nightlife blog editor, if one is found.
- **Week 2, Wednesday:** Post Draft A in one showcase or open-source community whose rules allow a self-post, if one exists.
- **Week 2, Friday:** Check whether any record shop, venue or DJ has replied; reply with thanks and no pressure.
- **Week 2, weekend:** Review the numbers and decide whether to go louder. Do not post Show HN before the owner has read section 2 again.

**What to measure:**
- Vercel Web Analytics: page views and referrers by day, for /links and the home page. The app's analytics rule forbids sending search terms, identifiers or full URLs, so do not add tags to URLs; use the referrer and the page path alone.
- Installs: not measurable from the server; ask one or two people who installed it.
- GitHub: stars, topics views, and issues opened (feedback is worth more than stars).
- Qualitative: what people asked; what they could not find; whether anyone said the app was wrong about a DJ or a venue.

## 7. Draft text summary

- Draft A (Reddit self-post, showcase community): section 1.
- Draft B (Reddit comment, weekly thread): section 1.
- Show HN title form: "Show HN: <one-line description>", e.g. "Show HN: Tonight's Resident Advisor listings in NYC, with the DJs' sets one tap away (unofficial)". Only after the owner has decided on the loudness.

## 8. What I did not check

- Reddit's rules (every subreddit), Reddit's own self-promotion text.
- Instagram's current (2026) link-sticker rules and the 2021 statement's current status.
- Indie Hackers' guidelines.
- Discord, Telegram, TikTok, Bluesky, Threads, newsletters and forum rules.
- Any NYC nightlife account, flyer account, hashtag or DJ's willingness to be tagged.
- Whether RA has ever acted against any unofficial client.
- Whether Vercel Web Analytics is enabled on the project.
- What the app looks like rendered on an iPhone.

## 9. Sources (all opened unless marked)

- https://ra.co/terms (curl, raw text searched; verbatim quotes above)
- https://developers.soundcloud.com/docs/api/terms-of-use (curl, raw text searched; verbatim quotes above)
- https://news.ycombinator.com/showhn.html (curl, raw text searched; verbatim quotes above)
- https://help.producthunt.com/en/collections/19793093-launch-guide (WebFetch; index only)
- http://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid (WebFetch; summarised quotes)
- https://about.instagram.com/blog/announcements/expanding-sharing-links-in-stories-to-everyone (WebFetch; date 27 Oct 2021)
- https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics (WebFetch)
- https://ra-nyc.vercel.app/ and https://ra-nyc.vercel.app/links (curl; HTML saved to `(a scratch file from the session, not kept)` and `links.html`)
- https://raw.githubusercontent.com/CarlosFranzetti/ra-nyc/main/README.md (curl; saved as `.../scratchpad/agents4/pru/README.src.md`)
- Unverified, from search snippets only (not opened): https://redship.io/blog/reddit-self-promotion-rules-2026 ; https://alexberman.com/reddit-self-promotion-guidelines ; https://www.gsmarena.com/instagram_link_sticker_stories_feature-news-51597.php ; https://buffer.com/resources/how-to-add-link-to-instagram-story/
- Could not open: https://www.reddit.com/help/contentpolicy/ ; https://old.reddit.com/r/nyc/about/rules/ ; https://www.reddit.com/r/nyc/ ; https://redditinc.com/policies/content-policy ; https://support.reddithelp.com/hc/en-us/articles/360043504051-Reddit-content-policy ; https://www.indiehackers.com/guidelines ; https://help.instagram.com/1202193683210226 (no content returned)
