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
2. `python3 test/e2e.py` must pass (Playwright + Chrome; uses a stand-in map and preview data).
3. For visual changes, preview the real map: push to a branch and open
   `https://raw.githack.com/VootaIF/dripdrop-world/<branch>/public/index.html` (runs in preview mode with sample data).

## Architecture
- `src/index.js`: Worker routes (`/live` WebSocket, `/feed.json`, `/admin/api`, legacy `/ws`) + cron every minute
  (`runFeeds`: Bluesky every run, plus up to 2 due sources from `SCHEDULE`: Acosta Strong hourly, Mastodon every 2 min). Durable Object `Hub` wraps `HubCore`.
- `src/hub.js`: all live logic, pure JS (testable). Protocol documented at the top.
- `src/groups.js`: group chats mixed into HubCore (crews, invite codes, open groups, crew mixers, keep in touch).
- `src/sources.js`: one normalizer + fetcher per source. Keep cron CPU small (free plan ~10 ms): partial reads,
  no heavy parsing. Every item: `{id, src, kind, title, text, url, lat, lng, place, who, start, end, exp, ts}`; gallery artwork adds
  `img` and `price`, with the artist in `who`.
- `public/places.js` and `public/moderation.js` are shared by the page and the server (the Worker bundles them).
- Storage budget: Cloudflare's free plan allows 100,000 rows written a day, and going over takes the whole app
  down until midnight UTC (this happened on Dec 14, 2026). So outside items and the feed job's bookkeeping live in
  memory and are saved as one snapshot every 10 minutes (`snapshot()` in `src/hub.js`); only what people make
  (drops, spaces, chats, groups) is written row by row. `/status.json` shows today's rows written under `storage`.
  `test/storage.test.js` runs a full day and fails if writes creep up. Never add a per-item or per-minute write.
- Storage: Durable Object SQLite tables `feed`, `bans2`, `chat`, `inbox`, `meta`, `groups`, `gmsg` in the instance named `earth`.

## Product rules
- The name is **DRIP DROP** again (Jeffrey, Dec 18 2026). It was ART DROP from Dec 16 to 18; do not use that name anywhere in the app.
- **The simplified DRIP DROP (Jeffrey, Dec 18 2026).** One question: "What's happening around me right now?", answered within
  five seconds of opening. Snapchat Map meets Yik Yak for the creative world. Do not add features until this version has
  been tested with real users. The address and the Worker keep the old name (`dripdrop-world`).
- Five categories (three on Dec 18 2026, then Jeffrey added two the same day): Art (red `#ff5d6c`), Music (purple `#b57bff`),
  Food & Drink (orange `#ffa64d`), Photography (blue `#4cc9f0`), Fashion (pink `#ff6ad5`). `CATS`/`CAT_OF` in `public/app.js` map
  every kind to one; anything in none stays off the map. Chips: All plus the five. Outside posts need event words
  (`PHOTO`, `FASHION` in `src/sources.js`), so a photo of someone's cat or outfit stays out.
- Three buttons: Near me (centers the map on you and shows a blue dot with the phone's accuracy; `locate()` keeps listening up
  to 12 s and moves to sharper readings, `maximumAge: 0`), ＋ Drop, Happening now (`happeningNow()`: what is around you, hottest
  first; wider, then the whole world, if nothing is near). The first screen is Happening now. No intro screens.
- Posting (`openDrop`): what's happening (one line), category (guessed by `guessKind`, art when unsure), where (your
  spot, or a public venue nearby from the map's own POI data, `venuesNear`), how long (1 hour · 3 hours · Today), DROP IT.
  No link, no start time, no profile. 18+ is confirmed once before the first post (`needAdult`).
- Heat: only real activity (`heatW`). A live drop counts most, every "I'm here" adds, everything cools over 6 hours from
  the last post or confirmation; listings and outside posts count a little; artwork counts nothing. Drawn with MapLibre's
  `heatmap` layer on the dots (`dd-heatmap`); "Busiest: all time" shows the server's per-square counts instead.
  No permanent heat anywhere: the big creative cities (`CREATIVE_HUBS`) stay named on the globe but only glow if active.
- "I'm here · still happening" (`going` on the server) toggles a confirmation, stamps `conf`, and gives a live drop near
  its end another hour (never past a day after posting). Item cards: posted how long ago, people confirmed, distance,
  I'm here · Get directions · Share. Every drop has its own link (`?item=`).
- Live drops from people are filled dots; scheduled listings (`LISTING`: event guide, ticket feeds) and outside posts
  are rings, and say so on their cards.
- Hidden, not deleted (`MORE = ?more`): chat, groups, Meet, creative spaces, Save, the New art grid, the Galleries and
  Canyon Rd buttons. Galleries and Canyon Road are in the menu. The tests run the hidden features with `?more`.
- Links for QR signs: `?at=canyon-road`, `?at=plaza`, `?at=railyard` (`SPOTS`), or `?at=lat,lng`.
- Launch plan: Santa Fe first (Canyon Road, the Plaza, the Railyard, downtown); the map works worldwide. The scheduled
  event research ("DRIP DROP event research") is paused to save usage; the event guide (`src/curated.js`) can be filled
  by hand with confirmed public events.
- The gallery's own artwork (Acosta Strong, hourly from its website) shows only on the gallery's card, never as dots.
- Anonymous. People's posts are text only. Pictures come only from a verified gallery's own site with the
  owner's permission: today only Acosta Strong Fine Art (`fetchers.acosta` in `src/sources.js`, the public
  WooCommerce listing, hourly), always with artist, price and a link back. Sold pieces are skipped.
- Event guide: `src/curated.js` is a checked list of real events looked up on organizers' own pages (facts, one line
  in our own words, a link to the official page; never copied text, never invented). `normCurated` shows each from
  three weeks before it starts until it ends. `test/curated.test.js` validates every entry. A scheduled task
  ("DRIP DROP event research") re-researches the list with subagents and pushes it; it may only change that file.
- Ticketmaster and SeatGeek feeds (music, festivals, theatre, film only; no sports) run only once Jeffrey adds a free
  key in `/admin`. Claude must not enter keys.
- Nothing paid is shown anywhere: no VIP, boosts, ticketing, memberships or "coming soon" notes.
- The map is MapLibre GL (globe projection) on OpenFreeMap's `dark` style, recoloured to navy in `styleMap()`;
  our own layers are added in `addLayers()` (3D buildings from zoom 14, gallery and museum dots from the map's
  `poi` data, heat glow, item dots, city labels). Keep it minimal: few colors, thin roads, quiet labels. The
  OpenStreetMap credit must stay visible. Check any change to the look on the real map (step 3 above); the tests
  use a stand-in map (`test/fake/map-stub.js`) that cannot show what tiles really look like.
- Gallery dots come from OpenStreetMap, so they can be missing or wrong; "Galleries" lists what is in view and
  builds a walking route (Google Maps link, up to 5 stops).
- Saved artwork lives on the device only (`dd.saved`). No accounts, no collector profiles yet.
- Style rules (Dec 14 2026 polish): use the tokens in `:root` of `public/index.html` (`--fs-*` type scale, `--r-*` corners,
  `--ease` with `--t-fast/med/slow`, `--water` for anything primary, `--ctl` for plain controls, dark navy `--glass`).
  Nothing people tap is under 44 px; no text under 12 px. The `.boot` help box stays plain CSS on purpose.
- Speed rules: no `backdrop-filter` on small always-visible pieces (only big cards, and never under `html.lite`);
  animate only transform and opacity; `draw()` pushes data to a map layer only when its signature changed.
- Not built yet, from Jeffrey's DRIP DROP notes (build only when he asks): art walks by taste, time and budget; art
  passport with QR stamps; collector accounts and alerts; gallery dashboards; other galleries' artwork (each
  needs the owner's permission); "open now"; other cities.
- Money comes later (Jeffrey, Dec 14 and 18 2026): promoted pins, verified business profiles, sponsored districts,
  featured placements, analytics, ticket referrals. Build none of it until people use the app regularly and he asks;
  paid promotion is always labeled and never adds to organic heat.
- Outside posts (Bluesky, Mastodon) are kept only when they are about art, music, a food and drink event, photography or fashion (`ART`, `MUSIC`, `FOOD`, `PHOTO`, `FASHION`, `CREATIVE` in `src/sources.js`).
- Third-party posts: excerpts only, link to the original, expire in 3 hours, respect opt-outs
  (Bluesky `!no-unauthenticated`, Mastodon `noindex`/`discoverable: false`).
