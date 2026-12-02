// Tells Bing and the other IndexNow search engines about new pages the moment they are live.
// Runs before the build: data/fresh-urls.json still lists the pages from the previous round, which are deployed by now.
// Google does not use IndexNow; it reads news-sitemap.xml instead.
import { readFile, writeFile } from "node:fs/promises";
const read = async (f, d) => { try { return JSON.parse(await readFile(f, "utf8")); } catch (e) { return d; } };
const key = (await readFile("data/indexnow-key", "utf8").catch(() => "")).trim();
if (!key) { console.log("indexnow: no key"); process.exit(0); }
const fresh = await read("data/fresh-urls.json", []), pinged = await read("data/pinged.json", {}), now = Date.now();
const urls = [...new Set(["https://celebsmap.com/live/", ...fresh.filter(u => !pinged[u])])].slice(0, 1000);
if (urls.length > 1 || !pinged["https://celebsmap.com/live/"] || now - Date.parse(pinged["https://celebsmap.com/live/"]) > 36e5) {
  try {
    const r = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify({ host: "celebsmap.com", key, keyLocation: `https://celebsmap.com/${key}.txt`, urlList: urls }), signal: AbortSignal.timeout(20000) });
    console.log("indexnow:", r.status, urls.length, "urls");
    if (r.ok || r.status === 202) for (const u of urls) pinged[u] = new Date(now).toISOString();
  } catch (e) { console.log("indexnow failed:", String(e).slice(0, 80)); }
}
for (const [u, t] of Object.entries(pinged)) if (now - Date.parse(t) > 7 * 864e5) delete pinged[u];
await writeFile("data/pinged.json", JSON.stringify(pinged) + "\n");
