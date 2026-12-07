// Movies and TV series for /movies/, /tv/ and /title/<slug>/.
// Candidates: films and series in Wikipedia's most-read lists (last month and the last few days), titles from live events,
// and the best-known credits of the people most searched on CelebsMap. Facts come from Wikidata, the overview from the
// Wikipedia summary (CC BY-SA, credited on the page), 12 months of page views from Wikimedia, headlines from Google News.
// No posters: they are copyrighted. Runs in CI with a time budget; keeps the previous data for anything it cannot refresh.
// Usage: node scripts/fetch-titles.mjs [maxTitles] [minutes]
import { readFile, writeFile } from "node:fs/promises";
import { slugify, personFeed, pickWhy } from "../lib/collect.mjs";

// Never push the site over Cloudflare's 20,000-file limit: the number of title pages adapts to the room left.
const { execSync } = await import("node:child_process");
let files = 0; try { files = +execSync("git ls-files | wc -l").toString().trim(); } catch (e) {}
const oldCount = (await readFile("data/titles.json", "utf8").then(t => JSON.parse(t).titles.length).catch(() => 0));
const MAX = Math.max(0, Math.min(+process.argv[2] || 150, files ? 19500 - files + oldCount : 150)), BUDGET = (+process.argv[3] || 7) * 60e3, start = Date.now();
const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)", accept: "application/json" };
const REST = "https://wikimedia.org/api/rest_v1/metrics/pageviews";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const left = () => BUDGET - (Date.now() - start);
async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) throw Object.assign(new Error("404"), { final: true });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { if (e.final || i >= tries) throw e; await sleep(2000 * i); }
  }
}
const getText = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA["user-agent"] }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); };
const read = async (f, d) => { try { return JSON.parse(await readFile(f, "utf8")); } catch (e) { return d; } };
const ym = (d) => [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, "0")];

// Instance-of values that make something a film or a series.
const FILM = new Set(["Q11424", "Q24862", "Q229390", "Q202866", "Q506240", "Q1257444", "Q20650540", "Q93204", "Q130232", "Q645928", "Q842256", "Q24869", "Q52207399", "Q17517379", "Q319221", "Q188473", "Q157394", "Q471839", "Q1054574", "Q622548", "Q200092", "Q959790", "Q2321734", "Q1200678"]);
const SERIES = new Set(["Q5398426", "Q15416", "Q1259759", "Q581714", "Q63952888", "Q526877", "Q21191270", "Q3464665", "Q117467246", "Q1366112", "Q7725310", "Q1137034", "Q2484376", "Q20937557", "Q1983062"]);
// Franchises, film series and list articles are not titles.
const NOT = new Set(["Q24856", "Q13406463", "Q196600", "Q1192080", "Q17517379"]);
const kindOf = (isa) => isa.some(q => NOT.has(q)) ? null : isa.some(q => SERIES.has(q)) ? "tv" : isa.some(q => FILM.has(q)) ? "movie" : null;

const old = await read("data/titles.json", { titles: [] });
// Runs every round, but only does the work every 3 hours (or when the list is new).
if (old.v === 5 && old.updated && Date.now() - Date.parse(old.updated) < 3 * 36e5 && old.titles.length) { console.log("titles: fresh enough, skipping"); process.exit(0); }
console.log("titles: room for", MAX, "title pages (repository has", files, "files)");
const oldBy = Object.fromEntries(old.titles.map(t => [t.id, t]));
const people = (await read("data/people.json", { people: [] })).people;
const events = (await read("data/events.json", { events: [] })).events;
const works = await read("data/works.json", {});

// 1. Candidates: article titles from the most-read lists.
const now = new Date(), cand = new Map();   // wiki title -> views signal
const addC = (a, v) => { if (!/^(Special|Wikipedia|Portal|File|Help|Category|Template|User|Draft|Main_Page)/.test(a)) cand.set(a, Math.max(cand.get(a) || 0, v)); };
try { const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)); const [y, mm] = ym(m); for (const x of (await getJson(`${REST}/top/en.wikipedia/all-access/${y}/${mm}/all-days`)).items[0].articles) addC(x.article, x.views / 30); } catch (e) { console.log("monthly top list failed:", String(e).slice(0, 60)); }
for (let k = 1; k <= 4; k++) { try { const d = new Date(now - k * 864e5), [y, mm] = ym(d), dd = String(d.getUTCDate()).padStart(2, "0"); for (const x of (await getJson(`${REST}/top/en.wikipedia/all-access/${y}/${mm}/${dd}`)).items[0].articles) addC(x.article, x.views); } catch (e) {} }
for (const e of events) if (e.type === "title" && e.wiki) addC(e.wiki, 1e5);
for (const t of old.titles) addC(t.wiki, (t.d30 || 0) / 30);
console.log("titles: candidate articles", cand.size);

// 2. Article titles -> Wikidata ids, then keep films and series.
const arts = [...cand.keys()], qOf = {};
for (let i = 0; i < arts.length && left() > 60e3; i += 50) {
  try {
    const r = await getJson(`https://en.wikipedia.org/w/api.php?format=json&action=query&prop=pageprops&ppprop=wikibase_item%7Cwikibase-shortdesc&redirects=1&titles=${arts.slice(i, i + 50).map(encodeURIComponent).join("%7C")}`);
    const norm = {}; for (const n of [...(r.query?.normalized || []), ...(r.query?.redirects || [])]) norm[n.to] = n.from;
    // Wikipedia's short description ("2026 film by…", "American television series") filters out everything else cheaply.
    for (const pg of Object.values(r.query?.pages || {})) if (pg.pageprops?.wikibase_item && /\b(film|movie|series|miniseries|sitcom|television|tv|anime|show|season|soap opera|serial|telenovela|drama)\b/i.test(pg.pageprops["wikibase-shortdesc"] || "") && !/\b(actor|actress|singer|rapper|player|director|producer|presenter|writer|filmmaker|comedian|character|company|studio|network|channel|franchise|list)\b/i.test(pg.pageprops["wikibase-shortdesc"] || "")) { qOf[pg.title.replace(/ /g, "_")] = pg.pageprops.wikibase_item; const f = norm[pg.title]; if (f) qOf[f.replace(/ /g, "_")] = pg.pageprops.wikibase_item; }
  } catch (e) {}
}
// Credits of the most searched people: their Wikidata ids are not stored, so they are looked up by label later only if room is left.
const ent = {};
async function loadEntities(ids, props = "claims%7Clabels%7Cdescriptions%7Csitelinks", reserve = 30e3) {
  // Wikidata refuses the whole request when one id in it no longer exists, so a failed batch is split and retried.
  const fetchBatch = async (ids) => {
    try {
      const r = await getJson(`https://www.wikidata.org/w/api.php?format=json&action=wbgetentities&props=${props}&languages=en&sitefilter=enwiki&ids=${ids.join("%7C")}`, 2);
      if (r.error) throw new Error(r.error.code || "error");
      for (const [q, v] of Object.entries(r.entities || {})) if (!v.missing) ent[q] = { ...(ent[q] || {}), ...v };
    } catch (e) { if (ids.length > 1 && left() > reserve) { const h = Math.ceil(ids.length / 2); await fetchBatch(ids.slice(0, h)); await fetchBatch(ids.slice(h)); } }
  };
  const need = [...new Set(ids)].filter(q => q && !(ent[q] && (props.includes("claims") ? ent[q].claims : ent[q].labels)));
  const batches = []; for (let i = 0; i < need.length; i += 50) batches.push(need.slice(i, i + 50));
  let b = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (b < batches.length && left() > reserve) {
      await fetchBatch(batches[b++]);
    }
  }));
}
await loadEntities(Object.values(qOf));
const claim = (e, p) => (e?.claims?.[p] || []).filter(c => c.rank !== "deprecated");
const ids = (e, p) => claim(e, p).map(c => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
const pool = [];
for (const [a, q] of Object.entries(qOf)) {
  const e = ent[q]; if (!e) continue;
  const kind = kindOf(ids(e, "P31")); if (!kind) continue;
  if (pool.some(x => x.id === q)) continue;
  pool.push({ id: q, wiki: (e.sitelinks?.enwiki?.title || a).replace(/ /g, "_"), kind, sig: cand.get(a) || 0 });
}
pool.sort((x, y) => y.sig - x.sig);
console.log("titles: films and series found", pool.length, "(movies", pool.filter(p => p.kind === "movie").length + ", series", pool.filter(p => p.kind === "tv").length + ")");

// 3. 30-day views for ranking; keep the top MAX.
const d1 = new Date(now - 864e5), d30 = new Date(now - 30 * 864e5), fmt = (d) => d.toISOString().slice(0, 10).replace(/-/g, "") + "00";
let idx = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (idx < Math.min(pool.length, MAX * 2) && left() > 120e3) {
    const t = pool[idx++];
    try { const r = await getJson(`${REST}/per-article/en.wikipedia/all-access/user/${encodeURIComponent(t.wiki)}/daily/${fmt(d30)}/${fmt(d1)}`, 2); const v = r.items.map(x => x.views); t.d30 = v.reduce((a, b) => a + b, 0); t.days = v.slice(-14); }
    catch (e) { t.d30 = oldBy[t.id]?.d30 || 0; }
  }
}));
const keep = pool.filter(t => t.d30).sort((x, y) => y.d30 - x.d30).slice(0, MAX);

// 4. Labels for everything the pages show.
const P = (e, p) => ids(e, p);
// Names in priority order: directors and lead cast first, then the rest, so a short time budget never loses the important ones.
const refs = new Set();
const pass = (props, n) => { for (const t of keep) { const e = ent[t.id]; for (const p of props) for (const q of P(e, p).slice(0, n)) refs.add(q); } };
pass(["P57", "P58", "P136", "P449"], 4); pass(["P161"], 8); pass(["P272", "P750", "P495", "P364", "P155", "P156", "P179", "P144"], 3); pass(["P161"], 18); pass(["P86", "P162"], 3); pass(["P166"], 12);
for (const t of keep) for (const c of claim(ent[t.id], "P444")) { const q = c.qualifiers?.P447?.[0]?.datavalue?.value?.id; if (q) refs.add(q); }
const labelsFrom = Date.now();
await loadEntities([...refs].filter(q => !ent[q]?.labels && !ent[q]?.sitelinks), "labels%7Csitelinks", 15e3);
console.log("titles: names fetched for", [...refs].filter(q => lab(q)).length, "of", refs.size, "in", Math.round((Date.now() - labelsFrom) / 1000), "s");
// English label, or the English Wikipedia title when the label is blank (it happens, e.g. after vandalism).
const lab = (q) => ent[q]?.labels?.en?.value || (ent[q]?.sitelinks?.enwiki?.title || "").replace(/\s*\([^)]*\)$/, "") || null;
// "The Odyssey (2026 film)" -> "The Odyssey"; the year and type are shown separately.
const cleanName = (n) => n.replace(/\s*\((\d{4} )?([A-Za-z]+ )?(film|movie|TV series|television series|miniseries|series|TV program)\)/gi, "").replace(/\s+/g, " ").trim();
const byPersonId = Object.fromEntries(people.map(p => [p.id, p.slug]));
const val = (c) => c?.mainsnak?.datavalue?.value;
// Dates: full day when Wikidata has it, otherwise just the year ("2002-00-00" -> "2002").
const year = (c) => { const v = val(c); const t = (v?.time || "").slice(1, 11); if (!t) return ""; return (v.precision || 11) >= 11 && !/-00/.test(t) ? t : t.slice(0, 4); };
const usd = (p, e) => { const cs = claim(e, p).filter(c => (val(c)?.unit || "").endsWith("/Q4917")); if (!cs.length) return null; return Math.max(...cs.map(c => Math.abs(+val(c).amount))) || null; };

// 5. Details, Wikipedia summary and headlines (one request each, time-boxed; old data kept when short of time).
let detailed = 0, newsDone = 0;
const out = [];
for (const t of keep) {
  const e = ent[t.id], o = oldBy[t.id] || {};
  const dates = claim(e, "P577").map(year).filter(d => /^\d{4}(-\d\d-\d\d)?$/.test(d)).sort((a, b) => a.slice(0, 4).localeCompare(b.slice(0, 4)) || b.length - a.length || a.localeCompare(b));
  const dur = claim(e, "P2047").map(val).find(v => v && /Q7727$/.test(v.unit || ""));
  const scores = [];
  for (const c of claim(e, "P444")) {
    const by = c.qualifiers?.P447?.[0]?.datavalue?.value?.id, v = String(val(c) || ""), meth = c.qualifiers?.P459?.[0]?.datavalue?.value?.id;
    const name = by === "Q105584" ? "Rotten Tomatoes" : by === "Q150248" ? "Metacritic" : by === "Q37312" ? "IMDb" : null;
    if (!name || !v || /audience|popcorn/i.test(lab(meth) || "")) continue;
    const at = (c.qualifiers?.P585?.[0]?.datavalue?.value?.time || "").slice(1, 11);
    const prev = scores.find(s => s.by === name); if (!prev || at > prev.at) { if (prev) scores.splice(scores.indexOf(prev), 1); scores.push({ by: name, v, at }); }
  }
  const people = (p, n) => P(e, p).slice(0, n).map(q => ({ id: q, n: lab(q), s: byPersonId[q] || null })).filter(x => x.n);
  const names = (p, n) => P(e, p).slice(0, n).map(lab).filter(Boolean);
  const rel = (p) => { const q = P(e, p)[0]; return q && lab(q) ? { id: q, n: lab(q), w: ent[q]?.sitelinks?.enwiki?.title || null } : null; };
  const item = {
    id: t.id, wiki: t.wiki, kind: t.kind, name: cleanName(lab(t.id) || t.wiki.replace(/_/g, " ")), slug: o.slug || slugify(cleanName(lab(t.id) || t.wiki.replace(/_/g, " ")) + (t.kind === "movie" && dates[0] ? "-" + dates[0].slice(0, 4) : t.kind === "tv" ? "-series" : "")),
    desc: e.descriptions?.en?.value || "", date: dates[0] || null, end: claim(e, "P582").map(year)[0] || null, start: claim(e, "P580").map(year)[0] || null,
    mins: dur ? Math.round(+dur.amount) : null, seasons: +val(claim(e, "P2437")[0])?.amount || null, episodes: +val(claim(e, "P1113")[0])?.amount || null,
    genres: names("P136", 4), country: names("P495", 3), lang: names("P364", 2), studio: names("P272", 3), dist: names("P750", 2), network: names("P449", 2),
    directors: people("P57", 4), writers: people("P58", 4), producers: people("P162", 3), music: people("P86", 2), cast: people("P161", 18),
    basedOn: rel("P144"), follows: rel("P155"), next: rel("P156"), series: rel("P179"),
    boxOffice: usd("P2142", e), budget: usd("P2130", e), scores, imdb: val(claim(e, "P345")[0]) || null,
    awards: P(e, "P166").map(lab).filter(Boolean).slice(0, 12), noms: P(e, "P1411").length, wins: P(e, "P166").length,
    d30: t.d30, days: t.days || o.days || [], series12: o.series12 || [], s12At: o.s12At || null, extract: o.extract || "", news: o.news || [], newsAt: o.newsAt || null, sumAt: o.sumAt || null
  };
  if (!item.date && !item.start && !item.cast.length && !item.genres.length) continue;   // nothing to show
  if (/^list of /i.test(item.name)) continue;
  out.push(item);
}
// Wikipedia summary: refreshed every 7 days.
for (const t of out) {
  if (left() < 90e3) break;
  if (t.extract && t.sumAt && Date.now() - Date.parse(t.sumAt) < 7 * 864e5) continue;
  try { const s = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.wiki)}`, 2); if (s.extract) { t.extract = s.extract.slice(0, 1400); t.sumAt = new Date().toISOString(); detailed++; } } catch (e) {}
  await sleep(150);
}
// 12 months of page views: refreshed every 3 days.
const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)), mA = (k) => new Date(Date.UTC(lastDay.getUTCFullYear(), lastDay.getUTCMonth() - k, 1));
const ts = (d) => ym(d).join("") + "0100", eom = ym(lastDay).join("") + String(lastDay.getUTCDate()).padStart(2, "0") + "00";
for (const t of out) {
  if (left() < 70e3) break;
  if (t.series12.length && t.s12At && Date.now() - Date.parse(t.s12At) < 3 * 864e5) continue;
  try { const r = await getJson(`${REST}/per-article/en.wikipedia/all-access/user/${encodeURIComponent(t.wiki)}/monthly/${ts(mA(11))}/${eom}`, 2); t.series12 = r.items.map(x => [x.timestamp.slice(0, 4) + "-" + x.timestamp.slice(4, 6), x.views]); t.s12At = new Date().toISOString(); } catch (e) {}
}
// Headlines: the 40 most searched titles, every 6 hours.
for (const t of out.slice(0, 40)) {
  if (left() < 40e3) break;
  if (t.newsAt && Date.now() - Date.parse(t.newsAt) < 6 * 36e5) continue;
  try { const q = t.name.replace(/\s*\(.*\)$/, ""); const f = await personFeed(getText, q); t.news = pickWhy(f.filter(x => x.k === 2)).slice(0, 6); t.newsAt = new Date().toISOString(); newsDone++; } catch (e) {}
  await sleep(400);
}
// Unique slugs.
const seen = {}; for (const t of out) { if (seen[t.slug]) t.slug += "-" + t.id.toLowerCase(); seen[t.slug] = 1; }
await writeFile("data/titles.json", JSON.stringify({ v: 5, updated: new Date().toISOString(), titles: out }) + "\n");
console.log(`titles: ${out.length} kept (movies ${out.filter(t => t.kind === "movie").length}, series ${out.filter(t => t.kind === "tv").length}), ${detailed} summaries, ${newsDone} headline searches, ${Math.round((Date.now() - start) / 1000)} s`);
