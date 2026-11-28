// /api/rate — visitor star ratings, stored in the Cloudflare KV namespace bound as RATINGS.
// GET  ?id=Q123      -> { avg, n } for this calendar month
// GET  ?top=8        -> { top: [{ id, avg, n }] } for this calendar month
// POST { id, stars } -> one rating per person per visitor per 30 days (visitor = salted one-way hash of the IP)
const json = (o, status = 200, cache = "no-store") => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": cache } });
const monthKey = () => "agg:" + new Date().toISOString().slice(0, 7);
const view = (a) => (a && a.n ? { avg: Math.round(a.s / a.n * 10) / 10, n: a.n } : { avg: 0, n: 0 });

export async function onRequestGet({ request, env }) {
  if (!env.RATINGS) return json({ error: "ratings not configured" }, 503);
  const u = new URL(request.url), agg = (await env.RATINGS.get(monthKey(), "json")) || {};
  const top = +u.searchParams.get("top");
  if (top) return json({ top: Object.entries(agg).map(([id, a]) => ({ id, ...view(a) })).sort((a, b) => b.avg - a.avg || b.n - a.n).slice(0, Math.min(top, 50)) }, 200, "public, max-age=60");
  const id = u.searchParams.get("id") || "";
  if (!/^Q\d{1,10}$/.test(id)) return json({ error: "bad id" }, 400);
  return json(view(agg[id]));
}

export async function onRequestPost({ request, env }) {
  if (!env.RATINGS) return json({ error: "ratings not configured" }, 503);
  let body; try { body = await request.json(); } catch (e) { return json({ error: "bad request" }, 400); }
  const id = String(body.id || ""), stars = Math.round(+body.stars);
  if (!/^Q\d{1,10}$/.test(id) || !(stars >= 1 && stars <= 5)) return json({ error: "bad request" }, 400);
  // Only people who have a page can be rated.
  try { const ids = await (await env.ASSETS.fetch(new URL("/data/ids.json", request.url))).json(); if (!ids.includes(id)) return json({ error: "unknown person" }, 404); } catch (e) { return json({ error: "unavailable" }, 503); }
  const ip = request.headers.get("cf-connecting-ip") || "0";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.RATE_SALT || "celebsmap"}|${ip}|${id}`));
  const voter = "v:" + id + ":" + [...new Uint8Array(digest)].slice(0, 12).map(b => b.toString(16).padStart(2, "0")).join("");
  const key = monthKey(), agg = (await env.RATINGS.get(key, "json")) || {};
  if (await env.RATINGS.get(voter)) return json({ error: "already rated", ...view(agg[id]) }, 409);
  const a = agg[id] || { s: 0, n: 0 }; a.s += stars; a.n += 1; agg[id] = a;
  await env.RATINGS.put(key, JSON.stringify(agg));
  await env.RATINGS.put(voter, String(stars), { expirationTtl: 30 * 86400 });
  return json(view(a));
}
