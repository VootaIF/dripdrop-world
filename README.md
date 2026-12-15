# DRIP DROP

**Live:** https://dripdrop-world.hytillidie.workers.dev

A live 3D Earth showing what's happening right now: events, people posting about their city, earthquakes,
storms, wildfires, rocket launches and the space station. Drop what's going on near you, chat in any place
(spot, city, country, continent, world, or a single event), meet a stranger 1-on-1, and find creative spaces.
Group chats for friends: invite with a link, make a group open to people nearby, and tap "Meet another crew" to
match two groups in a shared 24-hour chat. After a 1-on-1, both can tap "Keep in touch" for a lasting friend chat.
Free, anonymous, no sign-up. Runs on Cloudflare's free plan.

## How updates go live

Push to the `main` branch on GitHub → Cloudflare builds and deploys automatically (Workers Builds), usually
in about a minute. To change something, open a Claude chat with this repository and say what you want.
To undo a bad update, ask Claude to revert the last commit, or roll back in the Cloudflare dashboard
(Workers & Pages → dripdrop-world → Deployments).

## What's in here

```
public/index.html     the app page (layout and styles)
public/app.js         the app: globe, feed, place cards, chat, meet, drops, spaces, menu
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
| Bluesky public search | people posting about things happening, placed by the city they name | every minute |
| Mastodon hashtags | same, from city and event hashtags | every 2 min |
| USGS | earthquakes M1.5+ | 5 min |
| NASA EONET | wildfires, storms, volcanoes, ice | 30 min |
| GDACS | disaster alerts | 30 min |
| NYC Open Data | permitted street events, parades, markets | hourly |
| The Space Devs | rocket launches in the next 48 h | 2 h |
| Wikidata | festivals and exhibitions happening now | 6 h |
| CelesTrak | the space station's orbit | 6 h |

Optional: add a free **Ticketmaster** or **SeatGeek** key in `/admin` for thousands of concerts, games and shows.
Instagram, TikTok and Facebook don't allow this kind of access, and X's API costs money, so they're not included.

Posts from other sites: short excerpts only, always linked to the original, gone after 3 hours, and people who
opt out of third-party apps are skipped.

## Admin

Go to `/admin` and enter the admin key (it is not stored in this repo; only its SHA-256 is, in `src/index.js`).
From there: see who's online and how each source is doing, set an announcement banner, read Contact messages,
remove drops and spaces, ban or unban, add event keys, and run sources on demand.

New key: set a Cloudflare secret `ADMIN_KEY` (Workers & Pages → dripdrop-world → Settings → Variables and
secrets), or replace `ADMIN_HASH` in `src/index.js` with the SHA-256 of a new long random key.

## Safety built in

- 18+ gate with Terms and Privacy
- No links, @handles, emails, socials or phone numbers in chat; sexual content, slurs and threats blocked
- Rate limits; three reports from different people = out for 2 h, then 24 h, then 7 days
- Hide and report on every message, drop, space and stranger
- No photos or video, no accounts, no GPS (rough area only, from the connection)
- Chats fade after 30 min, drops after 24 h; IP addresses are only kept as a salted hash for bans
- Free features only: nothing paid is shown or sold. Getting in is one tap (18+), and people see their own area first

## Free plan limits

One Durable Object holds everything. Cloudflare's free plan allows 100,000 requests and 13,000 GB-seconds
of Durable Object time a day; one always-awake hub uses about 11,000. That's thousands of visitors a day.
If it ever gets busier than that, switch to Workers Paid ($5/month).

## Tests

```
npm test             # feed sources, hub, and the Worker itself on real SQLite (Node 22+)
python3 test/e2e.py  # clicks through the whole app in Chrome on preview data (needs Playwright)
```
