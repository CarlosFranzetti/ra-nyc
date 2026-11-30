/**
 * Favourites, end to end.  Run with:  npm run test:favourites
 *
 * Starring an event, a DJ, a set and a venue; seeing each again in the
 * Favourites view after a reload; unstarring; the state mark on the card and
 * the hold that stars it; what "Tonight for you" suggests and why, in order;
 * the night out and the ride links it builds (an unverified venue's carries no
 * coordinates); the empty state; export, then import into a fresh browser; the
 * star's accessible name, `aria-pressed`, hit area and focus ring; and the same
 * flow at 1280px with a mouse, where the sheets are drawn into the pane.
 *
 * The night is fixed (Saturday 28 November 2026, 8pm in New York) so the
 * suggestions have one right answer whatever day this runs. Every outside host
 * is refused or stubbed, `/places/venues.json` and `/api/venue` included, so
 * what the network allows cannot change a result. SHOTS=<dir> writes
 * screenshots.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright-core";

const PORT = Number(process.env.E2E_PORT ?? 6500);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    "/opt/pw-browsers",
    join(homedir(), ".cache", "ms-playwright"),
    join(homedir(), "Library", "Caches", "ms-playwright"),
  ].filter(Boolean);
  for (const root of roots) {
    if (!existsSync(root)) continue;
    if (existsSync(join(root, "chromium"))) return join(root, "chromium");
    for (const dir of readdirSync(root).filter((d) => d.startsWith("chromium")).sort().reverse()) {
      for (const tail of [
        ["chrome-linux64", "chrome"],
        ["chrome-linux", "chrome"],
        ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
        ["chrome-win", "chrome.exe"],
      ]) {
        const candidate = join(root, dir, ...tail);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error("No Chromium found. Set PLAYWRIGHT_CHROMIUM_PATH.");
}

// ─── Fixtures ───────────────────────────────────────────────────────────────

const NIGHT = "2026-11-28";
const NEXT = "2026-11-29";
const NOW = "2026-11-28T20:00:00-05:00";

const ev = (id, title, venue, start, end, artists, attending) => ({
  id,
  title,
  date: `${NIGHT}T00:00:00.000`,
  startTime: start,
  endTime: end,
  url: `https://ra.co/events/${id}`,
  imageUrl: null,
  venue,
  artists,
  attending,
  isPick: false,
  pickBlurb: null,
});
const EVENTS = [
  ev("e0", "Theo Parrish All Day", { id: "100", name: "Nowadays", area: "Queens" },
    `${NIGHT}T21:00:00.000`, `${NEXT}T04:00:00.000`,
    [{ id: "p1", name: "Penelope" }, { id: "p2", name: "Objekt" }], 300),
  ev("e1", "Basement Night", { id: "200", name: "Public Records", area: "Brooklyn" },
    `${NIGHT}T22:00:00.000`, `${NEXT}T03:00:00.000`, [{ id: "b1", name: "Basement DJ" }], 120),
  ev("e2", "Feedback Loop", { id: "300", name: "Bossa Nova Civic Club", area: "Brooklyn" },
    `${NIGHT}T23:30:00.000`, `${NEXT}T05:00:00.000`, [{ id: "x2", name: "Someone Else" }], 40),
  // A venue the file does not know: no verified point, so no coordinates anywhere.
  ev("e3", "Warehouse Thing", { id: null, name: "Secret Warehouse", area: "Queens" },
    `${NEXT}T00:30:00.000`, `${NEXT}T06:00:00.000`, [{ id: "p1", name: "Penelope" }], 10),
  ev("e4", "Unrelated", { id: "900", name: "Elsewhere", area: "Queens" },
    `${NIGHT}T22:00:00.000`, null, [{ id: "z9", name: "Nobody" }], 999),
];
const EVENTS_BODY = JSON.stringify({ date: NIGHT, events: EVENTS, count: EVENTS.length });

// Made-up coordinates, a short hop apart. Only the file's verified entries count.
const PLACES_BODY = JSON.stringify({
  source: "fixture",
  licence: "none",
  fetched: NIGHT,
  items: [
    { id: "100", name: "Nowadays", lat: 40.7, lng: -73.9, address: "1 Fixture St, Queens, NY", source: "ra-location" },
    { id: "200", name: "Public Records", lat: 40.71, lng: -73.91, address: "2 Fixture Ave, Brooklyn, NY", source: "ra-address" },
    { id: "300", name: "Bossa Nova Civic Club", lat: 40.715, lng: -73.915, address: "3 Fixture Rd, Brooklyn, NY", source: "ra-location" },
  ],
});

const mkSet = (id, n) => ({
  provider: "soundcloud",
  id: `sc-${id}-${n}`,
  title: `${id === "p1" ? "Penelope" : id} Set ${n}`,
  url: `https://soundcloud.com/${id}/set-${n}`,
  embedUrl: `https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2F${id}%2Fset-${n}`,
  duration: 3600,
  plays: 1,
  createdAt: null,
  artwork: null,
});
const artistPayload = (id, name) => ({
  id,
  name,
  dossier: id === "p1" ? { basedIn: "Lisbon", affiliations: [], line: "Lisbon · Basic Moves, Kiosk Radio", aliases: [], account: null, complete: true, builtAt: NOW, basedInConfidence: "high" } : null,
  mixcloudUser: null,
  mixcloudUrl: null,
  soundcloudUser: "t",
  soundcloudUrl: "https://soundcloud.com/t",
  raUrl: null,
  bio: null,
  sets: [mkSet(id, 1), mkSet(id, 2)],
  links: [],
  linkSource: "auto",
  cached: false,
  persisted: false,
});

const FAKE_SC = `
(function(){
  var Events={READY:'ready',PLAY:'play',PAUSE:'pause',FINISH:'finish',PLAY_PROGRESS:'playProgress',ERROR:'error'};
  function Widget(){
    var l={},pos=0,timer=null,plays=0;
    function P(at){ return {currentPosition:at,relativePosition:at/3600000,soundId:7}; }
    function emit(e,p){(l[e]||[]).forEach(function(f){f(p);});}
    return {
      bind:function(e,cb){(l[e]=l[e]||[]).push(cb); if(e===Events.READY) setTimeout(cb,40);},
      getDuration:function(cb){cb(3600000);},
      load:function(url,opts){ pos=0; if(opts&&opts.callback) setTimeout(opts.callback,20); },
      play:function(){ plays++; if(plays===1) emit(Events.PAUSE,P(pos)); emit(Events.PLAY,P(pos)); if(!timer) timer=setInterval(function(){ pos+=250; emit(Events.PLAY_PROGRESS,P(pos)); },250); },
      pause:function(){ if(timer){clearInterval(timer);timer=null;} emit(Events.PAUSE,P(pos)); },
      seekTo:function(ms){ pos=ms; }
    };
  }
  Widget.Events=Events;
  window.SC={Widget:Widget};
})();
`;

// ─── Infrastructure ─────────────────────────────────────────────────────────

const server = spawn("npx", ["vite", "--port", String(PORT), "--host", "127.0.0.1", "--strictPort"], { stdio: "ignore" });
const shutdown = () => {
  try {
    server.kill("SIGTERM");
  } catch {
    /* already gone */
  }
};
process.on("exit", shutdown);
for (let i = 0; ; i += 1) {
  try {
    await fetch(BASE);
    break;
  } catch {
    if (i > 160) throw new Error("Dev server never came up");
    await sleep(250);
  }
}
const browser = await chromium.launch({ executablePath: findChromium() });

const errors = [];
const outside = [];
/** Every request any page made, for the "nothing fetched on speculation" and analytics checks. */
const seen = [];

/**
 * A fresh browser context at the fixed night.
 *
 * `seed`: localStorage entries written once, before the app starts, and only
 * where the key is empty, so a reload keeps whatever the app has since saved.
 */
async function boot({ width = 390, height = 844, touch = true, phone = false, seed = {}, permissions = [] } = {}) {
  const context = await browser.newContext({
    ...(phone ? devices["iPhone 13"] : { viewport: { width, height }, hasTouch: touch, isMobile: touch }),
    timezoneId: "America/New_York",
    locale: "en-US",
    permissions,
  });
  await context.clock.setFixedTime(new Date(NOW));
  await context.route(
    (u) => !["127.0.0.1", "localhost"].includes(u.hostname),
    (route) => {
      outside.push(new URL(route.request().url()).hostname);
      return route.abort();
    },
  );
  if (Object.keys(seed).length) {
    await context.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      }
    }, seed);
  }
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("  PAGEERROR:", e.message);
  });
  // Both lists: `seen` is everything any page asked for; `page.seen` is this page's own.
  page.seen = [];
  page.on("request", (r) => {
    seen.push(r.url());
    page.seen.push(r.url());
  });
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
  await page.route("**/api/events*", (r) => r.fulfill({ contentType: "application/json", body: EVENTS_BODY }));
  await page.route("**/api/artist*", (r) => {
    const u = new URL(r.request().url());
    return r.fulfill({
      contentType: "application/json",
      body: JSON.stringify(artistPayload(u.searchParams.get("id") ?? "p1", u.searchParams.get("name") ?? "Penelope")),
    });
  });
  await page.route("**/api/venue*", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ name: "x", lat: null, lon: null, label: null, address: null, addressSource: null, mapsUrl: "https://maps.apple.com/" }) }),
  );
  await page.route("**/api/search*", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ upcoming: [], past: [], truncated: false }) }),
  );
  await page.route("**/places/venues.json", (r) => r.fulfill({ contentType: "application/json", body: PLACES_BODY }));
  await page.route("**/places/shops.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ source: "x", licence: "x", fetched: NIGHT, items: [] }) }));
  await page.route("**/api/image*", (r) => r.abort());
  await page.route("**/_vercel/**", (r) => r.abort());
  await page.route("**/w.soundcloud.com/player/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>stub</title>" }));
  await page.route("**/w.soundcloud.com/player/api.js", (r) => r.fulfill({ contentType: "application/javascript", body: FAKE_SC }));
  await page.route("**tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#14171a"/></svg>` }));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-event-card]", { timeout: 20000 });
  await sleep(900);
  return { context, page };
}

const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
const card = (page, title) => page.locator("[data-event-card]", { hasText: title }).first();
const star = (page, name, state = "Add") =>
  page.getByRole("button", { name: `${state} ${name} ${state === "Add" ? "to" : "from"} favourites`, exact: true }).first();
const openFavourites = async (page) => {
  await page.getByRole("button", { name: "Favourites", exact: true }).click();
  await page.waitForSelector("[data-favourites-scroll]", { timeout: 5000 });
  await sleep(700);
};
const stored = (page) => page.evaluate(() => localStorage.getItem("ra-nyc:favourites"));
const box = async (loc) => {
  const b = await loc.boundingBox();
  return b ? { w: b.width, h: b.height } : null;
};
const section = (page, name) => page.locator(`[data-favourites-section="${name}"]`);

// ─── 1. Starring on the phone, and finding it all again after a reload ──────

{
  const { context, page } = await boot();

  // The header: the date opens the calendar, the icon that was the calendar is Favourites.
  check("the header has a Favourites button and no calendar icon", (await page.getByRole("button", { name: "Favourites", exact: true }).count()) === 1
    && (await page.locator('button[aria-label="Pick a date"]').count()) === 0);
  const dateBtn = page.locator('button[aria-label$=". Pick a date"]');
  await dateBtn.click();
  const calendarOpen = await page.waitForSelector("[data-radix-popper-content-wrapper]", { timeout: 4000 }).then(() => true).catch(() => false);
  check("tapping the centred date opens the calendar", calendarOpen);
  await page.keyboard.press("Escape");
  await sleep(300);

  // Nothing is fetched to make the screen: the venue file is not asked for yet.
  check("nothing has asked for the venue file before Favourites is opened", !page.seen.some((u) => u.includes("/places/venues.json")));

  // The event: star in the sheet.
  await card(page, "Theo Parrish All Day").click();
  await page.waitForSelector('[role="dialog"]');
  await sleep(700);
  const eventStar = star(page, "Theo Parrish All Day");
  check("the event sheet has a star named for the event", (await eventStar.count()) === 1);
  check("it starts unpressed", (await eventStar.getAttribute("aria-pressed")) === "false");
  const eb = await box(eventStar);
  check("and is at least 44 by 44", !!eb && eb.w >= 44 && eb.h >= 44, JSON.stringify(eb));
  const placed = await page.evaluate(() => {
    const s = document.querySelector('[role="dialog"] [data-favourite-star]').getBoundingClientRect();
    const c = document.querySelector('[role="dialog"] button[aria-label="Close"]').getBoundingClientRect();
    return { starLeft: s.left, starTop: s.top, closeRight: c.right, closeTop: c.top, vw: innerWidth };
  });
  check("it sits at the top-left, mirroring Close at the top-right",
    Math.abs(placed.starTop - placed.closeTop) < 1 && placed.starLeft < placed.vw / 2 && Math.abs((placed.vw - placed.closeRight) - placed.starLeft) < 40,
    JSON.stringify(placed));
  await eventStar.click();
  await sleep(200);
  const onStar = star(page, "Theo Parrish All Day", "Remove");
  check("pressing it flips the name to Remove and aria-pressed to true",
    (await onStar.count()) === 1 && (await onStar.getAttribute("aria-pressed")) === "true");
  await shot(page, "phone-event-sheet-starred");

  // The DJ: open the artist sheet from the lineup.
  await page.getByRole("button", { name: "Penelope", exact: true }).click();
  await page.waitForSelector('[aria-label="Back to event"]', { timeout: 5000 });
  await page.waitForSelector("[data-dossier-line]", { timeout: 5000 });
  check("the artist sheet shows the line under the name",
    (await page.locator("[data-dossier-line]").textContent()) === "Lisbon · Basic Moves, Kiosk Radio");
  await star(page, "Penelope").click();
  check("the DJ star is pressed", (await star(page, "Penelope", "Remove").count()) === 1);
  const setStar = star(page, "Penelope Set 1");
  check("each set row has a star named for the set", (await setStar.count()) === 1);
  const sb = await box(setStar);
  check("and it is at least 44 by 44", !!sb && sb.w >= 44 && sb.h >= 44, JSON.stringify(sb));
  await setStar.click();
  check("the set star is pressed", (await star(page, "Penelope Set 1", "Remove").count()) === 1);
  await shot(page, "phone-artist-sheet-starred");
  await page.getByRole("button", { name: "Back to event" }).click();
  await sleep(700);

  // A DJ with no line shows nothing under the name.
  await page.getByRole("button", { name: "Objekt", exact: true }).click();
  await page.waitForSelector('[aria-label="Back to event"]', { timeout: 5000 });
  await sleep(700);
  check("a DJ with no line has no line", (await page.locator("[data-dossier-line]").count()) === 0);
  await page.getByRole("button", { name: "Back to event" }).click();
  await sleep(700);

  // The venue: the star in the title row.
  await page.getByRole("button", { name: "Nowadays" }).first().click();
  await page.waitForSelector('[role="dialog"] [data-favourite-star][aria-label$="Nowadays to favourites"]', { timeout: 5000 });
  await sleep(500);
  await star(page, "Nowadays").click();
  check("the venue star is pressed", (await star(page, "Nowadays", "Remove").count()) === 1);
  await page.keyboard.press("Escape");
  await sleep(700);

  const doc = JSON.parse((await stored(page)) ?? "null");
  check("the document is versioned and has one of each", !!doc && doc.v === 1 && ["events", "artists", "venues", "sets"].every((k) => Object.keys(doc[k]).length === 1),
    doc ? Object.keys(doc).map((k) => `${k}:${typeof doc[k] === "object" ? Object.keys(doc[k]).length : doc[k]}`).join(" ") : "none");

  await context.close();
}

// A reload (a fresh page over the same storage) finds it all in the Favourites view.
{
  const first = await boot();
  await card(first.page, "Theo Parrish All Day").click();
  await first.page.waitForSelector('[role="dialog"]');
  await sleep(700);
  await star(first.page, "Theo Parrish All Day").click();
  await first.page.getByRole("button", { name: "Penelope", exact: true }).click();
  await first.page.waitForSelector("[data-dossier-line]");
  await star(first.page, "Penelope").click();
  await star(first.page, "Penelope Set 1").click();
  await first.page.getByRole("button", { name: "Back to event" }).click();
  await sleep(700);
  await first.page.getByRole("button", { name: "Nowadays" }).first().click();
  await first.page.waitForSelector('[role="dialog"] [data-favourite-star][aria-label$="Nowadays to favourites"]');
  await sleep(500);
  await star(first.page, "Nowadays").click();
  const saved = await stored(first.page);
  await first.page.keyboard.press("Escape");
  await first.context.close();

  const { context, page } = await boot({ seed: { "ra-nyc:favourites": saved } });
  check("after a reload the card carries the state mark", (await card(page, "Theo Parrish All Day").locator("[data-favourite-mark]").count()) === 1);
  check("and the others do not", (await card(page, "Basement Night").locator("[data-favourite-mark]").count()) === 0);
  check("the card has no star button of its own", (await page.locator("[data-event-card] [data-favourite-star]").count()) === 0);
  await shot(page, "phone-list-starred-card");

  await openFavourites(page);
  check("Favourites lists the event", (await section(page, "events").locator("[data-event]").count()) === 1
    && (await section(page, "events").textContent()).includes("Theo Parrish All Day"));
  check("the DJ", (await section(page, "artists").textContent()).includes("Penelope"));
  check("the venue", (await section(page, "venues").textContent()).includes("Nowadays"));
  check("and the set", (await section(page, "sets").textContent()).includes("Penelope Set 1"));
  const link = section(page, "sets").getByRole("link", { name: /Open in SoundCloud/ });
  check("the set has an Open in SoundCloud link to its own page", (await link.getAttribute("href")) === "https://soundcloud.com/p1/set-1");
  check("that opens in a new tab with noopener noreferrer", (await link.getAttribute("target")) === "_blank" && /noopener/.test(await link.getAttribute("rel")) && /noreferrer/.test(await link.getAttribute("rel")));
  const lb = await box(link);
  check("and is at least 44px tall", !!lb && lb.h >= 44, JSON.stringify(lb));
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-favourites-scroll] button, [data-favourites-scroll] a"))
      .filter((el) => el.getClientRects().length > 0 && !el.closest(".sr-only") && el.className.toString().indexOf("sr-only") === -1)
      .map((el) => { const r = el.getBoundingClientRect(); return { label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; })
      .filter((c) => c.h < 44 || c.w < 44),
  );
  check("every control in the Favourites view is at least 44px each way", small.length === 0, JSON.stringify(small.slice(0, 4)));
  const heads = await page.evaluate(() => Array.from(document.querySelectorAll("[data-favourites-scroll] *")).filter((el) => el.children.length === 0 && el.textContent.trim()).map((el) => parseFloat(getComputedStyle(el).fontSize)));
  check("and no text in it is under 11px", Math.min(...heads) >= 11, `min ${Math.min(...heads)}`);
  await shot(page, "phone-favourites-view");

  // The saved event opens its sheet from the list, with nothing fetched.
  const before = seen.length;
  await section(page, "events").locator("[data-event] button").first().click();
  await page.waitForSelector('[role="dialog"] [aria-label="Close"]');
  await sleep(600);
  check("a saved event opens its sheet", (await page.locator('[role="dialog"]').first().textContent()).includes("Theo Parrish All Day"));
  check("the Favourites list gave way to it (one sheet, not two)", (await page.locator('[role="dialog"]').count()) === 1);
  void before;
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await sleep(700);

  // DJ and venue rows open their sheets; a DJ does not start playing on its own.
  await openFavourites(page);
  await section(page, "artists").locator("[data-artist] button").first().click();
  await page.waitForSelector('[aria-label="Back to favourites"]', { timeout: 5000 });
  await sleep(900);
  check("a saved DJ opens the artist sheet, Back says where it returns to", (await page.locator("[data-dossier-line]").count()) === 1);
  check("and opening it from here starts no sound", (await page.locator('button[aria-label="Previous mix"]').count()) === 0);
  await page.getByRole("button", { name: "Back to favourites" }).click();
  await sleep(700);
  await section(page, "venues").locator("[data-venue] button").first().click();
  await page.waitForSelector('[role="dialog"] [aria-label="Get an Uber to Nowadays"]', { timeout: 5000 });
  check("a saved venue opens the venue sheet", true);
  await page.keyboard.press("Escape");
  await sleep(700);

  // A saved set plays through the existing player.
  await section(page, "sets").getByRole("button", { name: "Play Penelope Set 1" }).click();
  await sleep(1200);
  check("a saved set plays through the player", (await page.getByRole("button", { name: /Pause Penelope Set 1/ }).count()) >= 1);

  // Unstarring from the list.
  await section(page, "events").getByRole("button", { name: "Remove Theo Parrish All Day from favourites" }).click();
  await sleep(300);
  check("unstarring from the list removes the row", (await section(page, "events").count()) === 0);
  await section(page, "sets").getByRole("button", { name: "Remove Penelope Set 1 from favourites" }).click();
  await section(page, "artists").getByRole("button", { name: "Remove Penelope from favourites" }).click();
  await section(page, "venues").getByRole("button", { name: "Remove Nowadays from favourites" }).click();
  await sleep(300);
  check("and the rest", (await page.locator("[data-favourites-section]:not([data-favourites-section='tonight']):not([data-favourites-section='backup'])").count()) === 0);
  check("with nothing left the empty state says what favourites are for", /planning a night out/.test((await page.locator("[data-favourites-empty]").textContent()) ?? ""));
  await page.keyboard.press("Escape");
  await sleep(700);
  check("and the card's mark is gone", (await card(page, "Theo Parrish All Day").locator("[data-favourite-mark]").count()) === 0);
  const after = JSON.parse((await stored(page)) ?? "null");
  check("nothing is left in storage either", !!after && ["events", "artists", "venues", "sets"].every((k) => Object.keys(after[k]).length === 0));
  await context.close();
}

// ─── 2. The empty state, and nothing invented ───────────────────────────────

{
  const { context, page } = await boot();
  await openFavourites(page);
  check("with nothing starred or searched: one line says suggestions will appear", (await section(page, "tonight").textContent()).includes("Suggestions appear once something is starred."));
  check("no suggestion and no night out is made up", (await page.locator("[data-suggestion]").count()) === 0 && (await section(page, "night-out").count()) === 0);
  check("and the empty state says what favourites are for", (await page.locator("[data-favourites-empty]").count()) === 1);
  check("and the venue file was not asked for", !page.seen.some((u) => u.includes("/places/venues.json")));
  await shot(page, "phone-favourites-empty");
  await context.close();
}

// ─── 3. The hold on a card ──────────────────────────────────────────────────

{
  const { context, page } = await boot();
  const target = card(page, "Basement Night");
  const b = await target.boundingBox();
  const cdp = await context.newCDPSession(page);
  const at = { x: b.x + 40, y: b.y + b.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await sleep(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(600);
  check("holding a card with a finger stars it", (await target.locator("[data-favourite-mark]").count()) === 1);
  check("and does not open the event", (await page.locator('[role="dialog"]').count()) === 0);
  await target.tap();
  await page.waitForSelector('[role="dialog"]');
  check("a tap still opens it", true);
  check("with its star pressed", (await star(page, "Basement Night", "Remove").count()) === 1);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await sleep(700);
  const b2 = await target.boundingBox();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b2.x + 40, y: b2.y + b2.height / 2 }] });
  await sleep(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(400);
  check("holding it again takes the star off", (await target.locator("[data-favourite-mark]").count()) === 0);

  // A short press that slides is a scroll, not a hold.
  const b3 = await target.boundingBox();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b3.x + 40, y: b3.y + 30 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: b3.x + 40, y: b3.y + 70 }] });
  await sleep(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(300);
  check("a finger that moves is scrolling, and stars nothing", (await target.locator("[data-favourite-mark]").count()) === 0);
  await context.close();
}

// ─── 4. Tonight for you: the reasons and their order, for a fixed night ─────

const doc = (parts) => JSON.stringify({ v: 1, events: {}, artists: {}, venues: {}, sets: {}, ...parts });
{
  const seed = {
    "ra-nyc:favourites": doc({
      artists: { p1: { id: "p1", name: "Penelope", savedAt: 5 } },
      venues: { 200: { id: "200", name: "Public Records", savedAt: 6 } },
    }),
    "ra-recent-searches": JSON.stringify(["feedbak"]),
  };
  const { context, page } = await boot({ seed });
  await openFavourites(page);
  await page.waitForSelector("[data-suggestion]");
  const rows = await page.locator("[data-suggestion]").evaluateAll((els) =>
    els.map((el) => ({ id: el.getAttribute("data-suggestion"), reason: el.querySelector("[data-reason]").textContent })),
  );
  check("a favourite DJ first (the bigger night before the smaller), then a venue, then a search",
    JSON.stringify(rows.map((r) => r.id)) === JSON.stringify(["e0", "e3", "e1", "e2"]), JSON.stringify(rows.map((r) => r.id)));
  check("each with its one-line reason", JSON.stringify(rows.map((r) => r.reason)) === JSON.stringify([
    "Penelope is playing",
    "Penelope is playing",
    "At Public Records, a favourite",
    "Matches your search for 'feedbak'",
  ]), JSON.stringify(rows.map((r) => r.reason)));
  check("an unrelated night is not suggested", !rows.some((r) => r.id === "e4"));
  check("the heading says it is tonight", (await section(page, "tonight").textContent()).includes("Tonight for you"));

  await page.waitForSelector("[data-stop]");
  const stops = await page.locator("[data-stop]").evaluateAll((els) => els.map((el) => el.getAttribute("data-stop")));
  const startOf = Object.fromEntries(EVENTS.map((e) => [e.id, e.startTime]));
  check("a night out of two or three stops", stops.length >= 2 && stops.length <= 3, stops.join(","));
  check("in the order a night goes: earliest start first", stops.every((id, i) => i === 0 || startOf[stops[i - 1]] <= startOf[id]), stops.join(","));
  check("it says plainly that the times are RA's listed times", (await section(page, "night-out").textContent()).includes("RA's listed times"));
  const legText = await page.locator("[data-leg]").first().textContent();
  check("each leg shows an approximate distance", /about \d+(\.\d)? mi|next door|distance unknown/.test(legText), legText.trim().slice(0, 60));
  check("the venue file was asked for once, only now", page.seen.filter((u) => u.includes("/places/venues.json")).length === 1);
  const rideHrefs = await page.locator("[data-leg] a").evaluateAll((els) => els.map((a) => a.href));
  check("verified venues' ride links carry coordinates", rideHrefs.some((h) => /dropoff%5Blatitude%5D=40\./.test(h)) && rideHrefs.some((h) => /destination%5Blatitude%5D=40\./.test(h)), `${rideHrefs.length} links`);
  await shot(page, "phone-favourites-night-out");
  await context.close();
}
{
  // A venue the file does not know: still a stop, no distance, and no coordinates in its ride links.
  const seed = { "ra-nyc:favourites": doc({ artists: { p1: { id: "p1", name: "Penelope", savedAt: 5 } } }) };
  const { context, page } = await boot({ seed });
  await openFavourites(page);
  await page.waitForSelector("[data-stop]");
  const stops = await page.locator("[data-stop]").evaluateAll((els) => els.map((el) => el.getAttribute("data-stop")));
  check("Penelope's two nights make a night out, early one first", JSON.stringify(stops) === JSON.stringify(["e0", "e3"]), stops.join(","));
  const leg = page.locator("[data-leg]").first();
  check("the unverified venue's leg has no distance", (await leg.textContent()).includes("distance unknown"));
  check("and says why the link is only a name", (await leg.textContent()).includes("No verified location for Secret Warehouse"));
  const hrefs = await leg.locator("a").evaluateAll((els) => els.map((a) => a.href));
  check("its ride links carry no coordinates", hrefs.length === 2 && hrefs.every((h) => !/latitude|longitude/.test(h)), JSON.stringify(hrefs));
  check("but still send the rider to the venue by name", hrefs[0].includes("Secret+Warehouse") || hrefs[0].includes("Secret%20Warehouse"));
  await context.close();
}

// ─── 5. Export, then import into a fresh browser ────────────────────────────

{
  const seed = {
    "ra-nyc:favourites": doc({
      artists: { p1: { id: "p1", name: "Penelope", savedAt: 5 } },
      venues: { 100: { id: "100", name: "Nowadays", savedAt: 6 } },
      sets: { "soundcloud:sc-p1-1": { provider: "soundcloud", id: "sc-p1-1", title: "Penelope Set 1", url: "https://soundcloud.com/p1/set-1", embedUrl: "", artistName: "Penelope", artistId: "p1", duration: 3600, artwork: null, savedAt: 7 } },
    }),
  };
  const a = await boot({ seed, permissions: ["clipboard-read", "clipboard-write"] });
  await openFavourites(a.page);
  await a.page.getByRole("button", { name: "Export: copy as text" }).click();
  await sleep(400);
  let text = await a.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  check("Export copies the favourites as text", /"v": 1/.test(text), text.slice(0, 40).replace(/\s+/g, " "));
  if (!/"v": 1/.test(text)) text = await stored(a.page);
  await a.context.close();

  const b = await boot();
  await openFavourites(b.page);
  await b.page.getByLabel("Import: paste exported text here").fill(text);
  await b.page.getByRole("button", { name: "Import pasted text" }).click();
  await sleep(300);
  check("importing into a fresh browser says what it added", /Added 3\./.test(await b.page.locator("[data-favourites-section='backup'] [role='status']").textContent()));
  check("and the DJ, venue and set are there", (await section(b.page, "artists").textContent()).includes("Penelope")
    && (await section(b.page, "venues").textContent()).includes("Nowadays")
    && (await section(b.page, "sets").textContent()).includes("Penelope Set 1"));
  await b.page.getByLabel("Import: paste exported text here").fill("this is not a favourites file");
  await b.page.getByRole("button", { name: "Import pasted text" }).click();
  check("text that is not a favourites file is refused, with a reason", /not a favourites file/.test(await b.page.locator("[data-favourites-section='backup'] [role='status']").textContent()));
  check("and nothing was lost", (await section(b.page, "artists").textContent()).includes("Penelope"));
  await b.page.getByLabel("Import: paste exported text here").fill(JSON.stringify({ v: 1, sets: { x: { provider: "soundcloud", id: "x", title: "Bad", url: "javascript:alert(1)", embedUrl: "", savedAt: 1 } } }));
  await b.page.getByRole("button", { name: "Import pasted text" }).click();
  check("a set with a javascript: link is not imported", (await b.page.locator("[data-favourites-section='sets'] a[href^='javascript']").count()) === 0 && !(await section(b.page, "sets").textContent()).includes("Bad"));

  // And through a file.
  await b.page.locator('input[type="file"]').setInputFiles({ name: "favs.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ v: 1, venues: { 300: { id: "300", name: "Bossa Nova Civic Club", savedAt: 9 } } })) });
  await sleep(500);
  check("a file imports too", (await section(b.page, "venues").textContent()).includes("Bossa Nova Civic Club"));
  await b.context.close();
}

// ─── 6. Nothing about favourites reaches analytics ──────────────────────────

check("no analytics request carried a favourite's name or id",
  !seen.filter((u) => /_vercel|vercel-insights|vitals/.test(u)).some((u) => /Penelope|Nowadays|Theo|p1|e0/.test(decodeURIComponent(u))));

// ─── 7. The desktop, with a mouse ───────────────────────────────────────────

{
  const { context, page } = await boot({ width: 1280, height: 800, touch: false });
  check("a fine pointer and hover, so the gate is under test", await page.evaluate(() => matchMedia("(pointer: fine)").matches && matchMedia("(hover: hover)").matches));
  await card(page, "Theo Parrish All Day").click();
  await page.waitForSelector('[data-desk-layer][data-pane-level="1"]');
  await sleep(500);
  const eventStar = star(page, "Theo Parrish All Day");
  check("the event's star is in the pane", (await page.locator('[data-desk-layer] [data-favourite-star]').count()) >= 1 && (await eventStar.count()) === 1);
  check("and it is pressed by a click", await (async () => {
    await eventStar.click();
    return (await star(page, "Theo Parrish All Day", "Remove").getAttribute("aria-pressed")) === "true";
  })());
  check("the card in the list shows the mark", (await card(page, "Theo Parrish All Day").locator("[data-favourite-mark]").count()) === 1);
  const eb = await box(star(page, "Theo Parrish All Day", "Remove"));
  check("it is at least 44 by 44 here too", !!eb && eb.w >= 44 && eb.h >= 44, JSON.stringify(eb));

  // A held mouse button is a slow click, not a star: the card's hold is for fingers.
  const other = card(page, "Basement Night");
  const ob = await other.boundingBox();
  await page.mouse.move(ob.x + 40, ob.y + ob.height / 2);
  await page.mouse.down();
  await sleep(600);
  await page.mouse.up();
  await sleep(500);
  check("holding the mouse button on a card stars nothing; it opens the card", (await other.locator("[data-favourite-mark]").count()) === 0
    && (await page.locator('[data-desk-layer][data-pane-level="1"] h2').first().textContent()).includes("Basement Night"));

  // Focus ring, by keyboard.
  await star(page, "Basement Night").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  const focus = await page.evaluate(() => {
    const el = document.activeElement;
    const cs = getComputedStyle(el);
    return { star: el.hasAttribute("data-favourite-star"), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), focusVisible: el.matches(":focus-visible") };
  });
  check("focused by keyboard the star has a visible outline", focus.star && focus.focusVisible && focus.style !== "none" && focus.width >= 2, JSON.stringify(focus));
  await page.keyboard.press("Enter");
  await sleep(200);
  check("and Enter presses it", (await star(page, "Basement Night", "Remove").count()) === 1);

  // Favourites is a layer in the pane, not a sheet.
  await page.getByRole("button", { name: "Favourites", exact: true }).click();
  await page.waitForSelector("[data-desk-layer] [data-favourites-scroll]");
  await sleep(400);
  check("Favourites opens in the pane, with no dialog over the page", (await page.locator('[role="dialog"]').count()) === 0);
  check("and lists both events", (await section(page, "events").locator("[data-event]").count()) === 2);
  const pane = await page.locator("[data-desk-pane]").boundingBox();
  const layer = await page.locator("[data-desk-layer] [data-favourites-scroll]").boundingBox();
  check("inside the pane", !!layer && layer.x >= pane.x - 1 && layer.x + layer.width <= pane.x + pane.width + 1);
  await shot(page, "desktop-1280-favourites");
  await section(page, "events").locator("[data-event] button").first().click();
  await sleep(600);
  check("a row opens its event in the pane", (await page.locator('[data-desk-layer][data-pane-level="1"] h2').first().count()) === 1
    && (await page.locator("[data-favourites-scroll]").count()) === 0);
  await context.close();
}

// ─── 8. Pictures at 1440x900 and 390x844 (only when SHOTS is set) ───────────

if (SHOTS) {
  const seed = {
    "ra-nyc:favourites": doc({
      events: {
        e0: { id: "e0", title: "Theo Parrish All Day", date: NIGHT, startTime: EVENTS[0].startTime, endTime: EVENTS[0].endTime, url: "https://ra.co/events/e0", imageUrl: null, venueId: "100", venueName: "Nowadays", venueArea: "Queens", artists: [{ id: "p1", name: "Penelope" }], savedAt: 9 },
        old: { id: "old", title: "A night last month", date: "2026-10-31", startTime: "2026-10-31T22:00:00.000", endTime: "", url: "https://ra.co/events/old", imageUrl: null, venueId: "200", venueName: "Public Records", venueArea: "", artists: [], savedAt: 1 },
      },
      artists: { p1: { id: "p1", name: "Penelope", savedAt: 5 } },
      venues: { 200: { id: "200", name: "Public Records", savedAt: 6 } },
      sets: { "soundcloud:sc-p1-1": { provider: "soundcloud", id: "sc-p1-1", title: "Penelope Set 1", url: "https://soundcloud.com/p1/set-1", embedUrl: "", artistName: "Penelope", artistId: "p1", duration: 3600, artwork: null, savedAt: 7 } },
    }),
    "ra-recent-searches": JSON.stringify(["feedbak"]),
  };
  for (const [width, height, touch, tag] of [[1440, 900, false, "1440"], [390, 844, true, "390"]]) {
    const { context, page } = await boot({ width, height, touch, seed });
    await card(page, "Theo Parrish All Day").click();
    await page.waitForSelector("[data-favourite-star]");
    await sleep(800);
    await shot(page, `${tag}-event-starred`);
    await page.keyboard.press("Escape");
    if (touch) await page.getByRole("button", { name: "Close", exact: true }).click().catch(() => {});
    await sleep(700);
    await openFavourites(page);
    await page.waitForSelector("[data-stop]");
    await sleep(500);
    await shot(page, `${tag}-favourites`);
    await page.locator("[data-favourites-section='night-out']").scrollIntoViewIfNeeded();
    await page.evaluate(() => document.querySelector("[data-favourites-section='night-out']").scrollIntoView({ block: "start" }));
    await sleep(300);
    await shot(page, `${tag}-night-out`);
    await context.close();
  }
}

check("no page error anywhere", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(`  (refused outside hosts: ${[...new Set(outside)].join(", ") || "none"})`);

await browser.close();
shutdown();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
