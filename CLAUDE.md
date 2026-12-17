# ART DROP (formerly DRIP DROP): notes for Claude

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
- The app is **ART DROP** since Dec 16, 2026 (Jeffrey). Its focus is creativity and connection: all creative events
  around the globe (art, music, festivals, the stage, film), and people adding their own. Music is art too.
  The address and the Worker keep the old name (`dripdrop-world`). Legal pages say "formerly DRIP DROP".
- The page opens straight onto the map with no screen in the way, on the person's own area (the globe if we can't
  tell where they are). Nobody is sent to Canyon Road on arrival (Jeffrey, Dec 16 2026).
- Bottom bar: Near me, ＋ Post, Galleries. The Canyon Rd tab is off (`CANYON_TAB = false`); Canyon Road keeps a line
  in the menu and its gold name on the globe. Chat, groups, Meet and creative spaces are in the menu. Stranger matching (Meet) never goes back on the main screen.
- 18+ is asked once, the first time someone posts, chats, joins a group or uses Meet (`needAdult` in
  `public/app.js`): one button, "I'm 18 or older · Continue", plus "Not now". No checkbox, no sign-up.
- The New art tab is off for now (Jeffrey, Dec 16 2026): it is a worldwide app and must not look like it is about
  one gallery. `NEW_ART_TAB = false` in `public/app.js` hides the bottom-bar button, the chip and the picture grid;
  gallery artwork also stays out of the ticker and the first ripples. The pieces still show on the gallery's own
  card and as dots. The version with the tab is kept on the branch `reference-new-art-v1` (commit 85f8761); see it at
  `https://raw.githack.com/VootaIF/dripdrop-world/reference-new-art-v1/public/index.html`.
- Balance (Jeffrey, Dec 16 2026): art events around the globe are the main idea; Canyon Road and New Mexico art are
  highlighted and a priority, without taking the app over. Today that means: a gold "Canyon Road · Santa Fe" label
  always on the globe (`draw()`), a Canyon Road line in the menu, and one New Mexico search in every four minutes
  (`NM_QUERIES` in `src/sources.js`). The ticker, the chips and the first screen for people elsewhere stay worldwide.
- Who it is for (Jeffrey, Dec 16 2026): collectors and art enthusiasts seeing where the hot art events are right now,
  in every major art market. `ART_MARKETS` in `public/places.js` lists them (the big U.S. markets, every Art Basel
  host, the main art capitals). They are always hot zones on the heat map and always named on the globe, even on
  a quiet day, and one of them is searched every minute (`bskyPlan`). Santa Fe is one of them and keeps the gold
  label: the app should bring attention to Santa Fe and Canyon Road, but it is not an app about only them.
- Next to design with Jeffrey (not built): new art and art districts chosen by where the person is, instead of a
  fixed Canyon Road and a single gallery. Do not bring the New art tab back until that exists.
- Anonymous. People's posts are text only. Pictures come only from a verified gallery's own site with the
  owner's permission: today only Acosta Strong Fine Art (`fetchers.acosta` in `src/sources.js`, the public
  WooCommerce listing, hourly), always with artist, price and a link back. Sold pieces are skipped.
- Outside posts (Bluesky, Mastodon) are kept only when they are creative: art (`ART`), or music, festivals, the stage
  and film (`MUSIC`); see `CREATIVE` and `creativeKind` in `src/sources.js`. Sections: Music (pink), Festivals, stage
  & film, plus the art sections.
- Event guide: `src/curated.js` is a checked list of real events looked up on organizers' own pages (facts, one line
  in our own words, a link to the official page; never copied text, never invented). `normCurated` shows each from
  three weeks before it starts until it ends. `test/curated.test.js` validates every entry. A scheduled task
  ("ART DROP event research") re-researches the list with subagents and pushes it; it may only change that file.
- `CREATIVE_HUBS` in `public/places.js` = the art markets plus music cities: always hot zones, always named, and one
  is searched every minute.
- Ticketmaster and SeatGeek feeds (music, festivals, theatre, film only; no sports) run only once Jeffrey adds a free
  key in `/admin`. Claude must not enter keys.
- Posting is one box and one button. The section is guessed from the text (`guessKind`) and can be changed with a
  tap; time and link sit under "More options". Colors (`KIND`): gold = new art, purple = opening, blue =
  exhibition, red = live painting, white = gallery. Things happening last 24 hours; posts about a place
  (`PLACE_KINDS`: gallery, studio, museum and the older place kinds) last 7 days.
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
- Heat map (labelled "Busiest" in the app) has two modes: "now" (what is on the map) and "all time" (a running count per 1-degree square kept by
  the server in `heat`, saved inside the 10-minute snapshot; counting began Dec 15, 2026 UTC).
- Not built yet, from Jeffrey's ART DROP notes (build only when he asks): art walks by taste, time and budget; art
  passport with QR stamps; collector accounts and alerts; gallery dashboards; other galleries' artwork (each
  needs the owner's permission); "open now"; other cities.
- Money comes later (Jeffrey, Dec 14 2026): promoted events and galleries, premium, a per-ticket fee, gallery
  plans. Build none of it until he asks; anything paid must be labeled as promoted.
- Third-party posts: excerpts only, link to the original, expire in 3 hours, respect opt-outs
  (Bluesky `!no-unauthenticated`, Mastodon `noindex`/`discoverable: false`).
