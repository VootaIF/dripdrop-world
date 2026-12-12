# DRIP DROP World

Spin a 3D globe, tap a place, and chat anonymously with whoever is in that room.
No sign-up, random name each visit, nothing saved. Runs on Cloudflare's free plan.

```
public/index.html   the whole app page (globe, rooms, chat)
public/places.js    the list of rooms: edit it to add or remove places
src/worker.js       the server: rooms, live counts, filters, reports, bans
wrangler.jsonc      Cloudflare settings (change "name" to rename the app)
```

## Put it online for free

You need a free Cloudflare account (cloudflare.com, no card needed for the
Workers Free plan). Your link will look like
`https://dripdrop-world.<your-name>.workers.dev`.

### Option A: from a computer (about 5 minutes)

1. Install Node.js (nodejs.org, the LTS version).
2. Unzip this folder, open a terminal in it, and run:

   ```
   npm install
   npx wrangler login
   npx wrangler deploy
   ```

3. The last command prints your link. Open it on two phones and chat to test.

To update later, edit the files and run `npx wrangler deploy` again.

### Option B: from your phone only

Cloudflare's "Deploy to Cloudflare" button builds the app straight from a
public GitHub repository.

1. Make a free GitHub account and a new **public** repository.
2. Add these five files with the same folder names (on github.com use
   Add file > Create new file, type the path such as `src/worker.js`, and
   paste the contents): `package.json`, `wrangler.jsonc`, `src/worker.js`,
   `public/index.html`, `public/places.js`.
3. Open this link with your repository's address on the end:
   `https://deploy.workers.cloudflare.com/?url=https://github.com/YOUR-NAME/YOUR-REPO`
4. Connect GitHub and Cloudflare when asked, then tap Deploy.

## What the free plan holds

The whole app runs through one Durable Object (the Hub), which is what keeps
it free:

| Free plan limit (per day) | What uses it |
| --- | --- |
| 100,000 Durable Object requests | 1 per visitor connection, plus 1 per 20 messages sent |
| 13,000 GB-seconds of compute | One Hub awake all day uses about 10,800; it sleeps when idle |
| 100,000 Worker requests | 1 per visitor connection (the page itself is free) |

Roughly 30,000 to 40,000 visitors a day fit if each sends about 20 messages.
Past that, or past a few thousand people online at the same moment, Cloudflare
starts refusing connections until midnight UTC. The fix is the Workers Paid
plan ($5 a month plus usage) and, at real scale, splitting rooms across several
Hubs. Watch the numbers in your Cloudflare dashboard under Workers & Pages.

## Safety built in

- 18+ gate before entering
- Links, emails, @handles, social handles and phone numbers are blocked
- Rate limits: one message per 0.7 s, six per 10 s, no repeats within 30 s
- Report button: 3 reports from different people removes someone for 2 hours,
  then 24 hours, then 7 days
- Hide button to mute someone for yourself
- Messages are never stored; IP addresses are only kept as a salted hash for bans

Before a big launch:

- Add words you never want in a room to `BLOCKED_WORDS` in `src/worker.js`.
- Optional: set your own salt for IP hashes with `npx wrangler secret put IP_SALT`.
- Add a short terms and privacy page before submitting to any app store.

## Growth hooks already in

- Every room has its own link (`?room=tokyo`). Visitors who open it land straight in that room.
- Share and Post-on-X buttons on every place and inside every chat.
- The busiest rooms glow on the globe and rise to the top, so new visitors find people.

## Run it on your computer

`npm install` then `npx wrangler dev`, and open http://localhost:8787 in two tabs.
