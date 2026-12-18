# DRIP DROP

**Live:** https://dripdrop-world.hytillidie.workers.dev (the address keeps the old DRIP DROP name)

A live map of creative events around the world: art, music, festivals, the stage and film. Creativity and connection
are the point. The major creative cities always glow and are always named; tap one to see what is on. Zoom in and it
becomes a street map with buildings and every gallery. People post their own events in one line. Browsing is open to
everyone with no sign-up. Posting, place chats, group chats, Meet and creative spaces sit one tap further in, for adults
(18+ is confirmed the first time). Free, anonymous. Runs on Cloudflare's free plan.

## How updates go live

Push to the `main` branch on GitHub → Cloudflare builds and deploys automatically (Workers Builds), usually
in about a minute. To change something, open a Claude chat with this repository and say what you want.
To undo a bad update, ask Claude to revert the last commit, or roll back in the Cloudflare dashboard
(Workers & Pages → dripdrop-world → Deployments).

## What's in here

```
public/index.html     the app page (layout and styles)
public/app.js         the app: map, galleries, artwork, place cards, posting, chat, meet, spaces, menu
public/places.js      ~350 world places: rooms, flags, placing posts by the city they name
public/moderation.js  what can be posted (shared by page and server)
public/demo.js        preview mode with sample data (add ?demo to the address)
public/admin.html     admin console at /admin
public/terms.html, privacy.html   legal pages
src/index.js          the Worker: routes, the every-minute feed job, the Durable Object
src/hub.js            the live world: rooms, 1-on-1, drops, spaces, reports, bans, admin
src/groups.js         group chats, invite links, open groups, crew-meets-crew mixers, keep in touch
src/sources.js        the live feed sources
test/                 tests (see below)
```

## The live feed (all free, no keys)

| Source | What it adds | How often |
| --- | --- | --- |
| Acosta Strong Fine Art (public shop listing) | the gallery's newest artwork: photo, title, artist, price, link | hourly |
| Event guide (`src/curated.js`) | real exhibitions, fairs, concerts and festivals, looked up on organizers' own pages and linked to them | list refreshed by a scheduled research task; read hourly |
| Bluesky public search | people posting about art, music and shows in a city | every minute |
| Mastodon hashtags | same, from art and music hashtags | every 2 min |
| Ticketmaster, SeatGeek (optional) | concerts, festivals, theatre and film from the official ticket feeds, once a free key is added in `/admin` | 30 to 60 min |
| OpenStreetMap, via OpenFreeMap | the map itself: streets, buildings, place names, gallery and museum dots | live, in the browser |

Only posts about art, music, festivals, the stage or film are kept. Artwork photos come only from the gallery's own site, with the
gallery's permission; people's posts are text only. Posts from other sites: short excerpts only, always linked
to the original, gone after 3 hours, and people who opt out of third-party apps are skipped.

The older world sources (earthquakes, storms, launches, NYC events, Wikidata, the space station) are still in
`src/sources.js` but no longer scheduled.

## Admin

Go to `/admin` and enter the admin key (it is not stored in this repo; only its SHA-256 is, in `src/index.js`).
From there: see who's online and how each source is doing, set an announcement banner, read Contact messages,
remove posts and spaces, ban or unban, and run sources on demand.

New key: set a Cloudflare secret `ADMIN_KEY` (Workers & Pages → dripdrop-world → Settings → Variables and
secrets), or replace `ADMIN_HASH` in `src/index.js` with the SHA-256 of a new long random key.

## Safety built in

- Looking around is open to everyone; posting, chats, groups and Meet ask for 18+ first, with Terms and Privacy
- No links, @handles, emails, socials or phone numbers in chat; sexual content, slurs and threats blocked
- Rate limits; three reports from different people = out for 2 h, then 24 h, then 7 days
- Hide and report on every message, drop, space and stranger
- People can't post photos or video; no accounts; exact location is used only on the device when someone taps Near me
- Chats fade after 30 min, drops after 24 h; IP addresses are only kept as a salted hash for bans
- Free features only: nothing paid is shown or sold. No screen in the way: the map opens straight onto the art

## Free plan limits

One Durable Object holds everything. Cloudflare's free plan allows 100,000 requests and 13,000 GB-seconds
of Durable Object time a day; one always-awake hub uses about 11,000. That's thousands of visitors a day.
If it ever gets busier than that, switch to Workers Paid ($5/month).

## Tests

```
npm test             # feed sources, hub, and the Worker itself on real SQLite (Node 22+)
python3 test/e2e.py  # clicks through the whole app in Chrome on preview data (needs Playwright)
```
