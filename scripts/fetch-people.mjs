// Builds data/people.json: the most-viewed entertainment, music, sport and media people on English Wikipedia,
// with Wikidata facts, 12 months of page views and (only where the licence allows commercial use) a photo
// copied to img/ with its credit. Runs in CI.
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { collectPeople, headlineNames } from "../lib/collect.mjs";

const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)", accept: "application/json" };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getJson(url) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) throw Object.assign(new Error("404"), { final: true });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { if (e.final || i >= 5) throw e; await sleep(2500 * i); }
  }
}
const exists = (p) => access(p).then(() => true, () => false);
const old = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}'));
const newsItems = JSON.parse(await readFile("data/news.json", "utf8").catch(() => '{"items":[]}')).items;
// Also keep everyone already tracked who has had a headline in the last two days, so they do not drop out between refreshes.
const stillInNews = new Set(newsItems.filter(i => Date.now() - new Date(i.d) < 48 * 36e5).flatMap(i => i.p || []));
const keep = old.people.filter(p => stillInNews.has(p.slug)).map(p => p.wiki.replace(/_/g, " "));
const trendNames = JSON.parse(await readFile("data/trend-names.json", "utf8").catch(() => "[]"));
const extraTitles = [...new Set([...trendNames, ...headlineNames(newsItems), ...keep])];
console.log("names seen in recent headlines, to check:", extraTitles.length, extraTitles.slice(0, 12).join(", "));
// The 150 earlier people whose data is oldest get refreshed too, so no profile goes out of date.
// Cloudflare Pages accepts at most 20,000 files per deployment. Above 18,000, stop adding people from the
// backfill and the "always" list (each adds a page and photos); people in today's news are still added.
const { execSync } = await import("node:child_process");
let fileCount = 0; try { fileCount = +execSync("git ls-files | wc -l").toString().trim(); } catch (e) {}
const full = fileCount > 18000, stop = fileCount > 19300;
if (full) console.log(`file budget: ${fileCount} files, near Cloudflare's 20,000 limit - no backfill this round`);
// data/always.json: household names the site should have a profile for even when they are not in the news.
const always = JSON.parse(await readFile("data/always.json", "utf8").catch(() => "[]")), knownWiki = new Set(old.people.map(p => p.wiki));
const refresh = [...(full ? [] : always.filter(t => !knownWiki.has(t)).slice(0, 60)), ...old.people.filter(p => p.stale).sort((a, b) => String(a.seen || "").localeCompare(String(b.seen || ""))).slice(0, 150).map(p => p.wiki)];
if (stop) console.log("file budget: above 19,300 files - no new people this round, only refreshes");
const data = await collectPeople(getJson, { refresh, limit: stop ? 120 : 300, extraTitles: stop ? [] : extraTitles, days: stop ? 1 : full ? 3 : 10, extraLimit: stop ? 0 : full ? 200 : 600, backfill: full ? 0 : 150, known: new Set(old.people.map(p => p.wiki)), log: console.log });
if (data.people.length < 80) { console.log("too few people, keeping the previous file"); process.exit(0); }

// Copy each accepted photo (640 px wide) into img/. A failed download simply leaves the designed initials card.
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
    const src = `/img/${p.slug}.${extOf(p.photo.thumb)}`, prev = oldBySlug[p.slug]?.photo;
    try {
      if (prev?.file === p.photo.file && prev.src === src && await exists("." + src)) kept++;
      // Near the file limit, new photos only for the people most in the news; the rest show initials for now.
      else if (full && !(p.day >= 20000) && (p.rank || 999) > 100) { delete p.photo; continue; }
      else { await save(p.photo.thumb, src); got++; }
      p.photo.src = src; delete p.photo.srcS; delete p.photo.thumb; delete p.photo.thumbS;
    } catch (e) { failed++; delete p.photo; }
  }
}));
// Larger copies (960 px) for the handful of people shown in the big homepage tiles.
await mkdir("img/l", { recursive: true });
const big = data.people.filter(p => p.day && p.photo?.src && p.photo.fullW >= 700).sort((x, y) => y.day - x.day).slice(0, 8);
if (big.length) {
  try {
    const d = await getJson(`https://commons.wikimedia.org/w/api.php?format=json&action=query&prop=imageinfo&iiprop=url&iiurlwidth=960&titles=${big.map(p => encodeURIComponent("File:" + p.photo.file)).join("%7C")}`);
    const norm = {}; for (const n of d.query?.normalized || []) norm[n.from] = n.to;
    const pages = {}; for (const pg of Object.values(d.query?.pages || {})) pages[pg.title] = pg;
    for (const p of big) {
      const t = "File:" + p.photo.file, ii = (pages[norm[t] || t] || pages[t.replace(/_/g, " ")])?.imageinfo?.[0]; if (!ii?.thumburl) continue;
      const srcL = `/img/l/${p.slug}.${extOf(ii.thumburl)}`, prev = oldBySlug[p.slug]?.photo;
      try { if (!(prev?.file === p.photo.file && prev.srcL === srcL && await exists("." + srcL))) await save(ii.thumburl, srcL); p.photo.srcL = srcL; } catch (e) {}
    }
  } catch (e) { console.log("large photos skipped:", String(e).slice(0, 60)); }
}
// Wide copies (1200 px) for link previews and Google Discover, for the people most in the news.
await mkdir("img/og", { recursive: true });
const wide = data.people.filter(p => p.day && p.photo?.src && p.photo.fullW >= 1200).sort((x, y) => y.day - x.day).slice(0, 40);
for (let k = 0; k < wide.length; k += 20) {
  const part = wide.slice(k, k + 20);
  try {
    const d = await getJson(`https://commons.wikimedia.org/w/api.php?format=json&action=query&prop=imageinfo&iiprop=url%7Csize&iiurlwidth=1200&titles=${part.map(p => encodeURIComponent("File:" + p.photo.file)).join("%7C")}`);
    const norm = {}; for (const n of d.query?.normalized || []) norm[n.from] = n.to;
    const pages = {}; for (const pg of Object.values(d.query?.pages || {})) pages[pg.title] = pg;
    for (const p of part) {
      const t = "File:" + p.photo.file, ii = (pages[norm[t] || t] || pages[t.replace(/_/g, " ")])?.imageinfo?.[0]; if (!ii?.thumburl) continue;
      const srcOg = `/img/og/${p.slug}.${extOf(ii.thumburl)}`, prev = oldBySlug[p.slug]?.photo;
      try { if (!(prev?.file === p.photo.file && prev.srcOg === srcOg && await exists("." + srcOg))) await save(ii.thumburl, srcOg); p.photo.srcOg = srcOg; p.photo.ogW = ii.thumbwidth; p.photo.ogH = ii.thumbheight; } catch (e) {}
    }
  } catch (e) { console.log("wide photos skipped:", String(e).slice(0, 60)); }
}
for (const p of data.people) { const prev = oldBySlug[p.slug]?.photo; if (p.photo && !p.photo.srcOg && prev?.srcOg && prev.file === p.photo.file) { p.photo.srcOg = prev.srcOg; p.photo.ogW = prev.ogW; p.photo.ogH = prev.ogH; } }
console.log("wide preview photos:", data.people.filter(p => p.photo?.srcOg).length);
console.log("large tile photos:", data.people.filter(p => p.photo?.srcL).length);
console.log(`photos: ${got} downloaded, ${kept} unchanged, ${failed} failed`);

// Split off the refreshed earlier people before the day and month snapshots are taken: they are not part of today's lists.
const seen = data.updated.slice(0, 10), tried = new Set(refresh);
const curSlugs = new Set(data.people.filter(p => !p._r).map(p => p.slug));
// A refreshed earlier person who is also in today's list stays only in today's list (it was stored twice before 8 Dec 2026).
// Copy, never edit in place: deleting _r on the original left every refreshed person in today's list a second time, with no rank.
const refreshed = data.people.filter(p => p._r && !curSlugs.has(p.slug)).map(({ _r, ...p }) => ({ ...p, stale: true, rank: null, trend: null, day: null, spike: null, seen }));
data.people = data.people.filter(p => !p._r);
for (const p of data.people) p.seen = seen;
// People who dropped out of this month's list keep their page (marked stale) so links never break.
await writeFile("data/from-news.json", JSON.stringify({ at: data.updated, checked: data.fromNews }, null, 1) + "\n");
console.log("added from headlines:", data.fromNews.filter(x => x.added).map(x => x.name).join(", ") || "none");
delete data.fromNews;
// Permanent snapshots for the archive: the day's most searched, and the month's ranking.
if (data.day) {
  await mkdir("data/days", { recursive: true });
  const f = `data/days/${data.day}.json`, prev = JSON.parse(await readFile(f, "utf8").catch(() => "{}"));
  const top = data.people.filter(p => p.day).sort((x, y) => y.day - x.day).slice(0, 30).map(p => ({ slug: p.slug, name: p.name, cat: p.cat, day: p.day, views: p.views, spike: p.spike, died: p.died || null, why: (prev.top || []).find(x => x.slug === p.slug)?.why || null }));
  await writeFile(f, JSON.stringify({ day: data.day, top }) + "\n");
}
await mkdir("data/months", { recursive: true });
await writeFile(`data/months/${data.month}.json`, JSON.stringify({ month: data.month, top: data.people.slice(0, 100).map(p => ({ slug: p.slug, name: p.name, cat: p.cat, views: p.views, trend: p.trend, died: p.died || null })) }) + "\n");
const now = new Set([...data.people, ...refreshed].map(p => p.slug));
const oldOnce = [...new Map(old.people.map(p => [p.slug, p])).values()];
const stale = [...refreshed, ...oldOnce.filter(p => !now.has(p.slug)).map(p => ({ ...p, stale: true, rank: null, trend: null, day: null, spike: null, seen: tried.has(p.wiki) ? seen : p.seen || null }))]; // no cap: a cap silently dropped 490 profile pages from the sitemap on 7-8 Dec 2026
data.people.push(...stale);
{ // Every person once: today's entry first, then a refreshed one, then the oldest kept copy.
  const seenSlug = new Set(), before = data.people.length; data.people = data.people.filter(p => !seenSlug.has(p.slug) && seenSlug.add(p.slug));
  if (before !== data.people.length) console.log("people: dropped", before - data.people.length, "repeated entries"); }
await writeFile("data/people.json", JSON.stringify(data) + "\n");
console.log("wrote data/people.json:", data.people.length - stale.length, "current +", stale.length, "earlier");
