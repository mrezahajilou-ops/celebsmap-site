// Static site builder for CelebsMap. Reads data/people.json and data/news.json, writes every page.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";

// Set to true to let search engines index the site (needs a complete imprint first).
const LIVE = true;
const SITE = "https://celebsmap.com";

const people = JSON.parse(await readFile("data/people.json", "utf8").catch(() => '{"people":[]}'));
const news = JSON.parse(await readFile("data/news.json", "utf8").catch(() => '{"items":[]}'));
const whyData = JSON.parse(await readFile("data/why.json", "utf8").catch(() => "{}"));
const hall = JSON.parse(await readFile("data/hall.json", "utf8").catch(() => "{}"));
// Percentages against a near-zero base are noise, not news: drop them.
for (const p of people.people) { if (!(p.prev >= 20000)) p.trend = null; else if (p.trend > 999) p.trend = 999; if (!(p.views >= 30000)) p.spike = null; else if (p.spike > 99) p.spike = 99; }
for (const p of people.people) p.occ = (p.occ || []).filter((o, i, a) => !a.some((q, j) => j !== i && q !== o && new RegExp(`(^|[^a-z])${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i").test(q)));
const P = people.people, current = P.filter(p => !p.stale), bySlug = Object.fromEntries(P.map(p => [p.slug, p]));
if (!current.length) { console.log("no people data yet, nothing to build"); process.exit(0); }

// Asset version: changes whenever the scripts or styles change, so browsers never keep an old copy.
const VER = createHash("sha1").update(await readFile("assets/app.js")).update(await readFile("assets/style.css")).update(await readFile("assets/map.js")).digest("hex").slice(0, 8);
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
  ? `<span class="face ${cls}"><img src="${cls === "sm" ? p.photo.srcS || p.photo.src : p.photo.src}" alt="${esc(p.name)}" ${/hero|tilef|xl/.test(cls) ? (cls === "hero" ? 'fetchpriority="high"' : 'loading="eager"') : 'loading="lazy"'} width="${p.photo.w}" height="${p.photo.h}"></span>`
  : `<span class="face mono ${cls}" style="background:${CAT[p.cat].c}" aria-hidden="true">${esc(initials(p.name))}</span>`;
const trend = (p) => p.trend == null ? "" : `<span class="trend ${p.trend >= 0 ? "up" : "down"}">${p.trend >= 999 ? "▲ 10×+" : `${p.trend >= 0 ? "▲" : "▼"} ${Math.abs(p.trend)}%`}</span>`;
const when = (d) => `<time datetime="${d}" data-rel>${niceDate(d.slice(0, 10))}</time>`;
const ext = (it, cls = "") => `<a class="${cls}" href="${esc(it.u)}" target="_blank" rel="noopener nofollow">`;
const chips = (it) => (it.p || []).filter(s => bySlug[s]).slice(0, 3).map(s => `<a class="chip" href="${url(bySlug[s])}">${esc(bySlug[s].name)}</a>`).join("");
const STATUS = { Unconfirmed: "s-un", Confirmed: "s-ok", Denied: "s-no" };

function page({ path, title, desc, body, ld, noindex, img }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${LIVE && !noindex ? "" : '<meta name="robots" content="noindex">\n'}<link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website"><meta property="og:url" content="${SITE}${path}"><meta property="og:site_name" content="CelebsMap">${img ? `<meta property="og:image" content="${SITE}${img}"><meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/vendor/fonts.css">
<link rel="stylesheet" href="/assets/style.css?v=${VER}">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n` : ""}</head>
<body>
<header class="top"><div class="wrap bar">
<a class="logo" href="/">CELEBS<span>MAP</span></a>
<nav><a href="/trending/">Trending</a><a href="/news/">News</a><a href="/rumors/">Rumor Radar</a><a href="/rankings/">Rankings</a><a href="/map/">Map</a><a href="/star-of-the-month/">Star of the Month</a></nav>
<div class="search"><label class="sr" for="q">Search a celebrity</label><input id="q" type="search" placeholder="Search a celebrity" autocomplete="off"><div id="qres" class="qres" hidden></div></div>
</div></header>
<main class="wrap">
${body}
</main>
<footer class="foot"><div class="wrap">
<span>© CelebsMap</span><a href="/photo-credits/">Photo credits &amp; licences</a><a href="/how-it-works/">How rankings work</a><a href="/report/">Report a photo or a story</a><a href="/privacy/">Privacy</a><a href="/impressum/">Imprint</a>
<p>Page-view data: Wikimedia Foundation. Facts: Wikidata (CC0). Headlines link to the outlets that published them. Updated ${niceDate(people.updated.slice(0, 10))}.</p>
</div></footer>
<script src="/assets/app.js?v=${VER}" defer></script>
</body>
</html>
`;
}
const out = [];
async function emit(path, html) { const dir = "." + path; await mkdir(dir, { recursive: true }); await writeFile(dir + "index.html", html); out.push(path); }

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

await emit("/", page({
  path: "/", title: "CelebsMap — who the world is searching for today, and why",
  desc: "See which celebrities people are looking up right now and the news behind it: live headlines, a rumor radar with sources, rankings, fan ratings and a timeline for every name.",
  ld: { "@context": "https://schema.org", "@type": "WebSite", name: "CelebsMap", url: SITE },
  body: `
${trending.length ? `<a class="now" id="live-now" href="${url(trending[0])}"><span class="pulse" aria-hidden="true"></span><b>Happening now</b><span>${esc(trending[0].name)}${trending[0].died ? ` (${trending[0].born.slice(0, 4)}–${trending[0].died.slice(0, 4)})` : ""} drew ${num(trending[0].day)} searches on ${dayLabel}${trending[0].spike >= 1.5 ? `, ${trending[0].spike} times the usual` : ""}.${whyItems(trending[0])[0] ? ` Why: “${esc(whyItems(trending[0])[0].t)}”` : ""}</span></a>` : ""}

${trending.length >= 5 ? `<section class="spot"><div class="shead"><div><h1 class="h1">Who everyone is looking up</h1><p class="hint wide">The five most searched names on ${dayLabel}, with the headline behind each one.</p></div><a class="more" href="/trending/">All trending →</a></div><div class="tiles">${trending.slice(0, 5).map(tile).join("")}</div></section>` : ""}

<section class="hero">
<div class="col-main">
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
<div><h2>Most loved</h2><p class="hint">Fan ratings this month, out of 5.</p><div id="loved" data-names='${esc(JSON.stringify(Object.fromEntries(current.slice(0, 400).map(p => [p.id, [p.name, p.slug, p.cat, initials(p.name), p.photo?.srcS || p.photo?.src || ""]]))))}'><p class="empty">No ratings yet this month. Be the first: rate someone below.</p></div>
<a class="month${star.died ? " calm" : ""}" href="${url(star)}" style="margin-top:18px"><span class="kick2">Most searched · ${monthName(people.month)}</span><b>${esc(star.name)}${years(star)}</b><span>${star.died ? `The most looked-up name of the month. ${esc(star.name)} died ${star.died.length === 4 ? "in" : "on"} ${niceDate(star.died)}.` : `The most looked-up name of the month, with ${num(star.views)} page views.`}</span><span class="go">See the full profile →</span></a></div>
</section>

<section><div class="shead"><div><h2>Rate the stars</h2><p class="hint">One tap each. Your ratings decide Most loved and the fans' Star of the month.</p></div><a class="more" href="/star-of-the-month/">Star of the month →</a></div>
<div class="qgrid">${rateable.map(p => `<div class="qcard"><a href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b></a><div class="stars qrate" data-id="${p.id}" role="group" aria-label="Rate ${esc(p.name)}">${starsBtns}</div><small data-msg>Tap to rate</small></div>`).join("")}</div></section>

${risers.length ? `<section><div class="shead"><div><h2>Fastest rising</h2><p class="hint">Biggest jump in searches from the month before.</p></div><a class="more" href="/rankings/">Full ranking →</a></div><div class="pgrid">${risers.map(p => `<a class="pcard" href="${url(p)}">${face(p, "md")}<b>${esc(p.name)}</b><small>${trend(p).replace(/<[^>]+>/g, "")} · ${num(p.views)} views</small></a>`).join("")}</div></section>` : ""}

${birthdays.length ? `<section><div class="shead"><div><h2>Birthdays this week</h2><p class="hint">Stars with a birthday in the next seven days.</p></div></div><div class="pgrid">${birthdays.map(bdayCard).join("")}</div></section>` : ""}

<section class="two">
<div><h2>Where the stars come from</h2><p class="hint">Countries with the most names on CelebsMap right now.</p>${countries.map(([c, n]) => `<div class="crow"><span>${esc(c)}</span><i style="width:${Math.max(4, Math.round(n / cMax * 100))}%"></i><b>${n}</b></div>`).join("")}<a class="more" href="/map/">Open the birthplace map →</a></div>
${remembered.length ? `<div><h2>Remembered</h2><p class="hint">People we lost in the last twelve months.</p>${remembered.map(p => `<a class="row" href="${url(p)}"><span class="rk"></span>${face(p, "sm")}<span class="who"><b>${esc(p.name)}${years(p)}</b><small>${esc(p.occ[0] || CAT[p.cat].label)} · died ${niceDate(p.died)}</small></span></a>`).join("")}</div>` : ""}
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
  if (p.died) tl.push({ y: p.died.slice(0, 4), t: "Died", n: niceDate(p.died), hot: true });
  tl.push({ y: p.born.slice(0, 4), t: "Born", n: [niceDate(p.born), p.place].filter(Boolean).join(" · ") });
  tl.sort((a, b) => b.y.localeCompare(a.y));
  await emit(url(p), page({
    path: url(p), img: p.photo?.src, title: `${p.name} — news, rumors, timeline and search ranking | CelebsMap`,
    desc: `${p.name}: ${p.desc || occs.join(", ")}. Latest news, rumors with sources, career timeline${p.stale ? "" : `, and search rank #${p.rank}`}.`,
    ld: { "@context": "https://schema.org", "@type": "Person", name: p.name, description: p.desc || undefined, birthDate: p.born, deathDate: p.died || undefined, birthPlace: p.place || undefined, jobTitle: occs[0], sameAs: [`https://www.wikidata.org/wiki/${p.id}`, `https://en.wikipedia.org/wiki/${p.wiki}`] },
    body: `
<p class="crumb"><a href="/">Home</a> › <a href="/${CAT[p.cat].path}/">${CAT[p.cat].label}</a> › ${esc(p.name)}</p>
<section class="phero">
<figure>${face(p, "hero")}<figcaption>${p.photo ? `Photo: ${esc(p.photo.artist)} · ${p.photo.licenceUrl ? `<a href="${esc(p.photo.licenceUrl)}" rel="license noopener" target="_blank">${esc(p.photo.licence)}</a>` : esc(p.photo.licence)} · <a href="${esc(p.photo.page)}" rel="noopener" target="_blank">via Wikimedia Commons</a>${p.photo.w < p.photo.fullW ? " · resized" : ""}` : "No freely licensed photo available yet."}</figcaption></figure>
<div class="pinfo">
<div class="badges">${p.rank ? `<span class="badge${p.rank === 1 && !p.died ? " hot" : ""}">#${p.rank} most searched · ${monthName(people.month)}</span>` : ""}${p.spike >= 2 ? `<span class="badge">In the news · ×${p.spike} a normal day</span>` : ""}<span class="badge">${CAT[p.cat].label}</span></div>
<h1>${esc(p.name)}${yrs ? ` <small>${yrs}</small>` : ""}</h1>
<p class="tag">${esc(p.desc ? p.desc[0].toUpperCase() + p.desc.slice(1) : occs.join(", "))}</p>
<dl class="facts"><div><dt>Born</dt><dd>${niceDate(p.born)}</dd></div>${p.place ? `<div><dt>From</dt><dd>${esc(p.place)}</dd></div>` : ""}${p.country ? `<div><dt>Country</dt><dd>${esc(p.country)}</dd></div>` : ""}<div><dt>Known as</dt><dd>${esc(occs.slice(0, 2).join(" · "))}</dd></div>${p.since ? `<div><dt>Active since</dt><dd>${p.since}</dd></div>` : ""}${p.team ? `<div><dt>Team</dt><dd>${esc(p.team[0])}</dd></div>` : ""}${p.pos ? `<div><dt>Position</dt><dd>${esc(p.pos[0])}</dd></div>` : ""}${p.groups ? `<div><dt>Member of</dt><dd>${esc(p.groups.join(" · "))}</dd></div>` : ""}${p.genres ? `<div><dt>Genre</dt><dd>${esc(p.genres.slice(0, 2).join(" · "))}</dd></div>` : ""}${p.awardsN ? `<div><dt>Awards on record</dt><dd>${p.awardsN}</dd></div>` : ""}</dl>
<div class="rate" data-id="${p.id}"><div class="score"><b data-avg>–</b><small data-n>No ratings yet</small></div><div class="stars" role="group" aria-label="Rate ${esc(p.name)}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="Rate ${n} out of 5"><svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></svg></button>`).join("")}</div><small data-msg>Tap a star to vote</small></div>
</div>
</section>
<section class="why" data-why="${p.slug}"${wi.length || p.spike >= 1.5 ? "" : " hidden"}>
<h2>Why ${esc(p.name)} is in the news</h2>
<p class="hint">${p.day ? `${num(p.day)} people looked up ${esc(p.name)} on ${people.day ? niceDate(people.day) : "the last full day"}${p.spike >= 1.5 ? `, ${p.spike} times a normal day` : ""}. ` : ""}${wi.length ? "These are the latest headlines behind it." : "No clear headline yet; this box fills in as outlets report."}</p>
<ul class="nlist" data-why-list>${wi.map(it => `<li class="nrow">${ext(it, "nt")}${esc(it.t)}</a><span class="meta">${esc(it.s)} · ${when(it.d)}</span></li>`).join("")}</ul>
</section>
${s.length > 2 ? `<section><div class="shead"><h2>Attention over the last 12 months</h2><span class="hint">Monthly Wikipedia page views</span></div>
<div class="chartbox"><div class="chart">${s.map(x => `<div class="cbar${x === peak ? " peak" : ""}"><span class="bv">${num(x[1])}</span><i style="height:${Math.max(3, Math.round(x[1] / max * 150))}px"></i><span class="bm">${MONTHS[+x[0].slice(5, 7) - 1].slice(0, 3)}</span></div>`).join("")}</div></div></section>` : ""}
<section class="pcols">
<div class="col-main">
<div><h2>About</h2>${about.map(t => `<p>${esc(t)}</p>`).join("")}<p class="hint">More: <a href="https://en.wikipedia.org/wiki/${esc(p.wiki)}" rel="noopener" target="_blank">Wikipedia article</a></p></div>
<div data-live-person="${p.slug}" data-name="${esc(p.name)}"><h2>Latest news</h2>${myNews.length ? `<ul class="nlist">${myNews.map(newsRow).join("")}</ul>` : `<p class="empty">No headlines about ${esc(p.name)} in the last three weeks.</p>`}</div>
<div data-live-prumors><h2>Rumors and reports</h2>${myRumors.length ? `<div class="rgrid one">${myRumors.map(rumorCard).join("")}</div>` : `<p class="empty">Nothing on the radar for ${esc(p.name)} right now.</p>`}</div>
${p.works.length ? `<div><h2>Known for</h2><div class="tags">${p.works.map(w => `<span>${esc(w)}</span>`).join("")}</div></div>` : ""}
</div>
<aside><h2>Timeline</h2><ol class="tl">${tl.map(t => `<li${t.hot ? ' class="hot"' : ""}><b>${t.y}</b><span>${esc(t.t)}</span><small>${esc(t.n)}</small></li>`).join("")}</ol></aside>
</section>
${related.length ? `<section><div class="shead"><h2>People also looked up</h2><a class="more" href="/${CAT[p.cat].path}/">All ${CAT[p.cat].label.toLowerCase()} →</a></div><div class="pgrid">${related.map(card).join("")}</div></section>` : ""}`
  }));
}

// ---------- Lists ----------
const simple = (path, title, desc, h1, intro, inner, extra = {}) => emit(path, page({ path, title: `${title} | CelebsMap`, desc, body: `<section><h1 class="h1">${h1}</h1><p class="hint wide">${intro}</p>${inner}</section>`, ...extra }));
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
await simple("/map/", "Where the stars come from: birthplace map", "A world map of where today's most searched celebrities were born, with the countries and cities that produced the most.", "Where the stars come from", `Each dot is the birthplace of one of the ${current.filter(p => p.ll).length} names on the map. Tap a dot to open the profile; pinch or scroll to zoom.`,
  `<div class="legend">${Object.entries(CAT).map(([k, c]) => `<span><i style="background:${c.c}"></i>${c.label}</span>`).join("")}</div>
<div id="map" class="mapbox"></div><p id="mapinfo" class="hint" role="status">Loading map…</p>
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

// ---------- Data files, sitemap ----------
await writeFile("data/search.json", JSON.stringify(P.map(p => [p.name, p.slug, CAT[p.cat].label])));
await writeFile("data/faces.json", JSON.stringify(Object.fromEntries(P.map(p => [p.slug, [p.name, p.cat, initials(p.name), p.photo?.src || "", p.photo?.srcS || p.photo?.src || ""]]))));
await writeFile("data/ids.json", JSON.stringify(P.map(p => p.id)));
await writeFile("data/places.json", JSON.stringify(current.filter(p => p.ll).map(p => [p.name, p.slug, p.ll[0], p.ll[1], p.cat, p.place])));
const indexable = out.filter(p => !["/privacy/", "/impressum/"].includes(p));
await writeFile("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexable.map(p => `<url><loc>${SITE}${p}</loc><lastmod>${people.updated.slice(0, 10)}</lastmod></url>`).join("\n")}\n</urlset>\n`);
await writeFile("robots.txt", LIVE ? `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\n` : "User-agent: *\nDisallow: /\n");
await writeFile("404.html", page({ path: "/404", title: "Page not found | CelebsMap", desc: "Page not found.", noindex: true, body: `<section><h1 class="h1">Page not found</h1><p class="hint wide">That page does not exist. Try the search box or go back to the <a href="/">homepage</a>.</p></section>` }));
console.log("built", out.length, "pages;", current.length, "current people,", P.filter(p => p.photo).length, "with photo,", items.length, "headlines");
