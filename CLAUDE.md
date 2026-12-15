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
- Storage budget: Cloudflare's free plan allows 100,000 rows written a day, and going over takes the whole app
  down until midnight UTC (this happened on Dec 14, 2026). So outside items and the feed job's bookkeeping live in
  memory and are saved as one snapshot every 10 minutes (`snapshot()` in `src/hub.js`); only what people make
  (drops, spaces, chats, groups) is written row by row. `/status.json` shows today's rows written under `storage`.
  `test/storage.test.js` runs a full day and fails if writes creep up. Never add a per-item or per-minute write.
- Storage: Durable Object SQLite tables `feed`, `bans2`, `chat`, `inbox`, `meta`, `groups`, `gmsg` in the instance named `earth`.

## Product rules
- Anonymous, 18+, text only. Free features only for now (Jeffrey, Dec 14 2026): the globe first, then chat
  (place chats, 1-on-1, groups), then events by category. Nothing paid is shown anywhere: no VIP, boosts,
  ticketing or "coming soon" notes. Creative spaces stay, but in the menu, not the dock.
- Getting in must stay one tap: a single "I'm 18 or older · Enter" button. No checkbox, no sign-up.
- After entering, people see their own area first (within 100 miles), then the world.
- Posting is one box and one button. The section is guessed from the text (`guessKind` in `public/app.js`) and can be
  changed with a tap; time and link sit under "More options". Sections each have their own color (`KIND`).
  Things happening last 24 hours; posts about a place (restaurant, club, park, business, place) last 7 days.
- Look: stylized water, not satellite photo. The globe's colors come from the shader in `setupDayNight`
  (`WATER_GLSL`); the backdrop is the CSS `.sea` layer. Check any change to either on the real globe (step 3 above).
- Style rules (Dec 14 2026 polish): use the tokens in `:root` of `public/index.html` (`--fs-*` type scale, `--r-*` corners,
  `--ease` with `--t-fast/med/slow`, `--water` for anything primary, `--ctl` for plain controls, dark navy `--glass`).
  Nothing people tap is under 44 px; no text under 12 px. The `.boot` help box stays plain CSS on purpose.
- Speed rules: no `backdrop-filter` on small always-visible pieces (only big cards, and never under `html.lite`);
  animate only transform and opacity; `draw()` rebuilds a globe layer only when its signature changed; the globe pauses
  behind full-screen panels on phones; slow phones switch themselves to `html.lite` (`watchFrames`).
- Heat map (labelled "Busiest" in the app) has two modes: "now" (what is on the globe) and "all time" (a running count per 1-degree square kept by
  the server in `heat`, saved inside the 10-minute snapshot; counting began Dec 15, 2026 UTC).
- Money comes later (Jeffrey, Dec 14 2026): promoted events that glow hotter, premium, a per-ticket fee. Build none
  of it until he asks; anything paid must be labeled as promoted.
- Third-party posts: excerpts only, link to the original, expire in 3 hours, respect opt-outs
  (Bluesky `!no-unauthenticated`, Mastodon `noindex`/`discoverable: false`).
