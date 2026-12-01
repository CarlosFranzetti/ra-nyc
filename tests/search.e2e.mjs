/**
 * End-to-end checks for event search.
 *
 * Run with:  npm run test:search
 *
 * Stubs `/api/search` rather than RA, so this covers the sheet, the debounce,
 * the sectioning and the jump-to-day behaviour. The server-side matching and
 * ordering are asserted separately against the compiled resolver, since those
 * are pure functions over a payload and don't need a browser.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright-core";

const PORT = Number(process.env.E2E_PORT ?? 5189);
const BASE = `http://127.0.0.1:${PORT}`;

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), ".cache", "ms-playwright"),
    join(homedir(), "Library", "Caches", "ms-playwright"),
  ].filter(Boolean);
  const binaries = [
    ["chrome-linux", "chrome"],
    // Newer Playwright builds unpack to `chrome-linux64`; the cloud container
    // moved to one and every suite stopped finding its browser.
    ["chrome-linux64", "chrome"],
    ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
    ["chrome-win", "chrome.exe"],
  ];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root).filter((d) => d.startsWith("chromium"))) {
      for (const parts of binaries) {
        const candidate = join(root, entry, ...parts);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error("No Chromium found. Run `npx playwright install chromium`.");
}

const ev = (id, title, date, venue, artists) => ({
  id,
  title,
  date: `${date}T00:00:00.000`,
  startTime: `${date}T22:00:00.000`,
  endTime: null,
  url: `https://ra.co/events/${id}`,
  imageUrl: "https://images.ra.co/x.jpg",
  venue: { name: venue, area: "New York" },
  artists: artists.map((name, i) => ({ id: `${id}-${i}`, name })),
  attending: 50,
  isPick: false,
  pickBlurb: null,
});

const TODAY = new Date().toISOString().slice(0, 10);
const FUTURE = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
const PAST = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);

const RESULTS = {
  q: "lakuti",
  upcoming: [ev("u1", "Lakuti & Tama Sumo", FUTURE, "Nowadays", ["Lakuti"])],
  past: [ev("p1", "Uzuri Nights", PAST, "Bossa Nova Civic Club", ["Lakuti"])],
  truncated: false,
};
const EMPTY = { q: "zzzz", upcoming: [], past: [], truncated: false };

const server = spawn("npx", ["vite", "--port", String(PORT), "--host", "127.0.0.1"], {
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

for (let attempt = 0; ; attempt += 1) {
  try {
    await fetch(BASE);
    break;
  } catch {
    if (attempt > 60) throw new Error("Dev server never came up");
    await new Promise((r) => setTimeout(r, 250));
  }
}

const browser = await chromium.launch({ executablePath: findChromium() });
const context = await browser.newContext({
  ...devices["iPhone 13"],
  hasTouch: true,
  isMobile: true,
});
const page = await context.newPage();
page.on("pageerror", (error) => console.log("PAGEERROR:", error.message));

// Stand in for Vercel's analytics script, which is not loaded here and would
// not be worth waiting on if it were. `track()` calls `window.va("event", ...)`
// and nothing else, so recording that is recording exactly what this app sends.
await page.addInitScript(() => {
  window.__events = [];
  window.va = (kind, payload) => {
    window.__events.push({ kind, payload });
  };
});
// And keep the real one out. "Which is not loaded here" was true only while
// the sandbox could not reach Vercel's script host. The day it could, the real
// script loaded, replaced `window.va` with its own, and the four checks that
// count outbound taps went red with nothing wrong in the app: the taps were
// being counted, just not by the stand-in. A suite must not depend on what
// the network happens to allow.
await page.route("**/va.vercel-scripts.com/**", (route) => route.abort());
await page.route("**/_vercel/insights/**", (route) => route.abort());

let searchCalls = 0;
await page.route("**/api/events*", (route) =>
  route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      date: TODAY,
      events: [ev("d1", "Tonight Only", TODAY, "Jupiter Disco", ["Someone"])],
      count: 1,
    }),
  }),
);
await page.route("**/api/search*", (route) => {
  searchCalls += 1;
  const q = new URL(route.request().url()).searchParams.get("q") ?? "";
  route.fulfill({
    contentType: "application/json",
    // The two `older` shapes are keyed off the query rather than a flag the
    // test flips, so each is a distinct cache entry and neither answer can be
    // served from the other's.
    body: JSON.stringify(
      q === "lakuti older"
        ? { ...RESULTS, truncated: true, older: { days: 12, oldest: "2023-03-18" } }
        : q === "lakuti once"
          ? { ...RESULTS, truncated: true, older: { days: 1, oldest: "2024-11-02" } }
          : q === "lakuti none"
            ? { ...RESULTS, truncated: true, older: null }
            : q === "lakuti zero"
              ? { ...RESULTS, truncated: true, older: { days: 0, oldest: null } }
              : q.startsWith("lakuti")
                ? RESULTS
                : EMPTY,
    ),
  });
});
await page.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Tonight Only", { timeout: 20000 });
await page.waitForTimeout(900);

// ── the entry point
const searchBtn = page.locator('button[aria-label="Search events"]');
check("search button is in the header", (await searchBtn.count()) === 1);

const order = await page.evaluate(() => {
  const search = document.querySelector('button[aria-label="Search events"]');
  const cal = document.querySelector('button[aria-label*="alendar"], button[aria-label="Customize"]');
  if (!search || !cal) return null;
  return search.getBoundingClientRect().left < cal.getBoundingClientRect().left;
});
check("search sits to the left of the calendar", order === true);

await searchBtn.click();
await page.waitForSelector('input[aria-label="Search events"]', { timeout: 8000 });
const input = page.locator('input[aria-label="Search events"]');
check("search sheet opens with a field", await input.isVisible());
// Opening search used to show a sentence about minimum query length, which is
// a screenful of nothing at the exact moment the panel is at its shortest —
// the keyboard is up and there are two rows to spend. It now opens onto the
// night already being browsed, so there is something to tap before you type.
check(
  "opens onto tonight's listings rather than an instruction",
  (await page.locator('[role="dialog"]').locator("text=Tonight Only").count()) > 0 &&
    (await page.locator("text=Type at least").count()) === 0,
);

// ── the field has to survive the software keyboard
//
// A phone has two viewports. The **layout** viewport is what `position: fixed`
// and even `100dvh` are measured against, and on iOS it does not shrink when
// the keyboard opens — the keyboard simply covers its bottom.
//
// This was a bottom sheet, and two rounds went into arithmetic for keeping its
// *lower* edge above a rising keyboard. The panel is now anchored to the top of
// the visual viewport instead, which removes the race rather than winning it:
// a field pinned to the top of what you can see cannot be covered by something
// that comes up from the bottom. The checks below are unchanged because they
// always asserted the outcome rather than the mechanism.
//
// Chromium here has no software keyboard, so what is checked is the mechanism
// rather than iOS: `--vvh` and `--kb` are the two numbers `useViewportVars`
// publishes from `visualViewport`, and setting them by hand is exactly what a
// keyboard opening does. If the sheet does not move for these, it will not
// move for a real one either. **The iOS behaviour itself is not covered by any
// test in this repo** — it cannot be from here.
{
  const sheet = () =>
    page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const field = document.querySelector('input[aria-label="Search events"]');
      if (!dialog || !field) return null;
      const box = dialog.getBoundingClientRect();
      const input = field.getBoundingClientRect();
      // Everything read in one pass, from the page, at the same instant.
      // Comparing a height captured here against a window measurement taken
      // from the test process is how an eleven-pixel disagreement appears out
      // of nowhere and costs twenty minutes.
      return {
        window: window.innerHeight,
        gapBelow: Math.round(window.innerHeight - box.bottom),
        height: Math.round(box.height),
        fieldTop: Math.round(input.top),
        fieldBottom: Math.round(input.bottom),
        kb: parseInt(getComputedStyle(document.documentElement).getPropertyValue("--kb")) || 0,
      };
    });

  const closed = await sheet();

  // A keyboard covering the bottom 45% of the window, which is about right for
  // an iPhone in portrait.
  await page.evaluate(() => {
    const root = document.documentElement;
    const kb = Math.round(window.innerHeight * 0.45);
    root.style.setProperty("--kb", `${kb}px`);
    root.style.setProperty("--vvh", `${window.innerHeight - kb}px`);
  });
  // Wait for vaul to finish easing rather than guessing at a duration.
  // Changing the height re-runs its transform animation, and measuring
  // mid-ease reports the sheet a few pixels low — a drifting, non-integer few,
  // which is the tell that it is an animation and not an offset. The first
  // version of this check used a flat 300ms and failed by 7px, then 9px, then
  // 8.65px.
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const t = getComputedStyle(dialog).transform;
    if (t === "none") return true;
    const ty = Number(t.split(",").pop()?.replace(")", "") ?? "0");
    return Math.abs(ty) < 0.5;
  }, { timeout: 5000 });
  const open = await sheet();

  check("the panel ends exactly where the keyboard begins",
    open !== null && Math.abs(open.gapBelow - open.kb) <= 1,
    open ? `${open.gapBelow}px above the bottom, keyboard is ${open.kb}px` : "no sheet");

  check("and fills the space left rather than staying full height",
    closed !== null && open !== null && open.height < closed.height,
    closed && open ? `${closed.height} → ${open.height}` : "no sheet");

  // The whole point: the field a keyboard exists to type into must be visible
  // with it open. Both bounds, because there are two ways to fail. Lifting
  // without shrinking overshoots and pushes the field off the *top* — a
  // sabotage run put it at -173 while a lower-bound-only check still passed,
  // which is a check that would have blessed a different broken layout.
  check("so the field sits in the visible band, above the keyboard",
    open !== null && open.fieldTop >= 0 && open.fieldBottom <= open.window - open.kb,
    open
      ? `field occupies ${open.fieldTop}–${open.fieldBottom}, visible band is 0–${open.window - open.kb}`
      : "no sheet");

  // And the point of opening onto the listings: with the keyboard up and
  // nothing typed, there is a tappable row in the band that is left. A panel
  // whose entire visible area is the field it contains is a panel that has
  // nothing to show for the space it took.
  const firstRow = await page.evaluate(() => {
    const card = document.querySelector('[role="dialog"] article');
    if (!card) return null;
    const box = card.getBoundingClientRect();
    const kb = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--kb"),
    );
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), band: window.innerHeight - kb };
  });
  check(
    "a result is on screen above the keyboard before anything is typed",
    firstRow !== null && firstRow.top >= 0 && firstRow.bottom <= firstRow.band,
    firstRow
      ? `row occupies ${firstRow.top}–${firstRow.bottom}, visible band is 0–${firstRow.band}`
      : "no row",
  );

  await page.evaluate(() => {
    document.documentElement.style.removeProperty("--kb");
    document.documentElement.style.removeProperty("--vvh");
  });
  await page.waitForTimeout(250);
}

// ── debounce: one request for a burst of keystrokes
searchCalls = 0;
await input.type("lakuti", { delay: 40 });
await page.waitForSelector("text=Lakuti & Tama Sumo", { timeout: 8000 });
await page.waitForTimeout(600);
check("typing is debounced into one request", searchCalls === 1, `${searchCalls} calls`);

// ── sectioning and order
check("upcoming section is present", await page.locator("text=Upcoming · 1").isVisible());
check("past section is present", await page.locator("text=Past · 1").isVisible());
const sectionOrder = await page.evaluate(() => {
  const heads = [...document.querySelectorAll("h3")].map((h) => h.textContent ?? "");
  const up = heads.findIndex((t) => t.startsWith("Upcoming"));
  const past = heads.findIndex((t) => t.startsWith("Past"));
  return up !== -1 && past !== -1 && up < past;
});
check("upcoming is listed before past", sectionOrder);

// The reported bug: the sheet ended after one clipped card, with the dimmed
// listings page showing through the overlay below it. Two things have to hold —
// the sheet fills the viewport, and the first result is fully inside the
// scroller rather than cut off by it.
const geometry = await page.evaluate(() => {
  const sheet = document.querySelector('[role="dialog"]');
  const scroller = sheet?.querySelector("div.overflow-y-auto");
  const card = sheet?.querySelector("article");
  if (!sheet || !scroller || !card) return null;
  const s = sheet.getBoundingClientRect();
  const sc = scroller.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  return {
    sheetFraction: s.height / window.innerHeight,
    scrollerHeight: Math.round(sc.height),
    cardHeight: Math.round(c.height),
    cardFullyInside: c.bottom <= sc.bottom + 1,
  };
});
check("search sheet fills most of the viewport",
  geometry !== null && geometry.sheetFraction > 0.75,
  geometry ? `${Math.round(geometry.sheetFraction * 100)}% of viewport` : "no sheet");
check("the scroller is taller than a single result",
  geometry !== null && geometry.scrollerHeight > geometry.cardHeight,
  geometry ? `scroller ${geometry.scrollerHeight}px vs card ${geometry.cardHeight}px` : "");
check("the first result is not clipped",
  geometry !== null && geometry.cardFullyInside);
const dayLabel = new Date(`${FUTURE}T12:00:00Z`).toLocaleDateString("en-US", {
  weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
});
check("results carry a date, unlike day listings",
  (await page.locator(`[role="dialog"] >> text=${dayLabel}`).count()) > 0, dayLabel);

// ── the empty case must not look like a failure
await input.fill("");
await input.type("zzzz", { delay: 30 });
await page.waitForSelector("text=No events found", { timeout: 8000 });
check("empty results say so plainly", true);

// ── the footer says what was searched beyond the recent band
//
// The index keeps nights older than four months only once someone has browsed
// or searched them, so the server reports how many there are. The footer says
// so when there are some, and says nothing new when there are none or when the
// server has no database. `truncated` is on in every stub because the footer
// has always been the "this answer is partial" line and the existing sentence
// must survive beside the new one.
const footerText = async () =>
  (await page.locator("p", { hasText: "Searching the next six weeks" }).count()) +
    (await page.locator("p", { hasText: "older night" }).count()) >
  0
    ? await page.evaluate(() =>
        [...document.querySelectorAll('[role="dialog"] p')]
          .map((p) => p.textContent ?? "")
          .filter((t) => t.startsWith("Searching the next") || t.startsWith("Also searched"))
          .join(" | "),
      )
    : "";
await input.fill("lakuti older");
await page.waitForSelector("text=Also searched", { timeout: 8000 });
const olderFooter = await footerText();
check(
  "the footer counts the older nights searched and how far back they go",
  olderFooter.includes("12 older nights") && olderFooter.includes("Mar 2023"),
  olderFooter,
);
check(
  "and keeps the sentence about the recent band",
  olderFooter.includes("Searching the next six weeks and the last four months."),
  olderFooter,
);
await input.fill("lakuti once");
await page.waitForSelector("text=Also searched 1 older night", { timeout: 8000 });
check("one older night is singular", (await footerText()).includes("1 older night you have"), await footerText());
await input.fill("lakuti none");
await page.waitForSelector("text=Searching the next six weeks", { timeout: 8000 });
await page.waitForFunction(() => !document.body.textContent?.includes("Also searched"), null, { timeout: 8000 });
check(
  "with no older band the footer is what it always was",
  (await footerText()) === "Searching the next six weeks and the last four months.",
  await footerText(),
);
await input.fill("lakuti zero");
await page.waitForSelector("text=Searching the next six weeks", { timeout: 8000 });
check(
  "and zero older nights adds nothing",
  !(await footerText()).includes("older"),
  await footerText(),
);

// ── the query outlives the panel
//
// Closing search is usually "let me look at that one", not "I am done
// searching", so coming back should land on the last thing you looked for
// rather than on an empty box you have to retype. The old sheet reset to empty
// on every open.
await input.fill("");
await input.type("lakuti", { delay: 30 });
await page.waitForSelector("text=Lakuti & Tama Sumo", { timeout: 8000 });
await page.locator('[role="dialog"] >> text=Cancel').click();
await page.waitForTimeout(400);
await searchBtn.click();
await page.waitForSelector('input[aria-label="Search events"]', { timeout: 8000 });
await page.waitForTimeout(400);
const reopened = page.locator('input[aria-label="Search events"]');
check(
  "reopening search keeps the last query, results and all",
  (await reopened.inputValue()) === "lakuti" &&
    (await page.locator("text=Lakuti & Tama Sumo").count()) > 0,
  await reopened.inputValue(),
);
// Selected rather than left with a caret at the end, so the next thing typed
// replaces the old query instead of appending to it.
check(
  "and selects it, so typing starts a new search",
  await page.evaluate(() => {
    const field = document.querySelector('input[aria-label="Search events"]');
    return Boolean(field) && field.selectionStart === 0 &&
      field.selectionEnd === field.value.length && field.value.length > 0;
  }),
);

// ── picking a result jumps to that night and opens it
await reopened.fill("");
await reopened.type("lakuti", { delay: 30 });
await page.waitForSelector("text=Lakuti & Tama Sumo", { timeout: 8000 });
await page.locator("text=Lakuti & Tama Sumo").first().click();
await page.waitForTimeout(900);

check("search sheet closes on pick",
  (await page.locator('input[aria-label="Search events"]').count()) === 0);
const detailsOpen = await page.locator('[role="dialog"]').count();
check("the event opens", detailsOpen > 0);
// Read off the date rail's selected chip, not off the header caption.
//
// The caption used to be the only place the date appeared, so matching its
// text was a fine proxy. It now alternates with the night's event count on a
// timer, which makes "is the date on screen" a coin flip — this check failed
// about half the time it ran, for a reason that had nothing to do with search.
// The selected chip is the actual state being asserted anyway: it is what
// "the listings jumped" means.
const target = new Date(`${FUTURE}T12:00:00Z`);
const wantDay = String(target.getUTCDate());
const wantMonth = target
  .toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })
  .toUpperCase();
const chip = await page.evaluate(
  () => document.querySelector("[data-selected='true']")?.textContent ?? "",
);
check(
  "listings jumped to the event's night",
  chip.includes(wantDay) && chip.toUpperCase().includes(wantMonth),
  `rail is on "${chip}", wanted ${wantDay} ${wantMonth}`,
);

// ── venue map
// The venue sheet reads the checked-in file of verified venues first and only
// asks the geocoder about one the file does not know. The real file must not
// leak into the suite (it changes whenever a venue is re-placed), so it is
// stubbed, with the one venue this section opens.
await page.route("**/places/venues.json", (route) =>
  route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      source: "stub",
      licence: "ODbL",
      fetched: "2026-11-30",
      items: [
        {
          id: null,
          name: "Nowadays",
          lat: 40.7108,
          lng: -73.9229,
          address: "Nowadays, Troutman Street, Queens, New York",
          source: "ra-address",
        },
      ],
    }),
  }),
);
let venueLookups = 0;
await page.route("**/api/venue*", (route) => {
  venueLookups += 1;
  return route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      name: "Nowadays",
      lat: 40.7108,
      lon: -73.9229,
      label: "Nowadays, Troutman Street, Queens, New York",
      // `address` is what the sheet renders; `label` is the geocoder's raw
      // match and is kept separately so the response can say which of the two
      // sources answered. A stub with only `label` shows no address at all.
      address: "Nowadays, Troutman Street, Queens, New York",
      addressSource: "geocoder",
      mapsUrl: "https://maps.apple.com/?q=Nowadays&ll=40.7108,-73.9229",
    }),
  });
});
// A 1x1 transparent PNG stands in for every tile, so the mosaic's geometry is
// exercised without reaching the tile server.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
let tileRequests = 0;
let cartoRequests = 0;
await page.route("**/basemaps.cartocdn.com/**", (route) => {
  cartoRequests += 1;
  route.abort();
});
await page.route("**/tile.openstreetmap.org/**", (route) => {
  tileRequests += 1;
  route.fulfill({ contentType: "image/png", body: PIXEL });
});

const venueButton = page.locator('[role="dialog"] button:has-text("Nowadays")').first();
check("the venue name is tappable in the event sheet", (await venueButton.count()) > 0);
await venueButton.click();
await page.waitForSelector('[role="img"][aria-label*="Map of"]', { timeout: 8000 });
check("tapping a venue opens a map", true);

// The mosaic can't be laid out until ResizeObserver has reported the
// container's width, which is a frame or two after it mounts.
await page.waitForFunction(
  () => (document.querySelector('[role="img"][aria-label*="Map of"]')?.querySelectorAll("img").length ?? 0) > 0,
  { timeout: 8000 },
);

// The map used to be an OSM iframe, inverted by CSS into a photographic
// negative. It is now a mosaic of coloured tiles composed here — which means
// the geometry is ours, and worth asserting.
const map = await page.evaluate(() => {
  const box = document.querySelector('[role="img"][aria-label*="Map of"]');
  if (!box) return null;
  const rect = box.getBoundingClientRect();
  const imgs = [...box.querySelectorAll("img")];
  const spans = imgs.map((i) => {
    const r = i.getBoundingClientRect();
    return { left: r.left - rect.left, top: r.top - rect.top, right: r.right - rect.left, bottom: r.bottom - rect.top };
  });
  return {
    tiles: imgs.length,
    filter: getComputedStyle(box).filter,
    // Tiles have to cover the container in both axes, or the map has gaps.
    coversLeft: spans.some((s) => s.left <= 0),
    coversRight: spans.some((s) => s.right >= rect.width),
    coversTop: spans.some((s) => s.top <= 0),
    coversBottom: spans.some((s) => s.bottom >= rect.height),
    hasPin: Boolean(box.querySelector("svg.fill-venue, .fill-venue")),
    // Tiles must be drawn at exactly the size they are positioned on. The
    // spacing scale here is multiplied by the density preference, so a
    // Tailwind size class silently draws a 266px tile on a 256px grid.
    sizes: [...new Set(imgs.map((i) => `${Math.round(i.getBoundingClientRect().width)}x${Math.round(i.getBoundingClientRect().height)}`))],
    // Adjacent tiles must abut, not overlap.
    overlap: spans.some((a) =>
      spans.some((b) => a !== b && a.top === b.top && b.left > a.left && b.left < a.right - 0.5),
    ),
  };
});

check("the map is built from tiles, not an iframe", map !== null && map.tiles > 0,
  map ? `${map.tiles} tiles, ${tileRequests} requests` : "no map");
check("the tiles cover the whole frame",
  map !== null && map.coversLeft && map.coversRight && map.coversTop && map.coversBottom);
check("the tiles are shown in colour, not inverted",
  map !== null && (map.filter === "none" || map.filter === ""), map?.filter);
check("the venue is pinned", map !== null && map.hasPin);
check("tiles are drawn at exactly the size they are placed on",
  map !== null && map.sizes.length === 1 && map.sizes[0] === "256x256", map?.sizes.join(" "));
check("adjacent tiles abut rather than overlap", map !== null && map.overlap === false);

check("there is a way out to the platform's map app",
  (await page.locator('a[aria-label="Show on maps"]').count()) > 0);

// Uber, Lyft, then maps. The order is the order people decide in — hail
// something, and fall back to a map only if you are walking or still working
// out where the place is.
const rideOrder = await page.evaluate(() =>
  [...document.querySelectorAll('[role="dialog"] a[aria-label]')]
    .map((a) => a.getAttribute("aria-label"))
    .filter((l) => /Uber|Lyft|maps/i.test(l ?? ""))
    .map((l) => (/Uber/.test(l) ? "uber" : /Lyft/.test(l) ? "lyft" : "maps")),
);
check("the ways to get there are ordered Uber, Lyft, maps",
  rideOrder.join(",") === "uber,lyft,maps", rideOrder.join(",") || "none");

// ── the outbound links are counted, and carry nothing they should not
//
// Every one of these leaves the app, so a tap is the last thing that can be
// measured. The risk worth testing is not that the count is missing — it is
// that the payload carries something it should not: the ride links have the
// venue's coordinates in their query string, and sending the whole URL would
// put a location in an analytics event.
const tapped = async (selector) => {
  await page.evaluate(() => { window.__events = []; });
  await page.locator(selector).first().click({ modifiers: [] }).catch(() => {});
  await page.waitForTimeout(200);
  return page.evaluate(() => window.__events ?? []);
};

const uberEvents = await tapped('a[aria-label^="Get an Uber"]');
check("tapping Uber is counted",
  uberEvents.some((e) => e.kind === "event" && e.payload?.name === "uber"),
  JSON.stringify(uberEvents.map((e) => e.payload?.name)));
const uberEvent = uberEvents.find((e) => e.payload?.name === "uber");
// The venue sheet was opened from the picked search result, so this is that
// result's room rather than tonight's listing.
check("and the event names the venue",
  uberEvent?.payload?.data?.venue === "Nowadays",
  JSON.stringify(uberEvent?.payload?.data));
const lyftEvents = await tapped('a[aria-label^="Get a Lyft"]');
check("tapping Lyft is counted",
  lyftEvents.some((e) => e.payload?.name === "lyft"),
  JSON.stringify(lyftEvents.map((e) => e.payload?.name)));

const mapEvents = await tapped('a[aria-label="Show on maps"]');
check("tapping maps is counted",
  mapEvents.some((e) => e.payload?.name === "maps"),
  JSON.stringify(mapEvents.map((e) => e.payload?.name)));

// Every event, not just the Uber one.
//
// The first version of this checked only the Uber payload, and a sabotage run
// proved that was worth nothing: leaking the whole Lyft URL — coordinates and
// all — into its event went completely undetected while this still passed.
// The rule is about what the app sends, so it has to be checked over
// everything the app sent.
const allPayloads = JSON.stringify(
  [...uberEvents, ...lyftEvents, ...mapEvents].map((e) => e.payload?.data ?? {}),
);
check("and no outbound event carries a URL or a coordinate",
  allPayloads.match(/40\.7|-73\.|https?:/) === null,
  allPayloads);

// Getting there is the next thing you do after finding out where it is.
const uber = page.locator('a[aria-label^="Get an Uber"]');
check("an Uber can be hailed to the venue", (await uber.count()) > 0);
const uberHref = (await uber.first().getAttribute("href")) ?? "";
check("the Uber link carries the venue as the destination",
  uberHref.includes("m.uber.com/ul/") &&
    uberHref.includes("dropoff%5Blatitude%5D=40.7108") &&
    uberHref.includes("Nowadays"),
  uberHref.slice(0, 90));
const lyft = page.locator('a[aria-label^="Get a Lyft"]');
check("a Lyft can be hailed to the venue", (await lyft.count()) > 0);
const lyftHref = (await lyft.first().getAttribute("href")) ?? "";
check("the Lyft link carries the venue as the destination",
  lyftHref.startsWith("https://lyft.com/ride?") &&
    lyftHref.includes("destination%5Blatitude%5D=40.7108") &&
    lyftHref.includes("destination%5Blongitude%5D=-73.9229"),
  lyftHref.slice(0, 90));

// The address is a bold span inside the line rather than the whole line,
// because the distance shares that line and must NOT be bold — it is a
// qualifier on the address, not a second fact.
check("the address is set in bold",
  await page
    .locator('[role="dialog"] span:has-text("Troutman Street")')
    .first()
    .evaluate((el) => Number(getComputedStyle(el).fontWeight) >= 600),
);
check("and is not the same colour as the venue name above it",
  await page.evaluate(() => {
    // Found from the address outwards, not from the first dialog inwards: the
    // venue sheet is stacked over the still-open event sheet, so
    // querySelector('[role="dialog"]') returns the event underneath it.
    const address = [...document.querySelectorAll('[role="dialog"] span')].find(
      (el) => el.textContent?.includes("Troutman Street") && el.children.length === 0,
    );
    const dialog = address?.closest('[role="dialog"]');
    const name = dialog?.querySelector("[class*='text-venue']");
    if (!name || !address) return false;
    return getComputedStyle(name).color !== getComputedStyle(address).color;
  }),
);

// It used to be asked every time, by name, which is how cars were sent to a
// wildlife refuge and a subway station that shared a venue's name.
check("a venue in the verified file is not sent to the geocoder", venueLookups === 0, `${venueLookups} lookups`);

check("the map's source is credited",
  (await page.locator("text=OpenStreetMap contributors").count()) > 0);
// CARTO's keyless tiles turned into a watermark; nothing here may ask for one.
check("no tile is requested from CARTO", cartoRequests === 0, `${cartoRequests} requests`);

// ---------------------------------------------------------------------------
// The search screen, round four: keeps its results while the next load, one
// clear control, close matches under a divider, DJ and venue rows, "Search
// further back" only on a press, and a no-results state that helps.
//
// Run twice, on the phone and on the desktop card, from a fresh context each
// time so neither inherits the other's recent searches or cache. Everything
// outside is stubbed.
// ---------------------------------------------------------------------------
const SHOTS = process.env.SHOTS;
const evA = (id, title, date, venue, artists) => ({
  ...ev(id, title, date, venue, []),
  artists: artists.map(([aid, name]) => ({ id: aid, name })),
});
const R = (back, next) => ({ back, more: next !== null, next });

function answer(q, back) {
  const range = (b, n) => ({ range: R(b, n), truncated: false });
  if (q === "ta") return { q, ...range(30, 120), upcoming: [ev("s1", "Tama Sumo Night", FUTURE, "Nowadays", ["Tama"])], past: [] };
  if (q === "tam") return { q, ...range(30, 120), upcoming: [ev("s2", "Tam Tam Reunion", FUTURE, "Nowadays", ["Tama"])], past: [] };
  if (q === "theo") {
    return {
      q,
      ...range(30, 120),
      upcoming: [
        evA("t1", "Theo Parrish All Day", FUTURE, "Nowadays", [["900", "Theo Parrish"]]),
        evA("t2", "Presented by Theo Parrish", FUTURE, "Nowadays", [["900", "Theo Parrish"], ["5", "Someone"]]),
        evA("t4", "Paris Cafe NYE27", FUTURE, "Paris Cafe", []),
      ],
      past: [evA("t3", "A Quiet Night", PAST, "Theo's Room", [["901", "Theo Parrish"]])],
    };
  }
  if (q === "thoe parish") {
    return {
      q,
      ...range(30, 120),
      upcoming: [evA("f1", "Paris Cafe NYE27", FUTURE, "Paris Cafe", [])],
      past: [evA("f2", "Theo Parrish All Day", PAST, "Nowadays", [["900", "Theo Parrish"]])],
    };
  }
  if (q === "backme") {
    const old = ev("b1", "Old Night Thirty", PAST, "Nowadays", ["Backme"]);
    return back === 120
      ? { q, ...range(120, 210), upcoming: [], past: [old, ev("b2", "Older Night Backme 120", PAST, "Nowadays", ["Backme"])] }
      : { q, ...range(30, 120), upcoming: [], past: [old] };
  }
  return { q, ...range(back, back === 30 ? 120 : 210), upcoming: [], past: [] };
}

for (const [label, contextOptions] of [
  ["phone", { ...devices["iPhone 13"], hasTouch: true, isMobile: true }],
  ["desktop", { viewport: { width: 1440, height: 900 } }],
]) {
  const ctx = await browser.newContext(contextOptions);
  const p = await ctx.newPage();
  const tag = (name) => `${name} (${label})`;
  const log = [];
  const held = [];
  let gate = false;
  await p.route("**/va.vercel-scripts.com/**", (route) => route.abort());
  await p.route("**/_vercel/insights/**", (route) => route.abort());
  await p.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await p.route("**/api/artist*", (route) => route.abort());
  await p.route("**/api/events*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ date: TODAY, events: [ev("d1", "Tonight Only", TODAY, "Jupiter Disco", ["Someone"])], count: 1 }),
    }),
  );
  await p.route("**/places/venues.json", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ source: "stub", licence: "ODbL", fetched: "2026-11-30", items: [] }) }),
  );
  await p.route("**/api/venue*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ name: "Theo's Room", lat: 40.71, lon: -73.92, label: "x", address: "1 Test St", addressSource: "geocoder", mapsUrl: "https://maps.apple.com/?q=x" }),
    }),
  );
  await p.route("**/api/search*", async (route) => {
    const url = new URL(route.request().url());
    const q = url.searchParams.get("q") ?? "";
    const back = Number(url.searchParams.get("back") ?? 30);
    log.push({ q, back: url.searchParams.get("back") });
    // Held until released, so the screen can be looked at mid-flight.
    if (gate && (q === "ta" || q === "tam")) await new Promise((r) => held.push(r));
    route.fulfill({ contentType: "application/json", body: JSON.stringify(answer(q, back)) }).catch(() => undefined);
  });
  const release = () => held.splice(0).forEach((fn) => fn());
  const shot = (name) => (SHOTS ? p.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }) : Promise.resolve());

  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("text=Tonight Only", { timeout: 20000 });
  await p.waitForTimeout(900);
  const dialog = p.locator('[role="dialog"][aria-label="Search events"]');
  const field = p.locator('input[aria-label="Search events"]');
  const openSearch = async () => {
    await p.locator('button[aria-label="Search events"]').first().click();
    await field.waitFor({ timeout: 8000 });
  };
  const opacityOf = (selector) =>
    p.evaluate((s) => {
      const node = document.querySelector(s);
      return node ? parseFloat(getComputedStyle(node).opacity) : null;
    }, selector);
  await openSearch();

  // 1. The first search of a visit: tonight's list must not vanish to a void.
  gate = true;
  await field.fill("ta");
  await p.waitForTimeout(800);
  check(tag("the first search keeps tonight's list on screen, dimmed, instead of emptying the panel"),
    (await dialog.locator("text=Tonight Only").count()) === 1 && (await opacityOf('[role="dialog"] [aria-busy="true"]')) < 0.9);
  check(tag("and shows that a search is out"), (await p.locator("[data-search-progress]").count()) === 1);
  release();
  await p.waitForSelector("text=Tama Sumo Night", { timeout: 8000 });

  // 2. A second search while the first answer is on screen.
  await field.fill("tam");
  await p.waitForTimeout(800);
  check(tag("results stay visible while the next ones load"),
    (await dialog.locator("text=Tama Sumo Night").count()) === 1);
  check(tag("dimmed, and not tappable as if they were the new ones"),
    (await opacityOf("[data-search-results]")) < 0.9 &&
      (await p.evaluate(() => getComputedStyle(document.querySelector("[data-search-results]")).pointerEvents)) === "none");
  check(tag("with a progress indicator"), (await p.locator("[data-search-progress]").count()) === 1);
  await shot("results-loading");
  release();
  await p.waitForSelector("text=Tam Tam Reunion", { timeout: 8000 });
  await p.waitForFunction(() => document.querySelectorAll("[data-search-progress]").length === 0);
  await p.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector("[data-search-results]")).opacity) === 1, null, { timeout: 3000 }).catch(() => undefined);
  check(tag("the new results replace them at full strength"), (await opacityOf("[data-search-results]")) === 1);
  gate = false;

  // 3. One clear control.
  const clears = p.locator('button[aria-label="Clear search"]');
  // `getComputedStyle(el, "::-webkit-search-cancel-button")` reports the input's
  // own style in Chromium, so it cannot tell. What can be asserted is that the
  // rule hiding the browser's button exists and is carried by this field's
  // class; the rendered result is looked at in the screenshots.
  const nativeHidden = await field.evaluate((el) => {
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (!rule.selectorText?.includes("::-webkit-search-cancel-button")) continue;
          const bare = rule.selectorText.replace("::-webkit-search-cancel-button", "");
          if (rule.style.display === "none" && el.matches(bare)) return true;
        }
      } catch {
        /* a cross-origin sheet */
      }
    }
    return false;
  });
  check(tag("exactly one clear control: ours, with the browser's own switched off"),
    (await clears.count()) === 1 && nativeHidden, `rule present: ${nativeHidden}`);
  const clearBox = await clears.boundingBox();
  check(tag("and it is 44px to hit"), clearBox !== null && clearBox.width >= 44 && clearBox.height >= 44,
    clearBox ? `${clearBox.width}x${clearBox.height}` : "none");

  // 4. Close matches, DJ and venue rows.
  await field.fill("theo");
  await p.waitForSelector("text=Theo Parrish All Day", { timeout: 8000 });
  const order = await p.evaluate(() => {
    const close = document.querySelector("[data-close-matches]");
    const exact = [...document.querySelectorAll('[role="dialog"] article')].filter((a) => !close?.contains(a));
    const exactTitles = exact.map((a) => a.innerText);
    const closeTitles = close ? [...close.querySelectorAll("article")].map((a) => a.innerText) : [];
    const lastExact = exact.at(-1);
    return {
      exactTitles,
      closeTitles,
      after: close && lastExact ? Boolean(lastExact.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
      heading: close?.querySelector("h3")?.textContent ?? null,
    };
  });
  check(tag("a result that matched only by forgiving the spelling sits under a Close matches divider"),
    order.closeTitles.length === 1 && order.closeTitles[0].includes("Paris Cafe") && /Close matches/.test(order.heading ?? ""),
    JSON.stringify(order.closeTitles));
  check(tag("and the exact results are above it, none of them marked as close"),
    order.after === true && order.exactTitles.length === 3 && order.exactTitles.every((t) => /Theo/.test(t)),
    JSON.stringify(order.exactTitles));

  const djs = await p.locator('[data-entity="DJ"]').allInnerTexts();
  const venues = await p.locator('[data-entity="Venue"]').allInnerTexts();
  // The fixture has two ids for one "Theo Parrish": two rows reading the same
  // name was one answer shown twice (seen in the first screenshots), so they
  // are one row, counting every result it appears in.
  check(tag("DJ rows appear above the events, one row per name, counting every result"),
    djs.length === 1 && djs[0].includes("Theo Parrish") && djs[0].includes("3 results"),
    JSON.stringify(djs));
  check(tag("a venue the query names gets a row"),
    venues.length === 1 && venues[0].includes("Theo's Room"), JSON.stringify(venues));
  const rowsAbove = await p.evaluate(() => {
    const row = document.querySelector("[data-entity]");
    const card = document.querySelector('[role="dialog"] article');
    return Boolean(row && card && row.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  check(tag("and they come before the first event"), rowsAbove);
  const rowBox = await p.locator('[data-entity="DJ"]').first().boundingBox();
  check(tag("each row is at least 44px tall"), rowBox !== null && rowBox.height >= 44, rowBox ? String(rowBox.height) : "none");
  const calls = log.length;
  await shot("entities-and-close-matches");
  await p.locator('[data-close-matches]').scrollIntoViewIfNeeded();
  await shot("close-matches");
  await p.evaluate(() => document.querySelector('[role="dialog"] .overflow-y-auto')?.scrollTo({ top: 0 }));

  // Keyboard: arrow from the field into the results.
  await field.focus();
  await p.keyboard.press("ArrowDown");
  const focusedKind = await p.evaluate(() => document.activeElement?.getAttribute("data-entity") ?? null);
  check(tag("ArrowDown from the field lands on the first result row"), focusedKind === "DJ", String(focusedKind));
  await p.keyboard.press("ArrowUp");
  check(tag("and ArrowUp from there returns to the field"),
    await p.evaluate(() => document.activeElement?.tagName === "INPUT"));

  // Tapping a DJ opens the artist sheet.
  await p.locator('[data-entity="DJ"]').first().click();
  await p.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="Search events"]'), null, { timeout: 8000 });
  await p.waitForTimeout(600);
  const artistOpen = await p.evaluate(() =>
    [...document.querySelectorAll('[role="dialog"], [data-desk-pane]')].some((d) => d.innerText.includes("Theo Parrish")),
  );
  check(tag("tapping a DJ row opens that DJ's sheet"), artistOpen);
  check(tag("without a request for the row itself"), log.length === calls, `${log.length - calls} more search requests`);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(600);

  // Back in search the results are still there; tap the venue.
  await openSearch();
  check(tag("reopening search lands back on the same results"), (await p.locator("text=Theo Parrish All Day").count()) > 0);
  await p.locator('[data-entity="Venue"]').first().click();
  await p.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="Search events"]'), null, { timeout: 8000 });
  await p.waitForTimeout(700);
  const venueOpen = await p.evaluate(() =>
    [...document.querySelectorAll('[role="dialog"], [data-desk-pane]')].some((d) => d.innerText.includes("Theo's Room") && !d.innerText.includes("Close matches")),
  );
  check(tag("tapping a venue row opens that venue's sheet"), venueOpen);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(600);
  await openSearch();

  // A typo: the DJ it was reaching for is offered, the results are all "close".
  await field.fill("thoe parish");
  await p.waitForFunction(() => document.querySelectorAll('[role="dialog"] article').length === 2, null, { timeout: 8000 });
  const typo = await p.evaluate(() => ({
    close: document.querySelectorAll("[data-close-matches] article").length,
    all: document.querySelectorAll('[role="dialog"] article').length,
    dj: [...document.querySelectorAll('[data-entity="DJ"]')].map((n) => n.innerText),
  }));
  check(tag("a query that matched nothing exactly puts every result under Close matches"),
    typo.close === 2 && typo.all === 2, JSON.stringify(typo));
  check(tag("and still offers the DJ it was reaching for"), typo.dj.length === 1 && typo.dj[0].includes("Theo Parrish"));

  // 5. Further back, only on a press.
  await field.fill("backme");
  await p.waitForSelector("text=Old Night Thirty", { timeout: 8000 });
  const line = () => p.locator("[data-search-range]").innerText();
  const further = p.locator("[data-further-back]");
  check(tag("the range in use is a quiet line"), (await line()) === "Upcoming and the last 30 days", await line());
  const furtherText = await further.innerText();
  check(tag("the button says what it will cover"),
    /Search further back/.test(furtherText) && /to four months ago/.test(furtherText), furtherText.replace(/\n/g, " | "));
  const furtherBox = await further.boundingBox();
  check(tag("and is at least 44px tall"), furtherBox !== null && furtherBox.height >= 44, furtherBox ? String(furtherBox.height) : "none");
  check(tag("nothing has reached back before it is pressed"),
    log.filter((l) => l.back !== null).length === 0, JSON.stringify(log.filter((l) => l.back !== null)));
  await p.locator("[data-search-range]").scrollIntoViewIfNeeded();
  await shot("further-back");
  await further.click();
  await p.waitForSelector("text=Older Night Backme 120", { timeout: 8000 });
  check(tag("pressing it asks for back=120"), log.some((l) => l.q === "backme" && l.back === "120"), JSON.stringify(log.slice(-2)));
  check(tag("and the range line changes to match"), (await line()) === "Upcoming and the last four months", await line());
  check(tag("and offers the step after that"), /to seven months ago/.test(await further.innerText()));

  // The range belongs to one search.
  await field.fill("theo");
  await p.waitForSelector("text=Theo Parrish All Day", { timeout: 8000 });
  await field.fill("backme");
  await p.waitForSelector("text=Old Night Thirty", { timeout: 8000 });
  check(tag("changing the query puts the range back to the default"),
    (await line()) === "Upcoming and the last 30 days" && (await p.locator("text=Older Night Backme 120").count()) === 0, await line());

  // 6. Nothing found: say what was searched, and what could help.
  await field.fill("nothing here");
  await p.waitForSelector("[data-search-none]", { timeout: 8000 });
  const none = await p.locator("[data-search-none]").innerText();
  check(tag("no results names the query and the range searched"),
    none.includes("“nothing here”") && /last 30 days/.test(none), none.replace(/\n/g, " | ").slice(0, 160));
  check(tag("and offers to search further back"), (await p.locator("[data-search-none] [data-further-back]").count()) === 1);
  check(tag("and the recent searches"),
    (await p.locator("[data-search-none] [data-recent] button").count()) > 1);
  await shot("no-results");
  await p.locator("[data-search-none] [data-further-back]").click();
  await p.waitForFunction(() => /four months/.test(document.querySelector("[data-search-none]")?.innerText ?? ""), null, { timeout: 8000 });
  check(tag("pressing it there searches further and says so"),
    log.some((l) => l.q === "nothing here" && l.back === "120"));

  // Escape closes.
  await p.keyboard.press("Escape");
  await p.waitForTimeout(600);
  check(tag("Escape closes search"), (await dialog.count()) === 0);
  await ctx.close();
}

await browser.close();
shutdown();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
