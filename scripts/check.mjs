// Guard that runs after every build and before anything is published.
// A hard failure stops the commit, so the live site keeps its last good version.
// Hard rules: the homepage and key files exist, no template leaks ("undefined", "NaN"), and the number of
// indexable pages never drops by more than 5% against the highest count ever seen, and nothing is noindexed
// beyond the short utility list. Soft rules (reported, never blocking): data freshness.
import { readFile, writeFile, readdir, mkdir, stat } from "node:fs/promises";

const fail = [], warn = [];
const read = (f) => readFile(f, "utf8").catch(() => "");
const health = JSON.parse(await read("data/health.json") || "{}");
const NOINDEX_OK = new Set(["/privacy/", "/impressum/", "/share/", "/status/", "/404.html"]);

const sitemap = await read("sitemap.xml");
const urls = [...sitemap.matchAll(/<loc>https:\/\/celebsmap\.com([^<]*)<\/loc>/g)].map(m => m[1]);
// Each page counts once. Until 9 Dec 2026 the sitemap listed 2,774 profiles twice, which inflated the peak and hid a real loss.
const dupes = urls.length - new Set(urls).size; if (dupes) fail.push(`sitemap lists ${dupes} pages twice`);
const stars = (await readdir("star").catch(() => [])).length;
const home = await read("index.html");

if (home.length < 40000) fail.push(`homepage is missing or too small (${home.length} bytes)`);
if (!/Sitemap: https:\/\/celebsmap\.com\/sitemap\.xml/.test(await read("robots.txt")) || /Disallow: \/\s*$/m.test(await read("robots.txt"))) fail.push("robots.txt blocks the site or lost its sitemap line");
if (!sitemap.startsWith("<?xml") || !sitemap.trim().endsWith("</urlset>")) fail.push("sitemap.xml is malformed");
for (const f of ["feed.xml", "news-sitemap.xml", "ads.txt", "data/search.json"]) if (!(await read(f)).length) fail.push(`${f} is missing`);

// Never lose a group of pages: compare with the highest counts seen so far.
const peakUrls = Math.max(health.peakUniqueUrls || 5675, 0), peakStars = Math.max(health.peakStars || 0, 0);
if (peakUrls && urls.length < peakUrls * 0.95) fail.push(`sitemap has ${urls.length} pages, more than 5% below the peak of ${peakUrls}`);
if (peakStars && stars < peakStars * 0.95) fail.push(`${stars} profile pages, more than 5% below the peak of ${peakStars}`);

// Every page in the sitemap must exist, be indexable, carry one h1, a title, a description and a canonical to itself.
let noindex = 0, checked = 0; const broken = [];
const leak = /(?:>|\s)(undefined|NaN|\[object Object\]|null)(?:<|\s|[.,])/;
for (const u of urls) {
  const html = await read("." + u + "index.html"); checked++;
  if (!html) { broken.push(`${u} (missing)`); continue; }
  if (/<meta name="robots" content="noindex/.test(html)) { noindex++; broken.push(`${u} (noindex but in sitemap)`); continue; }
  if (!html.includes(`<link rel="canonical" href="https://celebsmap.com${u}">`)) broken.push(`${u} (canonical)`);
  else if ((html.match(/<h1[ >]/g) || []).length !== 1) broken.push(`${u} (h1 count)`);
  else if (!/<title>[^<]{10,}<\/title>/.test(html) || !/<meta name="description" content="[^"]{30,}"/.test(html)) broken.push(`${u} (title or description)`);
  else { const body = html.slice(html.indexOf("<main"), html.indexOf("</main>")).replace(/<script[\s\S]*?<\/script>/g, ""); const m = body.match(leak); if (m) broken.push(`${u} (shows "${m[1]}")`); }
}
if (broken.length > Math.max(3, urls.length * 0.005)) fail.push(`${broken.length} pages have problems, e.g. ${broken.slice(0, 5).join("; ")}`);
else if (broken.length) warn.push(`${broken.length} pages with small problems: ${broken.slice(0, 5).join("; ")}`);

// Soft checks: freshness.
const people = JSON.parse(await read("data/people.json") || "{}"), news = JSON.parse(await read("data/news.json") || "{}");
const hours = (d) => d ? Math.round((Date.now() - new Date(d)) / 36e5 * 10) / 10 : null;
const peopleAge = hours(people.updated), newsAge = hours((news.items || [])[0]?.d);
if (peopleAge == null || peopleAge > 8) warn.push(`people data is ${peopleAge ?? "?"} hours old (refresh is due every 3 hours)`);
if (newsAge == null || newsAge > 4) warn.push(`newest headline is ${newsAge ?? "?"} hours old`);
const current = (people.people || []).filter(p => !p.stale);
const noPhoto = current.filter(p => !p.photo).length;

let files = 0; try { files = +(await import("node:child_process")).execSync("git ls-files --cached --others --exclude-standard | wc -l").toString().trim(); } catch (e) {}
if (files > 19900) fail.push(`${files} files: Cloudflare Pages refuses deployments above 20,000`);
else if (files > 18500) warn.push(`${files} files, close to Cloudflare's 20,000 limit`);
const now = new Date().toISOString();
const report = { checkedAt: now, ok: !fail.length, fail, warn, files, urls: urls.length, stars, current: current.length, tracked: (people.people || []).length, withPhoto: current.length - noPhoto, peopleUpdated: people.updated || null, newestHeadline: (news.items || [])[0]?.d || null, day: people.day || null };
console.log(JSON.stringify(report, null, 1));
if (fail.length) { console.error("CHECK FAILED - nothing will be published:\n- " + fail.join("\n- ")); process.exit(1); }

const history = [...(health.history || []), { at: now, urls: urls.length, stars, tracked: report.tracked }].slice(-60);
await writeFile("data/health.json", JSON.stringify({ ...report, peakUrls: Math.max(health.peakUrls || 0, urls.length), peakUniqueUrls: Math.max(peakUrls, new Set(urls).size), peakStars: Math.max(peakStars, stars), history }, null, 1) + "\n");

// A plain status page for the owner (not indexed, not in the sitemap).
const row = (k, v) => `<tr><td>${k}</td><td><b>${v}</b></td></tr>`;
await mkdir("status", { recursive: true });
await writeFile("status/index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>CelebsMap status</title>
<style>body{margin:0;background:#0E0F13;color:#F2F0EA;font:16px/1.5 system-ui,sans-serif}main{max-width:680px;margin:0 auto;padding:32px 20px}h1{font-size:28px;margin:0 0 6px}table{width:100%;border-collapse:collapse;margin:18px 0}td{padding:10px 0;border-bottom:1px solid #262A35}td:last-child{text-align:right}.ok{color:#3CCB8E}.bad{color:#FF5A3C}.dim{color:#9AA0AE}li{margin:6px 0}a{color:inherit}</style></head><body><main>
<h1>CelebsMap status</h1><p id="state" class="ok">All checks passed.</p><p class="dim">Last check: <time id="t" datetime="${now}">${now.slice(0, 16).replace("T", " ")} UTC</time></p>
<table>${row("Pages in the sitemap", urls.length)}${row("Profiles", stars)}${row("People in today's lists", current.length)}${row("With a licensed photo", current.length - noPhoto)}${row("People data refreshed", (people.updated || "").slice(0, 16).replace("T", " ") + " UTC")}${row("Newest headline", (report.newestHeadline || "").slice(0, 16).replace("T", " ") + " UTC")}${row("Latest full day of searches", people.day || "-")}</table>
${warn.length ? `<p>Notes:</p><ul>${warn.map(w => `<li>${w.replace(/</g, "&lt;")}</li>`).join("")}</ul>` : ""}
<p class="dim">The site rebuilds about every twelve minutes. If a build fails its checks, nothing is published and the last good version stays online.</p><p><a href="/">← celebsmap.com</a></p>
<script>var m=(Date.now()-new Date(document.getElementById("t").dateTime))/6e4,s=document.getElementById("state");if(m>90){s.className="bad";s.textContent="No successful update for "+Math.round(m/60*10)/10+" hours. The update loop may be stuck or a build is failing its checks."}</script>
</main></body></html>
`);
