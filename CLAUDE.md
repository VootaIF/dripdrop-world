# DRIP DROP: notes for Claude

Live at https://dripdrop-world.hytillidie.workers.dev. Owner: Jeffrey (Santa Fe, NM). He is not a developer:
keep explanations plain, make the change, test it, ship it.

## Deploying
- `main` deploys to production automatically through Cloudflare Workers Builds (Worker name `dripdrop-world`).
  Pushing to any other branch makes a preview *version* but no preview URL (Durable Object workers don't get one).
- The `name` in `wrangler.jsonc` must stay `dripdrop-world`, and the Durable Object class must stay `Hub` with
  migration tag `v1`, or the build fails.
- Never commit secrets. The admin key is not in the repo; only its SHA-256 (`ADMIN_HASH` in `src/index.js`).

## Before pushing to main
1. `npm test` (Node 22+; uses node:sqlite) must pass.
2. `python3 test/e2e.py` must pass (Playwright + Chrome; uses a stand-in globe and preview data).
3. For visual changes, preview the real 3D globe: push to a branch and open
   `https://raw.githack.com/VootaIF/dripdrop-world/<branch>/public/index.html` (runs in preview mode with sample data).

## Architecture
- `src/index.js`: Worker routes (`/live` WebSocket, `/feed.json`, `/admin/api`, legacy `/ws`) + cron every minute
  (`runFeeds`: Bluesky every run, plus up to 2 due sources from `SCHEDULE`). Durable Object `Hub` wraps `HubCore`.
- `src/hub.js`: all live logic, pure JS (testable). Protocol documented at the top.
- `src/groups.js`: group chats mixed into HubCore (crews, invite codes, open groups, crew mixers, keep in touch).
- `src/sources.js`: one normalizer + fetcher per source. Keep cron CPU small (free plan ~10 ms): partial reads,
  no heavy parsing. Every item: `{id, src, kind, title, text, url, lat, lng, place, who, start, end, exp, ts}`.
- `public/places.js` and `public/moderation.js` are shared by the page and the server (the Worker bundles them).
- Storage: Durable Object SQLite tables `feed`, `bans2`, `chat`, `inbox`, `meta`, `groups`, `gmsg` in the instance named `earth`.

## Product rules
- Anonymous, 18+, text only. No payments yet: VIP ($20/month, price never changes), boosts, ticketing and
  bookings are shown as "coming soon".
- Third-party posts: excerpts only, link to the original, expire in 3 hours, respect opt-outs
  (Bluesky `!no-unauthenticated`, Mastodon `noindex`/`discoverable: false`).
