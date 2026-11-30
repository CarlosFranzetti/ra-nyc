#!/usr/bin/env node
/**
 * Verifies and re-places every venue in public/places/venues.json from RA's own
 * record, and places venues the file lacks.
 *
 *   node scripts/relocate-venues.mjs [--state <file>] [--find "Name" ...] [--write]
 *
 * For each venue id: ask ra.co/graphql for its address and pin, then
 *   1. a real RA pin (>= 5 decimals, inside the city)      -> source "ra-location"
 *   2. else Nominatim on RA's street address               -> source "ra-address"
 *   3. else keep the old point, marked "name-search" (unverified; the app
 *      draws it but never sends a car to it)
 * Rules are the same as api/_lib/venueRules.ts (kept in step by hand: this file
 * is plain Node and cannot import TypeScript).
 *
 * Nominatim: one request a second, user agent ra-nyc/1.0. RA: 3 a second.
 * Resumable through --state.
 *
 * Venues to add that the file lacks are named with --find; their ids are looked
 * up in production's /api/events over -90..+75 days.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const argVal = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const STATE = argVal("--state", resolve(ROOT, "scripts/.relocate-state.json"));
const FILE = resolve(ROOT, "public/places/venues.json");
const finds = args.flatMap((a, i) => (a === "--find" ? [args[i + 1]] : []));
const UA = "ra-nyc/1.0 (+https://ra-nyc.vercel.app)";
const BOX = { minLat: 40.45, maxLat: 40.92, minLon: -74.30, maxLon: -73.65 };
const VIEWBOX = "-74.30,40.90,-73.65,40.45";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { ra: {}, geo: {}, ids: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state));

const inNyc = (lat, lon) => lat >= BOX.minLat && lat <= BOX.maxLat && lon >= BOX.minLon && lon <= BOX.maxLon;
const inFive = (dn) => !dn || !/\bCounty\b/.test(dn) || /\b(Kings|Queens|New York|Bronx|Richmond) County\b/.test(dn);
const decimals = (n) => { const s = String(n); const d = s.indexOf("."); return d < 0 ? 0 : s.length - d - 1; };
const precise = (l) => l && typeof l.latitude === "number" && typeof l.longitude === "number" && decimals(l.latitude) >= 5 && decimals(l.longitude) >= 5 && inNyc(l.latitude, l.longitude) ? { lat: l.latitude, lon: l.longitude } : null;
const clean = (raw) => {
  if (!raw) return null;
  const s = raw.replace(/;/g, ",").replace(/\s+,/g, ",").replace(/\s+/g, " ").replace(/[, ]*\b(USA|U\.S\.A\.|US|United States(?: of America)?)\b\.?\s*$/i, "").replace(/,\s*,/g, ",").replace(/^[, ]+|[, ]+$/g, "").trim();
  return s.length >= 5 ? s : null;
};
const addressQuery = (a) => (/\b(NY|N\.Y\.|New York|Brooklyn|Queens|Bronx|Manhattan|Staten Island)\b|\b1\d{4}\b/i.test(a) ? a : `${a}, New York, NY`);
const STREET = /\d+[A-Za-z]?(?:-\d+)?\s+(?:(?:N|S|E|W)\.?\s+|North\s+|South\s+|East\s+|West\s+)?[A-Za-z0-9.' ]*?\b(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Pl|Place|Way|Broadway|Bowery|Plaza|Pkwy|Parkway|Dr|Drive|Lane|Ln)\b\.?/i;
const streetAndBorough = (a) => {
  const street = a.match(STREET)?.[0]?.trim().replace(/\.$/, "");
  if (!street) return null;
  const s = `${street}, ${a.match(/\b(Brooklyn|Queens|Bronx|Manhattan|Staten Island)\b/i)?.[1] ?? "New York"}, NY`; return s.toLowerCase() === a.toLowerCase() ? null : s;
};
const acceptAddressHit = (h) => {
  if (!h?.lat) return null;
  const lat = +h.lat, lon = +h.lon;
  if (!inNyc(lat, lon) || !inFive(h.display_name)) return null;
  if (h.category === "boundary" || h.category === "natural" || h.type === "administrative") return null;
  return { lat, lon, type: `${h.category}/${h.type}` };
};
// A ZIP that is not one of the five boroughs' (100-104, 111-114, 116).
const outsideZip = (a) => { const z = a.match(/\b(1\d{4})\b/)?.[1]; return !!z && !/^(10[0-4]|11[1-4]|116)/.test(z); };
const hav = (a, b, c, d) => { const R = 6371000, t = (x) => (x * Math.PI) / 180; const h = Math.sin(t(c - a) / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

const RA_HEADERS = {
  "Content-Type": "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Referer: "https://ra.co/events/us/newyork", Origin: "https://ra.co",
};
async function raVenue(id) {
  if (state.ra[id]) return state.ra[id];
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch("https://ra.co/graphql", { method: "POST", headers: RA_HEADERS, body: JSON.stringify({ query: `query{venue(id:"${id}"){id name address location{latitude longitude}}}` }), signal: AbortSignal.timeout(15000) });
      if (r.ok) { const v = (await r.json()).data?.venue ?? null; state.ra[id] = v ? { name: v.name, address: clean(v.address), rawAddress: v.address, loc: v.location } : { missing: true }; await sleep(350); return state.ra[id]; }
    } catch { /* retry */ }
    await sleep(2000);
  }
  return null;
}
let lastGeo = 0;
async function geocode(q) {
  if (state.geo[q] !== undefined) return state.geo[q];
  const wait = lastGeo + 1100 - Date.now(); if (wait > 0) await sleep(wait); lastGeo = Date.now();
  const u = new URLSearchParams({ q, format: "jsonv2", limit: "1", viewbox: VIEWBOX, bounded: "1" });
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?${u}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(15000); lastGeo = Date.now(); continue; }
      if (r.ok) { state.geo[q] = (await r.json())[0] ?? null; return state.geo[q]; }
    } catch { /* retry */ }
    await sleep(3000); lastGeo = Date.now();
  }
  return undefined;
}
async function locate(ra) {
  const p = precise(ra.loc);
  if (p) return { ...p, source: "ra-location" };
  if (!ra.address || outsideZip(ra.address)) return null;
  let h = await geocode(addressQuery(ra.address));
  let a = acceptAddressHit(h);
  if (!a && h !== undefined) { const s = streetAndBorough(ra.address); if (s) a = acceptAddressHit(await geocode(s)); }
  return a ? { lat: a.lat, lon: a.lon, source: "ra-address", type: a.type } : null;
}

/* ---- ids for venues named with --find ---- */
async function findIds() {
  const want = finds.map((n) => n.toLowerCase());
  const nyDate = (o) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + o * 86400000));
  for (let off = 0; off <= 75 && want.some((w) => !state.ids[w]); off++) for (const o of off === 0 ? [0] : [off, -off]) {
    if (o < -90) continue;
    const day = nyDate(o);
    if (state.ids[`day:${day}`]) continue;
    try {
      const body = await (await fetch(`https://ra-nyc.vercel.app/api/events?date=${day}`, { signal: AbortSignal.timeout(20000) })).json();
      for (const e of body.events ?? []) for (const w of want) if (e.venue?.name?.toLowerCase() === w && e.venue.id) state.ids[w] = { id: e.venue.id, name: e.venue.name, day };
    } catch { /* skip */ }
    state.ids[`day:${day}`] = true; save(); await sleep(900);
  }
}

/* ---- main ---- */
const file = JSON.parse(readFileSync(FILE, "utf8"));
const byId = new Map(file.items.map((v) => [v.id, v]));
if (finds.length) { await findIds(); for (const w of finds.map((n) => n.toLowerCase())) log("id for", w, "=>", state.ids[w]?.id ?? "NOT FOUND"); }
const todo = [...file.items.map((v) => ({ id: v.id, name: v.name, old: v })), ...finds.map((n) => state.ids[n.toLowerCase()]).filter(Boolean).filter((x) => !byId.has(x.id)).map((x) => ({ id: x.id, name: x.name, old: null }))];
const report = { kept: 0, moved: [], placed: [], unplaced: [], unverified: [], dropped: [], errors: [] };
const out = [];
// Name-search points a person looked at and refused.
const EXCLUDE = new Map([["39 Walker St, New York, NY", "the name is an address (Walker St, Chinatown) and the name search found Walker St on Staten Island"]]);
let n = 0;
for (const t of todo) {
  if (EXCLUDE.has(t.name)) { report.dropped.push({ name: t.name, id: t.id, why: EXCLUDE.get(t.name) }); continue; }
  const ra = await raVenue(t.id);
  if (!ra) { report.errors.push(t.name); if (t.old) out.push({ ...t.old, source: "name-search" }); continue; }
  const found = ra.missing ? null : await locate(ra);
  const old = t.old;
  if (found) {
    const moved = old ? hav(old.lat, old.lng, found.lat, found.lon) : null;
    if (old && moved > 150) report.moved.push({ name: t.name, id: t.id, metres: Math.round(moved), from: [old.lat, old.lng], oldAddress: old.address, to: [found.lat, found.lon], raAddress: ra.address, source: found.source });
    else if (old) report.kept++;
    else report.placed.push({ name: t.name, id: t.id, to: [found.lat, found.lon], raAddress: ra.address, source: found.source, type: found.type });
    out.push({ id: t.id, name: old?.name ?? t.name, lat: +found.lat.toFixed(6), lng: +found.lon.toFixed(6), address: ra.address ?? old?.address ?? null, events: old?.events ?? 0, lastSeen: old?.lastSeen ?? null, source: found.source });
  } else if (old && ra.address && (outsideZip(ra.address) || state.geo[addressQuery(ra.address)]) && (outsideZip(ra.address) || !acceptAddressHit(state.geo[addressQuery(ra.address)]))) {
    // RA's address resolves, but outside the five boroughs: the old point was a name-search guess.
    report.dropped.push({ name: t.name, id: t.id, raAddress: ra.address });
  } else if (old) {
    report.unverified.push({ name: t.name, id: t.id, raAddress: ra.address ?? null });
    out.push({ ...old, address: ra.address ?? old.address, source: "name-search" });
  } else report.unplaced.push({ name: t.name, id: t.id, raAddress: ra.rawAddress ?? null });
  if (++n % 25 === 0) { save(); log(n, "of", todo.length); }
}
save();
writeFileSync(STATE.replace(/\.json$/, ".report.json"), JSON.stringify(report, null, 1));
log("kept", report.kept, "moved", report.moved.length, "newly placed", report.placed.length, "unverified", report.unverified.length, "unplaced", report.unplaced.length, "dropped", report.dropped.length, "errors", report.errors.length);
if (args.includes("--write")) {
  out.sort((a, b) => b.events - a.events || a.name.localeCompare(b.name));
  writeFileSync(FILE, JSON.stringify({ source: "Resident Advisor listings; points from RA's own venue pin or address (Nominatim), see scripts/relocate-venues.mjs", licence: file.licence, fetched: new Date().toISOString().slice(0, 10), items: out }) + "\n");
  log("wrote", out.length);
}
