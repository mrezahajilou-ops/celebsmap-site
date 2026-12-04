// Speed (4 Dec 2026): writes the AdSense loader into every HTML file at build time, so HTML pages are served
// straight from the static files instead of running through functions/_middleware.js on every visit (that cost
// 300-500 ms per page view). _routes.json sends only /api/* to the functions. Run it after the page builders.
import { readdir, readFile, writeFile } from "node:fs/promises";
const ADS = '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7057593320510341" crossorigin="anonymous"></script>';
let n = 0;
async function walk(d) {
  for (const f of await readdir(d, { withFileTypes: true })) {
    if (f.name.startsWith(".") || ["node_modules", "functions", "embed"].includes(f.name)) continue;
    const p = `${d}/${f.name}`;
    if (f.isDirectory()) await walk(p);
    else if (f.name.endsWith(".html") && !f.name.startsWith("google")) {
      const h = await readFile(p, "utf8");
      if (!h.includes("adsbygoogle.js") && h.includes("</head>")) { await writeFile(p, h.replace("</head>", ADS + "\n</head>")); n++; }
    }
  }
}
await walk(".");
console.log(`ads-tag: loader added to ${n} pages`);
