import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Check rendered pages, not just image filenames: shared components can repeat assets.
const origin = process.argv[2] || "http://localhost:3000";
const pages = ["/", "/students", "/employers", "/colleges", "/about", "/jobs"];
const provenance = JSON.parse(await readFile(new URL("../public/images/marketing/india/sources.json", import.meta.url), "utf8"));
const approved = new Map(provenance.photos.map(photo => [`/images/marketing/india/${photo.name}-${photo.id}.webp`, photo]));
const suppliedHomeHero = "/images/marketing/home-hero-campus.png";
const placements = [];
for (const page of pages) {
  const response = await fetch(new URL(page, origin));
  if (!response.ok) throw new Error(`${page}: HTTP ${response.status}`);
  const html = await response.text();
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1];
  if (!main) throw new Error(`${page}: main content missing`);
  for (const match of main.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/g)) {
    const url = new URL(match[1].replaceAll("&amp;", "&"), origin);
    const asset = url.searchParams.get("url") || url.pathname;
    if (!asset.startsWith("/images/marketing/")) continue;
    const source = approved.get(asset);
    const isSuppliedHomeHero = page === "/" && asset === suppliedHomeHero;
    if (!isSuppliedHomeHero && (!source || !source.location.includes("India") || !source.source || !source.license)) {
      throw new Error(`${page}: photo lacks verified India provenance: ${asset}`);
    }
    const bytes = await readFile(new URL(`../public${asset}`, import.meta.url));
    placements.push({ page, asset, hash: createHash("sha256").update(bytes).digest("hex") });
  }
}
const owners = new Map();
for (const placement of placements) {
  const previous = owners.get(placement.hash);
  if (previous) throw new Error(`Repeated photography: ${previous.page} ${previous.asset} and ${placement.page} ${placement.asset}`);
  owners.set(placement.hash, placement);
}
if (placements.length !== 28) throw new Error(`Expected 28 photo placements; found ${placements.length}. Review the page inventory.`);
console.log(`PASS: ${placements.length} placements, ${owners.size} unique image contents, verified stock provenance, ${pages.length} public pages.`);
