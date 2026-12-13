// dripdrop: a live globe of what's happening, with anonymous place chats and 1-on-1 strangers.
// Routes: /live (WebSocket to the world hub) · /feed.json (current items) · /admin/ingest?key= (run the feed now)
// Everything else is the static app in /public. A cron runs the feed job every 10 minutes.
import { DurableObject } from 'cloudflare:workers';
import { HubCore } from './hub.js';
import * as S from './sources.js';

const sqlStore = (sql) => ({
  init() {
    sql.exec('CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, exp INTEGER NOT NULL, j TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS bans (dev TEXT PRIMARY KEY, until INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
  },
  all: (now) => [...sql.exec('SELECT j FROM items WHERE exp > ?', now)].map((r) => JSON.parse(r.j)),
  put: (it) => { sql.exec('INSERT OR REPLACE INTO items (id, exp, j) VALUES (?, ?, ?)', it.id, it.exp, JSON.stringify(it)); },
  del: (ids) => { for (const id of ids) sql.exec('DELETE FROM items WHERE id = ?', id); },
  bans: (now) => [...sql.exec('SELECT dev, until FROM bans WHERE until > ?', now)],
  ban: (dev, until) => { sql.exec('INSERT OR REPLACE INTO bans (dev, until) VALUES (?, ?)', dev, until); },
  get: (k) => { const r = [...sql.exec('SELECT v FROM meta WHERE k = ?', k)][0]; return r ? r.v : null; },
  set: (k, v) => { sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, String(v)); },
});

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new HubCore({ store: sqlStore(ctx.storage.sql) });
    ctx.blockConcurrencyWhile(async () => { this.core.load(); });
    this.timer = setInterval(() => { try { this.core.tick(); } catch (e) { console.log('tick', e.message); } }, 5000);
  }
  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const id = this.core.connect({ send: (o) => server.send(JSON.stringify(o)), close: () => { try { server.close(1008, 'bye'); } catch (e) {} } });
    server.addEventListener('message', (e) => {
      if (typeof e.data !== 'string' || e.data.length > 4000) return;
      let d; try { d = JSON.parse(e.data); } catch (x) { return; }
      this.core.message(id, d);
    });
    const end = () => this.core.close(id);
    server.addEventListener('close', end);
    server.addEventListener('error', end);
    return new Response(null, { status: 101, webSocket: client });
  }
  ingest(items) { return this.core.ingest(items); }
  hot() { return this.core.hot(); }
  feed() { return this.core.snapshot(); }
  claim(name, everyMs) { return this.core.claim(name, everyMs); }
}

const hub = (env) => env.HUB.get(env.HUB.idFromName('world'));

async function ingestAll(env, now, force) {
  const h = hub(env);
  if (!force && !(await h.claim('ingest', 8 * 6e4))) return { skipped: true };
  const tick = Math.floor(now / 6e5);
  const tm = String(env.TM_COUNTRIES || 'US,CA,GB,IE,AU,NZ,MX,DE,ES,NL,FR,BE').split(',').map((x) => x.trim()).filter(Boolean);
  const pick = (list, n) => Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(tick * n + i) % list.length]);
  const jobs = {
    usgs: () => S.fetchUSGS(now),
    eonet: () => (force || tick % 3 === 0 ? S.fetchEONET(now) : []),
    ticketmaster: () => S.fetchTicketmaster(env, force ? tm.slice(0, 4) : pick(tm, 2), now),
    seatgeek: () => S.fetchSeatGeek(env, (tick % 3) + 1, now),
    bluesky: () => S.fetchBluesky(env, pick(S.BSKY_QUERIES, 5), now - 40 * 6e4, now),
    mastodon: () => S.fetchMastodon(env, pick(S.MASTO_TAGS, 2), now),
    web: async () => {
      if (!env.ANTHROPIC_API_KEY || !(force || tick % 18 === 0)) return [];
      const out = [];
      for (const a of S.pickAreas(await h.hot(), tick).slice(0, 4)) {
        try { out.push(...(await S.fetchWebFinds(env, a, now))); } catch (e) { console.log('web finds', a.n, e.message); }
      }
      return out;
    },
  };
  const names = Object.keys(jobs);
  const res = await Promise.allSettled(names.map((n) => jobs[n]()));
  const items = [], report = {};
  res.forEach((r, i) => {
    if (r.status === 'fulfilled') { items.push(...r.value); report[names[i]] = r.value.length; }
    else report[names[i]] = 'error: ' + String((r.reason && r.reason.message) || r.reason).slice(0, 140);
  });
  const out = await h.ingest(items);
  console.log('feed', JSON.stringify(report), JSON.stringify(out));
  return { report, ...out };
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/live') {
      ctx.waitUntil(ingestAll(env, Date.now(), false).catch((e) => console.log('kick', e.message)));
      return hub(env).fetch(req);
    }
    if (url.pathname === '/feed.json') {
      return new Response(JSON.stringify(await hub(env).feed()), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'max-age=60' } });
    }
    if (url.pathname === '/admin/ingest') {
      if (!env.ADMIN_KEY || url.searchParams.get('key') !== env.ADMIN_KEY) return new Response('Forbidden', { status: 403 });
      return Response.json(await ingestAll(env, Date.now(), true));
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(ingestAll(env, Date.now(), false));
  },
};
