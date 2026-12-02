// Live events: what people are searching on Google right now, matched to celebrities and to films, shows and albums.
// Sources: Google Trends "trending now" RSS for eight English-speaking countries, plus our own headline feed
// (a tracked name in three or more outlets within six hours). Runs every round (about every 12 minutes).
// Writes data/events.json (kept 7 days) and data/trend-names.json (new people to add to the tracked list).
// Fails soft: if a source is unreachable the round goes on with what it has.
import { readFile, writeFile } from "node:fs/promises";
import { CATS, slugify } from "../lib/collect.mjs";

const GEOS = ["US", "GB", "CA", "AU", "IN", "IE", "NZ", "ZA"];
const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)" };
const now = Date.now(), iso = new Date(now).toISOString();
const read = async (f, d) => { try { return JSON.parse(await readFile(f, "utf8")); } catch (e) { return d; } };
const getText = async (u) => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); };
const getJson = async (u) => JSON.parse(await getText(u));
const dec = (s) => (s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).trim();
const tag = (s, t) => dec((s.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1]);
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const traffic = (t) => +String(t || "").replace(/[^0-9]/g, "") || 0;
// A headline is about a person when it opens with their name (or does after a colon or dash): "Bad Bunny is…", "Spotify Wrapped: Bad Bunny…".
// Being mentioned ("…saxophonist for Prince, has died") does not count.
const subject = (name, title) => { const n = norm(name); return n.length > 3 && title.split(/\s[:|\u2013\u2014-]\s|:\s/).some(seg => { const t = norm(seg).replace(/^(sir|dame|dr|the late|late|actor|actress|singer|rapper|star) /, ""); return (t + " ").startsWith(n + " ") || t.startsWith(n + "s "); }); };
// A film, show or album only counts when the headlines talk about it as one.
const MEDIA = /\b(season|series|episode|finale|film|movie|trailer|box office|premiere|sequel|prequel|remake|review|drama|thriller|comedy|documentary|streaming|ott|release|renewed|cancell?ed|cast|netflix|hbo|max|disney\+?|hulu|prime video|apple tv|paramount|peacock|bbc|itv|channel 4|cbs|nbc|abc|fox|showtime|starz|album|single|song|tracklist|tour|soundtrack)\b/i;
const titleOk = (heads) => heads.filter(h => MEDIA.test(h.t)).length >= Math.min(2, heads.length);
const OBIT = /\b(dies|died|dead at|death|obituary|passes away|passed away|tributes? (pour|paid|flow)|rip\b|funeral)\b/i;

const OCC2CAT = {}; for (const [c, ids] of Object.entries(CATS)) for (const q of ids) OCC2CAT[q] = c;
const KIND = { Q11424: "film", Q24862: "film", Q229390: "film", Q202866: "film", Q5398426: "TV series", Q15416: "TV series", Q1259759: "TV series", Q581714: "TV series", Q63952888: "TV series", Q526877: "web series", Q482994: "album", Q208569: "album", Q134556: "single", Q7366: "song", Q105543609: "song" };

const people = (await read("data/people.json", { people: [] })).people;
const news = (await read("data/news.json", { items: [] })).items;
const old = await read("data/events.json", { events: [] });
const cache = await read("data/trend-cache.json", {});   // trend term -> resolution, so Wikipedia is asked once per term
const events = {}; for (const e of old.events) if (now - Date.parse(e.first) < 7 * 864e5) events[e.id] = e;

// Tracked names, longest first, to spot "hollywood reporter taylor swift" style terms and headlines.
const byName = people.filter(p => p.name && p.name.split(" ").length >= 2).map(p => [norm(p.name), p]).sort((a, b) => b[0].length - a[0].length);
const findTracked = (text) => { const t = " " + norm(text) + " "; for (const [n, p] of byName) if (t.includes(" " + n + " ")) return p; return null; };

// Resolve a term with Wikipedia search, then check Wikidata: an adult, non-politician in film, music, sport or media,
// or a film, series, album or song. The article title must match the term closely, so "snap" never becomes a person.
async function resolve(term) {
  if (cache[term] && now - Date.parse(cache[term].at) < 3 * 864e5) return cache[term].r;
  let r = null;
  try {
    const s = await getJson(`https://en.wikipedia.org/w/api.php?format=json&action=query&list=search&srlimit=3&srsearch=${encodeURIComponent(term)}`);
    const nt = norm(term);
    const hit = (s.query?.search || []).find(x => { const base = norm(x.title.replace(/\s*\(.*\)$/, "")); return base.length >= 4 && (nt.includes(base) || (base.includes(nt) && nt.split(" ").length >= 2)); });
    if (hit) {
      const pp = await getJson(`https://en.wikipedia.org/w/api.php?format=json&action=query&prop=pageprops&ppprop=wikibase_item&redirects=1&titles=${encodeURIComponent(hit.title)}`);
      const pg = Object.values(pp.query?.pages || {})[0], qid = pg?.pageprops?.wikibase_item;
      if (qid) {
        const e = (await getJson(`https://www.wikidata.org/w/api.php?format=json&action=wbgetentities&props=claims%7Clabels&languages=en&ids=${qid}`)).entities[qid];
        const ids = (p) => (e.claims?.[p] || []).map(c => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
        const isa = ids("P31"), occ = ids("P106");
        if (isa.includes("Q5")) {
          const born = (e.claims?.P569?.[0]?.mainsnak?.datavalue?.value?.time || "").slice(1, 5);
          const cat = occ.map(q => OCC2CAT[q]).find(Boolean);
          const adult = born && +born <= new Date(now).getUTCFullYear() - 18;
          if (cat && adult && !e.claims?.P39 && !occ.includes("Q82955")) r = { type: "person", name: e.labels?.en?.value || pg.title, wiki: pg.title.replace(/ /g, "_"), qid, cat };
        } else {
          const kind = isa.map(q => KIND[q]).find(Boolean);
          if (kind) r = { type: "title", name: e.labels?.en?.value || pg.title, wiki: pg.title.replace(/ /g, "_"), qid, kind };
        }
      }
    }
  } catch (e) { console.log("resolve failed:", term, String(e).slice(0, 60)); return undefined; }
  cache[term] = { at: iso, r };
  return r;
}

// The site is English-only: skip headlines that are clearly in another language.
const FOREIGN = /[«»¿¡]|\b(el|los|las|del|para|contra|frente|pero|una|ein|eine|und|der|die|das|nicht|les|des|une|pour|avec|não|uma|che|della|sono)\b/gi;
const english = (t) => /[«»¿¡]/.test(t) ? false : (t.match(FOREIGN) || []).length < 2 && !/[^\u0000-\u024F\u2010-\u206F\u20AC]/.test(t);
function upsert(key, base, heads, geo, t) {
  heads = heads.filter(h => english(h.t));
  const day = iso.slice(0, 10);
  const id = `${key}-${day}`;
  const ev = events[id] ||= { id, ...base, day, first: iso, geos: {}, heads: [] };
  ev.last = iso; ev.name = base.name;
  if (geo) ev.geos[geo] = Math.max(ev.geos[geo] || 0, t || 0);
  for (const h of heads) if (h.t && h.u && !ev.heads.some(x => x.u === h.u || x.t === h.t)) ev.heads.push({ ...h, seen: iso });
  ev.heads = ev.heads.filter(h => english(h.t)).slice(-20);
  ev.death = base.type === "person" && ev.heads.filter(h => OBIT.test(h.t) && subject(ev.name, h.t)).length >= 2 ? 1 : 0;
  return ev;
}

// 1. Google Trends.
let trendItems = 0, matched = 0;
for (const geo of GEOS) {
  let xml;
  try { xml = await getText(`https://trends.google.com/trending/rss?geo=${geo}`); } catch (e) { console.log(`trends ${geo} unavailable:`, String(e).slice(0, 60)); continue; }
  for (const item of xml.split("<item>").slice(1)) {
    trendItems++;
    const term = tag(item, "title"), t = traffic(tag(item, "ht:approx_traffic"));
    const heads = item.split("<ht:news_item>").slice(1).map(n => ({ t: tag(n, "ht:news_item_title"), u: tag(n, "ht:news_item_url"), s: tag(n, "ht:news_item_source") })).filter(h => h.t && /^https?:\/\//.test(h.u));
    const tracked = findTracked(term) || (heads.length ? null : null);
    let base = null;
    if (tracked) base = { type: "person", key: tracked.slug, name: tracked.name, wiki: tracked.wiki, cat: tracked.cat, tracked: 1 };
    else {
      const r = await resolve(term);
      if (r?.type === "person") { const tp = people.find(p => p.id === r.qid); base = { type: "person", key: tp?.slug || slugify(r.name), name: tp?.name || r.name, wiki: r.wiki, cat: tp?.cat || r.cat, tracked: tp ? 1 : 0 }; }
      else if (r?.type === "title") base = { type: "title", key: slugify(r.name), name: r.name, wiki: r.wiki, kind: r.kind };
    }
    if (!base) continue;
    if (base.type === "title" && !titleOk(heads)) continue;
    // At least one headline has to name the person or title, as a second check on the match.
    const nb = norm(base.name).split(" ").filter(w => w.length > 2);
    if (heads.length && !heads.some(h => nb.some(w => norm(h.t).includes(w)))) continue;
    const ev = upsert(base.key, base, heads, geo, t); ev.terms = [...new Set([...(ev.terms || []), term])].slice(0, 6); matched++;
  }
}
console.log(`trends: ${trendItems} items read, ${matched} matched to celebrities or titles`);

// 2. Our own headlines: a tracked name in at least three outlets within six hours is an event even if Google Trends missed it.
const recent = news.filter(i => now - Date.parse(i.d) < 6 * 36e5), tally = {};
const bySlug = Object.fromEntries(people.map(p => [p.slug, p]));
for (const it of recent) for (const sl of it.p || []) if (bySlug[sl] && bySlug[sl].name.includes(" ") && subject(bySlug[sl].name, it.t)) (tally[sl] ||= []).push(it);
for (const [sl, items] of Object.entries(tally)) {
  const outlets = new Set(items.map(i => i.s)); if (outlets.size < 3) continue;
  const p = bySlug[sl];
  upsert(sl, { type: "person", key: sl, name: p.name, wiki: p.wiki, cat: p.cat, tracked: 1 }, items.map(i => ({ t: i.t, u: i.u, s: i.s })), null, 0);
}

for (const [id, e] of Object.entries(events)) if (e.type === "title" && !titleOk(e.heads)) delete events[id];
// Score: Google traffic across countries, plus outlets; recent first.
const list = Object.values(events).map(e => ({ ...e, score: Object.values(e.geos).reduce((a, b) => a + b, 0) + new Set(e.heads.map(h => h.s)).size * 2000 })).sort((a, b) => b.last.localeCompare(a.last) || b.score - a.score);
await writeFile("data/events.json", JSON.stringify({ updated: iso, events: list }) + "\n");
const cacheKeep = Object.fromEntries(Object.entries(cache).filter(([k, v]) => now - Date.parse(v.at) < 7 * 864e5));
await writeFile("data/trend-cache.json", JSON.stringify(cacheKeep) + "\n");

// New people for the tracked list. If there are any and the last big refresh was over an hour ago, ask for one now.
const newPeople = [...new Set(list.filter(e => e.type === "person" && !e.tracked && now - Date.parse(e.last) < 864e5).map(e => e.wiki))];
await writeFile("data/trend-names.json", JSON.stringify(newPeople) + "\n");
const pu = (await read("data/people.json", {})).updated;
if (newPeople.length && pu && now - Date.parse(pu) > 36e5) { await writeFile("data/.force", "events\n"); console.log("new people in the news, big refresh requested:", newPeople.slice(0, 8).join(", ")); }
console.log(`events: ${list.length} in the last 7 days, ${list.filter(e => now - Date.parse(e.last) < 6 * 36e5).length} active in the last 6 hours`);
