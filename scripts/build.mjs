// Static site builder for CelebsMap. Reads data/people.json and data/news.json, writes every page.
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";

// Set to true to let search engines index the site (needs a complete imprint first).
const LIVE = true;
const SITE = "https://celebsmap.com";

const people = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}'));
const news = JSON.parse(await readFile("data/news.json", "utf8").catch(() => '{"items":[]}'));
const whyData = JSON.parse(await readFile("data/why.json", "utf8").catch(() => "{}"));
const hall = JSON.parse(await readFile("data/hall.json", "utf8").catch(() => "{}"));
// Percentages against a near-zero base are noise, not news: drop them.
for (const p of people.people) { if (!(p.prev >= 20000)) p.trend = null; else if (p.trend > 999) p.trend = 999; if (!(p.views >= 30000)) p.spike = null; else if (p.spike >= 10) p.spike = Math.round(p.spike); }
for (const p of people.people) p.occ = (p.occ || []).filter((o, i, a) => !a.some((q, j) => j !== i && q !== o && new RegExp(`(^|[^a-z])${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i").test(q)));
{ const seen = new Set(); people.people = people.people.filter(p => !seen.has(p.slug) && seen.add(p.slug)); for (const p of people.people) if (!p.stale && p.rank == null) p.stale = true; }
const P = people.people, current = P.filter(p => !p.stale), bySlug = Object.fromEntries(P.map(p => [p.slug, p]));
if (!current.length) { console.log("no people data yet, nothing to build"); process.exit(0); }
// Lead with the occupation the one-line description uses ("American actor" -> film actor before baseball player).
for (const p of P) {
  const d = (p.desc || "").toLowerCase(), key = (o) => d.includes(o.toLowerCase()) ? 0 : d.includes(o.toLowerCase().split(" ").pop()) ? 1 : 2;
  p.occ = p.occ.map((o, i) => [o, i]).sort((a, b) => key(a[0]) - key(b[0]) || a[1] - b[1]).map(x => x[0]).slice(0, 3);
  // "Member of" is for bands and groups, not academies, unions or companies.
  // A team and a position only describe athletes; a band only describes musicians.
  if (p.cat !== "Sport") { delete p.team; delete p.pos; }
  if (p.cat !== "Music") delete p.groups;
  if (p.groups) { p.groups = p.groups.filter(g => !/academy|company|society|association|union|guild|order of|committee|federation|institute|college|foundation|council|hall of fame|party|university|church|league/i.test(g)); if (!p.groups.length) delete p.groups; }
}
// A death date is the one fact that must never be wrong. If a recent one comes with plenty of headlines and none of them mentions a death, do not show it until one does.
{
  const obit = /\b(dies|died|dead|death|obituary|tributes?|passes away|passed away|killed|funeral|mourn\w*|remember(s|ed|ing)?|rip|memorial|aged \d+)\b/i, cut = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  for (const p of P) if (p.died && p.died >= cut) {
    const heads = [...(whyData[p.slug]?.items || []), ...news.items.filter(i => (i.p || []).includes(p.slug))].map(i => i.t);
    if (heads.length >= 3 && !heads.some(h => obit.test(h))) { console.log("death date held back, no headline confirms it:", p.name, p.died); p.diedHeld = p.died; p.died = null; if (/\(\d{4}[–-]\d{4}\)/.test(p.desc || "")) p.desc = p.desc.replace(/\s*\(\d{4}[–-]\d{4}\)/, ""); }
  }
}
const byId = Object.fromEntries(P.map(p => [p.id, p]));
const bySlugAll = Object.fromEntries(P.map(p => [p.slug, p]));
// Live events (scripts/fetch-events.mjs): one page per person or title per day, at the same address as the daily explainer.
const liveData = JSON.parse(await readFile("data/events.json", "utf8").catch(() => '{"events":[]}'));
const SENS_LIVE = /surger|health|weight|pounds|diagnos|cancer|rehab|overdose|pregnan|illness|hospital|abuse|assault|arrest|lawsuit|\bsued?\b|charged|trial|suicide|custody|divorce filing/i;
const liveEvents = liveData.events.filter(e => e.heads?.length >= 1 && (e.type === "title" || e.heads.length >= 1)).map(e => ({ ...e, url: `/why/${e.key}-${e.day}/`, g: Object.values(e.geos || {}).reduce((a, b) => a + b, 0), outlets: [...new Set(e.heads.map(h => h.s))] }));
const liveBy = Object.fromEntries(liveEvents.map(e => [`${e.key}-${e.day}`, e]));
const liveNow = liveEvents.filter(e => Date.now() - Date.parse(e.last) < 12 * 36e5 && (e.g >= 500 || e.outlets.length >= 3)).sort((a, b) => (b.g + b.outlets.length * 2000) - (a.g + a.outlets.length * 2000));
const subjOf = (name, t) => { const n = name.toLowerCase(); return t.toLowerCase().split(/\s[:|\u2013\u2014-]\s|:\s/).some(seg => seg.replace(/^(sir|dame|dr) /, "").startsWith(n)) ? 1 : 0; };
const gfmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M+" : n >= 1e3 ? Math.round(n / 1e3) + "K+" : n + "+";
const ago = (d) => { const m = Math.max(1, Math.round((Date.now() - Date.parse(d)) / 6e4)); return m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
// Movies and series (scripts/fetch-titles.mjs).
const titlesData = JSON.parse(await readFile("data/titles.json", "utf8").catch(() => '{"titles":[]}'));
const cleanGenre = (g) => { const x = g.replace(/\s+(film|films|television series|tv series|series|television program|anime|music)$/i, "").trim(); return x ? x[0].toUpperCase() + x.slice(1) : g; };
const TITLES = titlesData.titles.filter(t => t.name && t.slug).map(t => ({ ...t, genres: [...new Set((t.genres || []).map(cleanGenre))] }));
const tUrl = (t) => `/title/${t.slug}/`;
const titleByName = {}; for (const t of TITLES) { titleByName[t.name.toLowerCase()] ||= t; titleByName[t.name.toLowerCase().replace(/\s*\(.*\)$/, "")] ||= t; }
const titlesOf = {}; for (const t of TITLES) for (const c of [...t.cast, ...t.directors]) if (c.s) { const l = (titlesOf[c.s] ||= []); if (!l.includes(t)) l.push(t); }
// Listed companies behind films and series, for the Stock Analiz box on title pages.
const TICKERS = [[/warner|hbo|new line|dc studios|dc entertainment/i, "WBD", "Warner Bros. Discovery"], [/disney|marvel|pixar|lucasfilm|20th century|searchlight|hulu|\bfx\b/i, "DIS", "Disney"], [/universal|focus features|dreamworks|illumination|peacock|nbc/i, "CMCSA", "Comcast"], [/netflix/i, "NFLX", "Netflix"], [/amazon|\bmgm\b|prime video/i, "AMZN", "Amazon"], [/apple/i, "AAPL", "Apple"], [/sony|columbia pictures|tristar|crunchyroll/i, "SONY", "Sony"], [/lionsgate|lions gate/i, "LION", "Lionsgate"]];
const tickersOf = (t) => { const out = []; for (const n of [...t.studio, ...t.dist, ...t.network]) for (const [re, tk, co] of TICKERS) if (re.test(n) && !out.some(o => o[0] === tk)) out.push([tk, co, n]); return out.slice(0, 3); };
const GENRE_HUE = (g) => { let h = 0; for (const c of String(g || "film")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const tYear = (t) => { if (t.kind !== "tv") return (t.date || "").slice(0, 4); const a = (t.start || t.date || "").slice(0, 4), b = (t.end || "").slice(0, 4); return !a ? "" : b && b !== a ? `${a}–${b}` : b ? a : `${a}–`; };
const tCard = (t, i) => { const h = GENRE_HUE(t.genres[0]); const faces = t.cast.filter(c => c.s && bySlugAll[c.s]?.photo).slice(0, 3).map(c => bySlugAll[c.s]); return `<a class="tcard" href="${tUrl(t)}" style="--h:${h}">${i != null ? `<span class="trank">${i + 1}</span>` : ""}<span class="tposter"><b>${esc(t.name.replace(/\s*\(.*\)$/, ""))}</b><small>${esc([t.kind === "tv" ? "Series" : "Film", tYear(t)].filter(Boolean).join(" · "))}</small>${faces.length ? `<span class="tfaces">${faces.map(p => face(p, "sm")).join("")}</span>` : ""}</span><span class="tmeta"><small>${esc(t.genres.slice(0, 2).join(" · ") || (t.kind === "tv" ? "Series" : "Film"))}</small><i>${num(t.d30)} searches in 30 days</i></span></a>`; };
const money2 = (v) => v >= 1e9 ? `$${(v / 1e9).toFixed(2).replace(/0$/, "")} billion` : `$${Math.round(v / 1e6)} million`;

// Stock Analiz: the sister site, promoted across CelebsMap.
const SA = "https://stockanaliz.com";
// The companies around a person, for a Stock Analiz box on every profile. Facts about the business only, no advice.
const CO = { NFLX: "Netflix", DIS: "Disney", WBD: "Warner Bros. Discovery", CMCSA: "Comcast (Universal, NBC)", SPOT: "Spotify", LYV: "Live Nation", WMG: "Warner Music Group", NKE: "Nike", MANU: "Manchester United", TKO: "TKO Group (UFC, WWE)", FOXA: "Fox", META: "Meta (Instagram)", GOOGL: "Alphabet (YouTube)", AAPL: "Apple", AMZN: "Amazon", SONY: "Sony", LION: "Lionsgate", IMAX: "IMAX" };
const WHY = { NFLX: "streams more films and series than anyone", DIS: "owns Marvel, Pixar, Lucasfilm and ESPN", WBD: "owns Warner Bros., HBO and DC", "CMCSA": "owns Universal Pictures and NBC", SPOT: "pays out much of what music earns from streaming", LYV: "runs Ticketmaster and the biggest tours", WMG: "is one of the three big record labels", NKE: "signs more top athletes than any other brand", MANU: "is a football club listed on the New York Stock Exchange", TKO: "owns the UFC and WWE", FOXA: "shows the NFL every Sunday", META: "owns Instagram, where stars reach their fans", GOOGL: "owns YouTube", AAPL: "runs Apple TV and Apple Music", AMZN: "runs Prime Video and owns MGM", SONY: "owns Columbia Pictures and Sony Music", LION: "makes The Hunger Games and John Wick", IMAX: "runs the biggest screens in cinema" };
const moneyTickers = (p) => {
  const occ = (p.occ || []).join(" ");
  if (p.cat === "Music") return ["SPOT", "LYV", "WMG"];
  if (p.cat === "Sport") return /wrestler|mixed martial|boxer/.test(occ) ? ["TKO", "NKE"] : /association football/.test(occ) ? ["NKE", "MANU"] : /American football/.test(occ) ? ["FOXA", "DIS", "NKE"] : ["NKE", "DIS"];
  if (p.cat === "Media") return ["META", "GOOGL"];
  const fromTitles = []; for (const t of titlesOf[p.slug] || []) for (const [tk] of tickersOf(t)) if (!fromTitles.includes(tk)) fromTitles.push(tk);
  return [...fromTitles, "NFLX", "DIS", "WBD"].filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
};
const moneyBox = (p) => { const tk = moneyTickers(p).filter(x => CO[x]);
  return `<aside class="sabox"><div><b>The business around ${esc(p.name)}</b><p>${tk.map(x => `<a href="${SA}/stock/#${x}" rel="sponsored nofollow noopener">${esc(CO[x].replace(/ \(.*\)/, ""))} (${x})</a> ${WHY[x]}`).join(". ")}. Scores, fair value and ten years of financials for each, free on Stock Analiz.</p></div><a class="sabtn" href="${SA}/stock/#${tk[0]}" rel="sponsored nofollow noopener">See ${tk[0]} →</a></aside>`; };
const saBox = (lead) => `<aside class="sabox"><div><b>${lead || "Following the money?"}</b><p>Stock Analiz is our free site for US stocks: a five-part score, fair value, ten years of financials and what the super investors are buying.</p></div><a class="sabtn" href="${SA}/" rel="sponsored nofollow noopener">Open Stock Analiz →</a></aside>`;
// Net worth estimates with a named source (data/worth.json) replace the older Wikidata figure.
const worthData = JSON.parse(await readFile("data/worth.json", "utf8").catch(() => "{}"));
for (const [sl, w] of Object.entries(worthData)) if (bySlugAll[sl]) bySlugAll[sl].worth = w;
// Written stories (data/articles/*.json): paragraphs with [[slug|Name]] links to profiles, and a list of sources.
const stories = [];
for (const f of (await readdir("data/articles").catch(() => [])).filter(f => f.endsWith(".json"))) { try { stories.push(JSON.parse(await readFile("data/articles/" + f, "utf8"))); } catch (e) { console.log("story skipped:", f); } }
stories.sort((a, b) => b.date.localeCompare(a.date));
// Hand-written profiles (data/bios/<slug>.json, from 15 Dec 2026): who the person is, in a few paragraphs, written from the
// sources listed in the file. Google's December 2026 spam update pushed the template-built star pages down; the pages people
// searched most get real writing first.
const BIOS = {};
// The bios live in one file (data/bios.json, slug -> bio) so they do not add a file each to the deployment, which is capped
// near Cloudflare's 20,000-file limit; a separate data/bios/<slug>.json added later still works and wins over the same slug.
for (const [slug, b] of Object.entries(JSON.parse(await readFile("data/bios.json", "utf8").catch(() => "{}")))) if (b?.text?.length) BIOS[slug] = b;
for (const f of (await readdir("data/bios").catch(() => [])).filter(f => f.endsWith(".json"))) { try { const b = JSON.parse(await readFile("data/bios/" + f, "utf8")); if (b.text?.length) BIOS[f.slice(0, -5)] = b; } catch (e) { console.log("bio skipped:", f); } }
const bioBlock = (name, died, b) => `<div class="bio"><h2>${died ? "Who was" : "Who is"} ${esc(name)}?</h2>${b.text.map(t => `<p>${esc(t)}</p>`).join("")}<p class="hint">Written by CelebsMap’s AI editor from ${(b.sources || []).map(([n, u]) => u ? `<a href="${esc(u)}" rel="noopener" target="_blank">${esc(n)}</a>` : esc(n)).join(", ")}, in our own words${b.checked ? ` · checked ${niceDate(b.checked)}` : ""}. Spotted a mistake? <a href="/report/">Tell us</a>.</p></div>`;
const storyUrl = (a) => `/stories/${a.slug}/`;
const liveCard = (e) => { const p = bySlugAll[e.key], h = e.heads.filter(x => !SENS_LIVE.test(x.t)).slice(-1)[0] || e.heads.slice(-1)[0]; return `<a class="lcard" href="${e.url}">${p?.photo ? face(p, "md") : `<span class="face md mono lmono">${esc(e.name.split(" ").map(w => w[0]).slice(0, 2).join(""))}</span>`}<span><small>${e.type === "title" ? esc(e.kind || "title") : esc(p ? CAT[p.cat]?.label || "" : CAT[e.cat]?.label || "")}${e.g ? ` · ${gfmt(e.g)} searches` : ""} · ${ago(e.first)}</small><b>${esc(e.name)}</b>${h ? `<i>${esc(h.t)} <em>${esc(h.s)}</em></i>` : ""}</span></a>`; };
const netStory = {}; for (const a of stories) if (a.tag === "Net worth" && a.people.length && a.slug.startsWith(a.people[0])) netStory[a.people[0]] = storyUrl(a);
const storyLead = (a) => a.people.map(sl => bySlugAll[sl]).find(p => p?.photo) || null;
const storyCard = (a) => { const p = storyLead(a); return `<a class="scard" href="${storyUrl(a)}">${p ? face(p, "md") : ""}<span><small>${esc(a.tag)} · <time datetime="${a.date}">${niceDate(a.date.slice(0, 10))}</time></small><b>${esc(a.title)}</b><i>${esc(a.dek)}</i></span></a>`; };
// Film, TV and music credits (data/works.json), merged with the "notable work" list from Wikidata.
const worksData = JSON.parse(await readFile("data/works.json", "utf8").catch(() => "{}"));
// Films and albums lead: cast lists of long-running series include one-off guest parts.
for (const p of P) { p.notable = (p.works || []).slice(); p.credits = (worksData[p.id]?.w || []).filter(w => w[0]).map((w, i) => [w, i]).sort((a, b) => (/^(Film|Album)$/.test(a[0][2]) ? 0 : 1) - (/^(Film|Album)$/.test(b[0][2]) ? 0 : 1) || a[1] - b[1]).map(x => x[0]); p.works = [...new Set([...(p.works || []), ...p.credits.map(w => w[0])])].slice(0, 8); }
const groupMap = {}, teamMap = {}, mdMap = {};
for (const p of P) { for (const g of p.groups || []) (groupMap[g] ||= []).push(p); if (p.team && !p.died) (teamMap[p.team[0]] ||= []).push(p); if (p.born.length === 10) (mdMap[p.born.slice(5)] ||= []).push(p); }
const money = (v) => v >= 1e9 ? `$${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1).replace(/\.0$/, "")} billion` : `$${Math.round(v / 1e6)} million`;
const countryAll = {}; for (const p of P) if (p.country) (countryAll[p.country] ||= []).push(p);
const slugOf = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// Hub pages that were ever published stay published (as long as they still have at least one name), so a dip in counts never removes a page from Google.
const prevSitemap = await readFile("sitemap.xml", "utf8").catch(() => "");
const hadPage = (path) => prevSitemap.includes(`https://celebsmap.com${path}<`);
const countryPages = new Set(Object.keys(countryAll).filter(c => countryAll[c].length >= 6 || hadPage(`/from/${slugOf(c)}/`)));
const todayISO = new Date().toISOString().slice(0, 10);
const ageAt = (born, at) => born.length === 10 && at && at.length === 10 ? +at.slice(0, 4) - +born.slice(0, 4) - (at.slice(5) < born.slice(5) ? 1 : 0) : null;
// Title test (8 Dec 2026, data/title_test.json): for the 200 most-shown stars the title answers the age search directly
const TT = new Set(JSON.parse(await readFile("data/title_test.json", "utf8")).slugs);
const ttTitle = (p, age, bits) => { let t = `${p.name} Age: ${age} (Born ${niceDate(p.born)})`; const ex = bits.filter(b => b !== "age").map(b => b.replace(/\b\w/g, c => c.toUpperCase())); for (let k = ex.length; k > 0; k--) { const c = `${t}, ${ex.slice(0, k).join(" & ")}`; if (c.length <= 64) return c; } return t; };
const ageOf = (p) => { const a = p.died ? ageAt(p.born, p.died) : ageAt(p.born, todayISO); return a != null && a >= 0 && a <= (p.died ? 125 : 105) ? a : null; };
const ZOD = [["Capricorn", "01-19"], ["Aquarius", "02-18"], ["Pisces", "03-20"], ["Aries", "04-19"], ["Taurus", "05-20"], ["Gemini", "06-20"], ["Cancer", "07-22"], ["Leo", "08-22"], ["Virgo", "09-22"], ["Libra", "10-22"], ["Scorpio", "11-21"], ["Sagittarius", "12-21"], ["Capricorn", "12-31"]];
const zodiac = (p) => p.born.length === 10 ? ZOD.find(z => p.born.slice(5) <= z[1])[0] : null;
const tall = (cm) => { const inch = Math.round(cm / 2.54); return `${(cm / 100).toFixed(2)} m (${Math.floor(inch / 12)} ft ${inch % 12} in)`; };
const LINKS = { site: ["Official website", v => /^https?:\/\//.test(v) ? v : null], ig: ["Instagram", v => /^[\w.]+$/.test(v) ? `https://www.instagram.com/${v}/` : null], x: ["X", v => /^\w+$/.test(v) ? `https://x.com/${v}` : null], tt: ["TikTok", v => /^[\w.]+$/.test(v) ? `https://www.tiktok.com/@${v}` : null], yt: ["YouTube", v => /^[\w-]+$/.test(v) ? `https://www.youtube.com/channel/${v}` : null], imdb: ["IMDb", v => /^nm\d+$/.test(v) ? `https://www.imdb.com/name/${v}/` : null] };
const profileLinks = (p) => Object.entries(p.links || {}).map(([k, v]) => LINKS[k] && LINKS[k][1](v) ? [LINKS[k][0], LINKS[k][1](v)] : null).filter(Boolean);

// Asset version: changes whenever the scripts or styles change, so browsers never keep an old copy.
const VER = createHash("sha1").update("r2").update(await readFile("assets/app.js")).update(await readFile("assets/style.css")).update(await readFile("assets/map.js")).digest("hex").slice(0, 8);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(n);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (ym) => MONTHS[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4);
const niceDate = (d) => !d ? "" : d.length === 4 ? d : d.length === 7 ? `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const CAT = { Film: { c: "#6C8CFF", label: "Film & TV", path: "film" }, Music: { c: "#FF8A3C", label: "Music", path: "music" }, Sport: { c: "#3CCB8E", label: "Sport", path: "sport" }, Media: { c: "#C77DFF", label: "Media & fashion", path: "media" } };
const initials = (n) => n.split(/\s+/).filter(w => /^\p{L}/u.test(w)).map(w => w[0]).slice(0, 2).join("").toUpperCase();
const url = (p) => `/star/${p.slug}/`;
const years = (p) => p.died ? ` <small class="yrs">${p.born.slice(0, 4)}–${p.died.slice(0, 4)}</small>` : "";
const face = (p, cls = "") => p.photo
  ? `<span class="face ${cls}"><img src="${p.photo.src}" alt="${esc(p.name)}" ${/hero|tilef|xl/.test(cls) ? (cls === "hero" ? 'fetchpriority="high"' : 'loading="eager"') : 'loading="lazy"'} width="${p.photo.w}" height="${p.photo.h}"></span>`
  : `<span class="face mono ${cls}" style="background:${CAT[p.cat].c}" aria-hidden="true">${esc(initials(p.name))}</span>`;
const trend = (p) => p.trend == null ? "" : `<span class="trend ${p.trend >= 0 ? "up" : "down"}">${p.trend >= 999 ? "▲ 10×+" : `${p.trend >= 0 ? "▲" : "▼"} ${Math.abs(p.trend)}%`}</span>`;
const when = (d) => `<time datetime="${d}" data-rel>${niceDate(d.slice(0, 10))}</time>`;
const ext = (it, cls = "") => `<a class="${cls}" href="${esc(it.u)}" target="_blank" rel="noopener nofollow">`;
const chips = (it) => (it.p || []).filter(s => bySlug[s]).slice(0, 3).map(s => `<a class="chip" href="${url(bySlug[s])}">${esc(bySlug[s].name)}</a>`).join("");
const STATUS = { Unconfirmed: "s-un", Confirmed: "s-ok", Denied: "s-no" };

function page({ path, title, desc, body, ld, noindex, img, imgW, imgH, type }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${LIVE && !noindex ? '<meta name="robots" content="max-image-preview:large, max-snippet:-1">\n' : '<meta name="robots" content="noindex">\n'}<link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="${type || "website"}"><meta property="og:url" content="${SITE}${path}"><meta property="og:site_name" content="CelebsMap">${img ? `<meta property="og:image" content="${SITE}${img}">${imgW ? `<meta property="og:image:width" content="${imgW}"><meta property="og:image:height" content="${imgH}">` : ""}<meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="CelebsMap: why they are trending" href="/feed.xml">
<link rel="stylesheet" href="/vendor/fonts.css">
<link rel="stylesheet" href="/assets/style.css?v=${VER}">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n` : ""}</head>
<body>
<header class="top"><div class="wrap bar">
<a class="logo" href="/">CELEBS<span>MAP</span></a>
<nav><a href="/live/" class="navlive">Live</a><a href="/stories/">Stories</a><a href="/movies/">Movies &amp; TV</a><a href="/trending/">Trending</a><a href="/news/">News</a><a href="/rumors/">Rumor Radar</a><a href="/rankings/">Rankings</a><a href="/birthdays/">Birthdays</a><a href="/map/">Map</a><a href="/star-of-the-month/">Star of the Month</a></nav>
<div class="search"><label class="sr" for="q">Search a celebrity</label><input id="q" type="search" placeholder="Search a celebrity" autocomplete="off"><div id="qres" class="qres" hidden></div></div>
</div></header>
<a class="sabar" href="https://stockanaliz.com/" rel="sponsored nofollow noopener"><span><b>Stock Analiz</b> · free scores, fair value and 10 years of financials for every US stock</span><em>Open →</em></a>
<main class="wrap">
${body}
</main>
<footer class="foot"><div class="wrap">
<span>© CelebsMap</span><a href="/live/">Live now</a><a href="/movies/">Movies</a><a href="/tv/">TV series</a><a href="/actors/">Actors</a><a href="/stocks-behind-the-stars/">Stocks behind the stars</a><a href="/people/">All celebrities A–Z</a><a href="/birthdays/">Birthdays</a><a href="/remembered/">Remembered</a><a href="/archive/">Archive</a><a href="/compare/">Compare</a><a href="/photo-credits/">Photo credits &amp; licences</a><a href="/how-it-works/">How rankings work</a><a href="/report/">Report a photo or a story</a><a href="/privacy/">Privacy</a><a href="/impressum/">Imprint</a>
<p class="sister">Also from us: <a href="${SA}/" rel="sponsored nofollow noopener"><b>Stock Analiz</b></a> — free US stock analysis, scores and fair value.</p>
<p>Page-view data: Wikimedia Foundation. Facts: Wikidata (CC0). Headlines link to the outlets that published them. Updated ${niceDate(people.updated.slice(0, 10))}.</p>
</div></footer>
<script src="/assets/app.js?v=${VER}" defer></script>
</body>
</html>
`;
}
const out = [], lastmod = {};
// mod: the day the page's content last changed (for the sitemap); omitted for pages that rarely change.
async function emit(path, html, mod) { const dir = "." + path; await mkdir(dir, { recursive: true }); await writeFile(dir + "index.html", html); out.push(path); if (mod) lastmod[path] = mod.slice(0, 10); }
const crumbs = (...pairs) => ({ "@type": "BreadcrumbList", itemListElement: pairs.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + path })) });

const row = (p, right) => `<a class="row" href="${url(p)}"><span class="rk">${p.rank ?? ""}</span>${face(p, "sm")}<span class="who"><b>${esc(p.name)}</b><small>${esc(p.occ[0] || CAT[p.cat].label)}</small></span>${right}</a>`;
const card = (p) => `<a class="pcard" href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b><small>${esc(p.occ[0] || CAT[p.cat].label)}${p.rank ? ` · #${p.rank}` : ""}</small></a>`;
const newsRow = (it) => `<li class="nrow">${ext(it, "nt")}${esc(it.t)}</a><span class="meta">${esc(it.s)} · ${when(it.d)}</span>${chips(it) ? `<span class="chips">${chips(it)}</span>` : ""}</li>`;
const rumorCard = (it) => `<article class="rumor" data-cat="${it.r.cat}"><div class="rtop"><span class="rcat">${it.r.cat}</span><span class="status ${STATUS[it.r.status]}">${it.r.status}</span></div>${ext(it, "rt")}${esc(it.t)}</a><div class="meta">Reported by ${esc(it.s)} · ${when(it.d)}</div>${chips(it) ? `<div class="chips">${chips(it)}</div>` : ""}</article>`;
const rumorTabs = `<div class="tabs" role="group" aria-label="Filter rumors">${["All", "Personal", "Film", "Music", "Collabs"].map((t, i) => `<button type="button" data-tab="${t}" aria-pressed="${i === 0}">${t}</button>`).join("")}</div>`;

// ---------- Home ----------
const trending = current.filter(p => p.day).sort((a, b) => b.day - a.day);
const dayLabel = people.day ? niceDate(people.day) : "yesterday";
const whyItems = (p) => { const a = (whyData[p.slug]?.items || []).filter(x => x.t.length <= 150 && !/^(facebook|x\.com|twitter|instagram|youtube|tiktok|reddit|threads|linkedin|pinterest|msn)\b/i.test(x.s)).map(x => ({ ...x, s: x.s.replace(/^www\./, "") })), b = news.items.filter(i => i.p.includes(p.slug)).map(({ t, u, s, d }) => ({ t, u, s, d })), seen = new Set(); return [...a, ...b].filter(x => !seen.has(x.u) && seen.add(x.u)).slice(0, 6); };
const why = (p) => whyItems(p)[0]?.t || p.occ[0] || CAT[p.cat].label;
const trendRow = (p, i) => `<a class="row" href="${url(p)}"><span class="rk">${i + 1}</span>${face(p, "sm")}<span class="who"><b>${esc(p.name)}${years(p)}</b><small>${esc(why(p))}</small></span><span class="val">${num(p.day)}</span><span class="trend up">${p.spike && p.spike >= 1.2 ? "×" + p.spike : ""}</span></a>`;
const items = news.items, rumors = items.filter(i => i.r), star = current[0];
const homeNews = items.filter(i => i.p.some(s => bySlug[s]) || !/^(ESPN|BBC Sport)$/.test(i.s));
const lead = homeNews.find(i => i.p.some(s => bySlug[s])) || homeNews[0], leadP = lead && bySlug[lead.p.find(s => bySlug[s])];
const since = Date.now() - 48 * 36e5, counts = {};
for (const it of items) if (new Date(it.d) > since) for (const s of it.p) if (bySlug[s]) (counts[s] ||= []).push(it);
let basket = Object.entries(counts).sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([s, list]) => ({ p: bySlug[s], line: list[0].t, n: list.length }));
const basketFallback = basket.length < 3;
if (basketFallback) basket = current.slice(0, 6).map(p => ({ p, line: `${num(p.views)} page views in ${monthName(people.month)}`, n: 0 }));
hall[people.month] = star.slug;
await mkdir("data", { recursive: true });
await writeFile("data/hall.json", JSON.stringify(hall, null, 1) + "\n");

// "Show more": the first n items are visible, the rest open in place.
const more = (arr, n, cls = "") => arr.length <= n ? arr.join("") : `${arr.slice(0, n).join("")}<div class="morewrap ${cls}" hidden>${arr.slice(n).join("")}</div><button type="button" class="morebtn" data-more aria-expanded="false">Show more</button>`;
const tile = (p, i) => `<a class="tile" href="${url(p)}">${p.photo?.srcL && i < 2 ? face({ ...p, photo: { ...p.photo, src: p.photo.srcL } }, "tilef") : face(p, "tilef")}<span class="tinfo"><span class="trank">${i + 1}</span><b>${esc(p.name)}${years(p)}</b><small>${esc(why(p))}</small><span class="tnum">${num(p.day)} searches${p.spike >= 1.5 ? ` · ×${p.spike}` : ""}</span></span></a>`;
const today = new Date(), dayKey = (d) => String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
const week = Array.from({ length: 7 }, (_, k) => dayKey(new Date(today.getTime() + k * 864e5)));
const birthdays = current.filter(p => !p.died && p.born.length === 10 && week.includes(p.born.slice(5))).sort((x, y) => week.indexOf(x.born.slice(5)) - week.indexOf(y.born.slice(5)) || x.rank - y.rank).slice(0, 8);
const bdayCard = (p) => { const k = week.indexOf(p.born.slice(5)), d = new Date(today.getTime() + k * 864e5), age = d.getUTCFullYear() - +p.born.slice(0, 4); return `<a class="pcard" href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b><small>${k === 0 ? "Today" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`} · turns ${age}</small></a>`; };
const risers = current.filter(p => p.trend != null && p.views > 150000 && !p.died).sort((x, y) => y.trend - x.trend).slice(0, 6);
const yearAgo = new Date(today.getTime() - 365 * 864e5).toISOString().slice(0, 10);
const remembered = current.filter(p => p.died && p.died.length === 10 && p.died >= yearAgo).sort((x, y) => y.died.localeCompare(x.died)).slice(0, 6);
const byCountry = {}; for (const p of current) if (p.country) byCountry[p.country] = (byCountry[p.country] || 0) + 1;
const countries = Object.entries(byCountry).sort((x, y) => y[1] - x[1]).slice(0, 8), cMax = countries[0]?.[1] || 1;
const rateable = (trending.length ? trending : current).filter(p => !p.died).slice(0, 8);
const starsBtns = [1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="Rate ${n} out of 5"><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></svg></button>`).join("");
await writeFile("data/game.json", JSON.stringify(current.filter(p => p.views >= 30000).slice(0, 160).map(p => [p.name, p.slug, p.views, p.photo?.src || "", p.cat, initials(p.name), p.occ[0] || CAT[p.cat].label])));

// Snapshots for the archive (loaded early: profiles link to their explainer).
const loadDir = async (dir) => { const out = []; for (const f of (await readdir(dir).catch(() => [])).filter(f => f.endsWith(".json")).sort()) { try { out.push(JSON.parse(await readFile(`${dir}/${f}`, "utf8"))); } catch (e) {} } return out; };
const days = await loadDir("data/days"), months = await loadDir("data/months");
const explained = new Set(days.flatMap(sn => sn.top.slice(0, 10).filter(e => bySlug[e.slug]).map(e => e.slug + "-" + sn.day)));

await emit("/", page({
  path: "/", title: "CelebsMap: celebrity news, who is trending today and why",
  desc: "See which celebrities people are looking up right now and the news behind it: live headlines, a rumor radar with sources, rankings, fan ratings and a timeline for every name.",
  ld: { "@context": "https://schema.org", "@type": "WebSite", name: "CelebsMap", url: SITE },
  body: `
${trending.length ? `<a class="now" id="live-now" href="${explained.has(trending[0].slug + "-" + people.day) ? `/why/${trending[0].slug}-${people.day}/` : url(trending[0])}"><span class="pulse" aria-hidden="true"></span><b>Happening now</b><span>${esc(trending[0].name)}${trending[0].died ? ` (${trending[0].born.slice(0, 4)}–${trending[0].died.slice(0, 4)})` : ""} drew ${num(trending[0].day)} searches on ${dayLabel}${trending[0].spike >= 1.5 ? `, ${trending[0].spike} times the usual` : ""}.${whyItems(trending[0])[0] ? ` Why: “${esc(whyItems(trending[0])[0].t)}”` : ""}</span></a>` : ""}

${liveNow.length ? `<section class="livebox"><div class="shead"><div><h2 class="kicker"><span class="pulse" aria-hidden="true"></span> Live now: what people are searching</h2><p class="hint">From Google's trending searches and our headline feeds, updated about every 12 minutes.</p></div><a class="more" href="/live/">Everything live →</a></div><div class="lgrid">${liveNow.slice(0, 6).map(liveCard).join("")}</div></section>` : ""}

${trending.length >= 5 ? `<section class="spot"><div class="shead"><div><h1 class="h1">Who everyone is looking up</h1><p class="hint wide">The five most searched names on ${dayLabel}, with the headline behind each one.</p></div><a class="more" href="/trending/">All trending →</a></div><div class="tiles">${trending.slice(0, 5).map(tile).join("")}</div><p class="hint" style="margin-top:14px">${people.day ? `<a href="/trending/${people.day}/">Explainers for the day's top ten →</a> · ` : ""}<a href="/archive/">Earlier days, weeks and months →</a></p></section>` : ""}

<section class="hero">
<div class="col-main">
${stories.length ? `<h2 class="kicker">Stories</h2><div class="scards">${stories.slice(0, 3).map(storyCard).join("")}</div>${stories.length > 3 ? `<p><a class="more" href="/stories/">All stories →</a></p>` : ""}` : ""}
<h2 class="kicker">Latest news</h2>
<div id="live-lead">${lead ? `<div class="lead">${leadP ? `<a href="${url(leadP)}" class="leadface">${face(leadP, "xl")}</a>` : ""}<div><div class="meta">${esc(lead.s)} · ${when(lead.d)}</div><h2 class="leadh">${ext(lead)}${esc(lead.t)}</a></h2><div class="chips">${chips(lead)}</div></div></div>` : "<p>News feeds are loading.</p>"}</div>
<ul class="nlist" id="live-list">${more(homeNews.filter(i => i !== lead).slice(0, 30).map(newsRow), 10)}</ul>
<a class="more" href="/news/">All news →</a>
</div>
<aside class="panel">
<h2 class="kicker">${basketFallback ? "Most searched right now" : "In the headlines now"}</h2>
<p class="hint">${basketFallback ? "The names with the most searches this month." : "People with the most news in the last 48 hours."}</p>
<div id="live-basket"${basketFallback ? " data-fallback" : ""}>${basket.map(b => `<a class="brow" href="${url(b.p)}">${face(b.p, "sm")}<span class="who"><b>${esc(b.p.name)}</b><small>${esc(b.line)}</small></span>${b.n ? `<span class="count">${b.n} ${b.n === 1 ? "story" : "stories"}</span>` : ""}</a>`).join("")}</div>
</aside>
</section>

${trending.length ? `<section><div class="shead"><div><h2>Trending today</h2><p class="hint">Who people looked up on ${dayLabel}, and the headline behind it. “×3” means three times that person's normal day.</p></div><a class="more" href="/trending/">All trending →</a></div><div class="cols2">${more(trending.slice(0, 30).map(trendRow), 10, "cols2")}</div></section>` : ""}

<section class="game" id="game" hidden>
<div class="shead"><div><h2>Higher or lower?</h2><p class="hint">Guess who was searched more in ${monthName(people.month)}. How long can you keep the streak going?</p></div><div class="gscore"><span>Streak <b data-streak>0</b></span><span>Best <b data-best>0</b></span></div></div>
<div class="gboard"><div class="gcard" data-a></div><div class="gvs" aria-hidden="true">vs</div><div class="gcard" data-b></div></div>
<p class="gmsg" data-gmsg role="status"></p>
</section>

<section id="rumors">
<div class="shead"><div><h2>Rumor Radar</h2><p class="hint">Reports from named outlets, each with a status. We link to the source and do not add claims of our own.</p></div>${rumorTabs}</div>
<div class="rgrid" id="live-rumors">${rumors.slice(0, 8).map(rumorCard).join("")}</div><p class="empty" data-empty${rumors.length ? " hidden" : ""}>Nothing in this category right now.</p><a class="more" href="/rumors/">All rumors →</a>
</section>

<section class="three">
<div><h2>Most searched</h2><p class="hint">Wikipedia page views, ${monthName(people.month)}. Attention, not approval.</p>${more(current.slice(0, 30).map(p => row(p, `<span class="val">${num(p.views)}</span>${trend(p)}`)), 10)}<a class="more" href="/rankings/">Full ranking →</a></div>
<div><h2>Most loved</h2><p class="hint">Fan ratings this month, out of 5.</p><div id="loved" data-names='${esc(JSON.stringify(Object.fromEntries(current.slice(0, 400).map(p => [p.id, [p.name, p.slug, p.cat, initials(p.name), p.photo?.src || ""]]))))}'><p class="empty">No ratings yet this month. Be the first: rate someone below.</p></div>
<a class="month${star.died ? " calm" : ""}" href="${url(star)}" style="margin-top:18px"><span class="kick2">Most searched · ${monthName(people.month)}</span><b>${esc(star.name)}${years(star)}</b><span>${star.died ? `The most looked-up name of the month. ${esc(star.name)} died ${star.died.length === 4 ? "in" : "on"} ${niceDate(star.died)}.` : `The most looked-up name of the month, with ${num(star.views)} page views.`}</span><span class="go">See the full profile →</span></a></div>
</section>

<section><div class="shead"><div><h2>Rate the stars</h2><p class="hint">One tap each. Your ratings decide Most loved and the fans' Star of the month.</p></div><a class="more" href="/star-of-the-month/">Star of the month →</a></div>
<div class="qgrid">${rateable.map(p => `<div class="qcard"><a href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b></a><div class="stars qrate" data-id="${p.id}" role="group" aria-label="Rate ${esc(p.name)}">${starsBtns}</div><small data-msg>Tap to rate</small></div>`).join("")}</div></section>

${risers.length ? `<section><div class="shead"><div><h2>Fastest rising</h2><p class="hint">Biggest jump in searches from the month before.</p></div><a class="more" href="/rankings/">Full ranking →</a></div><div class="pgrid">${risers.map(p => `<a class="pcard" href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b><small>${trend(p).replace(/<[^>]+>/g, "")} · ${num(p.views)} views</small></a>`).join("")}</div></section>` : ""}

<section><div class="shead"><h2>Stocks behind the stars</h2><a class="more" href="/stocks-behind-the-stars/">All companies →</a></div><p class="stkchips">${["NFLX", "DIS", "WBD", "CMCSA", "SPOT", "LYV", "TKO", "NKE", "SONY", "LION", "IMAX", "META"].map(x => `<a class="chip" href="${SA}/stock/#${x}" rel="sponsored nofollow noopener"><b>${x}</b> ${esc(CO[x].replace(/ \(.*\)/, ""))}</a>`).join("")}</p>${saBox("Celebrities get rich. So can investors.")}</section>
${birthdays.length ? `<section><div class="shead"><div><h2>Birthdays this week</h2><p class="hint">Stars with a birthday in the next seven days.</p></div><a class="more" href="/birthdays/">All birthdays →</a></div><div class="pgrid">${birthdays.map(bdayCard).join("")}</div></section>` : ""}

<section class="two">
<div><h2>Where the stars come from</h2><p class="hint">Countries with the most names on CelebsMap right now.</p>${countries.map(([c, n]) => `<div class="crow"><span>${countryPages.has(c) ? `<a href="/from/${slugOf(c)}/">${esc(c)}</a>` : esc(c)}</span><i style="width:${Math.max(4, Math.round(n / cMax * 100))}%"></i><b>${n}</b></div>`).join("")}<a class="more" href="/from/">All countries →</a> <a class="more" href="/map/">Open the birthplace map →</a></div>
${remembered.length ? `<div><h2>Remembered</h2><p class="hint">People we lost in the last twelve months.</p>${remembered.map(p => `<a class="row" href="${url(p)}"><span class="rk"></span>${face(p, "sm")}<span class="who"><b>${esc(p.name)}${years(p)}</b><small>${esc(p.occ[0] || CAT[p.cat].label)} · died ${niceDate(p.died)}</small></span></a>`).join("")}<a class="more" href="/remembered/">Everyone we remember →</a></div>` : ""}
</section>

<section>
<h2>Browse</h2>
${Object.entries(CAT).map(([k, c]) => { const list = current.filter(p => p.cat === k).slice(0, 6); return list.length ? `<div class="shead"><h3>${c.label}</h3><a class="more" href="/${c.path}/">All ${c.label.toLowerCase()} →</a></div><div class="pgrid">${list.map(card).join("")}</div>` : ""; }).join("")}
</section>`
}));


// ---------- Profiles ----------
for (const p of P) {
  const wi = whyItems(p);
  const related = current.filter(q => q.cat === p.cat && q.slug !== p.slug).sort((x, y) => p.rank ? Math.abs(x.rank - p.rank) - Math.abs(y.rank - p.rank) : x.rank - y.rank).slice(0, 6).sort((x, y) => x.rank - y.rank);
  const mine = items.filter(i => i.p.includes(p.slug)), myNews = mine.filter(i => !i.r).slice(0, 8), myRumors = mine.filter(i => i.r).slice(0, 6);
  const s = p.series || [], max = Math.max(1, ...s.map(x => x[1])), peak = s.find(x => x[1] === max);
  const yrs = p.died ? `${p.born.slice(0, 4)}–${p.died.slice(0, 4)}` : null;
  const occs = p.occ.length ? p.occ : [{ Film: "film and television figure", Music: "music figure", Sport: "sports figure", Media: "media figure" }[p.cat]];
  const list = (a) => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0];
  const age = ageOf(p), sign = zodiac(p), links = profileLinks(p);
  const person = (x) => byId[x.id] ? `<a href="${url(byId[x.id])}">${esc(x.name)}</a>` : esc(x.name);
  const curSp = (p.spouse || []).filter(x => !x.to && !p.died), exSp = (p.spouse || []).filter(x => x.to || p.died), partner = p.died ? [] : (p.partner || []);
  const span = (x) => x.from || x.to ? ` (${[x.from || "", x.to || ""].join(x.to ? "–" : "").replace(/^–/, "until ")}${x.to ? "" : ""})` : "";
  const since = (x) => x.from ? ` since ${x.from}` : "";
  // Next birthday, for the living.
  let nextB = "";
  if (!p.died && age != null) { const y = +todayISO.slice(0, 4), md = p.born.slice(5), d = (md >= todayISO.slice(5) ? y : y + 1) + "-" + (md === "02-29" ? "02-28" : md), k = Math.round((Date.parse(d) - Date.parse(todayISO)) / 864e5); nextB = k === 0 ? ` Today is ${esc(p.name)}'s birthday.` : ` ${esc(p.name)} turns ${age + 1} on ${niceDate(d)}, in ${k} day${k === 1 ? "" : "s"}.`; }
  const cr = p.credits, crText = (w) => `${esc(w[0])}${w[1] ? ` (${w[1]})` : ""}`;
  const rel = [];
  const addRel = (q, label) => { if (q && q.slug !== p.slug && !rel.some(r => r[0].slug === q.slug)) rel.push([q, label]); };
  for (const x of curSp) addRel(byId[x.id], "Married to"); for (const x of partner) addRel(byId[x.id], "Partner"); for (const x of exSp) addRel(byId[x.id], "Formerly married");
  for (const g of p.groups || []) for (const q of (groupMap[g] || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 6)) addRel(q, g);
  if (p.team && !p.died) for (const q of (teamMap[p.team[0]] || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 6)) addRel(q, `Teammate · ${p.team[0]}`);
  const twins = p.born.length === 10 ? (mdMap[p.born.slice(5)] || []).filter(q => q.slug !== p.slug).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 6) : [];
  const rcard = (q, label) => `<a class="pcard" href="${url(q)}">${face(q, "md")}<b>${esc(q.name)}</b><small>${esc(label)}</small></a>`;
  const qa = [
    age != null ? [p.died ? `How old was ${p.name}?` : `How old is ${p.name}?`, p.died ? `${esc(p.name)} died on ${niceDate(p.died)} at the age of ${age}. ${esc(p.name)} was born on ${niceDate(p.born)}${p.place ? ` in ${esc(p.place)}` : ""}.` : `${esc(p.name)} is ${age} years old, born on ${niceDate(p.born)}${p.place ? ` in ${esc(p.place)}` : ""}.${nextB}`] : null,
    p.notable.length >= 2 ? [`What is ${p.name} known for?`, `${esc(p.name)} is best known for ${esc(list(p.notable.slice(0, 5)))}, according to Wikidata.`] : cr.length >= 2 ? [`What has ${p.name} ${p.cat === "Music" ? "released" : "been in"}?`, `${p.cat === "Music" ? "Releases" : "Credits"} on record for ${esc(p.name)} include ${cr.slice(0, 5).map(crText).join(", ")}.`] : null,
    p.worth ? [`What is ${p.name}'s net worth?`, `${esc(p.name)}'s net worth is estimated at ${money(p.worth.v)}${p.worth.y ? ` (${p.worth.src || "Wikidata"}, ${p.worth.y})` : ` (${p.worth.src || "Wikidata"})`}. It is an outside estimate, and figures differ from source to source.${netStory[p.slug] ? ` <a href="${netStory[p.slug]}">How that number is made up →</a>` : ""}`] : null,
    p.height ? [`How tall ${p.died ? "was" : "is"} ${p.name}?`, `${esc(p.name)} ${p.died ? "was" : "is"} ${tall(p.height)} tall, according to Wikidata.`] : null,
    curSp.length || partner.length || exSp.length ? [p.died ? `Who was ${p.name} married to?` : `Is ${p.name} married?`, [curSp.length ? `${esc(p.name)} is married to ${curSp.map(x => person(x) + since(x)).join(" and ")}.` : "", partner.length ? `${esc(p.name)}'s partner is ${partner.map(person).join(" and ")}.` : "", exSp.length ? `${curSp.length || partner.length ? "Earlier marriages" : p.died ? `${esc(p.name)} was married to` : `${esc(p.name)} was previously married to`}${curSp.length || partner.length ? ": " : " "}${exSp.map(x => person(x) + span(x)).join(", ")}.` : "", "Source: Wikidata."].filter(Boolean).join(" ")] : null,
    p.kids ? [`How many children ${p.died ? "did" : "does"} ${p.name} have?`, `Wikidata records ${p.kids} ${p.kids === 1 ? "child" : "children"} for ${esc(p.name)}.`] : null,
    p.place || p.country ? [`Where is ${p.name} from?`, `${esc(p.name)} was born in ${esc([p.place, p.country].filter((v, i, a) => v && a.indexOf(v) === i).join(", "))}.`] : null,
    p.birthName && p.birthName.toLowerCase() !== p.name.toLowerCase() ? [`What is ${p.name}'s full name?`, `${esc(p.name)}'s name at birth was ${esc(p.birthName)}.`] : null,
    sign ? [`What is ${p.name}'s zodiac sign?`, `${esc(p.name)} was born on ${niceDate(p.born).replace(/ \d{4}$/, "")}, under the sign of ${sign}.`] : null,
    !p.stale && p.spike >= 1.5 && p.day ? [`Why is ${p.name} trending?`, `${num(p.day)} people looked up ${esc(p.name)} on ${people.day ? niceDate(people.day) : "the last full day"}, ${p.spike} times a normal day.${wi[0] ? ` The headline most outlets ran: “${esc(wi[0].t)}” (${esc(wi[0].s)}).` : ""}`] : null
  ].filter(Boolean);
  const titleBits = [p.died ? "life and career" : age != null ? "age" : null, p.worth && !p.died ? "net worth" : null, p.height ? "height" : null, curSp.length || partner.length ? "partner" : exSp.length ? "family" : null].filter(Boolean);
  const mod = [mine[0]?.d, wi[0]?.d, p.day ? people.day : null, people.month + "-28"].filter(Boolean).map(d => String(d).slice(0, 10)).sort().pop();
  const about = [
    `${p.name} ${p.died ? "was" : "is"} ${/^[aeiou]/i.test(occs[0]) ? "an" : "a"} ${list(occs)}, born ${p.born.length === 4 ? "in " : "on "}${niceDate(p.born)}${p.place ? ` in ${p.place}` : ""}${p.died ? `, who died ${p.died.length === 4 ? "in " : "on "}${niceDate(p.died)}` : ""}.`,
    p.works.length ? `Best known for ${list(p.works.slice(0, 5))}.` : "",
    p.team ? `${p.died ? "Played" : "Plays"}${p.pos ? ` as a ${p.pos[0]}` : ""} for ${p.team[0]}.` : "",
    p.groups ? `${p.died ? "Was" : "Is"} a member of ${list(p.groups)}.` : "",
    p.genres ? `The music is usually filed under ${list(p.genres)}${p.labels ? `, released through ${list(p.labels)}` : ""}.` : "",
    p.since ? `Active since ${p.since}.` : "",
    p.edu ? `Studied at ${list(p.edu)}.` : "",
    p.awardsN || p.nomsN ? `Wikidata records ${[p.awardsN ? `${p.awardsN} award${p.awardsN === 1 ? "" : "s"}` : "", p.nomsN ? `${p.nomsN} nomination${p.nomsN === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")} for ${p.name}.` : "",
    p.awards.length ? `Honours on record include ${list([...new Set(p.awards.map(a => a.t))].slice(0, 4))}.` : "",
    p.stale ? "" : `In ${monthName(people.month)} the Wikipedia article about ${p.name} was opened ${p.views.toLocaleString("en-US")} times, which puts ${p.name} at number ${p.rank} among the ${current.length} names CelebsMap tracks${p.trend != null ? (p.trend >= 999 ? ", more than ten times the month before" : `, ${p.trend >= 0 ? "up" : "down"} ${Math.abs(p.trend)}% on the month before`) : ""}.`
  ].filter(Boolean);
  const tl = [];
  if (peak && !p.stale) tl.push({ y: peak[0].slice(0, 4), t: `Peak search month: ${monthName(peak[0])}`, n: `${num(max)} page views`, hot: true });
  const seenA = new Set(); for (const a of p.awards) { if (!a.y || seenA.has(a.y + a.t)) continue; seenA.add(a.y + a.t); tl.push({ y: a.y, t: a.t, n: "Award" }); }
  for (const w of cr.filter(w => w[1]).slice(0, 8)) tl.push({ y: w[1], t: w[0], n: w[2] || "Credit" });
  for (const x of p.spouse || []) if (x.from) tl.push({ y: x.from, t: `Married ${x.name}`, n: x.to ? `until ${x.to}` : "Marriage" });
  if (p.died) tl.push({ y: p.died.slice(0, 4), t: "Died", n: niceDate(p.died), hot: true });
  tl.push({ y: p.born.slice(0, 4), t: "Born", n: [niceDate(p.born), p.place].filter(Boolean).join(" · ") });
  tl.sort((a, b) => b.y.localeCompare(a.y));
  await emit(url(p), page({
    path: url(p), img: p.photo?.srcOg || p.photo?.src, imgW: p.photo?.srcOg ? p.photo.ogW : p.photo?.w, imgH: p.photo?.srcOg ? p.photo.ogH : p.photo?.h, type: "profile",
    title: TT.has(p.slug) && age != null && !p.died && p.born.length === 10 ? ttTitle(p, age, titleBits) : `${p.name}: ${titleBits.length ? titleBits.join(", ") + ", " : ""}latest news and rumors | CelebsMap`,
    desc: `${p.name}${p.desc ? ` (${p.desc.replace(/ \((born )?\d{4}.*?\)$/, "")})` : ""}${age != null ? (p.died ? ` died aged ${age}` : ` is ${age} years old`) : ""}${p.born.length === 10 ? `, born ${niceDate(p.born)}` : ""}${p.place ? ` in ${p.place}` : ""}. ${p.height ? "Height, " : ""}${p.spouse || p.partner ? "family, " : ""}latest news, rumors with sources${p.stale ? " and timeline" : `, timeline and search rank #${p.rank}`}.`.replace(/\. ([a-z])/, (m, c) => ". " + c.toUpperCase()),
    ld: { "@context": "https://schema.org", "@graph": [{ "@type": "Person", "@id": SITE + url(p) + "#person", name: p.name, alternateName: p.birthName && p.birthName !== p.name ? p.birthName : undefined, url: SITE + url(p), image: p.photo ? SITE + (p.photo.srcOg || p.photo.src) : undefined, description: p.desc || undefined, birthDate: p.born, deathDate: p.died || undefined, birthPlace: p.place ? { "@type": "Place", name: p.place } : undefined, nationality: p.country ? { "@type": "Country", name: p.country } : undefined, height: p.height ? { "@type": "QuantitativeValue", value: p.height, unitCode: "CMT" } : undefined, spouse: curSp[0] ? { "@type": "Person", name: curSp[0].name } : undefined, jobTitle: occs[0], memberOf: p.team ? { "@type": "SportsTeam", name: p.team[0] } : undefined, sameAs: [`https://www.wikidata.org/wiki/${p.id}`, `https://en.wikipedia.org/wiki/${p.wiki}`, ...links.map(l => l[1])] }, crumbs(["Home", "/"], [CAT[p.cat].label, `/${CAT[p.cat].path}/`], [p.name, url(p)])] },
    body: `
<p class="crumb"><a href="/">Home</a> › <a href="/${CAT[p.cat].path}/">${CAT[p.cat].label}</a> › ${esc(p.name)}</p>
<section class="phero">
<figure>${face(p, "hero")}<figcaption>${p.photo ? `Photo: ${esc(p.photo.artist)} · ${p.photo.licenceUrl ? `<a href="${esc(p.photo.licenceUrl)}" rel="license noopener" target="_blank">${esc(p.photo.licence)}</a>` : esc(p.photo.licence)} · <a href="${esc(p.photo.page)}" rel="noopener" target="_blank">via Wikimedia Commons</a>${p.photo.w < p.photo.fullW ? " · resized" : ""}` : "No freely licensed photo available yet."}</figcaption></figure>
<div class="pinfo">
<div class="badges">${p.rank ? `<span class="badge${p.rank === 1 && !p.died ? " hot" : ""}">#${p.rank} most searched · ${monthName(people.month)}</span>` : ""}${p.spike >= 2 ? `<span class="badge">In the news · ×${p.spike} a normal day</span>` : ""}<span class="badge">${CAT[p.cat].label}</span></div>
<h1>${esc(p.name)}${yrs ? ` <small>${yrs}</small>` : ""}</h1>
<p class="tag">${esc(p.desc ? p.desc[0].toUpperCase() + p.desc.slice(1) : occs.join(", "))}</p>
<dl class="facts">${age != null ? `<div><dt>${p.died ? "Died aged" : "Age"}</dt><dd>${age}</dd></div>` : ""}<div><dt>Born</dt><dd>${p.born.length === 10 ? `<a href="/birthdays/${MONTHS[+p.born.slice(5, 7) - 1].toLowerCase()}/">${niceDate(p.born)}</a>` : niceDate(p.born)}</dd></div>${p.died ? `<div><dt>Died</dt><dd>${niceDate(p.died)}</dd></div>` : ""}${p.place ? `<div><dt>From</dt><dd>${esc(p.place)}</dd></div>` : ""}${p.country ? `<div><dt>Country</dt><dd>${countryPages.has(p.country) ? `<a href="/from/${slugOf(p.country)}/">${esc(p.country)}</a>` : esc(p.country)}</dd></div>` : ""}${p.height ? `<div><dt>Height</dt><dd>${tall(p.height)}</dd></div>` : ""}${curSp.length ? `<div><dt>Married to</dt><dd>${curSp.map(person).join(" · ")}</dd></div>` : partner.length ? `<div><dt>Partner</dt><dd>${partner.map(person).join(" · ")}</dd></div>` : ""}${p.kids ? `<div><dt>Children</dt><dd>${p.kids}</dd></div>` : ""}${p.worth ? `<div><dt>Net worth (est.)</dt><dd>${money(p.worth.v)} <small>${[p.worth.src, p.worth.y].filter(Boolean).join(" ")}</small> <a class="salink" href="${SA}/" rel="sponsored nofollow noopener">Invest like a star →</a></dd></div>` : ""}${sign ? `<div><dt>Zodiac sign</dt><dd>${sign}</dd></div>` : ""}<div><dt>Known as</dt><dd>${esc(occs.slice(0, 2).join(" · "))}</dd></div>${p.since ? `<div><dt>Active since</dt><dd>${p.since}</dd></div>` : ""}${p.team ? `<div><dt>Team</dt><dd>${esc(p.team[0])}</dd></div>` : ""}${p.pos ? `<div><dt>Position</dt><dd>${esc(p.pos[0])}</dd></div>` : ""}${p.groups ? `<div><dt>Member of</dt><dd>${esc(p.groups.join(" · "))}</dd></div>` : ""}${p.genres ? `<div><dt>Genre</dt><dd>${esc(p.genres.slice(0, 2).join(" · "))}</dd></div>` : ""}${p.awardsN ? `<div><dt>Awards on record</dt><dd>${p.awardsN}</dd></div>` : ""}</dl>
<div class="rate" data-id="${p.id}"><div class="score"><b data-avg>–</b><small data-n>No ratings yet</small></div><div class="stars" role="group" aria-label="Rate ${esc(p.name)}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="Rate ${n} out of 5"><svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></svg></button>`).join("")}</div><small data-msg>Tap a star to vote</small></div>
<p class="plinks">${links.map(l => `<a class="plink" href="${esc(l[1])}" target="_blank" rel="noopener nofollow">${l[0]}</a>`).join("")}<a class="more" href="/compare/?a=${p.slug}">Compare ${esc(p.name)} with another star →</a></p>
</div>
</section>
<section class="why" data-why="${p.slug}"${wi.length || p.spike >= 1.5 ? "" : " hidden"}>
<h2>Why ${esc(p.name)} is in the news</h2>
<p class="hint">${p.day ? `${num(p.day)} people looked up ${esc(p.name)} on ${people.day ? niceDate(people.day) : "the last full day"}${p.spike >= 1.5 ? `, ${p.spike} times a normal day` : ""}. ` : ""}${wi.length ? "These are the latest headlines behind it." : "No clear headline yet; this box fills in as outlets report."}</p>
${explained.has(p.slug + "-" + people.day) ? `<p class="hint"><a href="/why/${p.slug}-${people.day}/">Read the short explainer →</a></p>` : ""}<ul class="nlist" data-why-list>${wi.map(it => `<li class="nrow">${ext(it, "nt")}${esc(it.t)}</a><span class="meta">${esc(it.s)} · ${when(it.d)}</span></li>`).join("")}</ul>
</section>
${s.length > 2 ? `<section><div class="shead"><h2>Attention over the last 12 months</h2><span class="hint">Monthly Wikipedia page views</span></div>
<div class="chartbox"><div class="chart">${s.map(x => `<div class="cbar${x === peak ? " peak" : ""}"><span class="bv">${num(x[1])}</span><i style="height:${Math.max(3, Math.round(x[1] / max * 150))}px"></i><span class="bm">${MONTHS[+x[0].slice(5, 7) - 1].slice(0, 3)}</span></div>`).join("")}</div></div></section>` : ""}
<section class="pcols">
<div class="col-main">
${BIOS[p.slug] ? bioBlock(p.name, p.died, BIOS[p.slug]) : ""}
<div><h2>About</h2>${about.map(t => `<p>${esc(t)}</p>`).join("")}<p class="hint">More: <a href="https://en.wikipedia.org/wiki/${esc(p.wiki)}" rel="noopener" target="_blank">Wikipedia article</a></p></div>
${qa.length ? `<div class="qa"><h2>Quick answers about ${esc(p.name)}</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${a}</p>`).join("")}</div>` : ""}
${moneyBox(p)}
<div data-live-person="${p.slug}" data-name="${esc(p.name)}"><h2>Latest news</h2>${myNews.length ? `<ul class="nlist">${myNews.map(newsRow).join("")}</ul>` : `<p class="empty">No headlines about ${esc(p.name)} in the last three weeks.</p>`}</div>
<div data-live-prumors><h2>Rumors and reports</h2>${myRumors.length ? `<div class="rgrid one">${myRumors.map(rumorCard).join("")}</div>` : `<p class="empty">Nothing on the radar for ${esc(p.name)} right now.</p>`}</div>
${cr.length ? `<div><h2>${p.cat === "Music" ? "Releases" : "Film and TV credits"}</h2><ul class="credits">${cr.map(w => `<li>${titleByName[w[0].toLowerCase()] ? `<a href="${tUrl(titleByName[w[0].toLowerCase()])}"><b>${esc(w[0])}</b></a>` : `<b>${esc(w[0])}</b>`}<small>${[w[2], w[1]].filter(Boolean).join(" · ")}</small></li>`).join("")}</ul><p class="hint">A selection from Wikidata, not a complete list.</p></div>` : p.works.length ? `<div><h2>Known for</h2><div class="tags">${p.works.map(w => `<span>${esc(w)}</span>`).join("")}</div></div>` : ""}
</div>
<aside><h2>Timeline</h2><ol class="tl">${tl.map(t => `<li${t.hot ? ' class="hot"' : ""}><b>${t.y}</b><span>${esc(t.t)}</span><small>${esc(t.n)}</small></li>`).join("")}</ol></aside>
</section>
${titlesOf[p.slug]?.length ? `<section><div class="shead"><h2>${esc(p.name)} in films and series people are searching</h2><a class="more" href="/movies/">All movies &amp; TV →</a></div><div class="tgrid">${titlesOf[p.slug].slice().sort((a, b) => b.d30 - a.d30).slice(0, 6).map(t => tCard(t)).join("")}</div></section>` : ""}
${rel.length ? `<section><div class="shead"><h2>Connected to ${esc(p.name)}</h2></div><div class="pgrid">${rel.slice(0, 12).map(r => rcard(r[0], r[1])).join("")}</div></section>` : ""}
${twins.length ? `<section><div class="shead"><h2>Born on the same day</h2><a class="more" href="/birthdays/${MONTHS[+p.born.slice(5, 7) - 1].toLowerCase()}/#d${+p.born.slice(8)}">All ${+p.born.slice(8)} ${MONTHS[+p.born.slice(5, 7) - 1]} birthdays →</a></div><div class="pgrid">${twins.map(q => rcard(q, `born ${q.born.slice(0, 4)}${q.died ? `, died ${q.died.slice(0, 4)}` : ""}`)).join("")}</div></section>` : ""}
${related.length ? `<section><div class="shead"><h2>People also looked up</h2><a class="more" href="/${CAT[p.cat].path}/">All ${CAT[p.cat].label.toLowerCase()} →</a></div><div class="pgrid">${related.map(card).join("")}</div></section>` : ""}`
  }), mod);
}

// ---------- Lists ----------
const simple = (path, title, desc, h1, intro, inner, extra = {}) => emit(path, page({ path, title: `${title} | CelebsMap`, desc, body: `<section><h1 class="h1">${h1}</h1><p class="hint wide">${intro}</p>${inner}</section>`, ...extra }), extra.mod);
const rising = current.filter(p => p.trend != null && p.views > 150000).sort((a, b) => b.trend - a.trend).slice(0, 10);
await simple("/rankings/", `Most searched celebrities, ${monthName(people.month)}`, `The ${Math.min(100, current.length)} most searched celebrities of ${monthName(people.month)}, ranked by Wikipedia page views, with the fastest risers.`, `Most searched celebrities · ${monthName(people.month)}`,
  "Ranked by how often each person's English Wikipedia article was opened during the month. The arrow compares with the month before.",
  `<div class="two"><div>${current.slice(0, 100).map(p => row(p, `<span class="val">${num(p.views)}</span>${trend(p)}`)).join("")}</div><div><h2>Fastest rising</h2>${rising.map(p => row(p, trend(p))).join("")}</div></div>`);
await simple("/trending/", "Trending celebrities today", "The celebrities people are looking up right now, ranked by daily searches, with the news behind each spike.", `Trending · ${dayLabel}`,
  "Ranked by English Wikipedia page views for the day. The multiplier compares the day with that person's own monthly average, so a big number means something just happened.",
  `<div class="two"><div><h2>Most searched that day</h2>${trending.slice(0, 50).map(trendRow).join("")}</div><div><h2>Biggest spikes</h2>${trending.filter(p => p.spike).sort((a, b) => b.spike - a.spike).slice(0, 20).map(trendRow).join("")}</div></div>`);
for (const [k, c] of Object.entries(CAT)) {
  const list = current.filter(p => p.cat === k);
  await simple(`/${c.path}/`, `${c.label}: most searched stars`, `The most searched ${c.label.toLowerCase()} names right now, with news, rumors and timelines for each.`, c.label, `${list.length} names, ordered by searches in ${monthName(people.month)}.`, `<div class="pgrid">${list.map(card).join("")}</div>`);
}
await simple("/news/", "Celebrity news", "The latest celebrity, film, music and sport headlines from major outlets, linked to the people they are about.", "Latest news", "Headlines link to the outlet that published them.", `<ul class="nlist">${items.slice(0, 120).map(newsRow).join("")}</ul>`);
await simple("/rumors/", "Rumor Radar: celebrity rumors with sources", "Celebrity rumors and reports from named outlets, each marked unconfirmed, confirmed or denied.", "Rumor Radar", "Reports from named outlets, each with a status. Health, legal and family-planning stories are left out on purpose.",
  `${rumorTabs}${rumors.length ? `<div class="rgrid">${rumors.slice(0, 80).map(rumorCard).join("")}</div><p class="empty" data-empty hidden>Nothing in this category right now.</p>` : `<p class="empty">No reports on the radar right now.</p>`}`);
const living = current.filter(p => !p.died);
await simple("/star-of-the-month/", "Star of the month: chosen by fans", "The fans' star of the month on CelebsMap, chosen by ratings, plus the most searched name of every month.", "Star of the month", "Chosen by fan ratings, not by searches. A name can be searched a lot because of bad news, a scandal or a death, so search numbers never decide this title.",
  `<div id="fanstar" data-month="${monthName(new Date().toISOString().slice(0, 7))}" data-names='${esc(JSON.stringify(Object.fromEntries(living.map(p => [p.id, [p.name, p.slug, p.cat, initials(p.name), p.photo?.src || ""]]))))}'><p class="empty">Voting is open. Open any profile and rate with one to five stars; the highest-rated living person with at least five ratings takes the title.</p></div>
<h2 style="margin-top:44px">Most searched by month</h2><p class="hint">The most looked-up name of each month. This measures attention only.</p><div class="pgrid">${Object.entries(hall).sort((a, b) => b[0].localeCompare(a[0])).filter(([, s]) => bySlug[s]).map(([m, s]) => `<a class="pcard" href="${url(bySlug[s])}">${face(bySlug[s], "md")}<b>${esc(bySlug[s].name)}${years(bySlug[s])}</b><small>${monthName(m)}</small></a>`).join("")}</div>`);
const byC = {}; for (const p of current) if (p.country) (byC[p.country] ||= []).push(p);
const cList = Object.entries(byC).sort((x, y) => y[1].length - x[1].length);
const byCity = {}; for (const p of current) if (p.place) (byCity[p.place] ||= []).push(p);
const cityList = Object.entries(byCity).filter(([, l]) => l.length >= 2).sort((x, y) => y[1].length - x[1].length).slice(0, 12);
const nameLinks = (l, n) => l.slice(0, n).map(p => `<a href="${url(p)}">${esc(p.name)}</a>`).join(", ") + (l.length > n ? ` and ${l.length - n} more` : "");
// The map leads with the people in today's news: the 25 most looked-up names of the latest day, sized by lookups.
const SENS = /surger|health|weight|pounds|diagnos|cancer|rehab|overdose|pregnan|illness|hospital|abuse|assault|arrest|lawsuit|\bsued?\b|charged|trial|suicide|net worth/i;
const mapNews = trending.filter(p => p.ll).slice(0, 25).map((p, i) => { const h = (whyData[p.slug]?.items || []).find(x => !SENS.test(x.t)); return { p, i, h }; });
await writeFile("data/mapnews.json", JSON.stringify(mapNews.map(({ p, h }) => ({ n: p.name, s: p.slug, lon: p.ll[0], lat: p.ll[1], c: p.cat, pl: p.place || p.country || "", d: p.day, x: p.spike || null, gone: p.died ? 1 : 0, h: h ? h.t : "" }))));
await simple("/map/", "Celebrity map: who is in the news today and where they come from", `Today's most searched celebrities on a world map${mapNews.length ? `: ${mapNews.slice(0, 3).map(m => m.p.name).join(", ")} and more` : ""}. Plus where every star on CelebsMap was born, by country and city.`, "The celebrity map", `The ${mapNews.length} most looked-up names of ${people.day ? niceDate(people.day) : "the latest day"}, placed where they were born. The bigger the circle, the more people searched. Numbers match the list.`,
  `<div class="mapwrap"><div class="mapcol"><div class="maptop"><div class="legend">${Object.entries(CAT).map(([k, c]) => `<span><i style="background:${c.c}"></i>${c.label}</span>`).join("")}</div><div class="mapmode" role="group" aria-label="What the map shows"><button type="button" class="chip on" data-mode="news" aria-pressed="true">In the news</button><button type="button" class="chip" data-mode="all" aria-pressed="false">All ${current.filter(p => p.ll).length} names</button></div></div>
<div id="map" class="mapbox"></div><p id="mapinfo" class="hint" role="status">Loading map…</p></div>
<ol class="maplist" id="maplist">${mapNews.slice(0, 10).map(({ p, i, h }) => `<li data-i="${i}"><a href="${url(p)}"><span class="mnum" style="background:${CAT[p.cat].c}">${i + 1}</span><span class="mtxt"><b>${esc(p.name)}</b><small>${esc(p.place || p.country || "")}${p.place || p.country ? " · " : ""}${num(p.day)} lookups${p.spike >= 1.5 ? ` · ${p.spike >= 10 ? Math.round(p.spike) : p.spike}× usual` : ""}</small>${h ? `<i>${esc(h.t)} <em>${esc(h.s)}</em></i>` : ""}</span></a></li>`).join("")}</ol></div>
<div class="two" style="margin-top:36px"><div><h2>By country</h2><p class="hint">Where the tracked names hold citizenship.</p>${more(cList.map(([c, l]) => `<div class="geo"><b>${esc(c)}</b><span class="count">${l.length}</span><p>${nameLinks(l, 5)}</p></div>`), 10)}</div>
<div><h2>Cities with the most stars</h2><p class="hint">Birthplaces shared by at least two tracked names.</p>${cityList.map(([c, l]) => `<div class="geo"><b>${esc(c)}</b><span class="count">${l.length}</span><p>${nameLinks(l, 5)}</p></div>`).join("")}</div></div>
<script src="/vendor/d3.min.js" defer></script><script src="/vendor/topojson-client.min.js" defer></script><script src="/assets/map.js?v=${VER}" defer></script>`);
await simple("/photo-credits/", "Photo credits and licences", "Author and licence for every photo used on CelebsMap.", "Photo credits and licences", "Every photo on this site comes from Wikimedia Commons under a licence that permits reuse. Photos are resized; cards crop them to fit. Where the licence is CC BY-SA, our resized version is offered under the same licence.",
  `<ul class="credits">${P.filter(p => p.photo).map(p => `<li><a href="${url(p)}">${esc(p.name)}</a> — ${esc(p.photo.artist)}, ${p.photo.licenceUrl ? `<a href="${esc(p.photo.licenceUrl)}" rel="license noopener" target="_blank">${esc(p.photo.licence)}</a>` : esc(p.photo.licence)}, <a href="${esc(p.photo.page)}" rel="noopener" target="_blank">source</a></li>`).join("")}</ul>`);
await simple("/how-it-works/", "How rankings work", "How CelebsMap ranks celebrities and where its data comes from.", "How rankings work", "",
  `<div class="prose"><p><b>Most searched</b> and <b>Trending</b> measure attention, not approval. Most searched counts how often a person's English Wikipedia article was opened in a calendar month, using the Wikimedia Foundation's public page-view data. Automated traffic is excluded for the monthly charts.</p><p><b>Most loved</b> is the average of visitor ratings from one to five stars, counted per calendar month. One rating per person per visitor.</p><p><b>Star of the month</b> is decided by those ratings alone: the highest-rated living person with at least five ratings. Search numbers never decide it, because people are searched for bad news, scandals and deaths as well as for good work.</p><p><b>Rumor Radar</b> lists headlines from named outlets that report something as unconfirmed, confirmed or denied. The status comes from the wording of the headline. We link to the source and add no claims of our own. Stories about health, deaths, legal cases and pregnancies are not listed.</p><p><b>Who is included</b>: adults whose main occupation is in film, television, music, sport, media or fashion. Holders of political office are not included.</p><p><b>Facts</b> such as dates, places and awards come from Wikidata. <b>Photos</b> come from Wikimedia Commons and are used only under licences that allow it; see <a href="/photo-credits/">photo credits</a>.</p></div>`);
await simple("/report/", "Report a photo or a story", "Ask CelebsMap to remove or correct a photo, a fact or a headline.", "Report a photo or a story", "",
  `<div class="prose"><p>If a photo, fact or headline on this site is wrong, or you hold rights in a photo and want it removed, write to <a href="mailto:contact@celebsmap.com">contact@celebsmap.com</a> with the page address. Photos are removed on request without argument while the question is checked.</p></div>`);
await simple("/privacy/", "Privacy", "What data CelebsMap processes.", "Privacy", "",
  `<div class="prose"><p>CelebsMap sets no tracking cookies and loads no third-party fonts or scripts. The site is delivered through Cloudflare, which processes your IP address to serve pages and protect against abuse.</p><p><b>Ratings.</b> When you rate a person, we store the rating and a one-way hash of your IP address for 30 days so the same visitor cannot rate the same person twice. The hash cannot be turned back into an IP address. Your browser also remembers your own rating locally.</p><p><b>Links.</b> Headlines open the publisher's website, which has its own privacy policy.</p><p>Contact: <a href="mailto:contact@celebsmap.com">contact@celebsmap.com</a></p></div>`, { noindex: true });
await simple("/impressum/", "Imprint", "Imprint.", "Imprint", "",
  `<div class="prose"><h2>Angaben gemäß § 5 DDG</h2><p>Mohammad Reza Hajilou<br>Deutschland<br>Postanschrift auf Anfrage per E-Mail</p><h2>Kontakt</h2><p>E-Mail: <a href="mailto:contact@celebsmap.com">contact@celebsmap.com</a></p><h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2><p>Mohammad Reza Hajilou, Anschrift wie oben</p><h2>Hinweis zu den Inhalten</h2><p>CelebsMap zeigt öffentlich verfügbare Daten aus den jeweils angegebenen Quellen (u. a. Wikidata, Wikimedia Foundation, Wikimedia Commons). Nachrichten werden nur als Schlagzeile mit Link zur Originalquelle angezeigt. Für die Inhalte verlinkter Seiten sind ausschließlich deren Betreiber verantwortlich. Werden uns Fehler oder Rechtsverletzungen bekannt, korrigieren bzw. entfernen wir die Inhalte umgehend.</p><h2>Verbraucherstreitbeilegung</h2><p>Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p><h2>Legal notice (English)</h2><p>CelebsMap is run by Mohammad Reza Hajilou, Germany (postal address on request by email). Contact: <a href="mailto:contact@celebsmap.com">contact@celebsmap.com</a>. Data are shown with their sources; news appears only as headlines linking to the original publisher.</p></div>`, { noindex: true });

// ---------- Archive: daily recaps, "why is X trending" explainers, weekly and monthly rankings ----------
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const big = (n) => n.toLocaleString("en-US");
const snapRow = (e, i, right) => { const p = bySlug[e.slug]; return p ? `<a class="row" href="${url(p)}"><span class="rk">${i + 1}</span>${face(p, "sm")}<span class="who"><b>${esc(p.name)}${years(p)}</b><small>${esc(e.why?.[0]?.t || p.occ[0] || CAT[p.cat].label)}</small></span>${right}</a>` : `<div class="row"><span class="rk">${i + 1}</span><span class="who"><b>${esc(e.name)}</b></span>${right}</div>`; };
const whyUrl = (e, d) => `/why/${e.slug}-${d}/`;
const explainers = [];
for (const snap of days) {
  const D = snap.day, isLatest = D === people.day;
  // Freeze the headlines behind each spike into the day's snapshot the first time they are known.
  let changed = false;
  if (isLatest) for (const e of snap.top) { if (!e.why?.length) { const w = bySlug[e.slug] ? whyItems(bySlug[e.slug]).slice(0, 6) : []; if (w.length) { e.why = w; changed = true; } } }
  if (changed) await writeFile(`data/days/${D}.json`, JSON.stringify(snap) + "\n");
  const top10 = snap.top.slice(0, 10).filter(e => bySlug[e.slug]);
  await simple(`/trending/${D}/`, `Most searched celebrities on ${niceDate(D)}`, `The 30 celebrities people looked up most on ${niceDate(D)}, with the headline behind each spike.`, `Most searched celebrities · ${niceDate(D)}`,
    `Ranked by English Wikipedia page views for that day. The first ten each have a short explainer.`,
    `<div class="cols2">${snap.top.map((e, i) => snapRow(e, i, `<span class="val">${num(e.day)}</span><span class="trend up">${e.spike >= 1.2 && e.views >= 30000 ? "×" + (e.spike >= 10 ? Math.round(e.spike) : e.spike) : ""}</span>`)).join("")}</div>
<h2 style="margin-top:40px">Explainers</h2><ul class="nlist">${top10.map(e => `<li class="nrow"><a class="nt" href="${whyUrl(e, D)}">Why was ${esc(e.name)} trending?</a><span class="meta">${big(e.day)} searches</span></li>`).join("")}</ul><p class="hint" style="margin-top:20px"><a href="/archive/">All days, weeks and months →</a></p>`);
  for (const [i, e] of top10.entries()) {
    const ev = liveBy[`${e.slug}-${D}`]; if (ev) ev.merged = true;
    const p = bySlug[e.slug], w = [...(e.why || []), ...(ev ? ev.heads.filter(h => !(e.why || []).some(x => x.u === h.u || x.t === h.t)).map(h => ({ t: h.t, u: h.u, s: h.s })) : [])], sp = e.views >= 30000 && e.spike >= 1.5 ? (e.spike >= 10 ? Math.round(e.spike) : e.spike) : null;
    const q = w.filter(h => !/surger|health|weight|pounds|diagnos|cancer|rehab|overdose|pregnan|illness|hospital|abuse|assault|arrest|lawsuit|\bsued?\b|charged|trial|suicide|net worth/i.test(h.t)).slice(0, 2);
    const diedThen = p.died && p.died.length === 10 && Math.abs(Date.parse(D) - Date.parse(p.died)) < 8 * 864e5;
    const age = p.died && p.born.length === 10 && p.died.length === 10 ? Math.floor((Date.parse(p.died) - Date.parse(p.born)) / (365.25 * 864e5)) : null;
    const occs = p.occ.length ? p.occ : [{ Film: "film and television figure", Music: "music figure", Sport: "sports figure", Media: "media figure" }[p.cat]];
    const list = (a) => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0];
    const also = snap.top.filter(o => o.slug !== e.slug && bySlug[o.slug] && ((p.groups || []).some(g => (bySlug[o.slug].groups || []).includes(g)) || w.some(h => h.t.includes(o.name)) || (o.why || []).some(h => h.t.includes(p.name)))).slice(0, 5);
    const paras = [
      `${p.name} was the ${i === 0 ? "" : ord(i + 1) + " "}most searched celebrity on ${niceDate(D)}. The English Wikipedia article about ${p.name} was opened ${big(e.day)} times that day${sp ? `, about ${sp} times ${p.name}'s daily average for ${monthName(people.month)}` : ""}.`,
      diedThen ? `${p.name} died on ${niceDate(p.died)}${age ? ` at the age of ${age}` : ""}, and the searches followed the news.` : "",
      q.length ? `The coverage behind the spike: ${q[0].s} ran the headline “${q[0].t}”${q[1] ? `, and ${q[1].s} reported “${q[1].t}”` : ""}.${w.length > 2 ? ` ${w.length} outlets are linked below.` : ""}` : w.length ? `The news coverage behind the spike is linked below (${w.length} ${w.length === 1 ? "outlet" : "outlets"}).` : "No single headline explains the jump yet. This page fills in as outlets report.",
      `${p.name} ${p.died ? "was" : "is"} ${/^[aeiou]/i.test(occs[0]) ? "an" : "a"} ${list(occs)}${p.place ? ` from ${p.place}` : ""}${p.groups ? `, ${p.died ? "and was" : "and"} a member of ${list(p.groups)}` : ""}${p.works.length ? `, best known for ${list(p.works.slice(0, 3))}` : ""}.`,
      also.length ? `Searches also rose the same day for ${list(also.map(o => o.name))}.` : "",
      p.views ? `For scale, the same article was opened ${big(p.views)} times in the whole of ${monthName(people.month)}.` : ""
    ].filter(Boolean);
    const pub = ev ? ev.first.slice(0, 19) + "+00:00" : new Date(Date.parse(D + "T00:00:00Z") + 864e5 + 6 * 36e5).toISOString().slice(0, 19) + "+00:00";
    explainers.push({ u: whyUrl(e, D), t: `Why was ${p.name} trending on ${niceDate(D)}?`, d: `${p.name} drew ${big(e.day)} searches on ${niceDate(D)}${sp ? `, ${sp} times the usual` : ""}.${q[0] ? ` ${q[0].s}: “${q[0].t}”` : ""}`, pub, name: p.name });
    await emit(whyUrl(e, D), page({
      path: whyUrl(e, D), img: p.photo?.srcOg || p.photo?.src, imgW: p.photo?.srcOg ? p.photo.ogW : p.photo?.w, imgH: p.photo?.srcOg ? p.photo.ogH : p.photo?.h, type: "article", title: `Why was ${p.name} trending on ${niceDate(D)}? | CelebsMap`,
      desc: `${p.name} drew ${big(e.day)} searches on ${niceDate(D)}${sp ? `, ${sp} times the usual` : ""}. What happened, with sources.`,
      ld: { "@context": "https://schema.org", "@graph": [{ "@type": "Article", headline: `Why was ${p.name} trending on ${niceDate(D)}?`, datePublished: pub, dateModified: pub, mainEntityOfPage: SITE + whyUrl(e, D), image: p.photo ? [SITE + (p.photo.srcOg || p.photo.src)] : undefined, about: { "@type": "Person", name: p.name, url: SITE + url(p) }, author: { "@type": "Organization", name: "CelebsMap", url: SITE + "/how-it-works/" }, publisher: { "@type": "Organization", name: "CelebsMap", url: SITE } }, crumbs(["Home", "/"], [niceDate(D), `/trending/${D}/`], [p.name, whyUrl(e, D)])] },
      body: `<p class="crumb"><a href="/">Home</a> › <a href="/trending/${D}/">${niceDate(D)}</a> › ${esc(p.name)}</p>
<section class="expl"><div class="exhead"><a href="${url(p)}" class="exface">${face(p, "xl")}</a><div><p class="kicker">Explainer · ${niceDate(D)}</p><h1 class="h1">Why was ${esc(p.name)} trending?</h1><div class="badges"><span class="badge hot">${big(e.day)} searches in one day</span>${sp ? `<span class="badge">×${sp} a normal day</span>` : ""}<span class="badge">#${i + 1} that day</span></div></div></div>
<div class="prose exbody">${paras.map(t => `<p>${esc(t)}</p>`).join("")}</div>
${w.length ? `<h2>Sources</h2><ul class="nlist">${w.map(it => `<li class="nrow">${ext(it, "nt")}${esc(it.t)}</a><span class="meta">${esc(it.s)}</span></li>`).join("")}</ul>` : ""}
<p class="exlinks"><a class="more" href="${url(p)}">Full profile of ${esc(p.name)} →</a><a class="more" href="/trending/${D}/">Everyone who trended on ${niceDate(D)} →</a></p></section>
${also.length ? `<section><h2>Also trending that day</h2><div class="pgrid">${also.map(o => card(bySlug[o.slug])).join("")}</div></section>` : ""}`
    }), D);
  }
}
// Live event pages not already covered by a daily explainer.
for (const ev of liveEvents) {
  if (ev.merged) continue;
  const p = bySlugAll[ev.key], D = ev.day, isTitle = ev.type === "title";
  const heads = ev.heads.slice().reverse(), safe = ev.heads.filter(h => !SENS_LIVE.test(h.t)).sort((a, b) => (subjOf(ev.name, b.t) - subjOf(ev.name, a.t)) || String(a.seen).localeCompare(String(b.seen)));
  const diedNow = p?.died && p.died.length === 10 && Math.abs(Date.parse(D) - Date.parse(p.died)) < 8 * 864e5, dAge = diedNow ? ageOf(p) : null;
  const countries = Object.entries(ev.geos || {}).sort((a, b) => b[1] - a[1]);
  const CN = { US: "the US", GB: "the UK", CA: "Canada", AU: "Australia", IN: "India", IE: "Ireland", NZ: "New Zealand", ZA: "South Africa" };
  const label = isTitle ? `${esc(ev.name)}${ev.kind ? ` (${esc(ev.kind)})` : ""}` : esc(ev.name);
  const who = p ? `${esc(p.name)} ${p.died ? "was" : "is"} ${/^[aeiou]/i.test(p.occ[0] || "") ? "an" : "a"} ${esc(p.occ[0] || CAT[p.cat]?.label || "")}${p.place ? ` from ${esc(p.place)}` : ""}${p.works?.length ? `, known for ${esc(p.works.slice(0, 3).join(", "))}` : ""}.` : "";
  const lines = [
    countries.length ? `${label} ${ev.day === todayISO ? "is" : "was"} one of the most searched topics on Google in ${countries.map(([g]) => CN[g] || g).join(", ").replace(/, ([^,]*)$/, " and $1")} on ${niceDate(D)}${ev.g ? `, with more than ${big(ev.g)} searches counted by Google Trends` : ""}. First spotted ${new Date(ev.first).toUTCString().slice(17, 22)} UTC.` : `${label} ${ev.day === todayISO ? "is" : "was"} in the headlines of ${ev.outlets.length} outlets within a few hours on ${niceDate(D)}.`,
    diedNow ? `${esc(p.name)} died on ${niceDate(p.died)}${dAge != null ? ` at the age of ${dAge}` : ""}. ${safe[0] ? `${esc(safe[0].s)}: “${esc(safe[0].t)}”.` : ""}` : ev.death ? `Several outlets are reporting the death of ${esc(ev.name)}. The reports are linked below; this page will follow as details are confirmed.` : safe[0] ? `The coverage behind it: ${esc(safe[0].s)} reported “${esc(safe[0].t)}”${safe[1] ? `, and ${esc(safe[1].s)} ran “${esc(safe[1].t)}”` : ""}.` : `The coverage is linked below.`,
    who,
    `This page updates on its own as new reports come in. Last update: ${ago(ev.last)}.`
  ].filter(Boolean);
  const title = isTitle ? `Why is ${ev.name} trending? (${niceDate(D)})` : `Why is ${ev.name} trending? (${niceDate(D)})`;
  explainers.push({ u: ev.url, t: title, d: (safe[0] ? `${safe[0].s}: “${safe[0].t}”` : `${ev.name} is trending on Google.`), pub: ev.first.slice(0, 19) + "+00:00", name: ev.name });
  await emit(ev.url, page({
    path: ev.url, type: "article", title: `${title} | CelebsMap`, img: p?.photo?.srcOg || p?.photo?.src, imgW: p?.photo?.srcOg ? p.photo.ogW : p?.photo?.w, imgH: p?.photo?.srcOg ? p.photo.ogH : p?.photo?.h,
    desc: `${ev.name} is trending${ev.g ? ` with ${gfmt(ev.g)} Google searches` : ""}. ${safe[0] ? `${safe[0].s}: “${safe[0].t}”.` : "What happened, with sources."}`.slice(0, 300),
    ld: { "@context": "https://schema.org", "@graph": [{ "@type": "NewsArticle", headline: title, datePublished: ev.first.slice(0, 19) + "+00:00", dateModified: ev.last.slice(0, 19) + "+00:00", mainEntityOfPage: SITE + ev.url, image: p?.photo ? [SITE + (p.photo.srcOg || p.photo.src)] : undefined, about: isTitle ? { "@type": ev.kind === "film" ? "Movie" : ev.kind === "album" ? "MusicAlbum" : "CreativeWork", name: ev.name } : { "@type": "Person", name: ev.name, url: p ? SITE + url(p) : undefined }, author: { "@type": "Organization", name: "CelebsMap", url: SITE + "/how-it-works/" }, publisher: { "@type": "Organization", name: "CelebsMap", url: SITE } }, crumbs(["Home", "/"], ["Live", "/live/"], [ev.name, ev.url])] },
    body: `<p class="crumb"><a href="/">Home</a> › <a href="/live/">Live</a> › ${esc(ev.name)}</p>
<section class="expl"><div class="exhead">${p ? `<a href="${url(p)}" class="exface">${face(p, "xl")}</a>` : ""}<div><p class="kicker"><span class="pulse" aria-hidden="true"></span> Live · ${niceDate(D)} · updated ${ago(ev.last)}</p><h1 class="h1">Why is ${label} trending?</h1><div class="badges">${ev.g ? `<span class="badge hot">${gfmt(ev.g)} Google searches</span>` : ""}<span class="badge">${ev.outlets.length} ${ev.outlets.length === 1 ? "outlet" : "outlets"} reporting</span>${countries.length ? `<span class="badge">${countries.length} ${countries.length === 1 ? "country" : "countries"}</span>` : ""}</div></div></div>
<div class="prose exbody">${lines.map(t => `<p>${t}</p>`).join("")}</div>
<h2>Latest reports</h2><ul class="nlist">${heads.map(it => `<li class="nrow">${ext(it, "nt")}${esc(it.t)}</a><span class="meta">${esc(it.s)}${it.seen ? ` · ${ago(it.seen)}` : ""}</span></li>`).join("")}</ul>
<p class="exlinks">${p ? `<a class="more" href="${url(p)}">Full profile of ${esc(p.name)} →</a>` : ""}<a class="more" href="/live/">Everything trending now →</a></p></section>
${saBox()}`
  }), ev.last);
}
await simple("/live/", "Live: the celebrities and shows people are searching right now", `What people are searching right now${liveNow.length ? `: ${liveNow.slice(0, 3).map(e => e.name).join(", ")}` : ""}. From Google's trending searches and live headlines, updated about every 12 minutes.`, "Live now", "The celebrities, films and shows people are searching right now, from Google's trending searches in eight countries and our live headline feeds. Updated about every 12 minutes.",
  `${liveNow.length ? `<div class="lgrid">${liveNow.map(liveCard).join("")}</div>` : `<p class="empty">Nothing is trending strongly right now. Check back in a few minutes.</p>`}
${liveEvents.filter(e => !liveNow.includes(e)).length ? `<h2 style="margin-top:36px">Earlier this week</h2><ul class="nlist">${liveEvents.filter(e => !liveNow.includes(e)).slice(0, 60).map(e => `<li class="nrow"><a class="nt" href="${e.url}">Why ${e.day === todayISO ? "is" : "was"} ${esc(e.name)} trending?</a><span class="meta">${niceDate(e.day)}${e.g ? ` · ${gfmt(e.g)} searches` : ""}</span></li>`).join("")}</ul>` : ""}
${saBox()}`, { mod: liveData.updated || todayISO });
for (const pth of ["/live/"]) lastmod[pth] = (liveData.updated || todayISO).slice(0, 10);
{ // New film and series pages are announced too, so search engines find them the day they appear.
  let known = ""; try { known = await readFile("sitemap.xml", "utf8"); } catch {}
  const newTitles = known ? TITLES.map(t => tUrl(t)).filter(u => !known.includes(`${SITE}${u}<`)).slice(0, 40) : [];
  await writeFile("data/fresh-urls.json", JSON.stringify([...explainers.filter(e => Date.now() - Date.parse(e.pub) < 48 * 36e5).map(e => SITE + e.u), ...newTitles.map(u => SITE + u)]) + "\n");
}

// Weeks (Monday to Sunday), built from the daily snapshots.
const weekKey = (D) => { const d = new Date(D + "T00:00:00Z"), dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow + 3); const y = d.getUTCFullYear(), w = 1 + Math.round(((d - Date.UTC(y, 0, 4)) / 864e5 - 3 + ((new Date(Date.UTC(y, 0, 4)).getUTCDay() + 6) % 7)) / 7); return `${y}-W${String(w).padStart(2, "0")}`; };
const weeks = {}; for (const snap of days) (weeks[weekKey(snap.day)] ||= []).push(snap);
for (const [wk, list] of Object.entries(weeks)) {
  const sum = {}; for (const snap of list) for (const e of snap.top) { const x = (sum[e.slug] ||= { slug: e.slug, name: e.name, day: 0, days: 0, why: e.why }); x.day += e.day; x.days++; if (!x.why && e.why) x.why = e.why; }
  const top = Object.values(sum).sort((a, b) => b.day - a.day).slice(0, 30), from = list[0].day, to = list[list.length - 1].day;
  await simple(`/trending/week/${wk}/`, `Most searched celebrities of the week, ${niceDate(from)} to ${niceDate(to)}`, `The celebrities people looked up most between ${niceDate(from)} and ${niceDate(to)}.`, `Most searched this week · ${niceDate(from)} – ${niceDate(to)}`,
    `Daily Wikipedia page views added up across ${list.length} ${list.length === 1 ? "day" : "days"} of the week. Only days on which a person made the daily top 30 count.`,
    `<div class="cols2">${top.map((e, i) => snapRow(e, i, `<span class="val">${num(e.day)}</span><span class="trend">${e.days} ${e.days === 1 ? "day" : "days"}</span>`)).join("")}</div><p class="hint" style="margin-top:20px">${list.map(sn => `<a href="/trending/${sn.day}/">${niceDate(sn.day)}</a>`).join(" · ")}</p>`);
}
for (const m of months) {
  await simple(`/rankings/${m.month}/`, `Most searched celebrities of ${monthName(m.month)}`, `The 100 most searched celebrities of ${monthName(m.month)}, ranked by Wikipedia page views.`, `Most searched celebrities · ${monthName(m.month)}`,
    "Ranked by how often each person's English Wikipedia article was opened during the month. Searches measure attention, not approval.",
    `<div class="cols2">${m.top.map((e, i) => snapRow(e, i, `<span class="val">${num(e.views)}</span><span class="trend ${e.trend >= 0 ? "up" : "down"}">${e.trend == null ? "" : e.trend >= 999 ? "▲ 10×+" : `${e.trend >= 0 ? "▲" : "▼"} ${Math.abs(e.trend)}%`}</span>`)).join("")}</div>`);
}
await simple("/archive/", "Archive: every day, week and month", "Daily, weekly and monthly rankings of the most searched celebrities, with explainers for each day's top names.", "Archive", "Every day's most searched names with explainers, plus weekly and monthly rankings.",
  `<div class="three"><div><h2>Days</h2>${days.slice().reverse().map(sn => `<a class="row" href="/trending/${sn.day}/"><span class="who"><b>${niceDate(sn.day)}</b><small>${esc(sn.top.slice(0, 3).map(e => e.name).join(", "))}</small></span></a>`).join("")}</div>
<div><h2>Weeks</h2>${Object.entries(weeks).reverse().map(([wk, l]) => `<a class="row" href="/trending/week/${wk}/"><span class="who"><b>${niceDate(l[0].day)} – ${niceDate(l[l.length - 1].day)}</b><small>${l.length} ${l.length === 1 ? "day" : "days"} recorded</small></span></a>`).join("")}</div>
<div><h2>Months</h2>${months.slice().reverse().map(m => `<a class="row" href="/rankings/${m.month}/"><span class="who"><b>${monthName(m.month)}</b><small>${esc(m.top.slice(0, 3).map(e => e.name).join(", "))}</small></span></a>`).join("")}</div></div>`);

// ---------- Compare two people, and the daily share card ----------
await writeFile("data/compare.json", JSON.stringify(current.map(p => [p.name, p.slug, p.cat, p.views, p.rank, p.born, p.died || "", p.awardsN || 0, p.nomsN || 0, p.since || "", p.country || "", p.photo?.src || "", initials(p.name), (p.series || []).map(x => x[1]), p.occ[0] || CAT[p.cat].label, p.day || 0])));
await simple("/compare/", "Compare two celebrities", "Put two celebrities side by side: searches, awards, career length and a year of attention.", "Compare two stars", "Pick any two names to see them side by side.",
  `<div class="cmpick"><label>First<input id="ca" list="cnames" placeholder="Type a name" autocomplete="off"></label><span aria-hidden="true">vs</span><label>Second<input id="cb" list="cnames" placeholder="Type a name" autocomplete="off"></label><datalist id="cnames"></datalist></div>
<div id="cmp" class="cmp" data-month="${monthName(people.month)}"><p class="empty">Loading…</p></div><script src="/assets/compare.js?v=${VER}" defer></script>`);
const shareTop = (days.length ? days[days.length - 1].top : []).slice(0, 5);
await writeFile("data/share.json", JSON.stringify({ day: people.day, label: people.day ? niceDate(people.day) : "", top: shareTop.map(e => ({ name: e.name, day: e.day, spike: e.views >= 30000 && e.spike >= 1.5 ? Math.round(e.spike) : 0, years: bySlug[e.slug]?.died ? `${bySlug[e.slug].born.slice(0, 4)}–${bySlug[e.slug].died.slice(0, 4)}` : "" })) }));
await simple("/share/", "Daily share card", "A ready-made image and caption of today's most searched celebrities.", "Daily share card", "Today's top five as an image for Instagram or X, with a caption. Text only, so it is free to post anywhere.",
  `<div class="sharewrap"><canvas id="card" width="1080" height="1350" role="img" aria-label="Today's five most searched celebrities"></canvas><div><button type="button" class="morebtn" id="dl">Download image</button><h2 style="margin-top:28px">Caption</h2><textarea id="cap" rows="9" readonly></textarea><button type="button" class="morebtn" id="cp">Copy caption</button></div></div><script src="/assets/share.js?v=${VER}" defer></script>`, { noindex: true });


// ---------- Stories ----------
{
  const inline = (t) => esc(t).replace(/&lt;a href=&quot;(\/[^&]*)&quot;&gt;(.*?)&lt;\/a&gt;/g, '<a href="$1">$2</a>').replace(/&lt;br&gt;/g, "<br>").replace(/\$\$([A-Z.]{1,6})/g, (m, tk) => `<a href="${SA}/stock/#${tk}" rel="sponsored nofollow noopener">${tk}</a>`).replace(/\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g, (m, sl, name) => bySlugAll[sl] ? `<a href="${url(bySlugAll[sl])}">${name}</a>` : name);
  for (const a of stories) {
    const lead = storyLead(a), ph = lead?.photo, cast = a.people.map(sl => bySlugAll[sl]).filter(Boolean);
    const words = a.body.map(b => b[1]).join(" ").split(/\s+/).length;
    explainers.push({ u: storyUrl(a), t: a.title, d: a.dek, pub: a.date, name: lead?.name || "" });
    await emit(storyUrl(a), page({
      path: storyUrl(a), type: "article", title: `${a.title} | CelebsMap`, desc: a.dek, img: ph?.srcOg || ph?.src, imgW: ph?.srcOg ? ph.ogW : ph?.w, imgH: ph?.srcOg ? ph.ogH : ph?.h,
      ld: { "@context": "https://schema.org", "@graph": [{ "@type": "NewsArticle", headline: a.title, description: a.dek, datePublished: a.date, dateModified: a.updated || a.date, mainEntityOfPage: SITE + storyUrl(a), image: ph ? [SITE + (ph.srcOg || ph.src)] : undefined, wordCount: words, about: cast.slice(0, 4).map(p => ({ "@type": "Person", name: p.name, url: SITE + url(p) })), author: { "@type": "Organization", name: "CelebsMap", url: SITE + "/how-it-works/" }, publisher: { "@type": "Organization", name: "CelebsMap", url: SITE } }, crumbs(["Home", "/"], ["Stories", "/stories/"], [a.title, storyUrl(a)])] },
      body: `<p class="crumb"><a href="/">Home</a> › <a href="/stories/">Stories</a></p>
<article class="story"><p class="badges"><span class="chip">${esc(a.tag)}</span><span class="chip"><time datetime="${a.date}">${niceDate(a.date.slice(0, 10))}</time></span></p>
<h1 class="h1">${esc(a.title)}</h1><p class="dek">${esc(a.dek)}</p>
${lead ? `<figure class="sfig">${face(lead, "hero")}<figcaption>${esc(lead.name)}. Photo: ${esc(ph.artist)} · ${ph.licenceUrl ? `<a href="${esc(ph.licenceUrl)}" rel="license noopener" target="_blank">${esc(ph.licence)}</a>` : esc(ph.licence)} · <a href="${esc(ph.page)}" rel="noopener" target="_blank">via Wikimedia Commons</a></figcaption></figure>` : ""}
${a.body.map(([k, t]) => k === "h" ? `<h2>${esc(t)}</h2>` : `<p>${inline(t)}</p>`).join("\n")}
${saBox(a.tag === "Net worth" ? "Where does money like this grow?" : "")}
<div class="ssrc"><h2>Sources</h2><ul>${a.sources.map(([n, u]) => `<li>${u ? `<a href="${esc(u)}" rel="noopener" target="_blank">${esc(n)}</a>` : esc(n)}</li>`).join("")}</ul><p class="hint">Written by CelebsMap’s AI editor from the reports listed above and our own search data, in our own words. Spotted a mistake? <a href="/report/">Tell us</a> and we will correct it.</p></div>
</article>
${cast.length ? `<section><div class="shead"><h2>People in this story</h2></div><div class="pgrid">${cast.map(card).join("")}</div></section>` : ""}
${stories.length > 1 ? `<section><div class="shead"><h2>More stories</h2><a class="more" href="/stories/">All stories →</a></div><div class="scards">${stories.filter(o => o !== a).slice(0, 3).map(storyCard).join("")}</div></section>` : ""}`
    }), (a.updated || a.date).slice(0, 10));
  }
  if (stories.length) await simple("/stories/", "Celebrity stories: what happened and why people are searching", `Reported stories behind the most searched names, with sources: ${stories.slice(0, 2).map(a => a.title).join("; ")}.`, "Stories", "What happened, who is involved and what the search numbers show. Every story lists its sources.", `<div class="scards">${stories.map(storyCard).join("")}</div>`, { mod: stories[0].date });
}

// ---------- Hubs: birthdays, remembered, countries, A-Z ----------
const prow = (p, text) => `<a class="row" href="${url(p)}">${face(p, "sm")}<span class="who"><b>${esc(p.name)}${years(p)}</b><small>${esc(text)}</small></span></a>`;
const occOf = (p) => p.occ[0] || CAT[p.cat].label;
const byViews = (a, b) => (b.views || 0) - (a.views || 0);
const dated = P.filter(p => p.born.length === 10);
const tISO = todayISO, tMD = tISO.slice(5);
const dayName = (md) => `${+md.slice(3)} ${MONTHS[+md.slice(0, 2) - 1]}`;
const bdayText = (p, year) => p.died ? `${occOf(p)} · born ${p.born.slice(0, 4)}, died ${p.died.slice(0, 4)}` : `${occOf(p)} · turns ${year - +p.born.slice(0, 4)}`;
const onDay = (md) => dated.filter(p => p.born.slice(5) === md).sort(byViews);
{
  const Y = +tISO.slice(0, 4), next = Array.from({ length: 7 }, (_, k) => new Date(Date.parse(tISO + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10));
  const blocks = next.map((d, k) => { const list = onDay(d.slice(5)); return list.length ? `<h2>${k === 0 ? "Today" : k === 1 ? "Tomorrow" : dayName(d.slice(5))}${k < 2 ? ` · ${dayName(d.slice(5))}` : ""}</h2><div class="cols">${list.map(p => prow(p, bdayText(p, +d.slice(0, 4)))).join("")}</div>` : (k === 0 ? `<h2>Today · ${dayName(d.slice(5))}</h2><p class="empty">Nobody CelebsMap tracks has a birthday today.</p>` : ""); }).join("");
  const todays = onDay(tMD);
  await simple("/birthdays/", `Celebrity birthdays today, ${dayName(tMD)}: who was born on this day`, `Famous birthdays today, ${dayName(tMD)}${todays.length ? `: ${todays.slice(0, 3).map(p => p.name).join(", ")}${todays.length > 3 ? " and more" : ""}` : ""}. Plus every celebrity birthday in the next seven days and month by month.`, "Celebrity birthdays", `Who has a birthday today and in the next seven days, with the age each star is turning. Pick a month for the full calendar.`,
    `<p class="monthnav">${MONTHS.map(m => `<a class="chip" href="/birthdays/${m.toLowerCase()}/">${m}</a>`).join("")}</p>${blocks}`, { mod: tISO, ld: { "@context": "https://schema.org", "@graph": [crumbs(["Home", "/"], ["Birthdays", "/birthdays/"])] } });
  for (let m = 0; m < 12; m++) {
    const mm = String(m + 1).padStart(2, "0"), list = dated.filter(p => p.born.slice(5, 7) === mm), daysIn = [...new Set(list.map(p => p.born.slice(5)))].sort();
    await simple(`/birthdays/${MONTHS[m].toLowerCase()}/`, `Famous birthdays in ${MONTHS[m]}: celebrities born day by day`, `${list.length} celebrities born in ${MONTHS[m]}, listed day by day with their age: ${list.slice().sort(byViews).slice(0, 4).map(p => p.name).join(", ")} and more.`, `Famous birthdays in ${MONTHS[m]}`, `${list.length} of the names CelebsMap tracks were born in ${MONTHS[m]}. Each day lists the most searched first.`,
      `<p class="monthnav">${MONTHS.map((x, i) => i === m ? `<span class="chip on">${x}</span>` : `<a class="chip" href="/birthdays/${x.toLowerCase()}/">${x}</a>`).join("")}</p>${daysIn.map(md => `<h2 id="d${+md.slice(3)}">${dayName(md)}</h2><div class="cols">${onDay(md).map(p => prow(p, bdayText(p, Y))).join("")}</div>`).join("")}`, { mod: people.updated, ld: { "@context": "https://schema.org", "@graph": [crumbs(["Home", "/"], ["Birthdays", "/birthdays/"], [MONTHS[m], `/birthdays/${MONTHS[m].toLowerCase()}/`])] } });
  }
}
{
  const gone = P.filter(p => p.died && p.died.length >= 4), byYear = {};
  for (const p of gone) (byYear[p.died.slice(0, 4)] ||= []).push(p);
  const yearsWith = Object.keys(byYear).filter(y => byYear[y].length >= 3 || hadPage(`/remembered/${y}/`)).sort().reverse();
  const lostText = (p) => { const a = ageOf(p); return `${occOf(p)} · died ${niceDate(p.died)}${a != null ? `, aged ${a}` : ""}`; };
  const recent = gone.filter(p => p.died.length === 10).sort((x, y) => y.died.localeCompare(x.died)).slice(0, 30);
  await simple("/remembered/", "Remembered: celebrities who died, year by year", `Actors, musicians, athletes and presenters who have died, most recent first${recent[0] ? `: ${recent.slice(0, 3).map(p => p.name).join(", ")}` : ""}. With dates, ages and a profile for each.`, "Remembered", "The people on CelebsMap who are no longer with us, most recent first. Dates come from Wikidata.",
    `<p class="monthnav">${yearsWith.map(y => `<a class="chip" href="/remembered/${y}/">${y}</a>`).join("")}</p><div class="cols">${recent.map(p => prow(p, lostText(p))).join("")}</div>`, { mod: recent[0]?.died > people.updated.slice(0, 10) ? recent[0].died : people.updated });
  for (const y of yearsWith) {
    const list = byYear[y].sort((a, b) => String(b.died).localeCompare(String(a.died)));
    await simple(`/remembered/${y}/`, `Celebrity deaths in ${y}: the stars we lost`, `${list.length} actors, musicians and athletes who died in ${y}, with dates and ages: ${list.slice().sort(byViews).slice(0, 4).map(p => p.name).join(", ")}${list.length > 4 ? " and more" : ""}.`, `Remembered · ${y}`, `${list.length} of the people CelebsMap tracks died in ${y}. Most recent first.`,
      `<p class="monthnav">${yearsWith.map(x => x === y ? `<span class="chip on">${x}</span>` : `<a class="chip" href="/remembered/${x}/">${x}</a>`).join("")}</p><div class="cols">${list.map(p => prow(p, lostText(p))).join("")}</div>`, { mod: y === tISO.slice(0, 4) ? people.updated : `${y}-12-31`, ld: { "@context": "https://schema.org", "@graph": [crumbs(["Home", "/"], ["Remembered", "/remembered/"], [y, `/remembered/${y}/`])] } });
  }
}
{
  const cs = [...countryPages].sort((a, b) => countryAll[b].length - countryAll[a].length);
  await simple("/from/", "Celebrities by country", `Where the most searched stars come from: ${cs.slice(0, 5).map(c => `${c} (${countryAll[c].length})`).join(", ")} and ${Math.max(0, cs.length - 5)} more countries.`, "Celebrities by country", "Pick a country to see its most searched actors, musicians, athletes and presenters.",
    `<div class="cols">${cs.map(c => `<a class="row" href="/from/${slugOf(c)}/"><span class="who"><b>${esc(c)}</b><small>${countryAll[c].length} names · ${esc(countryAll[c].slice().sort(byViews).slice(0, 3).map(p => p.name).join(", "))}</small></span></a>`).join("")}</div><p class="hint" style="margin-top:18px"><a href="/map/">Open the birthplace map →</a></p>`, { mod: people.updated });
  for (const c of cs) {
    const list = countryAll[c].slice().sort(byViews), cats = Object.entries(CAT).map(([k, v]) => [v.label, list.filter(p => p.cat === k).length]).filter(x => x[1]);
    await simple(`/from/${slugOf(c)}/`, `Celebrities from ${c}: the most searched stars`, `${list.length} actors, musicians and athletes from ${c}, ranked by how often people look them up: ${list.slice(0, 4).map(p => p.name).join(", ")}${list.length > 4 ? " and more" : ""}.`, `Celebrities from ${esc(c)}`, `${list.length} of the names CelebsMap tracks come from ${esc(c)} (${cats.map(([l, n]) => `${n} in ${l.toLowerCase()}`).join(", ")}). Most searched first.`,
      `<div class="pgrid">${list.slice(0, 12).map(card).join("")}</div>${list.length > 12 ? `<div class="cols" style="margin-top:22px">${list.slice(12).map(p => prow(p, `${occOf(p)}${p.place ? " · " + p.place : ""}`)).join("")}</div>` : ""}<p class="hint" style="margin-top:18px"><a href="/from/">All countries →</a></p>`, { mod: people.updated, ld: { "@context": "https://schema.org", "@graph": [crumbs(["Home", "/"], ["By country", "/from/"], [c, `/from/${slugOf(c)}/`])] } });
  }
}
{
  const letterOf = (p) => { const ch = slugOf(p.name)[0] || "#"; return /[a-z]/.test(ch) ? ch : "0-9"; };
  const groups = {}; for (const p of P) (groups[letterOf(p)] ||= []).push(p);
  const letters = Object.keys(groups).sort(), nav = (on) => `<p class="monthnav">${letters.map(l => l === on ? `<span class="chip on">${l.toUpperCase()}</span>` : `<a class="chip" href="/people/${l}/">${l.toUpperCase()}</a>`).join("")}</p>`;
  await simple("/people/", "All celebrities A–Z", `Every actor, musician, athlete and presenter on CelebsMap, ${P.length} names in alphabetical order, each with age, news, rumors and a timeline.`, "All celebrities A–Z", `${P.length} names so far. The list grows on its own every few hours as new people make the news.`,
    `${nav("")}<h2>Most searched right now</h2><div class="pgrid">${current.slice(0, 24).map(card).join("")}</div>`, { mod: people.updated });
  for (const l of letters) {
    const list = groups[l].sort((a, b) => a.name.localeCompare(b.name));
    await simple(`/people/${l}/`, `Celebrities starting with ${l.toUpperCase()}`, `${list.length} celebrities whose names start with ${l.toUpperCase()}: ${list.slice().sort(byViews).slice(0, 4).map(p => p.name).join(", ")} and more.`, `Celebrities · ${l.toUpperCase()}`, `${list.length} names, in alphabetical order.`,
      `${nav(l)}<div class="cols">${list.map(p => prow(p, `${occOf(p)}${p.country ? " · " + p.country : ""}`)).join("")}</div>`, { mod: people.updated });
  }
}

// ---------- Movies, TV and actors ----------
{
  const movies = TITLES.filter(t => t.kind === "movie").sort((a, b) => b.d30 - a.d30), shows = TITLES.filter(t => t.kind === "tv").sort((a, b) => b.d30 - a.d30);
  const daysTo = (d) => d && d.length === 10 ? Math.round((Date.parse(d) - Date.parse(todayISO)) / 864e5) : null;
  const row = (t, sub) => `<a class="row" href="${tUrl(t)}"><span class="who"><b>${esc(t.name)}</b><small>${esc(sub)}</small></span></a>`;
  const genreLists = (list) => { const g = {}; for (const t of list) for (const x of t.genres.slice(0, 2)) (g[x] ||= []).push(t); return Object.entries(g).filter(([, v]) => v.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 8); };
  const hub = async (path, kind, list, title, desc, h1, intro) => {
    const soon = list.filter(t => { const k = daysTo(kind === "tv" ? (t.start || t.date) : t.date); return k != null && k > -60 && k < 150; }).sort((a, b) => ((kind === "tv" ? (a.start || a.date) : a.date) || "").localeCompare((kind === "tv" ? (b.start || b.date) : b.date) || ""));
    const big = list.filter(t => t.boxOffice).sort((a, b) => b.boxOffice - a.boxOffice).slice(0, 10);
    const gl = genreLists(list);
    await simple(path, title, desc, h1, intro,
      `${list.length ? `<div class="tgrid">${list.slice(0, 12).map((t, i) => tCard(t, i)).join("")}</div>` : `<p class="empty">The list is being built and fills in with the next update.</p>`}
${soon.length ? `<h2 style="margin-top:38px">${kind === "tv" ? "New and returning" : "In cinemas now and coming soon"}</h2><div class="cols">${soon.map(t => { const d = kind === "tv" ? (t.start || t.date) : t.date, k = daysTo(d); return row(t, `${k > 0 ? "Out " + niceDate(d) + ` · in ${k} day${k === 1 ? "" : "s"}` : "Released " + niceDate(d)}${t.genres[0] ? " · " + t.genres[0] : ""}`); }).join("")}</div>` : ""}
${big.length >= 3 ? `<h2 style="margin-top:38px">Biggest box office on this list</h2><div class="cols">${big.map(t => row(t, `${money2(t.boxOffice)} worldwide${t.budget ? ` · budget ${money2(t.budget)}` : ""}`)).join("")}</div>` : ""}
${gl.length ? `<h2 style="margin-top:38px">By genre</h2><p class="monthnav">${gl.map(([g]) => `<a class="chip" href="#g-${slugOf(g)}">${esc(g)}</a>`).join("")}</p>${gl.map(([g, v]) => `<h3 id="g-${slugOf(g)}" class="gh">${esc(g[0].toUpperCase() + g.slice(1))}</h3><div class="cols">${v.slice(0, 12).map(t => row(t, `${tYear(t)} · ${num(t.d30)} searches in 30 days`)).join("")}</div>`).join("")}` : ""}
${list.length > 12 ? `<h2 style="margin-top:38px">More ${kind === "tv" ? "series" : "films"} people are searching</h2><div class="cols">${list.slice(12).map(t => row(t, `${tYear(t)}${t.genres[0] ? " · " + t.genres[0] : ""} · ${num(t.d30)} searches`)).join("")}</div>` : ""}
<p class="hint" style="margin-top:28px">${kind === "tv" ? `<a href="/movies/">Movies →</a>` : `<a href="/tv/">TV series →</a>`} · <a href="/actors/">Actors →</a></p>
${saBox("The studios behind the screen are on the stock market.")}`, { mod: (titlesData.updated || todayISO).slice(0, 10), ld: { "@context": "https://schema.org", "@graph": [{ "@type": "ItemList", itemListElement: list.slice(0, 20).map((t, i) => ({ "@type": "ListItem", position: i + 1, url: SITE + tUrl(t), name: t.name })) }, crumbs(["Home", "/"], [h1, path])] } });
  };
  await hub("/movies/", "movie", movies, "Movies people are searching right now: trending films, release dates and box office", `The films people are looking up most this month${movies.length ? `: ${movies.slice(0, 3).map(t => t.name).join(", ")}` : ""}. Release dates, cast, box office and why each one is trending.`, "Movies", "The films people are looking up most in the last 30 days, with release dates, cast, box office and the news behind each one. Updated every few hours.");
  await hub("/tv/", "tv", shows, "TV series people are searching right now: trending shows, cast and seasons", `The series people are looking up most this month${shows.length ? `: ${shows.slice(0, 3).map(t => t.name).join(", ")}` : ""}. Cast, seasons, networks and why each one is trending.`, "TV series", "The series people are looking up most in the last 30 days, with cast, seasons, network and the news behind each one. Updated every few hours.");

  const plink = (d) => d.s && bySlugAll[d.s] ? `<a href="${url(bySlugAll[d.s])}">${esc(d.n)}</a>` : esc(d.n);
  for (const t of TITLES) {
    const isTv = t.kind === "tv", nm = t.name.replace(/\s*\((film|TV series|miniseries|\d{4} film)\)$/i, ""), yr = tYear(t), path = tUrl(t);
    const castP = t.cast.map(c => ({ ...c, p: c.s ? bySlugAll[c.s] : null }));
    const sameDir = TITLES.filter(o => o !== t && o.directors.some(d => t.directors.some(x => x.id === d.id))).slice(0, 6);
    const franchise = [t.follows, t.next, t.series].filter(Boolean).map(r => ({ ...r, t: TITLES.find(o => o.id === r.id) }));
    const alsoCast = TITLES.filter(o => o !== t && o.cast.some(c => t.cast.slice(0, 8).some(x => x.id === c.id))).sort((a, b) => b.d30 - a.d30).slice(0, 6);
    const tk = tickersOf(t), days = t.days || [], wk = days.length ? days.reduce((a, b) => a + b, 0) / days.length : 0, last = days.slice(-1)[0] || 0, hotNow = wk && last > wk * 1.8 && last >= 5000;
    const dLabel = isTv ? (t.start || t.date) : t.date, k = daysTo(dLabel), hm = (m) => `${Math.floor(m / 60) ? Math.floor(m / 60) + " h " : ""}${m % 60} min`;
    const facts = [
      dLabel ? [isTv ? "First aired" : (k > 0 ? "Release date" : "Released"), niceDate(dLabel) + (k > 0 ? ` <small>in ${k} days</small>` : "")] : null,
      isTv && t.end ? ["Ended", niceDate(t.end)] : null,
      t.mins ? ["Runtime", hm(t.mins)] : null,
      t.seasons ? ["Seasons", t.seasons] : null, t.episodes ? ["Episodes", t.episodes] : null,
      t.genres.length ? ["Genre", esc(t.genres.join(", "))] : null,
      t.directors.length ? [isTv ? "Directed by" : "Director", t.directors.map(plink).join(", ")] : null,
      t.writers.length ? ["Writers", t.writers.map(plink).join(", ")] : null,
      t.network.length ? ["Network", esc(t.network.join(", "))] : null,
      t.studio.length ? ["Studio", esc(t.studio.join(", "))] : null,
      t.dist.length ? ["Distributor", esc(t.dist.join(", "))] : null,
      t.country.length ? ["Country", esc(t.country.join(", "))] : null,
      t.lang.length ? ["Language", esc(t.lang.join(", "))] : null,
      t.budget ? ["Budget", money2(t.budget)] : null,
      t.boxOffice ? ["Box office", money2(t.boxOffice) + (t.budget ? ` <small>${(t.boxOffice / t.budget).toFixed(1)}× its budget</small>` : "")] : null,
      t.basedOn ? ["Based on", esc(t.basedOn.n)] : null
    ].filter(Boolean);
    const lead = t.extract ? esc(t.extract) : esc(`${nm} is ${/^[aeiou]/i.test(t.desc || "") ? "an" : "a"} ${t.desc || (isTv ? "television series" : "film")}.`);
    const qa = [
      dLabel ? [isTv ? `When did ${nm} start?` : k > 0 ? `When does ${nm} come out?` : `When did ${nm} come out?`, isTv ? `${esc(nm)} first aired on ${niceDate(dLabel)}${t.network[0] ? ` on ${esc(t.network[0])}` : ""}.${t.seasons ? ` It has ${t.seasons} season${t.seasons === 1 ? "" : "s"}${t.episodes ? ` and ${t.episodes} episodes` : ""} so far.` : ""}` : k > 0 ? `${esc(nm)} is set for release on ${niceDate(dLabel)}, ${k} days from now.` : `${esc(nm)} was released on ${niceDate(dLabel)}.`] : null,
      t.cast.length ? [`Who is in the cast of ${nm}?`, `The cast includes ${t.cast.slice(0, 6).map(plink).join(", ")}${t.cast.length > 6 ? " and others" : ""}.`] : null,
      t.directors.length ? [`Who directed ${nm}?`, `${esc(nm)} was directed by ${t.directors.map(plink).join(" and ")}.`] : null,
      t.mins ? [`How long is ${nm}?`, `${esc(nm)} runs ${t.mins} minutes (${hm(t.mins)}).`] : null,
      t.boxOffice ? [`How much did ${nm} make?`, `${esc(nm)} has grossed about ${money2(t.boxOffice)} worldwide${t.budget ? ` against a reported budget of ${money2(t.budget)}` : ""}, according to Wikidata.`] : null,
      franchise.length ? [`Is there a sequel to ${nm}?`, [t.follows ? `It follows ${t.follows.t ? `<a href="${tUrl(t.follows.t)}">${esc(t.follows.n)}</a>` : esc(t.follows.n)}.` : "", t.next ? `It is followed by ${t.next.t ? `<a href="${tUrl(t.next.t)}">${esc(t.next.n)}</a>` : esc(t.next.n)}.` : "", t.series ? `It is part of ${esc(t.series.n)}.` : ""].filter(Boolean).join(" ")] : null
    ].filter(Boolean);
    const s12 = t.series12 || [], mx = Math.max(1, ...s12.map(x => x[1])), pk = s12.reduce((a, b) => (b[1] > (a?.[1] || 0) ? b : a), null);
    await emit(path, page({
      path, type: "video.movie", title: `${nm}${yr ? ` (${yr})` : ""}: cast, ${isTv ? "seasons" : k > 0 ? "release date" : t.boxOffice ? "box office" : "runtime"} and latest news | CelebsMap`,
      desc: `${nm}${yr ? ` (${yr})` : ""}${t.genres[0] ? `, ${t.genres.slice(0, 2).join(" and ")} ${isTv ? "series" : "film"}` : ""}${t.directors[0] ? ` by ${t.directors[0].n}` : ""}${t.cast.length ? `, with ${t.cast.slice(0, 3).map(c => c.n).join(", ")}` : ""}. ${isTv ? "Seasons, network" : "Release date, runtime, box office"}, full cast and the latest news.`.slice(0, 300),
      img: castP.find(c => c.p?.photo)?.p.photo.src,
      ld: { "@context": "https://schema.org", "@graph": [{ "@type": isTv ? "TVSeries" : "Movie", name: nm, url: SITE + path, description: t.extract ? t.extract.slice(0, 300) : t.desc || undefined, datePublished: isTv ? undefined : t.date || undefined, startDate: isTv ? (t.start || t.date || undefined) : undefined, endDate: isTv ? t.end || undefined : undefined, genre: t.genres.length ? t.genres : undefined, duration: t.mins ? `PT${Math.floor(t.mins / 60)}H${t.mins % 60}M` : undefined, numberOfSeasons: t.seasons || undefined, numberOfEpisodes: t.episodes || undefined, director: t.directors.map(d => ({ "@type": "Person", name: d.n })), actor: t.cast.slice(0, 10).map(c => ({ "@type": "Person", name: c.n, url: c.s && bySlugAll[c.s] ? SITE + url(bySlugAll[c.s]) : undefined })), sameAs: [`https://www.wikidata.org/wiki/${t.id}`, `https://en.wikipedia.org/wiki/${t.wiki}`, t.imdb ? `https://www.imdb.com/title/${t.imdb}/` : null].filter(Boolean) }, crumbs(["Home", "/"], [isTv ? "TV series" : "Movies", isTv ? "/tv/" : "/movies/"], [nm, path])] },
      body: `<p class="crumb"><a href="/">Home</a> › <a href="${isTv ? "/tv/" : "/movies/"}">${isTv ? "TV series" : "Movies"}</a> › ${esc(nm)}</p>
<section class="thero" style="--h:${GENRE_HUE(t.genres[0])}"><div class="tbig"><span class="tkind">${isTv ? "TV series" : "Film"}</span><h1>${esc(nm)}</h1><p class="tline">${esc([yr, t.mins ? hm(t.mins) : null, t.seasons ? `${t.seasons} season${t.seasons === 1 ? "" : "s"}` : null, t.genres.slice(0, 3).join(" · ")].filter(Boolean).join("  ·  "))}</p>
<div class="badges">${hotNow ? `<span class="badge hot">Trending: ${num(last)} searches yesterday</span>` : ""}<span class="badge">${num(t.d30)} searches in 30 days</span>${k > 0 ? `<span class="badge">Out in ${k} day${k === 1 ? "" : "s"}</span>` : ""}${t.scores.map(sc => `<span class="badge">${esc(sc.by)} ${esc(sc.v)}</span>`).join("")}</div>
${castP.some(c => c.p?.photo) ? `<div class="tcastrow">${castP.filter(c => c.p?.photo).slice(0, 6).map(c => `<a href="${url(c.p)}" title="${esc(c.n)}">${face(c.p, "md")}</a>`).join("")}</div>` : ""}</div>
<div class="tside"><dl class="facts">${facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
<div class="rate" data-id="${t.id}"><div class="score"><b data-avg>–</b><small data-n>No ratings yet</small></div><div class="stars" role="group" aria-label="Rate ${esc(nm)}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="Rate ${n} out of 5"><svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></svg></button>`).join("")}</div><small data-msg>Your rating: tap a star</small></div></div></section>
<section class="pcols"><div class="col-main">
<div class="prose"><h2>What it is about</h2><p>${lead}</p>${t.extract ? `<p class="hint">Overview from <a href="https://en.wikipedia.org/wiki/${esc(t.wiki)}" rel="noopener" target="_blank">Wikipedia</a> (CC BY-SA).</p>` : ""}</div>
${(() => { const ss = stories.filter(a => a.body.some(b => b[1].includes(tUrl(t)))); return ss.length ? `<h2>Our stories</h2><div class="scards">${ss.slice(0, 3).map(storyCard).join("")}</div>` : ""; })()}
${t.news.length ? `<h2>Latest news</h2><ul class="nlist">${t.news.map(it => `<li class="nrow">${ext(it, "nt")}${esc(it.t)}</a><span class="meta">${esc(it.s)} · ${when(it.d)}</span></li>`).join("")}</ul>` : ""}
${castP.length ? `<h2>Cast</h2><div class="castgrid">${castP.map(c => c.p ? `<a class="castc" href="${url(c.p)}">${face(c.p, "md")}<b>${esc(c.n)}</b><small>${c.p.day ? `${num(c.p.day)} searches yesterday` : esc(c.p.occ[0] || "")}</small></a>` : `<span class="castc"><span class="face md mono lmono">${esc(c.n.split(" ").map(w => w[0]).slice(0, 2).join(""))}</span><b>${esc(c.n)}</b><small>Cast</small></span>`).join("")}</div>` : ""}
${t.producers.length || t.music.length ? `<h2>Crew</h2><dl class="facts">${t.producers.length ? `<div><dt>Producers</dt><dd>${t.producers.map(plink).join(", ")}</dd></div>` : ""}${t.music.length ? `<div><dt>Music</dt><dd>${t.music.map(plink).join(", ")}</dd></div>` : ""}</dl>` : ""}
${t.awards.length || t.noms ? `<h2>Awards</h2><p class="hint">${t.wins ? `${t.wins} award${t.wins === 1 ? "" : "s"} won` : ""}${t.wins && t.noms ? " and " : ""}${t.noms ? `${t.noms} nomination${t.noms === 1 ? "" : "s"}` : ""} on record in Wikidata.</p>${t.awards.length ? `<div class="tags">${t.awards.map(a => `<span>${esc(a)}</span>`).join("")}</div>` : ""}` : ""}
${s12.length > 2 ? `<h2>Attention over the last 12 months</h2><div class="chartbox"><div class="chart">${s12.map(x => `<div class="cbar${x === pk ? " peak" : ""}"><span class="bv">${num(x[1])}</span><i style="height:${Math.max(3, Math.round(x[1] / mx * 150))}px"></i><span class="bm">${MONTHS[+x[0].slice(5, 7) - 1].slice(0, 3)}</span></div>`).join("")}</div></div><p class="hint">Monthly Wikipedia page views.</p>` : ""}
${qa.length ? `<div class="qa"><h2>Quick answers about ${esc(nm)}</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${a}</p>`).join("")}</div>` : ""}
${tk.length ? `<aside class="sabox"><div><b>The money behind ${esc(nm)}</b><p>${tk.map(([x, co, via]) => `${esc(co)} (<a href="${SA}/stock/#${x}" rel="sponsored nofollow noopener">${x}</a>)${via.toLowerCase().includes(co.toLowerCase().split(" ")[0]) ? "" : `, through ${esc(via)}`}`).join("; ")}. Scores, fair value and ten years of financials, free on Stock Analiz.</p></div><a class="sabtn" href="${SA}/stock/#${tk[0][0]}" rel="sponsored nofollow noopener">See ${tk[0][0]} →</a></aside>` : saBox()}
</div><aside class="col-side">
${franchise.length ? `<div><h2>Franchise</h2><div class="cols one">${franchise.map(r => r.t ? `<a class="row" href="${tUrl(r.t)}"><span class="who"><b>${esc(r.n)}</b><small>${tYear(r.t)}</small></span></a>` : `<span class="row"><span class="who"><b>${esc(r.n)}</b></span></span>`).join("")}</div></div>` : ""}
${sameDir.length ? `<div><h2>More from ${esc(t.directors[0].n)}</h2><div class="cols one">${sameDir.map(o => `<a class="row" href="${tUrl(o)}"><span class="who"><b>${esc(o.name)}</b><small>${tYear(o)}</small></span></a>`).join("")}</div></div>` : ""}
${alsoCast.length ? `<div><h2>Same faces, other titles</h2><div class="cols one">${alsoCast.map(o => `<a class="row" href="${tUrl(o)}"><span class="who"><b>${esc(o.name)}</b><small>${tYear(o)} · ${esc(o.cast.filter(c => t.cast.some(x => x.id === c.id)).slice(0, 2).map(c => c.n).join(", "))}</small></span></a>`).join("")}</div></div>` : ""}
<div><h2>Links</h2><p class="plinks"><a class="plink" href="https://en.wikipedia.org/wiki/${esc(t.wiki)}" rel="noopener" target="_blank">Wikipedia</a>${t.imdb ? `<a class="plink" href="https://www.imdb.com/title/${esc(t.imdb)}/" rel="noopener nofollow" target="_blank">IMDb</a>` : ""}<a class="plink" href="https://www.wikidata.org/wiki/${t.id}" rel="noopener" target="_blank">Wikidata</a></p></div>
<div><h2>Also trending</h2><div class="cols one">${(isTv ? shows : movies).filter(o => o !== t).slice(0, 6).map(o => `<a class="row" href="${tUrl(o)}"><span class="who"><b>${esc(o.name)}</b><small>${num(o.d30)} searches in 30 days</small></span></a>`).join("")}</div></div>
</aside></section>`
    }), (titlesData.updated || todayISO).slice(0, 10));
  }

  // Actors hub.
  const actors = current.filter(p => p.cat === "Film"), rising = actors.filter(p => p.spike >= 3 && p.day >= 5000).sort((a, b) => b.spike - a.spike).slice(0, 12);
  const inTitles = Object.entries(titlesOf).map(([sl, ts]) => [bySlugAll[sl], ts]).filter(([p]) => p && p.cat === "Film").sort((a, b) => b[1].reduce((s, t) => s + t.d30, 0) - a[1].reduce((s, t) => s + t.d30, 0)).slice(0, 24);
  // On the actors page a person is described by what people know them from right now, not by a first-listed job such as "model".
  const actLine = (p) => { const t = (titlesOf[p.slug] || [])[0]; return t ? `${t.name} (${tYear(t)})` : (p.occ.find(o => /actor|actress/.test(o)) || occOf(p)); };
  const acard = (p) => `<a class="pcard" href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b><small>${esc(actLine(p))}${p.rank ? ` · #${p.rank}` : ""}</small></a>`;
  // Stocks behind the stars: each listed company, what it owns, and the titles and people on CelebsMap tied to it.
  { const order = ["NFLX", "DIS", "WBD", "CMCSA", "AMZN", "AAPL", "SONY", "LION", "IMAX", "SPOT", "LYV", "WMG", "TKO", "NKE", "MANU", "FOXA", "META", "GOOGL"];
    const ts = {}; for (const t of TITLES) for (const [tk] of tickersOf(t)) (ts[tk] ||= []).push(t);
    const ps = {}; for (const p of current) for (const tk of moneyTickers(p)) (ps[tk] ||= []).push(p);
    const block = (x) => { const tl = (ts[x] || []).sort((a, b) => b.d30 - a.d30).slice(0, 6), pl = (ps[x] || []).slice(0, 8);
      return `<div class="stkrow"><h2><a href="${SA}/stock/#${x}" rel="sponsored nofollow noopener">${esc(CO[x])} <span class="chip">${x}</span></a></h2><p>${esc(CO[x].replace(/ \(.*\)/, ""))} ${WHY[x]}.</p>${tl.length ? `<p class="hint">On CelebsMap: ${tl.map(t => `<a href="${tUrl(t)}">${esc(t.name)}</a>`).join(", ")}</p>` : ""}${pl.length ? `<p class="hint">Stars in its world: ${pl.map(p => `<a href="${url(p)}">${esc(p.name)}</a>`).join(", ")}</p>` : ""}<p><a class="sabtn" href="${SA}/stock/#${x}" rel="sponsored nofollow noopener">Score, fair value and financials for ${x} →</a></p></div>`; };
    await simple("/stocks-behind-the-stars/", "Stocks behind the stars: the listed companies behind films, music and sport", `The companies on the stock market behind the celebrities people search: ${order.slice(0, 6).join(", ")} and more, with the films, series and stars tied to each.`, "Stocks behind the stars", "Fame runs on companies you can look up on the stock market: the studios and streamers behind the films, the labels and ticket sellers behind the tours, the brands behind the athletes. Each one links to its free analysis on Stock Analiz, our sister site. This page is information, not investment advice.",
      `<div class="stklist">${order.filter(x => CO[x]).map(block).join("")}</div>${saBox("Every US stock, scored for free")}`, { mod: people.updated });
  }
  await simple("/actors/", "Actors people are searching right now: the most searched and fastest rising", `The most searched actors this month${actors.length ? `: ${actors.slice(0, 3).map(p => p.name).join(", ")}` : ""}, the fastest rising names, and the actors in the most searched films and series.`, "Actors", "The actors people are looking up most, who is rising fastest today, and who is in the films and series everyone is searching.",
    `<div class="pgrid">${actors.slice(0, 12).map(acard).join("")}</div>
${rising.length ? `<h2 style="margin-top:38px">Rising today</h2><div class="cols">${rising.map(p => prow(p, `${num(p.day)} searches yesterday · ${p.spike >= 10 ? Math.round(p.spike) : p.spike}× usual`)).join("")}</div>` : ""}
${inTitles.length ? `<h2 style="margin-top:38px">In the films and series people are searching</h2><div class="cols">${inTitles.map(([p, ts]) => prow(p, ts.slice(0, 2).map(t => t.name).join(", "))).join("")}</div>` : ""}
<h2 style="margin-top:38px">More actors</h2><div class="cols">${actors.slice(12, 72).map(p => prow(p, `${actLine(p)}${p.country ? " · " + p.country : ""}`)).join("")}</div>
<p class="hint" style="margin-top:22px"><a href="/movies/">Movies →</a> · <a href="/tv/">TV series →</a> · <a href="/film/">All film &amp; TV people →</a></p>`, { mod: people.updated });
}

// ---------- Data files, sitemap ----------
await writeFile("data/search.json", JSON.stringify(P.map(p => [p.name, p.slug, CAT[p.cat].label])));
await writeFile("data/faces.json", JSON.stringify(Object.fromEntries(P.map(p => [p.slug, [p.name, p.cat, initials(p.name), p.photo?.src || "", p.photo?.src || ""]]))));
await writeFile("data/ids.json", JSON.stringify([...P.map(p => p.id), ...TITLES.map(t => t.id)]));
await writeFile("data/places.json", JSON.stringify(current.filter(p => p.ll).map(p => [p.name, p.slug, p.ll[0], p.ll[1], p.cat, p.place])));
const indexable = [...new Set(out)].filter(p => !["/privacy/", "/impressum/", "/share/"].includes(p));
// A page that was in the sitemap and still exists on the site stays in the sitemap, even if this build did not rewrite it
// (a film that left the top list, an older "why" page). The sitemap never shrinks while the pages are there.
{ const seenNow = new Set(indexable), { access } = await import("node:fs/promises");
  for (const m of prevSitemap.matchAll(/<loc>https:\/\/celebsmap\.com(\/[^<]*)<\/loc>/g)) { const pth = m[1];
    if (seenNow.has(pth) || ["/privacy/", "/impressum/", "/share/", "/status/"].includes(pth)) continue;
    try { await access("." + pth + "index.html"); indexable.push(pth); seenNow.add(pth); } catch {} } }
// Honest dates: a page's lastmod is the day its content last changed, not the day of the build.
for (const pth of ["/", "/trending/", "/news/", "/rumors/"]) lastmod[pth] = todayISO;
for (const pth of ["/rankings/", "/film/", "/music/", "/sport/", "/media/", "/map/", "/star-of-the-month/", "/archive/"]) lastmod[pth] ||= people.updated.slice(0, 10);
await writeFile("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexable.map(p => `<url><loc>${SITE}${p}</loc>${lastmod[p] ? `<lastmod>${lastmod[p] > todayISO ? todayISO : lastmod[p]}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`);
// Explainers from the last two days, in the format Google News reads; and a feed of the latest thirty.
const x = (t) => esc(t).replace(/'/g, "&apos;");
explainers.sort((a, b) => b.pub.localeCompare(a.pub));
const fresh = explainers.filter(e => Date.now() - Date.parse(e.pub) < 48 * 36e5);
await writeFile("news-sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${fresh.map(e => `<url><loc>${SITE}${e.u}</loc><news:news><news:publication><news:name>CelebsMap</news:name><news:language>en</news:language></news:publication><news:publication_date>${e.pub}</news:publication_date><news:title>${x(e.t)}</news:title></news:news></url>`).join("\n")}\n</urlset>\n`);
await writeFile("feed.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>CelebsMap: why they are trending</title><link>${SITE}/</link><atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/><description>Short explainers for the most searched celebrities of each day.</description><language>en</language>\n${explainers.slice(0, 30).map(e => `<item><title>${x(e.t)}</title><link>${SITE}${e.u}</link><guid isPermaLink="true">${SITE}${e.u}</guid><pubDate>${new Date(e.pub).toUTCString()}</pubDate><description>${x(e.d)}</description></item>`).join("\n")}\n</channel></rss>\n`);
await writeFile("robots.txt", LIVE ? `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\nSitemap: ${SITE}/news-sitemap.xml\n` : "User-agent: *\nDisallow: /\n");
await writeFile("404.html", page({ path: "/404", title: "Page not found | CelebsMap", desc: "Page not found.", noindex: true, body: `<section><h1 class="h1">Page not found</h1><p class="hint wide">That page does not exist. Try the search box or go back to the <a href="/">homepage</a>.</p></section>` }));
// Profiles for stars whose page is kept from an earlier month (not in this month's people list, so not rebuilt above):
// put the profile into the kept page, replacing an older copy of it.
{
  const unesc = (x) => x.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  let patched = 0;
  for (const [slug, b] of Object.entries(BIOS)) {
    if (bySlugAll[slug]) continue;
    const f = `star/${slug}/index.html`;
    let h; try { h = await readFile(f, "utf8"); } catch (e) { continue; }
    const nm = unesc(((h.match(/<h1>([^<]+)/) || [])[1] || "").trim());
    if (!nm || !h.includes("<div><h2>About</h2>")) continue;
    h = h.replace(/<div class="bio">[\s\S]*?<\/div>\n?(?=<div><h2>About<\/h2>)/, "");
    h = h.replace("<div><h2>About</h2>", bioBlock(nm, /<dt>Died<\/dt>/.test(h), b) + "\n<div><h2>About</h2>");
    await writeFile(f, h);
    patched++;
  }
  console.log("profiles added to kept star pages:", patched);
}
console.log("built", out.length, "pages;", current.length, "current people,", P.filter(p => p.photo).length, "with photo,", items.length, "headlines");

// Speed: AdSense loader written into the HTML files (see scripts/ads-tag.mjs)
await import("./ads-tag.mjs");
