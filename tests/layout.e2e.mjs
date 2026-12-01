/**
 * End-to-end checks for responsive layout and the preference axes.
 *
 * Run with:  npm run test:layout
 *
 * These are all things that only exist as computed style — a grid that has to
 * gain columns, a custom property built out of two others, a font that has to
 * actually apply. None of it can be asserted from the source, and all of it is
 * the kind of thing a stray Tailwind class silently undoes.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const PORT = Number(process.env.E2E_PORT ?? 5193);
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

const TODAY = new Date().toISOString().slice(0, 10);
const ev = (i) => ({
  id: `e${i}`,
  title: `Event number ${i}`,
  date: `${TODAY}T00:00:00.000`,
  startTime: `${TODAY}T22:00:00.000`,
  endTime: null,
  url: "https://ra.co/events/1",
  imageUrl: null,
  venue: { name: "Nowadays", area: "New York" },
  artists: [{ id: "a", name: "Objekt" }],
  attending: 50,
  isPick: false,
  pickBlurb: null,
});
const PAYLOAD = JSON.stringify({
  date: TODAY,
  events: Array.from({ length: 9 }, (_, i) => ev(i)),
  count: 9,
});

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

/** Loads the app at a viewport with preferences pre-seeded, and measures it. */
async function measure({ width, height, density = "default", textSize = "0", typography = "base", touch = false }) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
  const page = await context.newPage();
  await page.route("**/api/events*", (route) =>
    route.fulfill({ contentType: "application/json", body: PAYLOAD }),
  );
  await page.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await page.addInitScript(
    ([d, t, f]) =>
      localStorage.setItem(
        "ra-theme-settings",
        JSON.stringify({ colorTheme: "neon", layoutDensity: d, typography: f, textSize: t }),
      ),
    [density, textSize, typography],
  );
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("text=Event number 0", { timeout: 20000 });
  // The webfonts load async (`media="print" onload` in index.html), and
  // `getComputedStyle` reports the *declared* family whether or not the file
  // ever arrived. So a width probe taken before they land measures the fallback
  // and reads identical for every face — which is exactly what it did, while
  // the family assertions beside it passed and looked like proof.
  //
  // `.then(() => true)` because `document.fonts.ready` resolves to a
  // FontFaceSet, which Playwright cannot serialise back across the boundary.
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(900);

  const out = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const list = document.querySelector(".stagger-animation");
    const card = document.querySelector("article");
    const title = document.querySelector("h3");
    return {
      columns: list ? getComputedStyle(list).gridTemplateColumns.split(/\s+/).length : 0,
      // Padding is the whole spacing scale in miniature: it is `calc(8px *
      // var(--space))`, so reading it back reads --space.
      cardPadding: card ? parseFloat(getComputedStyle(card).padding) : 0,
      rootFontSize: parseFloat(root.fontSize),
      titleFont: title ? getComputedStyle(title).fontFamily.split(",")[0].replace(/"/g, "") : "",
      bodyFont: getComputedStyle(document.body).fontFamily.split(",")[0].replace(/"/g, ""),
      titleWeight: title ? getComputedStyle(title).fontWeight : "",
      // The logo is the one thing on screen that must not move with any
      // preference, so it is read the same way everything else is.
      logo: (() => {
        const word = document.querySelector(".logo-word");
        if (!word) return "";
        const s = getComputedStyle(word);
        return [s.fontFamily.split(",")[0].replace(/"/g, ""), s.fontSize, s.color, s.fontWeight].join(" | ");
      })(),
      mainWidth: Math.round(document.querySelector("main").getBoundingClientRect().width),
      headerWidth: Math.round(
        document.querySelector("header > div").getBoundingClientRect().width,
      ),
      overflowX:
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
      // Objects, as opposed to the air around them: these must not move with
      // the density preference.
      thumb: card ? Math.round(card.querySelector("div").getBoundingClientRect().width) : 0,
      cardHeight: card ? Math.round(card.getBoundingClientRect().height) : 0,
      headerHeight: Math.round(
        document.querySelector("header > div").getBoundingClientRect().height,
      ),
    };
  });
  await context.close();
  return out;
}

// ── where the date rail parks itself on load
//
// A timing bug rather than a layout one. The rail is scrolled into place by an
// effect, and it used to animate that scroll on mount as well as on a date
// change — so on load the strip started on a fortnight of history and slid,
// and for the first few hundred milliseconds it showed the wrong days.
//
// `instant` on the first placement is the fix, and `instant` specifically: the
// rail carries `scroll-smooth`, and the `auto` behaviour defers to that CSS
// rather than overriding it.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.route("**/api/events*", (route) =>
    route.fulfill({ contentType: "application/json", body: PAYLOAD }),
  );
  await page.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("text=Event number 0", { timeout: 20000 });

  // Sampled across the first half-second, not once at the end of it.
  //
  // The end state was always right — a smooth scroll does arrive, it just
  // takes ~400ms to do it, and a single reading taken afterwards cannot tell
  // the two apart. What a person sees on load is the journey: the strip
  // sitting on a fortnight of history and then sliding. So this watches every
  // frame of the window and fails if the rail is *ever* somewhere else.
  const settled = await page.evaluate(async () => {
    const track = document.querySelector("[data-selected='true']")?.parentElement;
    if (!track) return null;
    let wrongAt = null;
    for (let i = 0; i < 25; i++) {
      const selected = track.querySelector("[data-selected='true']");
      const bounds = track.getBoundingClientRect();
      const visible = [...track.children].filter((chip) => {
        const r = chip.getBoundingClientRect();
        return r.left >= bounds.left - 1 && r.right <= bounds.right + 1;
      });
      if (visible[1] !== selected && wrongAt === null) wrongAt = i * 20;
      await new Promise((r) => setTimeout(r, 20));
    }
    return { wrongAt };
  });
  check("the rail is in place from the first frame, with no visible slide",
    settled !== null && settled.wrongAt === null,
    settled?.wrongAt === null ? "" : `still moving at ${settled?.wrongAt}ms`);

  await page.waitForTimeout(600);

  const rail = await page.evaluate(() => {
    const selected = document.querySelector("[data-selected='true']");
    if (!selected) return null;
    const track = selected.parentElement;
    const bounds = track.getBoundingClientRect();
    const visible = [...track.children].filter((chip) => {
      const r = chip.getBoundingClientRect();
      return r.left >= bounds.left - 1 && r.right <= bounds.right + 1;
    });
    return {
      selectedIsSecond: visible[1] === selected,
      firstIsDayBefore: visible[0] === selected.previousElementSibling,
      topLine: selected.querySelector("span")?.textContent ?? "",
      // Every chip the same height: "Today" is five characters in a box sized
      // for three, so if it wrapped this one chip would be taller and put a
      // step in the middle of the rail.
      heights: [
        ...new Set(
          [...track.children].slice(0, 20).map((c) => Math.round(c.getBoundingClientRect().height)),
        ),
      ].length,
      clipped: (() => {
        const label = selected.querySelector("span");
        return label.scrollWidth > label.clientWidth + 1;
      })(),
    };
  });

  check("the rail opens with tonight in the second slot",
    rail !== null && rail.selectedIsSecond);
  check("and the night before it on its left",
    rail !== null && rail.firstIsDayBefore);
  check("tonight's chip says Today rather than its weekday",
    rail !== null && rail.topLine.toLowerCase() === "today", rail?.topLine);
  check("and still fits on one line, level with every other chip",
    rail !== null && rail.heights === 1 && rail.clipped === false,
    rail ? `${rail.heights} distinct heights, clipped=${rail.clipped}` : "no rail");

  await context.close();
}

// ── the document declares its language, and declines to be translated
//
// Both, because the first is not enough. Chrome runs its own detector over the
// visible text and overrides `lang` when it disagrees confidently — and nearly
// every word on the listings screen is a promoter, a party or a DJ alias, none
// of which are English words. It was offering "Indonesian to English" on every
// load.
const doc = await fetch(BASE).then((r) => r.text());
check("the document declares English", /<html[^>]+lang="en"/.test(doc));
check("and opts out of the browser's translate prompt",
  /<meta name="google" content="notranslate"/.test(doc));

// ── the manifest, which is what makes an install chrome-free
const manifestRes = await fetch(`${BASE}/manifest.webmanifest`);
check("a web app manifest is served", manifestRes.ok, `HTTP ${manifestRes.status}`);
const manifest = manifestRes.ok ? await manifestRes.json() : {};
check("it asks for a window without browser chrome", manifest.display === "standalone",
  String(manifest.display));
check("it names a desktop fallback too",
  Array.isArray(manifest.display_override) &&
    manifest.display_override.includes("window-controls-overlay"));
check("it ships a maskable icon, so Android does not crop the mark off",
  (manifest.icons ?? []).some((i) => i.purpose === "maskable"));

// ── responsive columns
const phone = await measure({ width: 390, height: 844 });
// These three are the touch layout at a wide size — an iPad in landscape, say.
// A wide window with a mouse is the two-pane desktop layout now (a single list
// column beside a detail pane), which tests/desktop.e2e.mjs covers; what is
// asserted here is that a wide *touch* screen keeps the stretched grid it had.
const laptop = await measure({ width: 1440, height: 900, touch: true });
const desktop = await measure({ width: 1920, height: 1080, touch: true });
const wide = await measure({ width: 2560, height: 1440, touch: true });

check("a phone keeps one column", phone.columns === 1, `${phone.columns}`);
check("a laptop gets two", laptop.columns === 2, `${laptop.columns}`);
check("a large desktop gets three", desktop.columns === 3, `${desktop.columns}`);
check("nothing scrolls sideways at any width",
  [phone, laptop, desktop, wide].every((m) => m.overflowX === 0));

// The point of the measure cap: past a certain width the listings stop growing.
check("the measure stops growing rather than following the window",
  wide.mainWidth === desktop.mainWidth && wide.mainWidth < 2560,
  `${desktop.mainWidth}px at 1920, ${wide.mainWidth}px at 2560`);
check("the header shares the listings' measure",
  desktop.headerWidth === desktop.mainWidth,
  `header ${desktop.headerWidth} vs main ${desktop.mainWidth}`);
check("desktop type is larger than phone type",
  desktop.rootFontSize > phone.rootFontSize,
  `${phone.rootFontSize}px vs ${desktop.rootFontSize}px`);

// ── typography is a legibility ladder, not three flavours
//
// Base / Midnight / Late night, each rung a more readable face *and* a larger
// one. The three properties below are the whole feature, and the third is the
// one that makes the third rung possible at all.
check("Base sets a distinct family",
  phone.titleFont === "IBM Plex Sans", phone.titleFont);

const midnight = await measure({ width: 390, height: 844, typography: "midnight" });
check("Midnight hands over to the system face",
  midnight.titleFont !== "IBM Plex Sans" && midnight.titleFont !== "Barlow Semi Condensed",
  midnight.titleFont);

// Body as well as headings: this slot used to be a heading-only pairing with a
// display face, and it is not one any more — a night mode that only enlarges
// titles has missed the point.
const late = await measure({ width: 390, height: 844, typography: "late" });
check("Late reaches headings", late.titleFont === "Barlow Semi Condensed",
  late.titleFont);
check("and body text too, unlike the display face it replaced",
  late.bodyFont === "Barlow Semi Condensed", late.bodyFont);

// Each rung larger than the last. This is what `--type-scale` buys, and it is
// the half of the request that a font swap alone would not deliver.
check("each rung is larger than the one before it",
  phone.rootFontSize < midnight.rootFontSize &&
    midnight.rootFontSize < late.rootFontSize,
  `${phone.rootFontSize} < ${midnight.rootFontSize} < ${late.rootFontSize}`);

// Three different faces, which is what a ladder of three rungs requires and
// what a deleted rule would silently undo.
//
// **The "narrower" half is deliberately not asserted here, and that is a real
// gap rather than an oversight.** Measuring it needs the webfont to actually
// render, and this sandbox cannot fetch it: Chromium has no proxy configured
// and fonts.googleapis.com comes back ERR_CONNECTION_RESET, so every face falls
// back to the same system sans and a width probe reads identical for all three
// — which it did, while the family assertions above passed and made it look
// measured. Even with the font, the comparison would be against headless
// Linux's system sans rather than the phone's, so the number would not mean
// what it claimed. Barlow Semi Condensed's advance widths are a published
// property of the typeface; this checks that the app asks for it.
const families = [phone.titleFont, midnight.titleFont, late.titleFont];
check("the three rungs are three different faces",
  new Set(families).size === 3, families.join(", "));

// Semibold on both webfont rungs, never 700: at full bold a column of titles
// reads as a stack of bars. Both families ship a real 600, so this also
// asserts the browser is not synthesising one.
check("headings are semibold, not bold",
  phone.titleWeight === "600" && late.titleWeight === "600",
  `base ${phone.titleWeight}, late night ${late.titleWeight}`);

// ── density moves air, not objects
//
// Tailwind shares one scale between padding and width/height, and this app
// multiplies that scale by the Density preference. So `w-24` on a flyer and
// `w-3` on a map pin were being scaled along with the gaps around them — which
// is right for air and wrong for things. Tightening the ladder to 0.42 made it
// obvious: the flyer came out at 40px and the pin at five, on a screen whose
// whole job is showing flyers.
const denseCard = await measure({ width: 390, height: 844, density: "tight" });
const airyCard = await measure({ width: 390, height: 844, density: "airy" });

check("the flyer is the same size at every density",
  denseCard.thumb === airyCard.thumb && denseCard.thumb === 80,
  `tight ${denseCard.thumb}px, airy ${airyCard.thumb}px`);
check("and so is the header, so the logo keeps its own small margin",
  denseCard.headerHeight === airyCard.headerHeight,
  `tight ${denseCard.headerHeight}px, airy ${airyCard.headerHeight}px`);
check("while the card itself still breathes differently",
  denseCard.cardHeight < airyCard.cardHeight,
  `${denseCard.cardHeight}px vs ${airyCard.cardHeight}px`);

// ── the whole point of coupling spacing to text size
// The ladder is six rungs, all upward, so the bottom of it *is* the default —
// there is no "smaller". Ends and middle are enough to prove monotonicity.
const smaller = await measure({ width: 390, height: 844, textSize: "0" });
const midsize = await measure({ width: 390, height: 844, textSize: "2" });
const larger = await measure({ width: 390, height: 844, textSize: "5" });

// ── the logo opts out of all of it
// It used to inherit the typeface from <html> and the tint from the theme, so
// the app's own name changed with the settings. Asserted across typography,
// text size and viewport at once, because each of those is a separate way to
// break it and any one of them turns the wordmark back into a heading.
// Across all three rungs, not just two — the ladder now changes the root font
// size as well as the family, so there are two separate ways for the wordmark
// to get dragged along with it.
check("the logo ignores the typography preference",
  phone.logo === midnight.logo && phone.logo === late.logo,
  `${phone.logo}  vs  ${midnight.logo}  vs  ${late.logo}`);
check("and the text size preference",
  smaller.logo === larger.logo && smaller.logo === phone.logo,
  `${smaller.logo}  vs  ${larger.logo}`);
check("and does not grow with the desktop root size",
  desktop.logo === phone.logo, `${phone.logo}  vs  ${desktop.logo}`);
check("and is a fixed near-white rather than the theme's foreground",
  phone.logo.includes("rgb(242, 244, 245)"), phone.logo);

check("padding grows with text size instead of standing still",
  larger.cardPadding > midsize.cardPadding && midsize.cardPadding > smaller.cardPadding,
  `${smaller.cardPadding} < ${midsize.cardPadding} < ${larger.cardPadding}`);

// Coupled, but at partial strength — full coupling is what blew the layout
// apart before, and none at all is what made "Larger" read cramped.
const padRatio = larger.cardPadding / smaller.cardPadding;
const fontRatio = larger.rootFontSize / smaller.rootFontSize;
check("but at partial strength, not one for one",
  padRatio > 1 && padRatio < fontRatio,
  `padding x${padRatio.toFixed(3)} vs type x${fontRatio.toFixed(3)}`);

// Ink-to-air is the thing being held steady across the nine combinations.
const ratios = [smaller, midsize, larger].map((m) => m.cardPadding / m.rootFontSize);
const spread = Math.max(...ratios) - Math.min(...ratios);
check("so the ratio of padding to type stays close across sizes",
  spread < 0.06, `spread ${spread.toFixed(3)}`);

// ── density remains an independent axis
const tight = await measure({ width: 390, height: 844, density: "tight" });
const airy = await measure({ width: 390, height: 844, density: "airy" });
check("density still moves spacing on its own",
  airy.cardPadding > phone.cardPadding && phone.cardPadding > tight.cardPadding,
  `${tight.cardPadding} < ${phone.cardPadding} < ${airy.cardPadding}`);
check("and does not move type",
  tight.rootFontSize === airy.rootFontSize, `${tight.rootFontSize}px`);

// ── opening the app does not scan the week
//
// There used to be an opening scan of the coming seven days. It is gone: a day
// is fetched when the listener reaches for it, not on the chance they will.
{
  const asked = new Set();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  await p.route("**/api/events*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("date");
    if (date) asked.add(date);
    return route.fulfill({ contentType: "application/json", body: PAYLOAD });
  });
  await p.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("article", { timeout: 20000 });
  // Longer than the old scan's idle backstop, so its absence means something.
  await p.waitForTimeout(3500);
  check("opening the app asks for one night, not the coming week", asked.size === 1,
    [...asked].join(", "));
  await ctx.close();
}

// ── double-tap the logo: back to tonight, reloaded
//
// The way home from wherever the rail or the calendar took you. Two taps on
// the wordmark select tonight's chip and fetch that night again, even if the
// cache still thinks its copy is fresh — the reason you came back is "what is
// on now".
{
  const hits = new Map();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  await p.route("**/api/events*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("date");
    if (date) hits.set(date, (hits.get(date) ?? 0) + 1);
    return route.fulfill({ contentType: "application/json", body: PAYLOAD });
  });
  await p.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("article", { timeout: 20000 });
  await p.waitForTimeout(3500); // let the opening scan finish, so its fetches do not count

  const selectedLabel = () => p.locator('button[aria-pressed="true"]').first().getAttribute("aria-label");
  const tonight = await p.locator('button[aria-label^="Today, "]').getAttribute("aria-label");

  // Go somewhere else first: the chip two to the right of tonight.
  await p.locator('button[aria-label^="Today, "]').locator("xpath=following-sibling::button[2]").click();
  await p.waitForTimeout(400);
  const away = await selectedLabel();
  check("a tap on another chip leaves tonight", away !== tonight, `${away}`);

  // Tonight's key, with the 3:30am rollover copied as in the scan check above.
  const now = new Date();
  const night = new Date(now);
  if (now.getHours() * 60 + now.getMinutes() < 3 * 60 + 30) night.setDate(night.getDate() - 1);
  const todayKey = `${night.getFullYear()}-${String(night.getMonth() + 1).padStart(2, "0")}-${String(night.getDate()).padStart(2, "0")}`;
  // Polls the Node-side counter rather than sleeping for a guessed interval:
  // the container is slow and the fetch lands when it lands.
  const hitsReach = async (n, ms = 8000) => {
    const end = Date.now() + ms;
    while ((hits.get(todayKey) ?? 0) < n && Date.now() < end) await p.waitForTimeout(100);
    return hits.get(todayKey) ?? 0;
  };

  const before = hits.get(todayKey) ?? 0;
  await p.locator("h1.logo").dblclick();
  const after = await hitsReach(before + 1);
  check("a double-tap on the logo comes back to tonight", (await selectedLabel()) === tonight, `${await selectedLabel()}`);
  check("and asks for that night again", after === before + 1, `${todayKey}: ${before} -> ${after}`);

  // Already on tonight: the query is active, so the same gesture refetches
  // in place — once, not once per tap.
  await p.waitForTimeout(500);
  await p.locator("h1.logo").dblclick();
  await hitsReach(after + 1);
  await p.waitForTimeout(500); // room for a wrong second fetch to show up
  check("a double-tap while on tonight fetches it again, exactly once", (hits.get(todayKey) ?? 0) === after + 1, `${after} -> ${hits.get(todayKey)}`);
  check("and stays on tonight", (await selectedLabel()) === tonight);

  // Chromium's dblclick is mouse events, so double-tap zoom never runs here
  // and `visualViewport.scale` would pass with or without the fix. Assert the
  // style Safari honours instead.
  const logoStyle = await p.locator("h1.logo").evaluate((el) => {
    const s = getComputedStyle(el);
    return { touchAction: s.touchAction, userSelect: s.userSelect || s.webkitUserSelect };
  });
  check("the logo opts out of double-tap zoom and text selection",
    logoStyle.touchAction === "manipulation" && logoStyle.userSelect === "none", JSON.stringify(logoStyle));
  await ctx.close();
}

// ── tap targets: big enough, and the same size whatever the preferences say
//
// The app had five different sizes for "an icon button", the smallest of them
// about 22px. Two properties are asserted here, and the second is the one that
// keeps drifting back: a control must be a usable size, *and* it must not be a
// function of the Density or Text size preferences. Both of those scale the
// spacing scale, and several controls were sized out of it — so picking Tight
// shrank the things you press.
{
  /**
   * Everything on screen you can press, with its real touch area.
   *
   * `getBoundingClientRect` does not include a pseudo-element that overflows
   * its box, and `.tap-grow` grows a small control's touch area by exactly
   * that means — so the 6px inset it declares is added back here. Without
   * that, the controls that are deliberately small-but-padded would read as
   * failures.
   */
  const measure = (density, size) => async () => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const p = await ctx.newPage();
    await p.route("**/api/events*", (route) =>
      route.fulfill({ contentType: "application/json", body: PAYLOAD }),
    );
    await p.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
    await p.addInitScript(
      ([d, t]) =>
        localStorage.setItem(
          "ra-theme-settings",
          JSON.stringify({
            colorTheme: "neon",
            layoutDensity: d,
            typography: "base",
            textSize: t,
          }),
        ),
      [density, size],
    );
    await p.goto(BASE, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("article", { timeout: 20000 });
    await p.waitForTimeout(600);

    /**
     * The page's own controls, measured before anything is opened over them.
     *
     * This has to be taken separately now, because presenting a sheet scales
     * the page behind it back to 0.933 — the iOS present idiom, see
     * `vaul-drawer-wrapper` in App.tsx. So with the event sheet open the
     * header's 44px buttons genuinely measure 41, and the check below read that
     * as a regression.
     *
     * It is not one. Those buttons are behind a modal at that moment: covered,
     * inert, and not a target anyone is aiming at. What this file is actually
     * asserting is that a control you can *press* is a usable size and does not
     * move with the preferences, so it has to measure controls in the state
     * they are pressed in.
     */
    const beforeSheet = await p.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll("header button[aria-label]")].map((el) => {
          const b = el.getBoundingClientRect();
          return [el.getAttribute("aria-label"), `${Math.round(b.width)}x${Math.round(b.height)}`];
        }),
      ),
    );

    // Open the event sheet too, so the controls added with the playlist — the
    // lineup chips and their `+` — are on screen and measured.
    await p.locator("article").first().click();
    await p.waitForTimeout(700);

    const found = await p.evaluate(() => {
      const GROW = 6; // matches `.tap-grow` in index.css
      const out = [];
      for (const el of document.querySelectorAll(
        'button, a[href], [role="button"]',
      )) {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        if (getComputedStyle(el).visibility === "hidden") continue;
        const grow = el.classList.contains("tap-grow") ? GROW * 2 : 0;
        out.push({
          label:
            el.getAttribute("aria-label") ||
            (el.textContent ?? "").trim().slice(0, 24) ||
            el.tagName.toLowerCase(),
          w: Math.round(box.width + grow),
          h: Math.round(box.height + grow),
          // An event card is a whole row of content that happens to be
          // tappable, not a control — it *should* grow with density and text
          // size, and every other listing does. Tagged rather than dropped, so
          // it still has to clear the size floor.
          row: Boolean(el.querySelector("article")),
        });
      }
      return out;
    });
    await ctx.close();
    // `found` carries every control on screen with the sheet open; `beforeSheet`
    // carries the header's, taken while they were still pressable.
    found.header = beforeSheet;
    return found;
  };

  const worst = await measure("tight", "0")();
  // 32px is the floor asserted rather than 44, deliberately: a wrapped chip is
  // 34px tall and several hundred wide, and demanding 44 in both directions
  // would mean either square chips or an exemption list that quietly grows
  // until the check means nothing. 32 is the number every control in the app
  // now clears at the tightest setting, so a regression trips it.
  const FLOOR = 32;
  const small = worst.filter((c) => c.w < FLOOR || c.h < FLOOR);
  check(
    "every control is a usable size at the tightest setting",
    small.length === 0,
    small.length
      ? small.map((c) => `${c.label} ${c.w}x${c.h}`).join("; ")
      : `${worst.length} controls, smallest ${Math.min(
          ...worst.map((c) => Math.min(c.w, c.h)),
        )}px`,
  );

  // And constant: the same controls, at the loosest density and the largest
  // text, measure the same. This is what stops a control being sized out of the
  // spacing scale again.
  const loosest = await measure("airy", "5")();
  // Height, not width.
  //
  // A control carrying a word — a filter chip, the header's caption — *should*
  // get wider when the type does, and asserting otherwise would be demanding
  // that text overflow its own button. Height is the dimension that decides
  // whether a thumb lands on it and whether the row above shifts, and it is the
  // one that was being sized out of the density scale.
  const byLabel = new Map(worst.map((c) => [c.label, c]));
  const moved = loosest.filter((c) => {
    if (c.row) return false;
    const before = byLabel.get(c.label);
    return before && before.h !== c.h;
  });
  check(
    "and the same height at every density and text size",
    moved.length === 0,
    moved.length
      ? moved
          .slice(0, 4)
          .map((c) => `${c.label} ${byLabel.get(c.label).h} -> ${c.h}`)
          .join("; ")
      : `${loosest.length} controls unchanged`,
  );

  // The icon-only controls are square and fixed in both dimensions, since they
  // carry no text to grow. Checked by name, so this cannot be satisfied by a
  // control quietly disappearing from the screen.
  const ICONS = ["Search events", "Favourites", "Customize"];
  // From the pre-sheet snapshot: with a sheet open these sit behind it on a
  // page that has been scaled back to 0.933, so they measure 41 and are not
  // pressable anyway. See the note in `measure`.
  const square = (list) => ICONS.map((name) => list.header[name]);
  const tightIcons = square(worst);
  const airyIcons = square(loosest);
  check(
    "and the header's icon buttons are 44px square either way",
    tightIcons.every((size) => size === "44x44") &&
      airyIcons.join() === tightIcons.join(),
    `${tightIcons.join(", ")} / ${airyIcons.join(", ")}`,
  );
}

// ── the calendar stops where the server stops
//
// `/api/events` answers 400 for a date more than five years back or a year
// ahead, so a calendar that let you page past that would be a way to reach an
// error screen. 1825 and 365 are copies of `HISTORY_BEHIND_DAYS` in
// `api/_lib/ra.ts` and the bounds in `CalendarPopover.tsx`, kept here rather
// than imported for the same reason as the rollover above: a change to the
// range has to be meant. The end months are what is asserted, not a count of
// clicks, so the check does not care how many it takes to get there.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  await p.route("**/api/events*", (route) =>
    route.fulfill({ contentType: "application/json", body: PAYLOAD }),
  );
  await p.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("article", { timeout: 20000 });

  const now = new Date();
  const night = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (now.getHours() * 60 + now.getMinutes() < 3 * 60 + 30) night.setDate(night.getDate() - 1);
  const monthName = (daysFromTonight) => {
    const d = new Date(night);
    d.setDate(d.getDate() + daysFromTonight);
    return d.toLocaleString("en-US", { month: "long", year: "numeric" });
  };

  await p.locator(`button[aria-label$=". Pick a date"]`).click();
  const popover = p.locator("[data-radix-popper-content-wrapper]");
  await popover.waitFor({ timeout: 5000 });

  // Clicks in the page until the arrow gives up, a frame apart so React has
  // rendered the new month before the next click reads the button again. At a
  // bound react-day-picker does not set `disabled`: it sets `aria-disabled` and
  // drops the "Go to the previous month" label, so the arrow is found by that
  // label and counts as stopped once the label is gone or the flag is set. The
  // month asserted below is what stops this passing because it never started.
  const walk = (label) =>
    p.evaluate(async (aria) => {
      const arrow = () => document.querySelector(`[data-radix-popper-content-wrapper] button[aria-label^="${aria}"]`);
      const stopped = () => !arrow() || arrow().getAttribute("aria-disabled") === "true";
      for (let i = 0; i < 200 && !stopped(); i += 1) {
        arrow().click();
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { disabled: stopped(), text: document.querySelector("[data-radix-popper-content-wrapper]").innerText };
    }, label);

  const back = await walk("Go to the Previous");
  check("the calendar cannot page back past five years", back.disabled && back.text.includes(monthName(-1825)),
    `${monthName(-1825)} / ${back.text.split("\n")[0]}`);
  const ahead = await walk("Go to the Next");
  check("nor forward past a year ahead", ahead.disabled && ahead.text.includes(monthName(365)),
    `${monthName(365)} / ${ahead.text.split("\n")[0]}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
// Flyers: what a card asks for, and what happens when it is refused.
//
// Every outside host is stubbed, so none of this depends on what the sandbox's
// network allows. A flyer is a thumbnail 80px wide: the card should ask RA's
// resizer for a width that suits the screen's pixel density, and a refusal
// should walk the chain (our proxy resizing, our proxy at full size) and end on
// the venue initial, never on a broken-image icon.
// ---------------------------------------------------------------------------
{
  // A flat 320px PNG: big enough that a srcset's density correction cannot round its natural width to zero.
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAUAAAAFACAIAAABC8jL9AAACsElEQVR42u3TQQkAAAwDsUqpf5X1sN8gkXBwKfBWJAADAwYGDAwGBgwMGBgwMBgYMDBgYDAwYGDAwICBwcCAgQEDAwYGAwMGBgwMBgYMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDAYGDAwYGDAwGBgwMGBgwMBgYMDAgIHBwICBAQMDBgYDAwYGDAwYGAwMGBgwMBgYMDBgYMDAYGDAwICBAQODgQEDAwYGAwMGBgwMGBgMDBgYMDAYGDAwYGDAwGBgwMCAgQEDg4EBAwMGBgMDBgYMDBgYDAwYGDAwYGAwMGBgwMBgYMDAgIEBA4OBAQMDBgYMDAYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGDAwGBgwMGBgMDBgYMDBgYDAwYGDAwICBwcCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGDAwGBgwMGBgMDBgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYDAwYGDAwICBwcCAgQEDAwYGAwMGBgwMBgYMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIHBwICBAQMDBgYDAwYGDAwYGAwMGBgwMBgYMDBgYMDAYGDAwICBAQODgQEDAwYGAwMGBgwMGBgMDBgYMDAYWAIwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGDAwGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIGBmwHVHAjLlv9EswAAAABJRU5ErkJggg==",
    "base64",
  );
  const HASH = "218e5a71fc39a8059c53c93878f1afdc2fc1e3d1";
  const ORIGINAL = `https://images.ra.co/${HASH}.jpg`;
  const B64 = Buffer.from(ORIGINAL).toString("base64url");
  const FLYER_PAYLOAD = JSON.stringify({
    date: TODAY,
    events: Array.from({ length: 3 }, (_, i) => ({ ...ev(i), imageUrl: ORIGINAL })),
    count: 3,
  });

  /**
   * `plan` says what each host does: "ok" serves the PNG, "fail" aborts (a
   * network refusal) or 502s (our own function), and the proxy distinguishes a
   * resized request (`w=`) from an original one.
   */
  async function flyerRun({ dpr = 1, plan, open = false }) {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: dpr,
      hasTouch: true,
      isMobile: true,
    });
    const p = await ctx.newPage();
    const seen = [];
    p.on("request", (r) => {
      if (/imgproxy\.ra\.co|images\.ra\.co|\/api\/image/.test(r.url())) seen.push(r.url());
    });
    await p.route("**/api/events*", (route) =>
      route.fulfill({ contentType: "application/json", body: FLYER_PAYLOAD }),
    );
    await p.route("**/imgproxy.ra.co/**", (route) =>
      plan.resizer === "ok"
        ? route.fulfill({ contentType: "image/png", body: PNG })
        : route.abort(),
    );
    await p.route("**/images.ra.co/**", (route) =>
      plan.original === "ok"
        ? route.fulfill({ contentType: "image/png", body: PNG })
        : route.abort(),
    );
    await p.route("**/api/image*", (route) => {
      const resized = new URL(route.request().url()).searchParams.has("w");
      const ok = resized ? plan.proxyResized === "ok" : plan.proxyOriginal === "ok";
      return ok
        ? route.fulfill({ contentType: "image/png", body: PNG })
        : route.fulfill({ status: 502, contentType: "application/json", body: "{}" });
    });
    await p.goto(BASE, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("article", { timeout: 20000 });
    await p.waitForTimeout(1200);
    const card = await p.evaluate(() => {
      const a = document.querySelector("article");
      const img = a.querySelector("img");
      return {
        hasImg: Boolean(img),
        currentSrc: img ? img.currentSrc : null,
        loaded: img ? img.complete && img.naturalWidth > 0 : null,
        initial: img ? null : a.querySelector("span.font-bold")?.textContent ?? null,
        decoding: img?.decoding ?? null,
        box: a.querySelector("img")?.parentElement?.getBoundingClientRect().width ?? null,
      };
    });
    let sheet = null;
    if (open) {
      await p.locator("article").first().click();
      await p.waitForSelector('[role="dialog"] img', { timeout: 10000 });
      await p.waitForTimeout(800);
      const hero = await p.evaluate(() => {
        const img = document.querySelector('[role="dialog"] img');
        return { currentSrc: img.currentSrc, loaded: img.complete && img.naturalWidth > 0 };
      });
      // Hold on the hero to open the full-screen viewer.
      const box = await p.locator('[role="dialog"] img').first().boundingBox();
      const mid = seen.length;
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      await p.waitForTimeout(600);
      await p.mouse.up();
      await p.waitForSelector('button[aria-label="Close flyer"]', { timeout: 5000 });
      await p.waitForTimeout(600);
      const viewer = await p.evaluate(() => {
        const img = document
          .querySelector('button[aria-label="Close flyer"]')
          .parentElement.querySelector("img");
        return { src: img?.getAttribute("src") ?? null, loaded: img ? img.complete && img.naturalWidth > 0 : null };
      });
      sheet = { hero, viewer, viewerRequests: seen.slice(mid) };
    }
    await ctx.close();
    return { seen, card, sheet };
  }

  const ALL_OK = { resizer: "ok", original: "ok", proxyResized: "ok", proxyOriginal: "ok" };

  // 1. At 1x and 3x a card asks the resizer for 160 and 320 — and nothing else.
  for (const [dpr, w] of [[1, 160], [2, 160], [3, 320]]) {
    const r = await flyerRun({ dpr, plan: ALL_OK });
    const want = `https://imgproxy.ra.co/_/quality:66/w:${w}/${B64}.jpg`;
    check(
      `a card at ${dpr}x asks RA's resizer for ${w}px`,
      r.card.hasImg && r.card.currentSrc === want && r.card.loaded,
      r.card.currentSrc ?? "no image",
    );
    check(
      `at ${dpr}x no card touches the original or our proxy`,
      r.seen.every((u) => u.startsWith("https://imgproxy.ra.co/")),
      `${r.seen.length} requests`,
    );
    if (dpr === 1) {
      check("the card's image decodes asynchronously", r.card.decoding === "async");
      check(
        "the card reserves an 80px square for the flyer before it loads",
        Math.round(r.card.box) === 80,
        `${r.card.box}px`,
      );
    }
  }

  // 2. The resizer refuses: our proxy is asked for the same width.
  {
    const r = await flyerRun({ dpr: 1, plan: { ...ALL_OK, resizer: "fail" } });
    const proxy = `/api/image?u=${encodeURIComponent(ORIGINAL)}&w=160`;
    check(
      "a refused resizer falls back to our proxy at the same width",
      r.card.loaded && r.card.currentSrc.endsWith(proxy),
      r.card.currentSrc ?? "no image",
    );
    check("and the browser never fetched the original", !r.seen.some((u) => u.startsWith(ORIGINAL)));
  }

  // 3. The proxy's resized answer fails too: the original, through our proxy.
  {
    const r = await flyerRun({ dpr: 1, plan: { ...ALL_OK, resizer: "fail", proxyResized: "fail" } });
    const proxy = `/api/image?u=${encodeURIComponent(ORIGINAL)}`;
    check(
      "then the original through our proxy",
      r.card.loaded && r.card.currentSrc.endsWith(proxy),
      r.card.currentSrc ?? "no image",
    );
  }

  // 4. Everything fails: the placeholder, not a broken-image icon.
  {
    const r = await flyerRun({
      dpr: 1,
      plan: { resizer: "fail", original: "fail", proxyResized: "fail", proxyOriginal: "fail" },
    });
    check(
      "a flyer that fails every stage shows the venue initial and no <img>",
      !r.card.hasImg && r.card.initial === "N",
      JSON.stringify(r.card),
    );
    check(
      "and it walked the whole chain: resizer, proxy resized, proxy original",
      r.seen.some((u) => u.startsWith("https://imgproxy.ra.co/")) &&
        r.seen.some((u) => u.includes("/api/image") && u.includes("&w=160")) &&
        r.seen.some((u) => u.includes("/api/image") && !u.includes("&w=")),
    );
  }

  // 5. The sheet's hero is resized to the screen; the full-screen viewer is not.
  {
    const r = await flyerRun({ dpr: 3, plan: ALL_OK, open: true });
    check(
      "the sheet's hero asks the resizer for 1080px at 3x",
      r.sheet.hero.loaded && r.sheet.hero.currentSrc === `https://imgproxy.ra.co/_/quality:72/w:1080/${B64}.jpg`,
      r.sheet.hero.currentSrc,
    );
    check(
      "the full-screen viewer asks for the original",
      r.sheet.viewer.src === ORIGINAL && r.sheet.viewerRequests.some((u) => u === ORIGINAL),
      `${r.sheet.viewer.src} / ${r.sheet.viewerRequests.join(" ")}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Nothing is fetched on speculation.
//
// A first open asks for tonight's listing and the flyers within a screen of the
// viewport, and nothing else. A date chip is prefetched when the listener
// reaches for it, and only that one. Scrolling loads what is about to come into
// view. The rest of the night's thumbnails are warmed only after the listener
// has dwelt on the list, and not at all on a Save-Data connection.
// ---------------------------------------------------------------------------
{
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAUAAAAFACAIAAABC8jL9AAACsElEQVR42u3TQQkAAAwDsUqpf5X1sN8gkXBwKfBWJAADAwYGDAwGBgwMGBgwMBgYMDBgYDAwYGDAwICBwcCAgQEDAwYGAwMGBgwMBgYMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDAYGDAwYGDAwGBgwMGBgwMBgYMDAgIHBwICBAQMDBgYDAwYGDAwYGAwMGBgwMBgYMDBgYMDAYGDAwICBAQODgQEDAwYGAwMGBgwMGBgMDBgYMDAYGDAwYGDAwGBgwMCAgQEDg4EBAwMGBgMDBgYMDBgYDAwYGDAwYGAwMGBgwMBgYMDAgIEBA4OBAQMDBgYMDAYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGDAwGBgwMGBgMDBgYMDBgYDAwYGDAwICBwcCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGDAwGBgwMGBgMDBgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYDAwYGDAwICBwcCAgQEDAwYGAwMGBgwMBgYMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIHBwICBAQMDBgYDAwYGDAwYGAwMGBgwMBgYMDBgYMDAYGDAwICBAQODgQEDAwYGAwMGBgwMGBgMDBgYMDAYWAIwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGDAwGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIGBmwHVHAjLlv9EswAAAABJRU5ErkJggg==",
    "base64",
  );
  const MANY = JSON.stringify({
    date: TODAY,
    events: Array.from({ length: 40 }, (_, i) => ({
      ...ev(i),
      imageUrl: `https://images.ra.co/flyer${String(i).padStart(2, "0")}.jpg`,
    })),
    count: 40,
  });

  async function intentRun({ saveData = false, actions }) {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const p = await ctx.newPage();
    if (saveData) {
      await p.addInitScript(() => {
        Object.defineProperty(navigator, "connection", { value: { saveData: true, effectiveType: "4g" } });
      });
    }
    const flyers = [];
    const eventDates = [];
    p.on("request", (r) => {
      const u = r.url();
      if (/imgproxy\.ra\.co/.test(u)) flyers.push(u);
      if (u.includes("/api/events")) eventDates.push(new URL(u).searchParams.get("date"));
    });
    await p.route("**/api/events*", (route) =>
      route.fulfill({ contentType: "application/json", body: MANY }),
    );
    await p.route("**/imgproxy.ra.co/**", (route) =>
      route.fulfill({ contentType: "image/png", body: PNG }),
    );
    await p.route("**/images.ra.co/**", (route) => route.abort());
    await p.goto(BASE, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("article", { timeout: 20000 });
    await p.waitForTimeout(2500);
    const out = await actions(p, { flyers, eventDates });
    await ctx.close();
    return out;
  }
  const distinct = (urls) => new Set(urls).size;

  // 1. First open.
  const first = await intentRun({
    actions: async (p, { flyers, eventDates }) => ({
      flyers: distinct(flyers),
      eventDates: [...eventDates],
      cards: await p.locator("article").count(),
    }),
  });
  check(
    "a first open requests one day's listing and no neighbour",
    first.eventDates.length === 1,
    first.eventDates.join(", "),
  );
  check(
    // FIRST_OPEN_FLYERS: the owner's budget of about 700 KB on a first open.
    "a first open requests the first 32 cards' flyers and no more",
    first.flyers === 32 && first.cards === 40,
    `${first.flyers} of ${first.cards} cards`,
  );
  const saverFirst = await intentRun({
    saveData: true,
    actions: async (p, { flyers }) => ({ flyers: distinct(flyers) }),
  });
  check(
    "on Save-Data a first open requests only what is near the screen",
    saverFirst.flyers > 0 && saverFirst.flyers < 20,
    `${saverFirst.flyers} flyers`,
  );

  // 2. Reaching for a date chip prefetches that day and no other.
  const chip = await intentRun({
    actions: async (p, { eventDates }) => {
      const before = eventDates.length;
      const chips = p.locator("button[aria-pressed]");
      const n = await chips.count();
      let selected = 0;
      for (let i = 0; i < n; i += 1) {
        if ((await chips.nth(i).getAttribute("aria-pressed")) === "true") selected = i;
      }
      await chips.nth(selected + 1).dispatchEvent("pointerdown");
      await p.waitForTimeout(800);
      return { added: eventDates.slice(before), total: eventDates.length };
    },
  });
  check(
    "pressing a date chip prefetches that day and no other",
    chip.added.length === 1 && chip.added[0] !== TODAY,
    chip.added.join(", "),
  );

  // 3. Scrolling loads the next flyers, and what is on screen is loaded.
  const scrolled = await intentRun({
    actions: async (p, { flyers }) => {
      const before = distinct(flyers);
      await p.mouse.move(200, 400);
      await p.mouse.wheel(0, 2400);
      await p.waitForTimeout(1200);
      const onScreenLoaded = await p.evaluate(() =>
        [...document.querySelectorAll("article")]
          .filter((a) => {
            const r = a.getBoundingClientRect();
            return r.top < innerHeight && r.bottom > 0;
          })
          .every((a) => {
            const i = a.querySelector("img");
            return Boolean(i && i.complete && i.naturalWidth > 0);
          }),
      );
      return { before, after: distinct(flyers), onScreenLoaded };
    },
  });
  check(
    "scrolling loads the flyers that come into view",
    scrolled.after > scrolled.before && scrolled.onScreenLoaded,
    `${scrolled.before} -> ${scrolled.after}`,
  );

  // 4. The rest of the night is warmed only on intent — and not on Save-Data.
  const dwell = async (saveData) =>
    intentRun({
      saveData,
      actions: async (p, { flyers }) => {
        const before = distinct(flyers);
        await p.waitForTimeout(9000);
        return { before, after: distinct(flyers) };
      },
    });
  const control = await dwell(false);
  check(
    "after the list has stayed in view the rest of the night's thumbnails are warmed",
    control.after > control.before,
    `${control.before} -> ${control.after}`,
  );
  const saver = await dwell(true);
  check(
    "a Save-Data client warms nothing, however long it dwells",
    saver.after === saver.before,
    `${saver.before} -> ${saver.after}`,
  );
}

// ---------------------------------------------------------------------------
// A day that did not load must never be drawn as another day's list.
//
// `keepPreviousData` holds the last night on screen while the next loads,
// which is right for a second and wrong for ever. Offline, the query used to
// be *paused* (no error, not "fetching"), so the previous night stayed under
// the new date, undimmed, with its count in the header.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  let mode = "ok";
  // Every held request, not the last: stepping a day also prefetches the next,
  // and a single slot would be overwritten by it and strand the one on screen.
  const held = [];
  const dayEvents = (day) =>
    Array.from({ length: 3 }, (_, i) => ({ ...ev(i), id: `${day}-${i}`, title: `Night ${day} number ${i}`, date: `${day}T00:00:00.000` }));
  await p.route("**/api/events*", async (route) => {
    const day = new URL(route.request().url()).searchParams.get("date");
    if (mode === "ok") {
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ date: day, count: 3, events: dayEvents(day) }) });
    }
    if (mode === "slow") {
      await new Promise((r) => held.push(r));
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ date: day, count: 3, events: dayEvents(day) }) });
    }
    if (mode === "500") {
      return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' });
    }
    return route.abort();
  });
  await p.route("**/{images,imgproxy}.ra.co/**", (route) => route.abort());
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("article", { timeout: 20000 });
  const rail = (n) => p.locator('[aria-label^="Today"]').locator(`xpath=following-sibling::button[${n}]`);
  const state = () =>
    p.evaluate(() => ({
      header: document.querySelector("header").innerText,
      cards: document.querySelectorAll("article").length,
      first: document.querySelector("article")?.innerText ?? "",
      opacity: parseFloat(getComputedStyle(document.querySelector("main > div")).opacity),
      text: document.querySelector("main").innerText,
    }));
  const noCount = (s) => !/\d+ events?/.test(s.header);

  // 1. A slow load: the old list may stay, but it must not pass for the new day.
  mode = "slow";
  await rail(1).click();
  await p.waitForTimeout(500);
  const slow = await state();
  check("while a day loads, the previous list is dimmed",
    slow.cards > 0 && slow.opacity < 0.9, `${slow.cards} cards at opacity ${slow.opacity}`);
  check("and the header does not report that list's count as the new day's",
    noCount(slow), slow.header.replace(/\n/g, " | "));
  mode = "ok";
  held.splice(0).forEach((release) => release());
  await p.waitForFunction(
    () =>
      document.querySelector("article")?.innerText.includes("Night") &&
      parseFloat(getComputedStyle(document.querySelector("main > div")).opacity) === 1,
  );

  // 2. Offline: a paused query raises no error, so it must not be paused.
  mode = "abort";
  await ctx.setOffline(true);
  await rail(5).click();
  await p.waitForSelector("text=You're offline", { timeout: 8000 }).catch(() => undefined);
  const off = await state();
  check("offline, a day that cannot be loaded replaces the old list with a notice naming it",
    off.cards === 0 && /offline/i.test(off.text) && /(Wed|Thu|Fri|Sat|Sun|Mon|Tue), [A-Z][a-z]{2} \d+/.test(off.text),
    off.text.replace(/\n/g, " | ").slice(0, 120));
  check("and the header shows no count belonging to another day", noCount(off));
  check("and the notice has a retry the thumb can hit",
    await p.getByRole("button", { name: /retry/i }).evaluate((b) => b.getBoundingClientRect().height >= 44).catch(() => false));
  await ctx.setOffline(false);
  mode = "ok";
  await p.getByRole("button", { name: /retry/i }).click();
  await p.waitForSelector("article", { timeout: 8000 });
  check("retrying with the network back shows that day's own list", (await state()).first.includes("Night "));

  // 3. A server error, online.
  mode = "500";
  await rail(8).click();
  await p.waitForSelector("text=Failed to load events", { timeout: 8000 }).catch(() => undefined);
  const err = await state();
  check("a 500 replaces the list with the error state, naming the day",
    err.cards === 0 && /couldn.t load/i.test(err.text) && noCount(err), err.text.replace(/\n/g, " | ").slice(0, 120));
  await ctx.close();
}

await browser.close();
shutdown();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
