// GET /api/why?p=<slug> — fresh headlines that explain why one person is in the news.
// Fetched on demand from GDELT (open data), cached 15 minutes per person; falls back to the stored list.
import { whyNews, whyNewsRss } from "../../lib/collect.mjs";
const json = (o, status, cache) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": cache } });

export async function onRequestGet({ request, env, waitUntil }) {
  const p = new URL(request.url).searchParams.get("p") || "";
  if (!/^[a-z0-9-]{2,80}$/.test(p)) return json({ error: "bad request" }, 400, "no-store");
  const cache = caches.default, key = new Request(new URL("/api/why?v=2&p=" + p, request.url).toString());
  const hit = await cache.match(key); if (hit) return hit;
  const asset = async (path, fb) => { try { return await (await env.ASSETS.fetch(new URL(path, request.url))).json(); } catch (e) { return fb; } };
  const faces = await asset("/data/faces.json", {});
  if (!faces[p]) return json({ error: "unknown person" }, 404, "public, max-age=300");
  let items = null;
  try {
    const getJson = async (url) => { const r = await fetch(url, { headers: { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com)" }, signal: AbortSignal.timeout(7000) }); return JSON.parse(await r.text()); };
    const getText = async (url) => { const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; CelebsMapBot/1.0; +https://celebsmap.com)", accept: "application/rss+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(7000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); };
    try { items = await whyNewsRss(getText, faces[p][0]); } catch (e) { items = await whyNews(getJson, faces[p][0]); }
  } catch (e) {}
  const live = !!items;
  if (!items || !items.length) { const stored = await asset("/data/why.json", {}); if (stored[p]?.items?.length) items = stored[p].items; else items = items || []; }
  // A failed or empty live lookup is retried soon; a good one is kept for 15 minutes.
  const res = json({ items, src: live ? "live" : "stored" }, 200, live && items.length ? "public, max-age=300, s-maxage=900" : "public, max-age=60, s-maxage=120");
  waitUntil(cache.put(key, res.clone()));
  return res;
}
