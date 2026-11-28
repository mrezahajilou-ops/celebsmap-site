// Builds data/why.json: for the people who are trending, the recent headlines that explain why (GDELT, headlines and links only).
// Usage: node scripts/fetch-why.mjs [how many trending people]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { whyNews } from "../lib/collect.mjs";

const N = +process.argv[2] || 40, sleep = (ms) => new Promise(r => setTimeout(r, ms));
const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)" };
const getJson = async (url) => { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25000) }); const t = await r.text(); return JSON.parse(t); };
const people = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}')).people.filter(p => !p.stale);
const why = JSON.parse(await readFile("data/why.json", "utf8").catch(() => "{}"));
const trending = people.filter(p => p.day).sort((a, b) => b.day - a.day).slice(0, N);
const targets = [...new Set([...trending, ...people.slice(0, Math.min(15, Math.ceil(N / 3)))])];
let ok = 0, fails = 0;
for (const p of targets) {
  if (fails >= 4) { console.log("GDELT is throttling, stopping early"); break; }
  try { const items = await whyNews(getJson, p.name); why[p.slug] = { at: new Date().toISOString(), items }; ok++; fails = 0; }
  catch (e) { fails++; console.log("failed", p.name, String(e).slice(0, 60)); }
  await sleep(5600);
}
const week = Date.now() - 7 * 864e5, live = new Set(people.map(p => p.slug));
for (const k of Object.keys(why)) if (!live.has(k) || new Date(why[k].at) < week) delete why[k];
await mkdir("data", { recursive: true });
await writeFile("data/why.json", JSON.stringify(why) + "\n");
console.log(`why: ${ok}/${targets.length} people refreshed, ${Object.values(why).filter(w => w.items.length).length} with headlines`);
