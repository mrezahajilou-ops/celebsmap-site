// Builds data/people.json: the most-viewed entertainment, music, sport and media people on English Wikipedia,
// with Wikidata facts, 12 months of page views and (only where the licence allows commercial use) a photo
// copied to img/ with its credit. Runs in CI.
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { collectPeople } from "../lib/collect.mjs";

const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)", accept: "application/json" };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getJson(url) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) throw Object.assign(new Error("404"), { final: true });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { if (e.final || i >= 3) throw e; await sleep(2000 * i); }
  }
}
const exists = (p) => access(p).then(() => true, () => false);
const old = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}'));
const data = await collectPeople(getJson, { limit: 300, log: console.log });
if (data.people.length < 80) { console.log("too few people, keeping the previous file"); process.exit(0); }

// Copy each accepted photo (640 px wide) into img/. A failed download simply leaves the designed initials card.
await mkdir("img/s", { recursive: true });
await mkdir("data", { recursive: true });
const oldBySlug = Object.fromEntries(old.people.map(p => [p.slug, p]));
let got = 0, kept = 0, failed = 0, i = 0;
const extOf = (u) => (u.match(/\.(jpe?g|png|webp|gif)(?:$|\?)/i) || [, "jpg"])[1].toLowerCase().replace("jpeg", "jpg");
async function save(from, to) {
  const r = await fetch(from, { headers: { "user-agent": UA["user-agent"] }, signal: AbortSignal.timeout(30000) });
  if (!r.ok || !/^image\//.test(r.headers.get("content-type") || "")) throw new Error("HTTP " + r.status);
  await writeFile("." + to, Buffer.from(await r.arrayBuffer())); await sleep(120);
}
await Promise.all(Array.from({ length: 3 }, async () => {
  while (i < data.people.length) {
    const p = data.people[i++]; if (!p.photo) continue;
    const src = `/img/${p.slug}.${extOf(p.photo.thumb)}`, srcS = p.photo.thumbS ? `/img/s/${p.slug}.${extOf(p.photo.thumbS)}` : null, prev = oldBySlug[p.slug]?.photo;
    try {
      if (prev?.file === p.photo.file && prev.src === src && prev.srcS === srcS && await exists("." + src) && (!srcS || await exists("." + srcS))) kept++;
      else { await save(p.photo.thumb, src); if (srcS) await save(p.photo.thumbS, srcS).catch(() => { p.photo.thumbS = null; }); got++; }
      p.photo.src = src; p.photo.srcS = p.photo.thumbS ? srcS : src; delete p.photo.thumb; delete p.photo.thumbS;
    } catch (e) { failed++; delete p.photo; }
  }
}));
console.log(`photos: ${got} downloaded, ${kept} unchanged, ${failed} failed`);

// People who dropped out of this month's list keep their page (marked stale) so links never break.
const now = new Set(data.people.map(p => p.slug));
const stale = old.people.filter(p => !now.has(p.slug)).map(p => ({ ...p, stale: true, rank: null, trend: null })).slice(0, 1500);
data.people.push(...stale);
await writeFile("data/people.json", JSON.stringify(data) + "\n");
console.log("wrote data/people.json:", now.size, "current +", stale.length, "earlier");
