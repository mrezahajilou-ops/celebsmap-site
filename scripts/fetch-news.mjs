// Builds data/news.json: headlines and links from the outlets' public RSS feeds, matched to tracked people.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { collectNews, collectRumorSearch } from "../lib/collect.mjs";

const H = { "user-agent": "Mozilla/5.0 (compatible; CelebsMapBot/1.0; +https://celebsmap.com)", accept: "application/rss+xml, application/xml, text/xml, */*" };
const getText = async (url) => { const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); };
const people = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}')).people;
const old = JSON.parse(await readFile("data/news.json", "utf8").catch(() => '{"items":[]}')).items;
const stats = [];
const extra = await collectRumorSearch(getText, { log: console.log, pause: 1500, stats }).catch(() => []);
const perPerson = Object.values(JSON.parse(await readFile("data/rumor-people.json", "utf8").catch(() => "{}"))).flatMap(v => v.items || []);
extra.push(...perPerson);
const news = await collectNews(getText, people, old, { log: console.log, extra });
if (news.items.length < 10) { console.log("too few headlines, keeping the previous file"); process.exit(0); }
await mkdir("data", { recursive: true });
await writeFile("data/news.json", JSON.stringify(news) + "\n");
await writeFile("data/rumor-search.json", JSON.stringify({ at: news.updated, queries: stats, fromTrustedOutlets: extra.length - perPerson.length, fromPersonSearches: perPerson.length, keptOnRadar: news.items.filter(i => i.x).length, sample: extra.slice(0, 8).map(i => i.s + " | " + i.t) }, null, 1) + "\n");
console.log("wrote data/news.json:", news.items.length, "headlines,", news.items.filter(i => i.p.length).length, "matched to people,", news.items.filter(i => i.r).length, "on the rumor radar");
