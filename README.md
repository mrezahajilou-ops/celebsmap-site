# CelebsMap

Celebrity news, rumor radar, rankings and timelines. Domain: celebsmap.com (Cloudflare Pages, no build step, output directory `/`).

- `scripts/fetch-people.mjs` — top people from Wikipedia page views, facts from Wikidata, photos from Wikimedia Commons (commercial-use licences only, credit stored), 12 months of views. Every three hours.
- `scripts/fetch-news.mjs` — headlines and links from public RSS feeds, matched to people; rumor radar classification. In every round of the update loop (about every 15 minutes).
- `scripts/build.mjs` — writes all pages. `LIVE = true` lets search engines index the site; `false` hides it again.
- `scripts/fetch-why.mjs` and `functions/api/why.js` — the headlines that explain why a person is trending (GDELT), stored for the top names and fetched live per profile.
- `functions/api/news.js` — live headlines from the same feeds, cached 2 minutes at the edge; pages refresh themselves from it.
- `functions/api/rate.js` — star ratings. Needs a KV namespace bound as `RATINGS` (optional secret `RATE_SALT`).
- Fonts, d3, topojson and the world map are self-hosted under `vendor/`.
