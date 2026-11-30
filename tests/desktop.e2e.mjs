/**
 * The desktop layout.  Run with:  npm run test:desktop
 *
 * Wide screen with a mouse: a list column beside a detail pane, the sheets
 * drawn into the pane, a keyboard, an address that follows the open event. And
 * the other half of the promise, which is as much of the test as the first:
 * under 1024px, and on any touch device at any width, nothing about the phone
 * layout is different — a card still opens a bottom sheet, the page still
 * scrolls as one document, the address is left alone.
 *
 * Every outside host is stubbed or refused, so what the network allows cannot
 * change the result: `/api/*`, the SoundCloud and Mixcloud widgets and the map
 * tiles are fixtures, flyers and analytics are aborted, and anything that is
 * not this machine is refused outright. SHOTS=<dir> writes screenshots.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright-core";

const PORT = Number(process.env.E2E_PORT ?? 6458);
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

const TODAY = new Date().toISOString().slice(0, 10);
const mkEvent = (i) => ({
  id: `e${i}`,
  title: `Event number ${i}`,
  date: `${TODAY}T00:00:00.000`,
  startTime: `${TODAY}T22:00:00.000`,
  endTime: null,
  url: "https://ra.co/events/1",
  imageUrl: null,
  venue: { id: "111", name: "Nowadays", area: "New York" },
  artists: [
    { id: "1", name: "DJ1" },
    { id: "2", name: "DJ2" },
  ],
  attending: 50 + i,
  isPick: i === 0,
  pickBlurb: null,
});
const EVENTS = JSON.stringify({ date: TODAY, events: Array.from({ length: 30 }, (_, i) => mkEvent(i)), count: 30 });

const mkSet = (id, n) => ({
  provider: "soundcloud",
  id: `sc-${id}-${n}`,
  title: `DJ${id} Set ${n}`,
  url: `https://soundcloud.com/dj${id}/${n}`,
  embedUrl: `https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fdj${id}%2F${n}`,
  duration: 3600,
  plays: 1,
  createdAt: null,
  artwork: null,
});
const artistPayload = (id) => ({
  id,
  name: `DJ${id}`,
  mixcloudUser: null,
  mixcloudUrl: null,
  soundcloudUser: "t",
  soundcloudUrl: "https://soundcloud.com/t",
  raUrl: null,
  bio: null,
  sets: [mkSet(id, 1), mkSet(id, 2), mkSet(id, 3)],
  links: [],
  linkSource: "auto",
  cached: false,
  persisted: false,
});
const VENUE = JSON.stringify({
  name: "Nowadays",
  lat: 40.7062,
  lon: -73.9235,
  label: "Nowadays",
  address: "56-06 Cooper Ave, Queens",
  addressSource: "ra",
  mapsUrl: "https://maps.apple.com/",
});
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#14171a"/></svg>`;

/** A SoundCloud widget that plays, and writes down what it was told. */
const FAKE_SC = `
(function(){
  var Events={READY:'ready',PLAY:'play',PAUSE:'pause',FINISH:'finish',PLAY_PROGRESS:'playProgress',ERROR:'error'};
  window.__log = [];
  function idOf(url){ var h=7; for(var i=0;i<url.length;i++){ h=(h*31+url.charCodeAt(i))>>>0; } return h; }
  function Widget(iframe){
    var l={},pos=0,timer=null,plays=0,parsed=false;
    var sound=idOf(decodeURIComponent(iframe.src.split('url=')[1]||iframe.src).split('&')[0]);
    function P(at,id){ return {currentPosition:at,relativePosition:at/3600000,soundId:id===undefined?sound:id}; }
    function emit(e,p){(l[e]||[]).forEach(function(f){f(p);});}
    function run(){ if(timer) return; plays++;
      if(plays===1) emit(Events.PAUSE,P(pos));
      parsed=true; emit(Events.PLAY,P(pos));
      timer=setInterval(function(){ pos+=250; emit(Events.PLAY_PROGRESS,P(pos)); },250); }
    return {
      bind:function(e,cb){(l[e]=l[e]||[]).push(cb); if(e===Events.READY) setTimeout(cb,40);},
      getDuration:function(cb){cb(parsed?3600000:0);},
      load:function(url,opts){ window.__log.push('load'); var stale=pos, old=sound; pos=0;
        if(timer){clearInterval(timer);timer=null;}
        setTimeout(function(){ emit(Events.PLAY,P(stale,old)); },3);
        setTimeout(function(){ sound=idOf(url); if(opts&&opts.callback) opts.callback(); },20); },
      play:function(){ window.__log.push('play'); run(); },
      pause:function(){ window.__log.push('pause'); if(timer){clearInterval(timer);timer=null;} emit(Events.PAUSE,P(pos)); },
      seekTo:function(ms){ pos=ms; emit(Events.PLAY_PROGRESS,P(pos)); }
    };
  }
  Widget.Events=Events;
  window.SC={Widget:Widget};
})();
`;

// ─── Infrastructure ─────────────────────────────────────────────────────────

const server = spawn("npx", ["vite", "--port", String(PORT), "--host", "127.0.0.1", "--strictPort"], {
  stdio: "ignore",
});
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

/**
 * `desktop`: the default Chromium context (a mouse). `touch`: the same width
 * with a finger. `phone`: an iPhone. `path`: where to land.
 */
async function boot({ width, height, touch = false, phone = false, path = "/" }) {
  const context = await browser.newContext(
    phone
      ? { ...devices["iPhone 13"] }
      : { viewport: { width, height }, hasTouch: touch, isMobile: touch },
  );
  // Nothing outside this machine, whatever a page asks for. Registered first so
  // that every route below it takes precedence for the hosts it names.
  await context.route(
    (url) => !["127.0.0.1", "localhost"].includes(url.hostname),
    (route) => {
      outside.push(new URL(route.request().url()).hostname);
      return route.abort();
    },
  );
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("  PAGEERROR:", e.message);
  });
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
  await page.route("**/api/events*", (r) => r.fulfill({ contentType: "application/json", body: EVENTS }));
  await page.route("**/api/artist*", (r) => {
    const id = new URL(r.request().url()).searchParams.get("id");
    return r.fulfill({ contentType: "application/json", body: JSON.stringify(artistPayload(id)) });
  });
  await page.route("**/api/venue*", (r) => r.fulfill({ contentType: "application/json", body: VENUE }));
  await page.route("**/api/search*", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ upcoming: [], past: [], truncated: false }) }),
  );
  await page.route("**/api/image*", (r) => r.abort());
  await page.route("**/_vercel/**", (r) => r.abort());
  await page.route("**/w.soundcloud.com/player/**", (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><title>stub</title>" }),
  );
  await page.route("**/w.soundcloud.com/player/api.js", (r) =>
    r.fulfill({ contentType: "application/javascript", body: FAKE_SC }),
  );
  await page.route("**/widget.mixcloud.com/**", (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><title>stub</title>" }),
  );
  await page.route("**tile.openstreetmap.org/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: TILE }));
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-event-card]", { timeout: 20000 });
  await sleep(900);
  return { context, page };
}

const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
const q = (page, selector, options) => page.locator(selector, options);
const count = (page, selector) => page.locator(selector).count();
const url = (page) => new URL(page.url());
const rect = (page, selector) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
  }, selector);
/** Which card (by position) holds focus, or -1. */
const focusedCard = (page) =>
  page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll("[data-event-card]"));
    return cards.findIndex((c) => c === document.activeElement);
  });
const openCard = async (page, n) => {
  await q(page, "[data-event-card]").nth(n).click();
  await page.waitForSelector('[data-desk-layer][data-pane-level="1"]');
  await sleep(300);
};
const paneTitle = (page) => q(page, '[data-desk-layer][data-pane-level="1"] h2').first().textContent();
const log = (page) => page.evaluate(() => window.__log ?? []);

// ─── 1. Wide, with a mouse: two panes ───────────────────────────────────────

{
  const { context, page } = await boot({ width: 1280, height: 800 });
  check(
    "the browser has a fine pointer and hover, so the gate is under test",
    await page.evaluate(() => matchMedia("(pointer: fine)").matches && matchMedia("(hover: hover)").matches),
  );

  const list = await rect(page, "[data-desk-list]");
  const pane = await rect(page, "[data-desk-pane]");
  check("the list and the detail pane sit side by side", !!list && !!pane && list.r <= pane.x + 1 && Math.abs(list.y - pane.y) < 2,
    JSON.stringify({ list: [list?.x, list?.r], pane: [pane?.x, pane?.r] }));
  check("the pane reaches the right edge and is the wider of the two", !!pane && Math.abs(pane.r - 1280) < 2 && pane.w > list.w,
    `pane ${Math.round(pane?.w)} list ${Math.round(list?.w)}`);
  const columns = await page.evaluate(
    () => getComputedStyle(document.querySelector(".stagger-animation")).gridTemplateColumns.split(/\s+/).length,
  );
  check("the list is one readable column, not a stretched grid", columns === 1, `${columns}`);
  const frame = await page.evaluate(() => ({
    scrollH: document.documentElement.scrollHeight,
    inner: innerHeight,
    scrollW: document.documentElement.scrollWidth,
    iw: innerWidth,
  }));
  check("the page is a fixed frame: the document itself does not scroll", frame.scrollH <= frame.inner + 1, `${frame.scrollH} vs ${frame.inner}`);

  // The map is what the pane shows with nothing selected.
  await page.waitForSelector("[data-desk-pane] .leaflet-container", { timeout: 15000 });
  check("with nothing selected the pane shows the map", (await count(page, "[data-desk-pane] .leaflet-container")) === 1);
  check("and there is no bottom sheet anywhere", (await count(page, '[role="dialog"]')) === 0);
  await shot(page, "desktop-1280-map");

  // Scale: the rail is large enough to read, with the month, and the type is desktop type.
  const rail = await page.evaluate(() => {
    const chip = document.querySelector("button[data-selected='true']");
    const spans = Array.from(chip.querySelectorAll("span"));
    const r = chip.getBoundingClientRect();
    return {
      w: r.width,
      h: r.height,
      sizes: spans.map((s) => parseFloat(getComputedStyle(s).fontSize)),
      month: spans[2]?.textContent ?? "",
      title: parseFloat(getComputedStyle(document.querySelector("[data-event-card] h3")).fontSize),
      root: parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });
  check("the date rail chips are big enough to click", rail.w >= 52 && rail.h >= 60, `${rail.w}x${rail.h}`);
  check("and to read, with the month showing", Math.min(...rail.sizes) >= 11 && /^[A-Za-z]{3}$/.test(rail.month), `${rail.sizes.join("/")} ${rail.month}`);
  check("card titles are larger than the phone's", rail.title >= 16 && rail.root > 16, `title ${rail.title}px root ${rail.root}px`);

  // Selecting an event fills the pane and marks the card.
  await openCard(page, 2);
  check("selecting an event shows it in the pane", (await paneTitle(page)).trim() === "Event number 2");
  const layer = await rect(page, '[data-desk-layer][data-pane-level="1"]');
  check("and the event fills the pane", !!layer && Math.abs(layer.w - pane.w) < 2 && Math.abs(layer.h - pane.h) < 2,
    `${Math.round(layer?.w)}x${Math.round(layer?.h)} vs ${Math.round(pane.w)}x${Math.round(pane.h)}`);
  check("no bottom sheet opens for it", (await count(page, '[role="dialog"]')) === 0);
  const marked = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-event-card][aria-current="true"]')).map((c) => c.textContent),
  );
  check("the card for it is marked, and only that one", marked.length === 1 && marked[0].includes("Event number 2"), JSON.stringify(marked));
  const look = await page.evaluate(() => {
    const on = getComputedStyle(document.querySelector('[data-event-card][aria-current="true"] article'));
    const off = getComputedStyle(document.querySelectorAll("[data-event-card] article")[5]);
    return { on: on.boxShadow, offShadow: off.boxShadow, onBg: on.backgroundColor, offBg: off.backgroundColor };
  });
  check("the marked card looks different from the others", look.on !== look.offShadow && look.onBg !== look.offBg, JSON.stringify(look));
  const address = url(page).searchParams;
  check("the address names the event and its night", address.get("e") === "e2" && /^\d{4}-\d{2}-\d{2}$/.test(address.get("d") ?? ""), url(page).search);
  await shot(page, "desktop-1280-event");

  // The DJ opens inside the pane, with a way back.
  await q(page, '[data-desk-layer][data-pane-level="1"] button', { hasText: "DJ1" }).first().click();
  await page.waitForSelector('[data-desk-layer][data-pane-level="2"]');
  await sleep(400);
  check("a DJ opens inside the pane", (await q(page, '[data-desk-layer][data-pane-level="2"] h2').first().textContent()).includes("DJ1"));
  check("the DJ's layer fills the pane too, and no dialog appears",
    Math.abs((await rect(page, '[data-desk-layer][data-pane-level="2"]')).w - pane.w) < 2 && (await count(page, '[role="dialog"]')) === 0);
  check("the event is still there underneath", (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 1);
  await q(page, 'button[aria-label="Back to event"]').click();
  await sleep(300);
  check("Back returns to the event", (await count(page, '[data-desk-layer][data-pane-level="2"]')) === 0 && (await paneTitle(page)).trim() === "Event number 2");

  // The venue, the same way.
  await q(page, '[data-desk-layer][data-pane-level="1"] button:has(svg.lucide-map-pin)').first().click();
  await page.waitForSelector('[data-desk-layer][data-pane-level="2"]');
  await sleep(400);
  check("the venue opens inside the pane", (await q(page, '[data-desk-layer][data-pane-level="2"] h2').first().textContent()).includes("Nowadays"));
  await q(page, '[data-desk-layer][data-pane-level="2"] button[aria-label^="Back"]').click();
  await sleep(300);
  check("and Back returns from the venue", (await count(page, '[data-desk-layer][data-pane-level="2"]')) === 0);

  // Escape peels one layer at a time.
  await q(page, '[data-desk-layer][data-pane-level="1"] button', { hasText: "DJ2" }).first().click();
  await page.waitForSelector('[data-desk-layer][data-pane-level="2"]');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Escape");
  await sleep(300);
  check("Escape closes the DJ first and leaves the event",
    (await count(page, '[data-desk-layer][data-pane-level="2"]')) === 0 && (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 1);
  await page.keyboard.press("Escape");
  await sleep(300);
  check("and the next Escape closes the event, back to the map",
    (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 0 && (await count(page, '[data-event-card][aria-current="true"]')) === 0);
  check("which takes the event out of the address", url(page).searchParams.get("e") === null, url(page).search);

  // The player bar.
  await openCard(page, 1);
  await q(page, '[data-desk-layer][data-pane-level="1"] button', { hasText: "DJ1" }).first().click();
  await page.waitForSelector('input[aria-label="Seek"]', { timeout: 10000 });
  await sleep(1200);
  const barBox = await page.evaluate(() => {
    const seek = document.querySelector('input[aria-label="Seek"]');
    const bar = seek.closest("div.fixed");
    const b = bar.getBoundingClientRect();
    const s = seek.getBoundingClientRect();
    const clock = bar.querySelector("[data-player-clock]");
    return { x: b.x, w: b.width, top: b.top, seek: s.width, clock: clock?.textContent ?? null, ph: getComputedStyle(document.documentElement).getPropertyValue("--player-h") };
  });
  check("the player bar spans the bottom of the window", Math.abs(barBox.x) < 1 && Math.abs(barBox.w - 1280) < 1, `${barBox.x} ${barBox.w}`);
  check("with a long scrubber", barBox.seek > 1000, `${Math.round(barBox.seek)}px`);
  check("and the time on show", /^\d+:\d\d \/ \d+:\d\d(:\d\d)?$/.test(barBox.clock ?? ""), String(barBox.clock));

  await page.waitForSelector('button[aria-label^="Show playlist"]');
  const before = await rect(page, "[data-desk-list]");
  await q(page, 'button[aria-label^="Show playlist"]').click();
  await page.waitForSelector('ul[aria-label="Playlist"]');
  await sleep(300);
  const panel = await page.evaluate(() => {
    const ul = document.querySelector('ul[aria-label="Playlist"]');
    const box = ul.parentElement.getBoundingClientRect();
    const bar = document.querySelector('input[aria-label="Seek"]').closest("div.fixed").getBoundingClientRect();
    return { w: box.width, right: box.right, bottom: box.bottom, barTop: bar.top, ph: getComputedStyle(document.documentElement).getPropertyValue("--player-h"), vw: innerWidth };
  });
  check("the playlist opens as a panel above the bar, not a band across the page", panel.w < 600 && panel.bottom <= panel.barTop + 1 && panel.right <= panel.vw,
    `${Math.round(panel.w)}px wide, bottom ${Math.round(panel.bottom)} vs bar ${Math.round(panel.barTop)}`);
  const after = await rect(page, "[data-desk-list]");
  check("and opening it does not shrink the page", panel.ph === barBox.ph && Math.abs(after.b - before.b) < 1, `${barBox.ph} -> ${panel.ph}`);
  await shot(page, "desktop-1280-player");
  await q(page, 'button[aria-label^="Hide playlist"]').click();

  // Space plays and pauses, unless you are typing.
  await page.evaluate(() => document.activeElement?.blur());
  const n0 = (await log(page)).filter((x) => x === "pause").length;
  await page.keyboard.press("Space");
  await sleep(300);
  check("Space pauses the player", (await log(page)).filter((x) => x === "pause").length === n0 + 1);
  await page.keyboard.press("Space");
  await sleep(300);
  check("and plays it again", (await log(page)).at(-1) === "play");
  const n1 = (await log(page)).length;
  await page.keyboard.press("/");
  await page.waitForSelector('[role="dialog"][aria-label="Search events"]');
  await page.keyboard.type("a b");
  check("Space inside a field is a space, not a play/pause",
    (await q(page, 'input[type="search"]').inputValue()) === "a b" && (await log(page)).length === n1);
  await page.keyboard.press("Escape");
  await sleep(500);

  check("no horizontal scroll at 1280", frame.scrollW <= frame.iw);
  await context.close();
}

// ─── 2. The keyboard ────────────────────────────────────────────────────────

{
  const { context, page } = await boot({ width: 1280, height: 800 });
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("j");
  check("J focuses the first event", (await focusedCard(page)) === 0);
  await page.keyboard.press("j");
  await page.keyboard.press("ArrowDown");
  check("J and Down move on", (await focusedCard(page)) === 2);
  await page.keyboard.press("k");
  await page.keyboard.press("ArrowUp");
  check("K and Up move back", (await focusedCard(page)) === 0);
  const ring = await page.evaluate(() => {
    const s = getComputedStyle(document.activeElement.querySelector("article"));
    return { w: s.outlineWidth, style: s.outlineStyle };
  });
  check("the focused card has a visible ring", ring.style === "solid" && parseFloat(ring.w) >= 2, JSON.stringify(ring));
  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-desk-layer][data-pane-level="1"]');
  check("Enter opens the focused event", (await paneTitle(page)).trim() === "Event number 0");
  check("and focus stays on the list, so the keys carry on", (await focusedCard(page)) === 0);
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await sleep(300);
  check("J then Enter replaces it with the next", (await paneTitle(page)).trim() === "Event number 1");

  const day = () => page.evaluate(() => document.querySelector("button[data-selected='true']").getAttribute("aria-label"));
  const d0 = await day();
  await page.keyboard.press("ArrowRight");
  await sleep(400);
  const d1 = await day();
  await page.keyboard.press("ArrowLeft");
  await sleep(400);
  check("Right and Left change the day", d1 !== d0 && (await day()) === d0, `${d0} -> ${d1}`);

  await page.keyboard.press("/");
  await page.waitForSelector('[role="dialog"][aria-label="Search events"]');
  const field = await page.evaluate(() => ({ type: document.activeElement?.type, tag: document.activeElement?.tagName }));
  check("/ opens search with the field focused", field.tag === "INPUT" && field.type === "search", JSON.stringify(field));
  const card = await rect(page, '[role="dialog"][aria-label="Search events"]');
  check("search is a card over the page on desktop, not the whole screen", card.w <= 1280 * 0.8 && card.x > 100 && card.h < 800 - 40,
    `${Math.round(card.w)}x${Math.round(card.h)} at ${Math.round(card.x)}`);
  await shot(page, "desktop-1280-search");
  await page.keyboard.type("jk?/ ");
  check("typing in the field is left alone",
    (await q(page, 'input[type="search"]').inputValue()) === "jk?/ " && (await focusedCard(page)) === -1 &&
      (await count(page, '[role="dialog"][aria-label="Keyboard shortcuts"]')) === 0);
  await page.keyboard.press("Escape");
  await sleep(500);
  check("Escape closes search", (await count(page, '[role="dialog"][aria-label="Search events"]')) === 0);
  check("and leaves the open event alone", (await paneTitle(page)).trim() === "Event number 1");

  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("?");
  await page.waitForSelector('[role="dialog"][aria-label="Keyboard shortcuts"]');
  check("? lists the shortcuts", (await q(page, '[aria-label="Keyboard shortcuts"] kbd').count()) >= 8);
  await shot(page, "desktop-1280-shortcuts");
  await page.keyboard.press("Escape");
  await sleep(300);
  check("and Escape closes the list without closing the event",
    (await count(page, '[role="dialog"][aria-label="Keyboard shortcuts"]')) === 0 && (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 1);

  // Customize is a side panel, not a phone sheet.
  await page.evaluate(() => document.activeElement?.blur());
  await q(page, 'button[aria-label="Customize"]').click();
  await page.waitForSelector('[data-vaul-drawer-direction="right"]');
  await sleep(700);
  const side = await rect(page, '[data-vaul-drawer-direction="right"]');
  check("Customize is a panel at the right edge", side.x > 1280 / 2 && Math.abs(side.r - 1280) < 2, `${Math.round(side.x)}..${Math.round(side.r)}`);
  await page.keyboard.press("Escape");
  await sleep(600);

  // The Map chip puts the event away and shows the map, which is the pane's floor.
  await q(page, '[data-testid="map-chip"]').click();
  await sleep(400);
  check("the Map chip clears the pane back to the map",
    (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 0 && url(page).searchParams.get("e") === null &&
      (await count(page, "[data-desk-pane] .leaflet-container")) === 1);

  // Hover, only here where there is a hover.
  const idle = await page.evaluate(() => getComputedStyle(document.querySelectorAll("[data-event-card] article")[6]).borderColor);
  await q(page, "[data-event-card]").nth(6).hover();
  await sleep(300);
  const hot = await page.evaluate(() => getComputedStyle(document.querySelectorAll("[data-event-card] article")[6]).borderColor);
  check("cards respond to hover", idle !== hot, `${idle} -> ${hot}`);

  await context.close();
}

// ─── 3. The address ─────────────────────────────────────────────────────────

{
  const { context, page } = await boot({ width: 1280, height: 800 });
  await openCard(page, 1);
  await openCard(page, 3);
  await page.evaluate(() => history.back());
  await sleep(600);
  check("Back goes to the event before", url(page).searchParams.get("e") === "e1" && (await paneTitle(page)).trim() === "Event number 1",
    url(page).search);
  check("with its card marked again", (await page.evaluate(() => document.querySelector('[data-event-card][aria-current="true"]')?.textContent ?? "")).includes("Event number 1"));
  await page.evaluate(() => history.back());
  await sleep(600);
  check("and Back once more closes the pane", (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 0 && url(page).searchParams.get("e") === null);
  await page.evaluate(() => history.forward());
  await sleep(600);
  check("Forward brings it back", (await count(page, '[data-desk-layer][data-pane-level="1"]')) === 1 && url(page).searchParams.get("e") === "e1");
  const shared = url(page).pathname + url(page).search;
  await context.close();

  const link = await boot({ width: 1280, height: 800, path: shared.replace("e=e1", "e=e4") });
  await link.page.waitForSelector('[data-desk-layer][data-pane-level="1"]', { timeout: 8000 });
  check("a shared link opens that event in the pane", (await paneTitle(link.page)).trim() === "Event number 4");
  await link.context.close();
}

// ─── 4. Each column scrolls on its own ──────────────────────────────────────

{
  const { context, page } = await boot({ width: 1440, height: 900 });
  const moved = await page.evaluate(async () => {
    const list = document.querySelector("[data-desk-list]");
    list.scrollTop = 700;
    await new Promise((r) => setTimeout(r, 200));
    return {
      list: list.scrollTop,
      page: window.scrollY,
      docH: document.documentElement.scrollHeight,
      inner: innerHeight,
      band: document.querySelector("[data-desk-band]").getBoundingClientRect().top - list.getBoundingClientRect().top,
    };
  });
  check("the list scrolls inside its column", moved.list > 300 && moved.page === 0, JSON.stringify(moved));
  check("the date rail stays put while it does", Math.abs(moved.band) < 1, `${moved.band}`);
  check("and the page behind it never moves", moved.docH <= moved.inner + 1);
  await context.close();
}

// ─── 5. No sideways scroll, at any width ────────────────────────────────────

for (const width of [1023, 1024, 1280, 1440, 1920, 2560]) {
  const { context, page } = await boot({ width, height: 900 });
  if (width >= 1024) await openCard(page, 2);
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - innerWidth,
    body: document.body.scrollWidth - innerWidth,
    list: (() => { const l = document.querySelector("[data-desk-list]"); return l ? l.scrollWidth - l.clientWidth : 0; })(),
  }));
  check(`no horizontal scroll at ${width}px`, overflow.doc <= 0 && overflow.body <= 0 && overflow.list <= 0, JSON.stringify(overflow));
  if (width === 1920 || width === 1440 || width === 1023) await shot(page, `desktop-${width}`);
  await context.close();
}

// ─── 6. Under the breakpoint, and on touch, nothing is different ────────────

async function phoneBehaviour(label, opts) {
  const { context, page } = await boot(opts);
  check(`${label}: there is no detail pane`, (await count(page, "[data-desk-pane]")) === 0);
  const facts = await page.evaluate(() => ({
    scrolls: document.documentElement.scrollHeight > innerHeight + 50,
    columns: getComputedStyle(document.querySelector(".stagger-animation")).gridTemplateColumns.split(/\s+/).length,
    marked: document.querySelectorAll("[aria-current]").length,
    keys: !!document.querySelector('button[aria-label="Keyboard shortcuts"]'),
    overflowY: getComputedStyle(document.querySelector(".min-h-screen")).overflowY,
  }));
  check(`${label}: the page is still one scrolling document`, facts.scrolls && facts.overflowY === "visible", JSON.stringify(facts));
  check(`${label}: no desktop-only controls`, !facts.keys && facts.marked === 0);
  await q(page, "[data-event-card]").nth(2).click();
  await page.waitForSelector('[role="dialog"]', { timeout: 6000 });
  await sleep(700);
  const sheet = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    const r = d.getBoundingClientRect();
    return { bottomAligned: Math.abs(r.bottom - innerHeight) < 120, handle: !!d.querySelector(".rounded-full"), vw: innerWidth, w: r.width };
  });
  check(`${label}: a card opens the bottom sheet`, sheet.bottomAligned, JSON.stringify(sheet));
  check(`${label}: and the address is left alone`, url(page).searchParams.get("e") === null && url(page).search === "", url(page).search);
  check(`${label}: no key shortcut fires (J does nothing here)`, await (async () => {
    await page.keyboard.press("Escape");
    await sleep(600);
    const before = await focusedCard(page);
    await page.keyboard.press("j");
    return (await focusedCard(page)) === before;
  })());
  await context.close();
  return facts;
}
const narrow = await phoneBehaviour("at 1023px with a mouse", { width: 1023, height: 800 });
check("at 1023px the list is the one column it always was", narrow.columns === 1, `${narrow.columns}`);
const touch = await phoneBehaviour("a touch screen at 1280px", { width: 1280, height: 800, touch: true });
check("a touch screen at 1280px keeps its two columns", touch.columns === 2, `${touch.columns}`);
await phoneBehaviour("an iPhone", { phone: true });

// ─── Done ───────────────────────────────────────────────────────────────────

check("no page error anywhere", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(`  (refused outside hosts: ${[...new Set(outside)].join(", ") || "none"})`);

await browser.close();
shutdown();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
