// Film, TV and music credits for each person, from Wikidata: the works they appear in (cast member) or perform,
// most widely covered first. Kept in data/works.json and refreshed slowly (a time-boxed batch per run), because
// the Wikidata query service is slow and rate-limited. Runs in CI.
import { readFile, writeFile } from "node:fs/promises";

const BUDGET_MS = (+process.argv[2] || 6) * 60e3, MAX_AGE = 45 * 864e5, start = Date.now();
const UA = { "user-agent": "CelebsMapBot/1.0 (https://celebsmap.com; contact@celebsmap.com)" };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const people = JSON.parse(await readFile("data/people.json", "utf8")).people;
const works = JSON.parse(await readFile("data/works.json", "utf8").catch(() => "{}"));
const KIND = { Q11424: "Film", Q24862: "Film", Q229390: "Film", Q202866: "Film", Q5398426: "TV series", Q15416: "TV series", Q1259759: "TV series", Q581714: "TV series", Q63952888: "TV series", Q482994: "Album", Q208569: "Album", Q134556: "Single", Q7366: "Song", Q105543609: "Song", Q7889: "Video game" };

// Sport is skipped: athletes rarely have credits. Current people first (most searched first), then earlier ones.
const queue = people.filter(p => p.cat !== "Sport" && (!works[p.id] || Date.now() - new Date(works[p.id].at) > MAX_AGE)).sort((a, b) => (a.stale ? 1 : 0) - (b.stale ? 1 : 0) || (b.views || 0) - (a.views || 0));
console.log("credits: people waiting:", queue.length);
let done = 0, errors = 0;
for (const p of queue) {
  if (Date.now() - start > BUDGET_MS || errors >= 3) break;
  const prop = p.cat === "Music" ? "P175" : "P161";
  try {
    const q = `SELECT ?w ?l WHERE { ?w wdt:${prop} wd:${p.id}; wikibase:sitelinks ?l } ORDER BY DESC(?l) LIMIT 12`;
    const r = await fetch("https://query.wikidata.org/sparql?query=" + encodeURIComponent(q), { headers: { ...UA, accept: "application/sparql-results+json" }, signal: AbortSignal.timeout(25000) });
    if (r.status === 429) { console.log("credits: rate limited, stopping for this run"); break; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const ids = (await r.json()).results.bindings.filter(b => +b.l.value >= 5).map(b => b.w.value.split("/").pop());
    let list = [];
    if (ids.length) {
      const e = await (await fetch(`https://www.wikidata.org/w/api.php?format=json&action=wbgetentities&props=labels%7Cclaims&languages=en&ids=${ids.join("%7C")}`, { headers: UA, signal: AbortSignal.timeout(25000) })).json();
      list = ids.map(id => {
        const x = e.entities?.[id]; if (!x?.labels?.en) return null;
        const yrs = (x.claims?.P577 || []).map(c => c.mainsnak?.datavalue?.value?.time?.slice(1, 5)).filter(Boolean).sort();
        const kind = (x.claims?.P31 || []).map(c => KIND[c.mainsnak?.datavalue?.value?.id]).find(Boolean) || null;
        return [x.labels.en.value, yrs[0] || null, kind];
      }).filter(Boolean).filter(w => w[2] || w[1]).slice(0, 10);
    }
    works[p.id] = { at: new Date().toISOString(), w: list };
    done++; errors = 0;
  } catch (e) { errors++; console.log("credits failed:", p.name, String(e).slice(0, 60)); }
  await sleep(1200);
}
await writeFile("data/works.json", JSON.stringify(works) + "\n");
console.log(`credits: ${done} people refreshed this run, ${Object.values(works).filter(x => x.w.length).length} people with credits in total, ${Math.max(0, queue.length - done)} still waiting`);
