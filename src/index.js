// DRIP DROP: a live globe of what's happening on Earth, with anonymous place chats, strangers to meet,
// drops and creative spaces. Runs on Cloudflare's free plan: this Worker + one Durable Object (the Hub).
//
// Routes
//   /live        WebSocket into the Hub (chat, 1-on-1, drops, live updates)
//   /feed.json   everything on the globe right now (the page loads this first)
//   /status.json which feed sources ran when (public, no private data)
//   /admin/api   POST {key, op, args}: the admin console at /admin uses it
//   /ws          old DRIP DROP World pages: tells them to refresh
//   anything else: the app in /public
// A cron fires every minute and runs the feed sources that are due (see SCHEDULE in sources.js).
import { DurableObject } from 'cloudflare:workers';
import { HubCore } from './hub.js';
import { fetchers, SCHEDULE } from './sources.js';

// SHA-256 of the admin key. The key itself is never in this repository.
// New key: pick a long random string, put its SHA-256 here, or set an ADMIN_KEY secret in Cloudflare.
export const ADMIN_HASH = '61d74b5df1e043637d524a8f5cb4cca92048d5cbfdd0ff3c9381148fd0e65f77';
const HUB_NAME = 'earth';
const M = 6e4;

export const sqlStore = (sql) => ({
  init() {
    sql.exec('CREATE TABLE IF NOT EXISTS feed (id TEXT PRIMARY KEY, exp INTEGER NOT NULL, j TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS bans2 (k TEXT PRIMARY KEY, until INTEGER NOT NULL, strikes INTEGER NOT NULL DEFAULT 0)');
    sql.exec('CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, key TEXT NOT NULL, ts INTEGER NOT NULL, j TEXT NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS chat_ts ON chat (ts)');
    sql.exec('CREATE TABLE IF NOT EXISTS inbox (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, j TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
    sql.exec('CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, last INTEGER NOT NULL, j TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS gmsg (id TEXT PRIMARY KEY, gid TEXT NOT NULL, ts INTEGER NOT NULL, j TEXT NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS gmsg_ts ON gmsg (ts)');
    sql.exec('CREATE INDEX IF NOT EXISTS gmsg_gid ON gmsg (gid)');
  },
  items: (now) => sql.exec('SELECT j FROM feed WHERE exp > ?', now).toArray().map((r) => JSON.parse(r.j)),
  putItem: (it) => { sql.exec('INSERT OR REPLACE INTO feed (id, exp, j) VALUES (?, ?, ?)', it.id, it.exp, JSON.stringify(it)); },
  delItems: (ids) => { for (const id of ids) sql.exec('DELETE FROM feed WHERE id = ?', id); },
  bans: (since) => sql.exec('SELECT k, until, strikes FROM bans2 WHERE until > ?', since).toArray().map((r) => ({ k: r.k, until: r.until, strikes: r.strikes })),
  putBan: (b) => { sql.exec('INSERT OR REPLACE INTO bans2 (k, until, strikes) VALUES (?, ?, ?)', b.k, b.until, b.strikes || 0); },
  delBan: (k) => { sql.exec('DELETE FROM bans2 WHERE k = ?', k); },
  chat: (since) => sql.exec('SELECT j FROM chat WHERE ts > ? ORDER BY ts', since).toArray().map((r) => JSON.parse(r.j)),
  putChat: (m) => { sql.exec('INSERT OR REPLACE INTO chat (id, key, ts, j) VALUES (?, ?, ?, ?)', m.id, m.key, m.ts, JSON.stringify(m)); },
  trimChat: (before) => { sql.exec('DELETE FROM chat WHERE ts < ?', before); },
  inboxAdd: (r) => {
    sql.exec('INSERT INTO inbox (ts, j) VALUES (?, ?)', r.ts, JSON.stringify(r));
    sql.exec('DELETE FROM inbox WHERE id NOT IN (SELECT id FROM inbox ORDER BY id DESC LIMIT 500)');
  },
  inboxList: (n) => sql.exec('SELECT id, j FROM inbox ORDER BY id DESC LIMIT ?', n).toArray().map((r) => ({ id: r.id, ...JSON.parse(r.j) })),
  inboxDel: (id) => { sql.exec('DELETE FROM inbox WHERE id = ?', id); },
  inboxCount: () => sql.exec('SELECT COUNT(*) AS n FROM inbox').one().n,
  get: (k) => { const r = sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]; return r ? r.v : null; },
  set: (k, v) => { sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, String(v)); },
  del: (k) => { sql.exec('DELETE FROM meta WHERE k = ?', k); },
  groups: () => sql.exec('SELECT j FROM groups').toArray().map((r) => JSON.parse(r.j)),
  putGroup: (g) => { sql.exec('INSERT OR REPLACE INTO groups (id, last, j) VALUES (?, ?, ?)', g.id, g.last || g.created || 0, JSON.stringify(g)); },
  delGroup: (id) => { sql.exec('DELETE FROM groups WHERE id = ?', id); sql.exec('DELETE FROM gmsg WHERE gid = ?', id); },
  gmsgs: (since) => sql.exec('SELECT j FROM gmsg WHERE ts > ? ORDER BY ts', since).toArray().map((r) => JSON.parse(r.j)),
  putGmsg: (m) => {
    sql.exec('INSERT OR REPLACE INTO gmsg (id, gid, ts, j) VALUES (?, ?, ?, ?)', m.id, m.gid, m.ts, JSON.stringify(m));
    // keep the newest 300 per group
    sql.exec('DELETE FROM gmsg WHERE gid = ? AND id NOT IN (SELECT id FROM gmsg WHERE gid = ? ORDER BY ts DESC LIMIT 300)', m.gid, m.gid);
  },
  trimGmsgs: (before) => { sql.exec('DELETE FROM gmsg WHERE ts < ?', before); },
});

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new HubCore({ store: sqlStore(ctx.storage.sql) });
    this.core.load();
    this.salt = this.core.store.get('salt');
    if (!this.salt) { this.salt = hex(crypto.getRandomValues(new Uint8Array(16))); this.core.store.set('salt', this.salt); }
    this.timer = null;
  }
  wake() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try { this.core.tick(); } catch (e) { console.log('tick', e && e.message); }
      if (!this.core.clients.size) { clearInterval(this.timer); this.timer = null; }
    }, 5000);
  }
  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const ip = (await sha256(this.salt + ':' + (req.headers.get('x-ip') || ''))).slice(0, 20);
    const ll = String(req.headers.get('x-at') || '').split(',').map(Number);
    const at = ll.length === 2 && ll.every(isFinite) && !(ll[0] === 0 && ll[1] === 0) ? ll : null;
    let city = '';
    try { city = decodeURIComponent(req.headers.get('x-city') || ''); } catch { city = ''; }
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const sock = {
      send: (o) => server.send(JSON.stringify(o)),
      sendRaw: (s) => server.send(s),
      close: () => { try { server.close(1008, 'bye'); } catch { /* closed */ } },
    };
    const id = this.core.connect(sock, { ip, at, city, cc: req.headers.get('x-cc') || '' });
    server.addEventListener('message', (e) => {
      if (typeof e.data !== 'string' || e.data.length > 4000) return;
      let d;
      try { d = JSON.parse(e.data); } catch { return; }
      try { this.core.message(id, d); } catch (err) { console.log('message', d && d.t, err && err.message); }
    });
    const end = () => this.core.close(id);
    server.addEventListener('close', end);
    server.addEventListener('error', end);
    this.wake();
    return new Response(null, { status: 101, webSocket: client });
  }
  feed() { return this.core.feedJSON(); }
  ingest(items, report) { return this.core.ingest(items, report); }
  plan(schedule, max) { return this.core.plan(schedule, max); }
  retrySoon(name, every, delay) { return this.core.retrySoon(name, every, delay); }
  setIss(tle) { return this.core.setIss(tle); }
  kick() { return this.core.kick(); }
  health() { return this.core.status(); }
  admin(op, args) { return this.core.admin(op, args); }
  async adminAllowed(ip) { return this.core.adminGate((await sha256(this.salt + ':' + ip)).slice(0, 20), false); }
  async adminFailed(ip) { return this.core.adminGate((await sha256(this.salt + ':' + ip)).slice(0, 20), true); }
}

const hub = (env) => env.HUB.get(env.HUB.idFromName(HUB_NAME));

/** Run the sources that are due (or the ones named), and put what they found on the globe. */
export async function runFeeds(env, now, only) {
  const h = hub(env), minute = Math.floor(now / M);
  const sched = { ...SCHEDULE };
  const plan = await h.plan(sched, only ? 0 : 2);
  const keys = { ...plan.keys };
  for (const k of ['TICKETMASTER_KEY', 'SEATGEEK_CLIENT_ID']) if (env[k]) keys[k] = env[k];
  let names = only ? only.filter((n) => fetchers[n]).slice(0, 3) : ['bluesky', ...plan.due];
  names = names.filter((n) => (n !== 'ticketmaster' || keys.TICKETMASTER_KEY) && (n !== 'seatgeek' || keys.SEATGEEK_CLIENT_ID));
  const ctx = { env, keys, now, minute, iss: null };
  const res = await Promise.allSettled(names.map((n) => fetchers[n](ctx)));
  const items = [], report = {};
  for (let i = 0; i < names.length; i++) {
    const n = names[i], r = res[i];
    if (r.status === 'fulfilled') { items.push(...r.value); report[n] = { at: now, n: r.value.length }; }
    else {
      report[n] = { at: now, err: String((r.reason && r.reason.message) || r.reason).slice(0, 160) };
      // try again soon; if the site said "too many requests" (429), give it an hour
      if (SCHEDULE[n]) await h.retrySoon(n, SCHEDULE[n], /\b429\b/.test(report[n].err) ? Math.min(SCHEDULE[n], 60 * M) : Math.min(SCHEDULE[n], 5 * M));
    }
  }
  if (ctx.iss) await h.setIss(ctx.iss);
  const out = await h.ingest(items, report);
  console.log('feed', minute, JSON.stringify(report), JSON.stringify(out));
  return { report, ...out };
}

let feedMemo = { at: 0, body: '' };
async function feed(env) {
  const now = Date.now();
  if (!feedMemo.body || now - feedMemo.at > 8000) feedMemo = { at: now, body: await hub(env).feed() };
  return new Response(feedMemo.body, {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=10', 'access-control-allow-origin': '*' },
  });
}

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
async function keyOk(key, env) {
  if (typeof key !== 'string' || key.length < 16 || key.length > 200) return false;
  if (env.ADMIN_KEY && sameText(key, String(env.ADMIN_KEY))) return true;
  return sameText(await sha256(key), ADMIN_HASH);
}
async function admin(req, env) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const h = hub(env);
  if (!(await h.adminAllowed(ip))) return json({ error: 'Too many tries. Wait 10 minutes.' }, 429);
  if (!(await keyOk(body && body.key, env))) { await h.adminFailed(ip); return json({ error: 'Wrong key.' }, 403); }
  const op = String(body.op || '');
  if (op === 'run') return json(await runFeeds(env, Date.now(), [].concat(body.args && body.args.names || []).map(String)));
  return json(await h.admin(op, body.args || {}));
}

function legacySocket(req) {
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('Gone', { status: 410 });
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.send(JSON.stringify({ t: 'notice', text: 'DRIP DROP just got a big update. Refresh the page!' }));
  server.close(4000, 'refresh');
  return new Response(null, { status: 101, webSocket: client });
}

/** If the every-minute job is late (it can take Cloudflare up to 15 minutes to start a new schedule), a visitor starts it. */
async function kick(env) {
  try { if (await hub(env).kick()) await runFeeds(env, Date.now()); } catch (e) { console.log('kick', e && e.message); }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    switch (url.pathname) {
      case '/live': {
        if (ctx && ctx.waitUntil) ctx.waitUntil(kick(env));
        if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
        const origin = req.headers.get('Origin');
        if (origin) { try { if (new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 }); } catch { return new Response('Forbidden', { status: 403 }); } }
        const cf = req.cf || {}, h = new Headers(req.headers);
        h.set('x-ip', req.headers.get('CF-Connecting-IP') || '');
        const lat = parseFloat(cf.latitude), lng = parseFloat(cf.longitude);
        if (isFinite(lat) && isFinite(lng)) h.set('x-at', lat.toFixed(2) + ',' + lng.toFixed(2));
        h.set('x-city', encodeURIComponent(String(cf.city || '').slice(0, 60)));
        h.set('x-cc', /^[A-Z]{2}$/.test(cf.country || '') ? cf.country : '');
        return hub(env).fetch(new Request(req, { headers: h }));
      }
      case '/feed.json': if (ctx && ctx.waitUntil) ctx.waitUntil(kick(env)); return feed(env);
      case '/status.json':
        try { return json(await hub(env).health()); } catch (e) { return json({ error: String((e && e.message) || e) }, 500); }
      case '/admin/api': return req.method === 'POST' ? admin(req, env) : new Response('Use POST', { status: 405 });
      case '/ws': return legacySocket(req);
      case '/healthz': return new Response('ok');
      default: return env.ASSETS.fetch(req);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runFeeds(env, event.scheduledTime || Date.now()).catch((e) => console.log('feed run failed', e && e.message)));
  },
};
