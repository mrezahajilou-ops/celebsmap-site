// Data collection for CelebsMap. Pure functions: every network call goes through the getJson / getText
// arguments, so the same code runs in CI (Node) and can be exercised anywhere else.
// Sources: Wikimedia Pageviews API, Wikidata (CC0), Wikimedia Commons file metadata.

const REST = "https://wikimedia.org/api/rest_v1/metrics/pageviews";
const WD = "https://www.wikidata.org/w/api.php?format=json&origin=*";
const COMMONS = "https://commons.wikimedia.org/w/api.php?format=json&origin=*";

export const CATS = {
  Film: ["Q33999", "Q10800557", "Q10798782", "Q2526255", "Q3282637", "Q28389", "Q2405480", "Q2259451", "Q245068", "Q578109"],
  Music: ["Q177220", "Q639669", "Q753110", "Q488205", "Q2252262", "Q36834", "Q183945", "Q130857", "Q855091", "Q386854"],
  Sport: ["Q937857", "Q3665646", "Q10833314", "Q19204627", "Q10871364", "Q11513337", "Q13474373", "Q2066131", "Q11338576", "Q12299841", "Q11774891", "Q378622"],
  Media: ["Q947873", "Q4610556", "Q17125263", "Q5716684", "Q2722764"]
};
const OCC2CAT = {}; for (const [c, ids] of Object.entries(CATS)) for (const q of ids) OCC2CAT[q] = c;

// Licences that allow use on an ad-funded site. Anything else (NC, ND, fair use, unknown) is rejected.
export function licenceOk(l) {
  l = String(l || "");
  if (/\bNC\b|\bND\b|-NC|-ND|fair use|non-?free/i.test(l)) return false;
  return /^(CC0|CC BY( |-SA|$)|CC-BY|Public domain|PD\b|PDM|No restrictions|Attribution|OGL|GODL|KOGL)/i.test(l);
}
// Hospitals named as birthplace in Wikidata, mapped by hand to the city (checked 8 Dec 2026).
const PLACE_FIX = { "Centinela Hospital Medical Center": "Inglewood", "Charing Cross Hospital": "London", "Doctors Hospital": "New York City",
  "Guy's Hospital": "London", "Hadassah University Hospital, Mt. Scopus": "Jerusalem", "Kingston Hospital": "Kingston upon Thames",
  "Lenox Hill Hospital": "New York City", "Putney Hospital": "London", "Saint Thomas Hospital": "Nashville", "St Mary's Hospital": "London",
  "Walton Hospital": "Liverpool", "West Suburban Medical Center": "Oak Park", "Yale – New Haven Hospital": "New Haven" };
export const placeFix = (pl) => PLACE_FIX[pl] || pl;
export const slugify = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const strip = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&(lt|gt);/g, (m, c) => c === "lt" ? "<" : ">").replace(/\s+/g, " ").trim();
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { await fn(items[k]); } catch (e) { /* one failed item never stops the run */ } } })); }

export async function collectPeople(getJson, opt = {}) {
  const limit = opt.limit || 250, now = opt.now || new Date(), log = opt.log || (() => {});
  const mAgo = (k) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
  const ym = (d) => [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, "0")];
  const top = async (k) => { const [y, m] = ym(mAgo(k)); const d = await getJson(`${REST}/top/en.wikipedia/all-access/${y}/${m}/all-days`); return d.items[0].articles; };

  // 1. Most viewed articles of the last complete month (fall back one month early in a new month).
  let back = 1, arts;
  try { arts = await top(1); } catch (e) { back = 2; arts = await top(2); }
  let prevMap = {};
  try { for (const a of await top(back + 1)) prevMap[a.article] = a.views; } catch (e) {}
  const month = ym(mAgo(back)).join("-");
  arts = arts.filter(a => !/^(Special|Wikipedia|Portal|File|Help|Category|Template|User|Draft):|^Main_Page$/.test(a.article));
  log("articles in top list:", arts.length, "month", month);

  // 1b. Yesterday's most viewed articles: this is what makes the site react to events (awards, releases, matches, deaths).
  const dayMap = {}; let day = null;
  for (const k of [1, 2]) {
    try {
      const d = new Date(now - k * 864e5), [y, m] = ym(d), dd = String(d.getUTCDate()).padStart(2, "0");
      const r = await getJson(`${REST}/top/en.wikipedia/all-access/${y}/${m}/${dd}`);
      for (const x of r.items[0].articles) dayMap[x.article] = x.views;
      day = `${y}-${m}-${dd}`; break;
    } catch (e) {}
  }
  const inMonth = new Set(arts.map(x => x.article));
  const extra = Object.keys(dayMap).filter(t => !inMonth.has(t) && !/^(Special|Wikipedia|Portal|File|Help|Category|Template|User|Draft):|^Main_Page$/.test(t)).map(article => ({ article, views: 0 }));
  // Wider coverage: anyone who made a daily top list during the last opt.days days is a candidate too, best day first.
  const recent = {};
  for (let k = 2; k <= (opt.days || 0) + 1; k++) {
    if (!day) break;
    try {
      const d = new Date(Date.parse(day + "T00:00:00Z") - (k - 1) * 864e5), [y, m] = ym(d), dd = String(d.getUTCDate()).padStart(2, "0");
      const r = await getJson(`${REST}/top/en.wikipedia/all-access/${y}/${m}/${dd}`);
      for (const x of r.items[0].articles) if (!inMonth.has(x.article) && !(x.article in dayMap) && !/^(Special|Wikipedia|Portal|File|Help|Category|Template|User|Draft):|^Main_Page$/.test(x.article)) recent[x.article] = Math.max(recent[x.article] || 0, x.views);
    } catch (e) {}
  }
  extra.push(...Object.entries(recent).sort((a, b) => b[1] - a[1]).map(([article]) => ({ article, views: 0 })));
  log("earlier days:", opt.days || 0, "more candidate articles:", Object.keys(recent).length);
  // Names that keep appearing in today's headlines join too, without waiting for tomorrow's search numbers.
  const have = new Set(extra.map(x => x.article));
  // A name that is also in yesterday's list moves to the front, so the size limit below can never squeeze it out.
  for (const t of (opt.extraTitles || []).slice().reverse()) {
    const a = t.replace(/ /g, "_"); if (inMonth.has(a)) continue;
    const at = extra.findIndex(x => x.article === a);
    if (at >= 0) extra.unshift(extra.splice(at, 1)[0]); else { extra.unshift({ article: a, views: 0 }); have.add(a); }
  }
  log("yesterday's list:", day, Object.keys(dayMap).length, "articles,", extra.length, "not in the monthly list");

  // 2. Keep living-or-dead humans whose occupation is entertainment, music, sport or media. No office holders, no minors.
  const people = [], refs = new Set();
  const adultBefore = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  const take = async (list, cap) => { for (const batch of chunk(list, 50)) {
    if (people.length >= cap) break;
    let d; try { d = await getJson(`${WD}&action=wbgetentities&sites=enwiki&props=claims%7Csitelinks%7Cdescriptions%7Clabels&languages=en&sitefilter=enwiki&titles=${batch.map(a => encodeURIComponent(a.article.replace(/_/g, " "))).join("%7C")}`); } catch (e) { log("entity batch failed", String(e).slice(0, 80)); continue; }
    const byTitle = {}; for (const e of Object.values(d.entities || {})) if (e.sitelinks?.enwiki) byTitle[e.sitelinks.enwiki.title] = e;
    for (const a of batch) {
      const title = a.article.replace(/_/g, " "), e = byTitle[title]; if (!e?.claims) continue;
      const C = e.claims, val = (c) => c?.mainsnak?.datavalue?.value, ids = (p) => (C[p] || []).map(c => val(c)?.id).filter(Boolean);
      if (!ids("P31").includes("Q5")) continue;
      const occ = ids("P106");
      if (C.P39 || occ.includes("Q82955")) continue;
      const tally = {}; for (const q of occ) if (OCC2CAT[q]) tally[OCC2CAT[q]] = (tally[OCC2CAT[q]] || 0) + 1;
      let cat = Object.entries(tally).sort((x, y) => y[1] - x[1])[0]?.[0];
      if (!cat && C.P641 && (C.P54 || C.P1532 || C.P118 || C.P2416)) cat = "Sport";
      if (!cat) continue;
      const time = (p) => { const t = val((C[p] || [])[0]); if (!t?.time) return null; const m = t.time.match(/^\+(\d{4})-(\d\d)-(\d\d)/); if (!m) return null; return t.precision >= 11 ? `${m[1]}-${m[2]}-${m[3]}` : t.precision === 10 ? `${m[1]}-${m[2]}` : m[1]; };
      const born = time("P569"); if (!born) continue;
      if (new Date(born.length === 4 ? born + "-12-31" : born.length === 7 ? born + "-28" : born) > adultBefore) continue;
      const awards = (C.P166 || []).map(c => ({ q: val(c)?.id, y: (c.qualifiers?.P585?.[0]?.datavalue?.value?.time || "").slice(1, 5) || null })).filter(x => x.q).sort((x, y) => (y.y || "0").localeCompare(x.y || "0")).slice(0, 14);
      const works = ids("P800").slice(0, 8), occ3 = occ.filter(q => OCC2CAT[q]).slice(0, 6);
      // Extra career facts: current team (no end date), position, genres, labels, groups, schools.
      const teams = (C.P54 || []).filter(c => !c.qualifiers?.P582).map(c => val(c)?.id).filter(Boolean);
      const more = { team: (teams.length ? teams : ids("P54")).slice(-4), pos: ids("P413").slice(0, 1), genres: ids("P136").slice(0, 3), labels: ids("P264").slice(0, 2), groups: ids("P463").slice(0, 2), edu: ids("P69").slice(0, 2) };
      // Personal facts people look up most: height, spouse or partner, number of children, birth name, official profiles.
      const yr = (c, q) => (c.qualifiers?.[q]?.[0]?.datavalue?.value?.time || "").slice(1, 5) || null;
      const hv = val((C.P2048 || [])[0]), hu = (hv?.unit || "").split("/").pop(), hn = Math.abs(+hv?.amount || 0);
      let height = hu === "Q174728" ? hn : hu === "Q11573" ? hn * 100 : hu === "Q218593" ? hn * 2.54 : hu === "Q3710" ? hn * 30.48 : 0;
      height = height >= 120 && height <= 235 ? Math.round(height) : null;
      const spouses = (C.P26 || []).map(c => ({ q: val(c)?.id, from: yr(c, "P580"), to: yr(c, "P582") })).filter(x => x.q).slice(0, 6);
      const partners = (C.P451 || []).filter(c => !c.qualifiers?.P582).map(c => val(c)?.id).filter(Boolean).slice(0, 2);
      const kids = Math.round(+val((C.P1971 || [])[0])?.amount || 0) || (C.P40 || []).length || null;
      const str = (pp) => { const v = val((C[pp] || []).find(c => c.rank !== "deprecated")); return typeof v === "string" && v.length < 120 ? v : null; };
      const links = {}; for (const [k, pp] of Object.entries({ site: "P856", ig: "P2003", x: "P2002", tt: "P7085", yt: "P2397", imdb: "P345" })) { const v = str(pp); if (v) links[k] = v; }
      const nw = (C.P2218 || []).filter(c => c.rank !== "deprecated" && (val(c)?.unit || "").endsWith("/Q4917")).map(c => ({ v: Math.round(+val(c).amount), y: yr(c, "P585") })).filter(x => x.v >= 1e6).sort((a, b) => (b.y || "0").localeCompare(a.y || "0"))[0] || null;
      const p = { id: e.id, name: e.labels?.en?.value || title, slug: slugify(e.labels?.en?.value || title), wiki: a.article, desc: e.descriptions?.en?.value || "", cat, born, died: time("P570"),
        views: a.views, prev: prevMap[a.article] || null, file: val((C.P18 || [])[0]) || null, since: time("P2031")?.slice(0, 4) || null, awardsN: (C.P166 || []).length, nomsN: (C.P1411 || []).length, _more: more, _occ: occ3, _place: ids("P19")[0] || null, _country: ids("P27")[0] || null, _awards: awards, _works: works,
        height, kids: kids > 0 && kids < 30 ? kids : null, birthName: val((C.P1477 || [])[0])?.text || null, worth: nw, links: Object.keys(links).length ? links : null, _spouses: spouses, _partners: partners };
      for (const q of [...occ3, p._place, p._country, ...awards.map(x => x.q), ...works, ...Object.values(more).flat(), ...spouses.map(x => x.q), ...partners]) if (q) refs.add(q);
      if (people.some(o => o.slug === p.slug)) continue;
      people.push(p);
      if (people.length >= cap) break;
    }
  } };
  await take(arts, limit);
  // Event-driven additions: anyone who broke into yesterday's top list joins straight away, even if the month was quiet.
  await take(extra, people.length + (opt.extraLimit ?? 80) + Math.min(40, (opt.extraTitles || []).length));
  // Steady growth: every refresh also looks at one older month and a few older days, and adds people the site has never tracked.
  if (opt.backfill) {
    const r = Math.floor(now / 108e5), cand = {}, bad = /^(Special|Wikipedia|Portal|File|Help|Category|Template|User|Draft):|^Main_Page$/, known = opt.known || new Set();
    const add = (x) => { if (!inMonth.has(x.article) && !have.has(x.article) && !(x.article in dayMap) && !(x.article in recent) && !known.has(x.article) && !bad.test(x.article)) cand[x.article] = Math.max(cand[x.article] || 0, x.views); };
    try { for (const x of await top(back + 2 + (r % 10))) add({ article: x.article, views: x.views / 30 }); } catch (e) {}
    for (let j = 0; j < 4; j++) {
      try {
        const d = new Date(now - (14 + ((r * 4 + j) * 37) % 380) * 864e5), [y, m] = ym(d), dd = String(d.getUTCDate()).padStart(2, "0");
        const rr = await getJson(`${REST}/top/en.wikipedia/all-access/${y}/${m}/${dd}`);
        for (const x of rr.items[0].articles) add(x);
      } catch (e) {}
    }
    const before = people.length;
    await take(Object.entries(cand).sort((a, b) => b[1] - a[1]).map(([article]) => ({ article, views: 0 })), people.length + opt.backfill);
    log("backfill candidates:", Object.keys(cand).length, "new people:", people.length - before);
  }
  // Earlier people (no longer in today's lists) get their facts and page views refreshed a batch at a time. They are not ranked.
  if (opt.refresh?.length) {
    const before = people.length;
    await take(opt.refresh.map(t => ({ article: t, views: 0 })), people.length + opt.refresh.length);
    for (const p of people.slice(before)) p._r = true;
    log("earlier people refreshed:", people.length - before, "of", opt.refresh.length);
  }
  log("people kept:", people.length);

  // 3. English labels for everything referenced (occupations, places, countries, awards, works).
  const label = {};
  for (const batch of chunk([...refs], 50)) {
    try { const d = await getJson(`${WD}&action=wbgetentities&props=labels&languages=en&ids=${batch.join("%7C")}`); for (const e of Object.values(d.entities || {})) if (e.labels?.en) label[e.id] = e.labels.en.value; } catch (e) {}
  }
  // 4. Birthplace coordinates for the map (Wikidata Query Service).
  const coord = {};
  for (const batch of chunk([...new Set(people.map(p => p._place).filter(Boolean))], 60)) {
    try {
      const q = `SELECT ?p ?c WHERE { VALUES ?p { ${batch.map(x => "wd:" + x).join(" ")} } ?p wdt:P625 ?c }`;
      const d = await getJson("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q));
      for (const b of d.results.bindings) { const m = b.c.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/); if (m) coord[b.p.value.split("/").pop()] = [+(+m[1]).toFixed(2), +(+m[2]).toFixed(2)]; }
    } catch (e) { log("coords failed", String(e).slice(0, 80)); }
  }
  // 4b. Wikidata sometimes gives the hospital as the place of birth ("Kingston Hospital"): show the town it is in instead.
  const inTown = {};
  for (const batch of chunk([...new Set(people.map(p => p._place).filter(Boolean))], 60)) {
    try {
      const q = `SELECT ?p ?t WHERE { VALUES ?p { ${batch.map(x => "wd:" + x).join(" ")} } ?p wdt:P31/wdt:P279* wd:Q16917 . ?p wdt:P131 ?t }`;
      const d = await getJson("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q));
      for (const b of d.results.bindings) inTown[b.p.value.split("/").pop()] ||= b.t.value.split("/").pop();
    } catch (e) { log("hospital towns failed", String(e).slice(0, 80)); }
  }
  const townIds = [...new Set(Object.values(inTown))].filter(q => !label[q]);
  for (const batch of chunk(townIds, 50)) {
    try { const d = await getJson(`${WD}&action=wbgetentities&props=labels&languages=en&ids=${batch.join("%7C")}`); for (const e of Object.values(d.entities || {})) if (e.labels?.en) label[e.id] = e.labels.en.value; } catch (e) {}
  }
  for (const p of people) {
    p.occ = p._occ.map(q => label[q]).filter(Boolean);
    p.place = label[inTown[p._place]] || label[p._place] || null;
    if (p.place && PLACE_FIX[p.place]) p.place = PLACE_FIX[p.place]; p.country = label[p._country] || null; p.ll = coord[p._place] || null;
    p.awards = p._awards.map(x => ({ y: x.y, t: label[x.q] })).filter(x => x.t);
    p.works = p._works.map(q => label[q]).filter(Boolean);
    for (const [k, list] of Object.entries(p._more || {})) { const names = list.map(q => label[q]).filter(Boolean); if (names.length) p[k] = names; }
    // Show the club, not the national side, as the team.
    if (p.team) { const clubs = p.team.filter(t => !/national|under-\d+|olympic/i.test(t)); p.team = [(clubs.length ? clubs : p.team).pop()]; }
    const sp = p._spouses.map(x => ({ id: x.q, name: label[x.q], from: x.from, to: x.to })).filter(x => x.name); if (sp.length) p.spouse = sp;
    const pa = p._partners.map(q => ({ id: q, name: label[q] })).filter(x => x.name); if (pa.length) p.partner = pa;
    for (const k of ["height", "kids", "birthName", "links", "worth"]) if (p[k] == null) delete p[k];
    delete p._spouses; delete p._partners;
    delete p._occ; delete p._place; delete p._country; delete p._awards; delete p._works; delete p._more;
  }

  // 5. Photo: the person's main Wikidata image, accepted only with a licence that allows commercial use.
  for (const batch of chunk(people.filter(p => p.file), 40)) {
    let d; try { d = await getJson(`${COMMONS}&action=query&prop=imageinfo&iiprop=url%7Csize%7Cextmetadata&iiurlwidth=500&iiextmetadatafilter=LicenseShortName%7CLicenseUrl%7CArtist&titles=${batch.map(p => encodeURIComponent("File:" + p.file)).join("%7C")}`); } catch (e) { continue; }
    const norm = {}; for (const n of d.query?.normalized || []) norm[n.from] = n.to;
    const pages = {}; for (const pg of Object.values(d.query?.pages || {})) pages[pg.title] = pg;
    for (const p of batch) {
      const t = "File:" + p.file, ii = (pages[norm[t] || t] || pages[t.replace(/_/g, " ")])?.imageinfo?.[0]; if (!ii) continue;
      const x = ii.extmetadata || {}, lic = strip(x.LicenseShortName?.value);
      if (!licenceOk(lic) || !ii.thumburl) continue;
      p.photo = { file: p.file, thumb: ii.thumburl, w: ii.thumbwidth, h: ii.thumbheight, fullW: ii.width, fullH: ii.height, licence: lic, licenceUrl: x.LicenseUrl?.value || null, artist: strip(x.Artist?.value).slice(0, 90) || "Unknown author", page: ii.descriptionurl };
    }
  }
  // Small version for list avatars.
  for (const batch of chunk(people.filter(p => p.photo), 40)) {
    let d; try { d = await getJson(`${COMMONS}&action=query&prop=imageinfo&iiprop=url&iiurlwidth=120&titles=${batch.map(p => encodeURIComponent("File:" + p.file)).join("%7C")}`); } catch (e) { continue; }
    const norm = {}; for (const n of d.query?.normalized || []) norm[n.from] = n.to;
    const pages = {}; for (const pg of Object.values(d.query?.pages || {})) pages[pg.title] = pg;
    for (const p of batch) { const t = "File:" + p.file, ii = (pages[norm[t] || t] || pages[t.replace(/_/g, " ")])?.imageinfo?.[0]; if (ii?.thumburl) p.photo.thumbS = ii.thumburl; }
  }
  for (const p of people) delete p.file;
  log("with usable photo:", people.filter(p => p.photo).length);

  // 6. Twelve months of page views per person.
  const ts = (d) => ym(d).join("") + "0100";
  const lastDay = new Date(Date.UTC(mAgo(back).getUTCFullYear(), mAgo(back).getUTCMonth() + 1, 0));
  const endOfMonth = ym(lastDay).join("") + String(lastDay.getUTCDate()).padStart(2, "0") + "00";
  const order = [...people.filter(p => !p.views), ...people.filter(p => p.views)];
  await pool(order, 3, async (p) => {
    const d = await getJson(`${REST}/per-article/en.wikipedia/all-access/user/${encodeURIComponent(p.wiki)}/monthly/${ts(mAgo(back + 11))}/${endOfMonth}`);
    p.series = (d.items || []).map(i => [i.timestamp.slice(0, 4) + "-" + i.timestamp.slice(4, 6), i.views]);
    if (!p.views && p.series.length) p.views = p.series[p.series.length - 1][1];
    if (!p.prev && p.series.length > 1) p.prev = p.series[p.series.length - 2][1];
  });
  for (const p of people) { p.day = dayMap[p.wiki] || null; p.spike = p.day && p.views ? Math.round(p.day / (p.views / 30) * 10) / 10 : null; }
  people.sort((a, b) => b.views - a.views);
  people.filter(p => !p._r).forEach((p, i) => { p.rank = i + 1; p.trend = p.prev ? Math.round((p.views - p.prev) / p.prev * 100) : null; });
  const fromNews = (opt.extraTitles || []).map(t => { const p = people.find(x => x.wiki === t.replace(/ /g, "_")); return { name: t, added: !!(p && p.views > 0), note: p ? (p.views > 0 ? p.cat : "no page-view data") : (inMonth.has(t.replace(/ /g, "_")) ? "already in the monthly list" : "not a tracked kind of person, or no article by that name") }; });
  return { updated: now.toISOString(), month, day, people: people.filter(p => p.views > 0), fromNews };
}

// ---------- News: headlines and links only, from the outlets' own public RSS feeds ----------
export const FEEDS = [
  ["BBC", "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml"], ["BBC Sport", "https://feeds.bbci.co.uk/sport/rss.xml"],
  ["The Guardian", "https://www.theguardian.com/film/rss"], ["The Guardian", "https://www.theguardian.com/music/rss"], ["The Guardian", "https://www.theguardian.com/tv-and-radio/rss"],
  ["New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/Arts.xml"], ["New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/Movies.xml"], ["New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/Music.xml"],
  ["Variety", "https://variety.com/feed/"], ["Deadline", "https://deadline.com/feed/"], ["The Hollywood Reporter", "https://www.hollywoodreporter.com/feed/"],
  ["Billboard", "https://www.billboard.com/feed/"], ["Rolling Stone", "https://www.rollingstone.com/feed/"], ["IndieWire", "https://www.indiewire.com/feed/"],
  ["NME", "https://www.nme.com/feed"], ["Pitchfork", "https://pitchfork.com/feed/feed-news/rss"], ["Sky News", "https://feeds.skynews.com/feeds/rss/entertainment.xml"],
  ["The Independent", "https://www.independent.co.uk/arts-entertainment/rss"], ["ESPN", "https://www.espn.com/espn/rss/news"],
  ["CBS News", "https://www.cbsnews.com/latest/rss/entertainment"], ["ABC News", "https://abcnews.go.com/abcnews/entertainmentheadlines"]
];
const RUMOR = /\brumou?r|reportedly|set to star|\bset to (join|play|lead|direct|return)|eyed for|eyeing|linked (to|with)|\bmay (star|join|return|reunite)|\bcould (star|join|return|reunite)|sources? (say|tell|claim)|in talks|speculat|allegedly|\beyed\b|circling|said to be|\bteases?\b|\bdenies\b|shuts? down|debunk|\bconfirms?\b/i;
// Health, death, crime and pregnancy stories never go on the Rumor Radar.
const NOT_NEWS = /wordle|connections|crossword|quiz|horoscope|how to watch|where to watch|answers? (and|for)|\bdeals?\b|best .* to buy/i;
const TOO_SENSITIVE = /pregnan|baby bump|rehab|overdose|cancer|illness|diagnos|hospital|\bdies\b|\bdead\b|death|arrest|assault|abuse|lawsuit|\bsued?\b|rape|trial|charged|suicide/i;
export function classify(title) {
  if (!RUMOR.test(title) || TOO_SENSITIVE.test(title) || NOT_NEWS.test(title)) return null;
  const status = /\bdenies\b|denied|shuts? down|debunk|not true|\bno,/i.test(title) ? "Denied" : /\bconfirms?\b|confirmed|officially|it's official/i.test(title) ? "Confirmed" : "Unconfirmed";
  const cat = /collab|teams? up|duet|\bfeat\.|joins forces|partnership|reunion|reunite/i.test(title) ? "Collabs"
    : /album|tour\b|single\b|song|music|band\b|track|record|concert|festival|grammy|\bEP\b/i.test(title) ? "Music"
    : /film|movie|\bcast\b|role\b|sequel|series|season|director|reboot|marvel|netflix|\bstar in\b|spin-?off|oscar/i.test(title) ? "Film"
    : /dating|split|divorce|engaged|married|wedding|romance|girlfriend|boyfriend|feud|couple/i.test(title) ? "Personal" : "General";
  return { cat, status };
}
export function parseFeed(xml, source) {
  const out = [], pick = (b, tag) => { const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i")); return m ? strip(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")) : ""; };
  for (const b of xml.split(/<item[\s>]/i).slice(1)) {
    const title = pick(b, "title"), link = pick(b, "link") || (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || "", date = pick(b, "pubDate") || pick(b, "dc:date");
    const t = Date.parse(date);
    if (title.length < 20 || !/^https?:\/\//.test(link) || !t) continue;
    out.push({ t: title, u: link.trim(), s: source, d: new Date(t).toISOString() });
  }
  return out;
}
export async function collectNews(getText, people, old = [], opt = {}) {
  const now = opt.now || new Date(), log = opt.log || (() => {}), fresh = [];
  await pool(FEEDS, 4, async ([source, url]) => { const items = parseFeed(await getText(url), source); log(source, items.length); fresh.push(...items); });
  fresh.push(...(opt.extra || []));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // One combined pattern for every tracked name: a single pass per headline keeps this cheap enough for an edge function.
  const byName = {}; for (const p of people) if (p.name.length >= 5) byName[p.name.toLowerCase()] = p.slug;
  const names = Object.keys(byName).sort((a, b) => b.length - a.length);
  const big = names.length ? new RegExp(`(?<![\\p{L}])(?:${names.map(esc).join("|")})(?![\\p{L}])`, "giu") : null;
  const seen = new Set(), items = [];
  for (const it of [...fresh, ...old]) {
    const key = it.t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 70);
    if (seen.has(key) || seen.has(it.u)) continue; seen.add(key); seen.add(it.u);
    if (now - new Date(it.d) > 21 * 864e5 || new Date(it.d) - now > 36e5) continue;
    it.p = big ? [...new Set([...it.t.matchAll(big)].map(m => byName[m[0].toLowerCase()]).filter(Boolean))] : [];
    it.r = classify(it.t);
    if (it.x && (!it.r || !it.p.length)) continue;
    items.push(it);
  }
  items.sort((a, b) => b.d.localeCompare(a.d));
  return { updated: now.toISOString(), items: items.slice(0, 900) };
}

// ---------- "Why is this person in the news": headlines that mention one person (GDELT 2.0 DOC API, open data) ----------
// GDELT asks for at most one request every five seconds; callers space their requests.
const tidyTitle = (t) => strip(t).replace(/\s+([,.:;!?%])/g, "$1").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s+(['’])\s*s\b/g, "$1s").replace(/(\d)\s+-\s+(\d)/g, "$1-$2").replace(/\s+-\s+/g, " - ").replace(/\s*[|–—-]\s*[^|–—-]{3,40}$/, (m) => /\s[|]\s/.test(m) || m.length < 34 ? "" : m).trim();
export async function whyNews(getJson, name, opt = {}) {
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`"${name}" sourcelang:english`)}&mode=artlist&format=json&maxrecords=60&sort=datedesc&timespan=${opt.timespan || "3d"}`;
  const j = await getJson(url);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const full = new RegExp(esc(name), "i"), last = new RegExp(`(^|[^\\p{L}])${esc(name.split(/\s+/).pop())}([^\\p{L}]|$)`, "iu");
  const seen = new Set(), domains = new Set(), out = [];
  for (const a of j.articles || []) {
    const t = tidyTitle(a.title || ""), key = t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60);
    if (t.length < 25 || seen.has(key) || domains.has(a.domain) || !/^https?:\/\//.test(a.url || "") || TOO_SENSITIVE_WHY.test(t)) continue;
    seen.add(key); domains.add(a.domain);
    const m = String(a.seendate || "").match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/);
    out.push({ t, u: a.url, s: String(a.domain || "").replace(/^www\./, ""), d: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00.000Z` : new Date().toISOString(), k: full.test(t) ? 2 : last.test(t) ? 1 : 0 });
  }
  out.sort((x, y) => y.k - x.k || y.d.localeCompare(x.d));
  const named = out.filter(x => x.k > 0);
  return (named.length ? named.slice(0, 6) : out.slice(0, 3)).map(({ k, ...x }) => x);
}
// Only betting and shopping spam is dropped here; hard news (including deaths) stays, because it is the reason.
const SOCIAL = /^(facebook|x\.com|twitter|instagram|youtube|tiktok|reddit|threads|linkedin|pinterest|msn)\b/i;
const TOO_SENSITIVE_WHY = /\bodds\b|betting|sportsbook|promo code|coupon|\bdeal\b|how to watch|live stream|free stream|net worth|wife, |husband, |wordle|connections|crossword|\bhints?\b|answers? (and|for|today)|horoscope|\bquiz\b/i;

// Everything Google News' public RSS search has on one person from the last three days (headline, publisher, link).
export async function personFeed(getText, name) {
  const xml = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${name}" when:3d`)}&hl=en-US&gl=US&ceid=US:en`);
  if (!/<rss|<feed/i.test(xml)) throw new Error("not a feed");
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const full = new RegExp(esc(name), "i"), last = new RegExp(`(^|[^\\p{L}])${esc(name.split(/\s+/).pop())}([^\\p{L}]|$)`, "iu");
  const seen = new Set(), out = [];
  for (const b of xml.split(/<item[\s>]/i).slice(1)) {
    const pick = (tag) => { const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i")); return m ? strip(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")) : ""; };
    const src = pick("source"), link = pick("link"), when = Date.parse(pick("pubDate"));
    let t = pick("title"); if (src && t.endsWith(" - " + src)) t = t.slice(0, -(src.length + 3)).trim();
    const key = t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60);
    if (t.length < 25 || t.length > 150 || !when || !/^https?:\/\//.test(link) || seen.has(key) || TOO_SENSITIVE_WHY.test(t) || SOCIAL.test(src)) continue;
    seen.add(key);
    out.push({ t, u: link, s: (/^https?:\/\//.test(src) ? src.replace(/^https?:\/\//, "").replace(/\/.*$/, "") : src).replace(/^www\./, "") || "Google News", d: new Date(when).toISOString(), k: full.test(t) ? 2 : last.test(t) ? 1 : 0, trusted: TRUSTED.test(src) });
  }
  return out;
}
// The headlines that best explain why the person is in the news: one per outlet, named ones first.
export function pickWhy(feed) {
  const sources = new Set(), out = [];
  for (const x of feed) { if (sources.has(x.s)) continue; sources.add(x.s); out.push(x); }
  // Named in the headline first, then well-known outlets before small local ones, then newest.
  out.sort((x, y) => (y.k > 0) - (x.k > 0) || y.trusted - x.trusted || y.k - x.k || y.d.localeCompare(x.d));
  const named = out.filter(x => x.k > 0);
  return (named.length ? named.slice(0, 6) : out.slice(0, 3)).map(({ k, trusted, ...x }) => x);
}
// Rumor-style reports about the person, from established outlets only, with the full name in the headline.
export function pickRumors(feed, slug) {
  return feed.filter(x => x.k === 2 && x.trusted && classify(x.t)).slice(0, 5).map(({ k, trusted, ...x }) => ({ ...x, x: 1, p: [slug] }));
}
export async function whyNewsRss(getText, name) { return pickWhy(await personFeed(getText, name)); }

// ---------- Names in the news that are not tracked yet ----------
// Finds two- or three-word capitalised names that appear in at least two recent headlines no tracked person matched.
// Whether a name is really a person in film, music, sport or media is decided later by Wikidata, not here.
const NOT_A_NAME = /^(The|A|An|In|On|At|For|With|From|After|Before|How|Why|What|When|Who|Where|New|Best|Top|Box|Hall|Los|Las|San|St|Mr|Mrs|Ms|Dr|Sir|Dame|King|Queen|Prince|Princess|President|White|Super|World|Premier|Champions|Grand|Golden|Academy|Rock|Star|Black|Big|Real|Man|United|North|South|East|West|Hot|First|Last|This|That|These|Watch|Review|Trailer|Season|Episode|Week|Day|Year)$/;
export function headlineNames(items, opt = {}) {
  const now = opt.now || new Date(), counts = {};
  for (const it of items) {
    if ((it.p || []).length || now - new Date(it.d) > 36 * 36e5 || /^(ESPN|BBC Sport)$/.test(it.s)) continue;
    const seen = new Set();
    for (const m of it.t.matchAll(/(?<![\p{L}'’])(\p{Lu}[\p{Ll}]+(?:[-'’]\p{Lu}?[\p{Ll}]+)?(?:\s+(?:\p{Lu}\.|de|van|von|del|da|la|le)\s*)?(?:\s+\p{Lu}[\p{Ll}]+(?:[-'’]\p{Lu}?[\p{Ll}]+)?){1,2})(?:['’]s)?(?![\p{L}])/gu)) {
      const words = m[1].trim().replace(/['’]s$/, "").split(/\s+/);
      if (words.some(w => NOT_A_NAME.test(w))) continue;
      for (const name of words.length === 3 ? [words.join(" "), words.slice(0, 2).join(" "), words.slice(1).join(" ")] : [words.join(" ")]) { if (!seen.has(name)) { seen.add(name); counts[name] = (counts[name] || 0) + 1; } }
    }
  }
  return Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, opt.limit || 80).map(([name]) => name);
}

// ---------- Rumor search: reports about casting, releases, collaborations and relationships ----------
// Searches Google News' public RSS for rumor-style wording and keeps only headlines from established outlets.
// collectNews then keeps an item only if it names a tracked person and reads as a report (see classify).
const RUMOR_QUERIES = [
  'reportedly "in talks" OR "set to star" OR "eyed for" film OR series',
  'rumored OR rumoured album OR tour OR single OR comeback singer OR band',
  'reportedly collaboration OR duet OR "teams up" OR "team up" singer OR actor',
  '"dating rumors" OR "reportedly dating" OR "split rumors" OR "romance rumors"',
  'denies rumors OR rumours actor OR actress OR singer OR star',
  'confirms rumors OR rumours actor OR actress OR singer OR star'
];
const TRUSTED = /^(People|Variety|Deadline|The Hollywood Reporter|Billboard|Rolling Stone|Entertainment Weekly|EW\.com|BBC|The Guardian|The Independent|NME|Pitchfork|Us Weekly|E! Online|E! News|Vulture|IndieWire|Collider|Screen Rant|Vanity Fair|Elle|Vogue|GQ|Harper's BAZAAR|Cosmopolitan|TheWrap|Consequence|Stereogum|Complex|ESPN|Sky Sports|Sky News|CNN|NBC News|ABC News|CBS News|USA Today|Los Angeles Times|The New York Times|The Washington Post|AP News|Reuters|The Telegraph|The Times|HELLO! Magazine|Yahoo|Forbes|Today\.com|Just Jared|Page Six|Parade|Glamour|InStyle|Teen Vogue|Uproxx|Loudwire|Kerrang!|Digital Spy|Radio Times|Empire|Total Film|GamesRadar\+|Polygon|IGN|Decider|TVLine|Men's Health|Marca|Goal\.com|The Athletic)\b/i;
export async function collectRumorSearch(getText, opt = {}) {
  const log = opt.log || (() => {}), out = [], seen = new Set();
  for (const q of RUMOR_QUERIES) {
    try {
      const xml = await getText(`https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:2d")}&hl=en-US&gl=US&ceid=US:en`);
      let n = 0;
      for (const b of xml.split(/<item[\s>]/i).slice(1)) {
        const pick = (tag) => { const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i")); return m ? strip(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")) : ""; };
        const src = pick("source"), link = pick("link"), when = Date.parse(pick("pubDate"));
        let t = pick("title"); if (src && t.endsWith(" - " + src)) t = t.slice(0, -(src.length + 3)).trim();
        if (t.length < 25 || !when || !/^https?:\/\//.test(link) || !TRUSTED.test(src) || seen.has(t)) continue;
        seen.add(t); out.push({ t, u: link, s: src, d: new Date(when).toISOString(), x: 1 }); n++;
      }
      log("rumor search:", q.slice(0, 40), n); (opt.stats || []).push({ q, found: n });
    } catch (e) { log("rumor search failed:", q.slice(0, 40), String(e).slice(0, 50)); (opt.stats || []).push({ q, error: String(e).slice(0, 80) }); }
    if (opt.pause) await new Promise(r => setTimeout(r, opt.pause));
  }
  return out;
}
