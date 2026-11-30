// Builds data/why.json: for the people who are trending, the recent headlines that explain why (GDELT, headlines and links only).
// Usage: node scripts/fetch-why.mjs [how many trending people]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { whyNews, personFeed, pickWhy, pickRumors } from "../lib/collect.mjs";

const N = +process.argv[2] || 40, sleep = (ms) => new Promise(r => setTimeout(r, ms));
const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)" };
const getJson = async (url) => { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25000) }); const t = await r.text(); return JSON.parse(t); };
const getText = async (url) => { const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; CelebsMapBot/1.0; +https://celebsmap.com)", accept: "application/rss+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); };
const people = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}')).people.filter(p => !p.stale);
const why = JSON.parse(await readFile("data/why.json", "utf8").catch(() => "{}"));
const trending = people.filter(p => p.day).sort((a, b) => b.day - a.day).slice(0, N);
// People with the most headlines in the last day get the box too, even before their search numbers arrive.
const recent = JSON.parse(await readFile("data/news.json", "utf8").catch(() => '{"items":[]}')).items.filter(i => Date.now() - new Date(i.d) < 24 * 36e5);
const hits = {}; for (const i of recent) for (const s of i.p || []) hits[s] = (hits[s] || 0) + 1;
const bySlug = Object.fromEntries(people.map(p => [p.slug, p]));
const inNews = Object.entries(hits).sort((a, b) => b[1] - a[1]).map(([s]) => bySlug[s]).filter(Boolean).slice(0, Math.ceil(N / 3));
// People whose death date is recent and who have no sourced headline yet: a death is the one fact that must be backed by a source.
const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
const lost = people.filter(p => p.died && p.died >= monthAgo && !(why[p.slug]?.items || []).length).sort((a, b) => b.died.localeCompare(a.died)).slice(0, Math.ceil(N / 4));
const targets = [...new Set([...trending, ...inNews, ...lost, ...people.slice(0, Math.min(15, Math.ceil(N / 3)))])];
let ok = 0, fails = 0, gdeltDown = false, viaRss = 0;
const rumorsBy = JSON.parse(await readFile("data/rumor-people.json", "utf8").catch(() => "{}"));
for (const p of targets) {
  if (fails >= 6) { console.log("both sources are refusing requests, stopping early"); break; }
  let items = null;
  try { const feed = await personFeed(getText, p.name); items = pickWhy(feed); rumorsBy[p.slug] = { at: new Date().toISOString(), items: pickRumors(feed, p.slug) }; viaRss++; await sleep(1500); } catch (e) {}
  if (!items && !gdeltDown) { try { items = await whyNews(getJson, p.name); } catch (e) { gdeltDown = true; console.log("GDELT refused, skipping it for this run"); } await sleep(5600); }
  if (items) { why[p.slug] = { at: new Date().toISOString(), items }; ok++; fails = 0; } else { fails++; console.log("no source answered for", p.name); await sleep(1500); }
}
console.log("answered by the RSS source:", viaRss);
const week = Date.now() - 7 * 864e5, live = new Set(people.map(p => p.slug));
for (const k of Object.keys(why)) if (!live.has(k) || new Date(why[k].at) < week) delete why[k];
await mkdir("data", { recursive: true });
await writeFile("data/why.json", JSON.stringify(why) + "\n");
for (const k of Object.keys(rumorsBy)) if (!live.has(k) || new Date(rumorsBy[k].at) < week) delete rumorsBy[k];
await writeFile("data/rumor-people.json", JSON.stringify(rumorsBy) + "\n");
console.log("rumor-style reports found for people:", Object.values(rumorsBy).reduce((n, v) => n + v.items.length, 0));
console.log(`why: ${ok}/${targets.length} people refreshed, ${Object.values(why).filter(w => w.items.length).length} with headlines`);
