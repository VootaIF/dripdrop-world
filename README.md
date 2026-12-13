# dripdrop.io — live globe

A 3D globe that glows with what's happening right now, pulled from across the internet every 10 minutes and pushed live to every open screen. Tap any place to see what's on there and chat anonymously, drop something happening (it stays 24 hours), or meet a stranger one-on-one. No sign-up.

Runs entirely on Cloudflare: Workers + one Durable Object + static assets + a cron trigger.

## Where the live items come from

| Source | What it adds | Key needed |
| --- | --- | --- |
| Ticketmaster Discovery API | Concerts, sports, theater starting in the next 24 h, with venue location (12 countries, rotating) | Free key: developer.ticketmaster.com |
| SeatGeek | More events with venue location | Free client id: seatgeek.com/account/develop |
| Bluesky | Public posts by people about things happening ("live music tonight in Austin…"), placed by the city they name | Optional: a Bluesky account + app password (search may need it) |
| Mastodon | Public posts under event hashtags, placed the same way | None (instances set in `MASTODON_INSTANCES`) |
| USGS | Earthquakes M2.5+, live | None |
| NASA EONET | Wildfires, storms, volcanoes | None |
| Claude web search | Local listings for the busiest areas, every 3 hours | Anthropic API key (paid, about 1¢ per search) |
| drip drop users | Drops (24 h), chats and people online | — |

Not included, on purpose: Instagram, Facebook and TikTok don't let other apps search public posts by place, and scraping them breaks their terms. X's search API is paid; it can be added as another source in `src/sources.js` if you buy access.

Safety built in: posts are placed at city level only, NSFW-labeled posts are skipped, every outside item links back to where it was shared, posts expire after 6 hours, links/handles/phone numbers can't be posted in chat or drops, and 3 reports bans a device for a day.

## Deploy (about 10 minutes, from a computer)

```bash
npm install
npx wrangler login                      # opens Cloudflare in your browser
npx wrangler deploy                     # prints your URL, e.g. https://dripdrop.<you>.workers.dev
npx wrangler secret put ADMIN_KEY       # any long random string
npx wrangler secret put TICKETMASTER_KEY
npx wrangler secret put SEATGEEK_CLIENT_ID      # optional
npx wrangler secret put BSKY_HANDLE             # optional, e.g. dripdrop.bsky.social
npx wrangler secret put BSKY_APP_PASSWORD       # optional
npx wrangler secret put ANTHROPIC_API_KEY       # optional
```

Then fill the globe right away instead of waiting for the first cron: open `https://<your-url>/admin/ingest?key=<ADMIN_KEY>`. It returns how many items each source added. `npx wrangler tail` shows the feed log every 10 minutes.

Custom domain: buy the domain, add it to Cloudflare, then Workers → dripdrop → Settings → Domains & Routes → Add custom domain.

Plan: Durable Objects with SQLite work on the Workers Free plan, but the free plan's CPU limit per run is very small for parsing big event feeds. If the feed log shows CPU-limit errors, switch to Workers Paid ($5/month).

## Code

- `src/index.js` — routes (`/live` WebSocket, `/feed.json`, `/admin/ingest`), the feed job, the Durable Object wrapper
- `src/hub.js` — the live world: rooms, 1-on-1 matching, drops, feed store, bans (plain JS, tested in Node)
- `src/sources.js` — one fetcher + parser per source; all return the same item shape
- `src/places.js` — 354 world places and the parser that places a post by the city it names
- `public/index.html` — the globe app (canvas globe, d3 + world map from cdnjs)

Tests: `npm test` (sources, places, hub — 14 tests) and `python3 test/e2e.py` (the real page against the real hub in Chromium — 17 checks).

## Next

- Push notifications and saved places
- More sources: PredictHQ (paid, very broad event coverage), local city calendars, Reddit (needs API approval)
- Shard the hub by region when one Durable Object gets busy (thousands of people online at once)
