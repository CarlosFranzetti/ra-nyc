#!/usr/bin/env node
/**
 * Builds public/places/shops.json from scripts/shops-sources.json.
 *
 *   node scripts/build-shops.mjs
 *
 * Every shop there was found on a page someone opened and printed an address
 * (see "method" in that file). This script only turns the address into a point
 * with Nominatim: one request a second, user agent ra-nyc/1.0. A shop whose
 * address does not resolve inside the five boroughs is reported and left out
 * rather than guessed. Nothing is placed by hand.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = JSON.parse(readFileSync(resolve(ROOT, "scripts/shops-sources.json"), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inBox = (lat, lon) => lat > 40.45 && lat < 40.92 && lon > -74.3 && lon < -73.65;
const items = [];
for (const s of src.shops) {
  const u = new URLSearchParams({ q: s.address, format: "jsonv2", limit: "1", addressdetails: "1", viewbox: "-74.30,40.90,-73.65,40.45", bounded: "1" });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${u}`, { headers: { "User-Agent": "ra-nyc/1.0 (+https://ra-nyc.vercel.app)" } });
  const hit = r.ok ? (await r.json())[0] : null;
  await sleep(1100);
  if (!hit || !inBox(+hit.lat, +hit.lon) || (hit.address?.state && hit.address.state !== "New York")) { console.log("NOT PLACED", s.name, s.address); continue; }
  console.log("placed", s.name, hit.lat, hit.lon, `${hit.category}/${hit.type}`);
  items.push({ osm: "listed/" + s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name: s.name, lat: +(+hit.lat).toFixed(6), lng: +(+hit.lon).toFixed(6), address: s.address, hours: null, website: s.website ?? null, osmType: "records", source: `${s.sources.join(" + ")} (see scripts/shops-sources.json); point from Nominatim for the address`, checked: src.checked });
}
items.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(resolve(ROOT, "public/places/shops.json"), JSON.stringify({ source: "Hand-verified against 2026 record-store guides and shops' own sites; see scripts/shops-sources.json", licence: "ODbL, © OpenStreetMap contributors (coordinates)", fetched: src.checked, items }) + "\n");
console.log("wrote", items.length);
