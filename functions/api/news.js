// GET /api/news — live headlines straight from the outlets' RSS feeds, matched to tracked people.
// Refreshed at most every 2 minutes (edge cache), so the pages show new stories without waiting for a rebuild.
// ?p=<slug> returns only the stories about one person.
import { collectNews } from "../../lib/collect.mjs";

const H = { "user-agent": "Mozilla/5.0 (compatible; CelebsMapBot/1.0; +https://celebsmap.com)", accept: "application/rss+xml, application/xml, text/xml, */*" };
const json = (o, status, cache) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": cache } });

async function build(request, env) {
  const asset = async (path, fallback) => { try { return await (await env.ASSETS.fetch(new URL(path, request.url))).json(); } catch (e) { return fallback; } };
  const [faces, stored] = await Promise.all([asset("/data/faces.json", {}), asset("/data/news.json", { items: [] })]);
  const people = Object.entries(faces).map(([slug, f]) => ({ slug, name: f[0] }));
  const getText = async (url) => { const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(6000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); };
  const news = await collectNews(getText, people, stored.items || []);
  const used = {};
  for (const it of news.items) for (const s of it.p) if (faces[s]) used[s] = faces[s];
  return { updated: news.updated, items: news.items.slice(0, 400), faces: used };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const cache = caches.default, key = new Request(new URL("/api/news?v=1", request.url).toString());
  let res = await cache.match(key);
  if (!res) {
    try {
      res = json(await build(request, env), 200, "public, max-age=60, s-maxage=120");
      waitUntil(cache.put(key, res.clone()));
    } catch (e) { return json({ error: "unavailable", items: [], faces: {} }, 503, "no-store"); }
  }
  const p = new URL(request.url).searchParams.get("p");
  if (!p) return res;
  const d = await res.json(), items = d.items.filter(i => i.p.includes(p)).slice(0, 30), faces = {};
  for (const it of items) for (const s of it.p) if (d.faces[s]) faces[s] = d.faces[s];
  return json({ updated: d.updated, items, faces }, 200, "public, max-age=60");
}
