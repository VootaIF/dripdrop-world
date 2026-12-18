// The live world. One instance holds every open globe: the feed, chat rooms, 1-on-1 strangers,
// drops, spaces, reports and bans. Plain JS with no Cloudflare imports, so tests run it anywhere;
// src/index.js wraps it in a Durable Object with SQLite storage.
//
// Page -> server
//   hi {dev, n, since}            say hello (since = time of the feed the page already has)
//   name {n}                      change display name
//   join {key} · leave · say {x}  place chat rooms (keys in public/places.js)
//   report {who, mid}             report someone in a room
//   seek {mode: any|near} · unseek · psay {x} · type · next · preport     1-on-1 strangers
//   drop {x, k, start, at, link}  post something happening (lives 24 h)
//   space {name, k, x, price, cap, at, link}   list a creative space (lives 7 days)
//   going {id} · ireport {id} · del {id}       "I'm here" (toggle; also keeps a live drop going), report an item, delete your own
//   contact {kind, x, email, about}            message the team (admin inbox)
//   ping
// Server -> page
//   init {id, me, stats, banner} · items {items} · gone {ids} · stats {...} · banner {x}
//   room {key, n, hist} · rcount {key, n} · msg {key, id, from, n, x, ts}
//   paired {partner} · pmsg {x, ts} · ptype · unpaired {why} · arc {a, b}
//   ok {x} · err {x} · banned {until}
import { ROOM_RX, eventRoom, miles, nearest } from '../public/places.js';
import { checkText, okLink } from '../public/moderation.js';
import { groupMethods, GROUP_OPS } from './groups.js';

const M = 6e4, H = 36e5, D = 864e5;
// Sections people can post in. The art ones are what DRIP DROP offers; the older ones stay valid so nothing already posted breaks.
export const DROP_KINDS = ['newart', 'opening', 'exhibition', 'livepaint', 'sculpture', 'talk', 'fair', 'art', 'gallery', 'studio', 'museum',
  'photo', 'fashion', 'event', 'party', 'music', 'festival', 'performance', 'film', 'food', 'sports', 'hang', 'ask', 'market', 'nature', 'restaurant', 'club', 'park', 'biz', 'place'];
// Posts about a place (rather than something happening) stay on the map for a week instead of a day.
export const PLACE_KINDS = ['gallery', 'studio', 'museum', 'restaurant', 'club', 'park', 'biz', 'place'];
export const SPACE_KINDS = ['studio', 'venue', 'gallery', 'rehearsal', 'workshop', 'other'];
export const LIMITS = {
  text: 240, dropText: 140, spaceName: 60, spaceText: 300, hist: 40, histAge: 30 * M,
  sayGap: 700, burst: 6, burstWin: 10e3, repeatWin: 30e3, psayGap: 450,
  dropGap: 60e3, dropsLive: 5, spaceGap: 10 * M, spacesLive: 3, reportsToAct: 3, nearMiles: 100,
  feedMax: 2500, itemsMax: 6000, perPlaceSocial: 30, contactPerHour: 3,
};
// 1st, 2nd, 3rd+ removal: how long the device and (shorter, since phones share addresses) the network stay out.
const BAN_DEV = [2 * H, 24 * H, 7 * D], BAN_IP = [15 * M, 2 * H, 24 * H];
const PRIVATE = ['dev', 'ip', 'goers'];
// Storage is billed by rows written (free plan: 100,000 a day), so only what people make themselves (drops, spaces,
// chats, groups) is saved row by row. Everything pulled from outside sources lives in memory and is saved as one
// snapshot every few minutes; so is the feed job's bookkeeping.
const SNAP_EVERY = 10 * M, SNAP_CHARS = 200e3, WRITE_BUDGET = 80e3;
const HEAT_CELLS = 20000;
const RETIRED = ['usgs', 'eonet', 'gdacs', 'launch', 'nyc', 'wikidata'];
const isUser = (it) => it.src === 'drop' || it.src === 'space';
// How much one thing adds to its area's all-time popularity: what people post counts most, then real events.
const heatWeight = (it) => (it.kind === 'artwork' ? 0 : it.src === 'drop' ? 5 : it.src === 'space' ? 3 : ['bluesky', 'mastodon'].includes(it.src) ? 1 : ['usgs', 'eonet', 'gdacs'].includes(it.src) ? 1 : 3);
const userId = (id) => /^(drop|space):/.test(id);

const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
const okAt = (a) => Array.isArray(a) && a.length === 2 && a.every((x) => typeof x === 'number' && isFinite(x)) && Math.abs(a[0]) <= 85 && Math.abs(a[1]) <= 180;
const coarse = (a) => (okAt(a) ? [Math.round(a[0] * 2) / 2, Math.round(a[1] * 2) / 2] : null);
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export class HubCore {
  constructor({ store, now = () => Date.now(), random = Math.random }) {
    this.store = store; this.now = now; this.random = random;
    this.clients = new Map(); this.rooms = new Map(); this.items = new Map(); this.queue = [];
    this.bans = new Map(); this.reports = new Map(); this.itemReports = new Map(); this.noPair = new Set();
    this.seq = 0; this.lastStats = ''; this.feedCache = null; this.feedAt = 0; this.dirty = true; this.repLog = [];
    this.vol = { lastrun: 0, lastkick: 0, run: {}, srclog: {} }; this.snapAt = 0; this.snapDirty = false;
    this.heat = new Map(); this.heatSince = 0; // all-time popularity: one running count per 1-degree square of the map
    this.gInit();
  }

  load() {
    const st = this.store, now = this.now();
    st.init();
    for (const it of st.items(now)) this.items.set(it.id, it);
    this.loadSnap(now);
    for (const b of st.bans(now - 30 * D)) this.bans.set(b.k, b);
    for (const m of st.chat(now - LIMITS.histAge)) this.room(m.key).hist.push(m);
    for (const r of this.rooms.values()) r.hist.sort((a, b) => a.ts - b.ts).splice(0, Math.max(0, r.hist.length - LIMITS.hist));
    try { this.repLog = JSON.parse(st.get('replog') || '[]'); } catch { this.repLog = []; }
    this.gLoad(now);
  }

  /** Bring back the last snapshot of outside items and the feed job's bookkeeping. */
  loadSnap(now) {
    const st = this.store;
    try {
      const n = Math.min(60, +(st.get('snap:n') || 0));
      for (let i = 0; i < n; i++) {
        let list = [];
        try { list = JSON.parse(st.get('snap:' + i) || '[]'); } catch { list = []; }
        for (const it of list) if (it && it.id && it.exp > now && !this.items.has(it.id)) this.items.set(it.id, it);
      }
      const v = JSON.parse(st.get('vol') || 'null');
      if (v && typeof v === 'object') {
        this.vol = { lastrun: +v.lastrun || 0, lastkick: +v.lastkick || 0, run: v.run || {}, srclog: v.srclog || {}, iss: v.iss || null };
        if (v.meter && st.meterSet) st.meterSet(v.meter);
      }
      this.snapAt = +(st.get('snap:at') || 0);
      const h = JSON.parse(st.get('heat') || 'null');
      if (h && Array.isArray(h.c)) {
        this.heatSince = +h.since || now;
        for (let i = 0; i + 2 < h.c.length; i += 3) this.heat.set(h.c[i] + ',' + h.c[i + 1], +h.c[i + 2] || 0);
      }
      if (!this.vol.iss) { const old = JSON.parse(st.get('iss') || 'null'); if (old && old.l1 && old.l2) this.vol.iss = old; }
    } catch { /* start fresh: the feed job refills the globe within minutes */ }
    for (const [id, it] of this.items) if (RETIRED.includes(it.src)) this.items.delete(id); // sources DRIP DROP no longer shows
    if (!this.heatSince) { // first run with history: start the count from what is on the globe right now
      this.heatSince = now;
      for (const it of this.items.values()) this.bump(it.lat, it.lng, heatWeight(it));
    }
  }
  /** Add to a map square's all-time count. Kept in memory and saved with the snapshot, never one write per bump. */
  bump(lat, lng, w = 1) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return;
    const k = Math.round(lat) + ',' + Math.round(lng);
    this.heat.set(k, (this.heat.get(k) || 0) + w);
    this.snapDirty = true;
  }
  /** The busiest squares for the page: [[lat, lng, count], ...], hottest first. */
  heatTop(max = 1500) {
    const out = [];
    for (const [k, n] of this.heat) { const i = k.indexOf(','); out.push([+k.slice(0, i), +k.slice(i + 1), Math.round(n)]); }
    return out.sort((a, b) => b[2] - a[2]).slice(0, max);
  }
  /** Save outside items and bookkeeping in a few big rows (not one row each). Runs at most every 10 minutes. */
  snapshot(now = this.now(), force = false) {
    if (!force && (!this.snapDirty || now - this.snapAt < SNAP_EVERY)) return false;
    this.snapAt = now;
    const st = this.store, used = st.meter ? st.meter() : null;
    if (used && used.w > WRITE_BUDGET) return false; // nearly out of today's free writes: keep them for chats and drops
    const chunks = [];
    let cur = [], size = 0;
    for (const it of this.items.values()) {
      if (isUser(it) || it.exp <= now) continue;
      const j = JSON.stringify(it);
      if (cur.length && size + j.length > SNAP_CHARS) { chunks.push('[' + cur.join(',') + ']'); cur = []; size = 0; }
      cur.push(j); size += j.length + 1;
    }
    if (cur.length) chunks.push('[' + cur.join(',') + ']');
    chunks.slice(0, 60).forEach((c, i) => st.set('snap:' + i, c));
    st.set('snap:n', Math.min(60, chunks.length));
    st.set('snap:at', now);
    if (this.heat.size > HEAT_CELLS) for (const [lat, lng] of this.heatTop(1e9).slice(HEAT_CELLS)) this.heat.delete(lat + ',' + lng);
    st.set('heat', JSON.stringify({ since: this.heatSince, c: this.heatTop(HEAT_CELLS).flat() }));
    st.set('vol', JSON.stringify({ ...this.vol, meter: st.meter ? st.meter() : null })); // today's counts so far, so a restart keeps counting
    if (st.get('feedv') !== '2') { if (st.purgeFeed) st.purgeFeed(); st.set('feedv', '2'); } // one-time: drop old per-row copies
    this.snapDirty = false;
    return true;
  }
  /** Save one item: people's own posts go to their own row right away, outside items wait for the snapshot. */
  save(it) { if (isUser(it)) this.store.putItem(it); else this.snapDirty = true; this.dirty = true; }

  /* --------------------------------------------------------- connections */
  connect(sock, meta = {}) {
    const id = 'c' + (++this.seq).toString(36) + Math.floor(this.random() * 1e6).toString(36);
    this.clients.set(id, {
      id, sock, ok: false, dev: '', ip: str(meta.ip, 40), at: coarse(meta.at), city: str(meta.city, 40), cc: str(meta.cc, 2).toUpperCase(),
      n: 'Someone', room: null, mode: null, seekT: 0, partner: null, times: [], last: '', lastAt: 0, pLast: 0,
      dropT: 0, spaceT: 0, goT: 0, nameT: 0, contactT: [], reported: new Set(),
    });
    return id;
  }
  send(c, o) { try { c.sock.send(o); } catch { /* gone */ } }
  each(fn) { for (const c of this.clients.values()) if (c.ok) fn(c); }
  /** Send one message to everyone, serialized once. */
  broadcast(o) {
    const raw = JSON.stringify(o);
    for (const c of this.clients.values()) if (c.ok) { try { c.sock.sendRaw ? c.sock.sendRaw(raw) : c.sock.send(o); } catch { /* gone */ } }
  }
  /** Banned until when (0 = not banned). Ban rows stay 30 days after they end so repeat removals escalate. */
  banUntil(c) {
    const now = this.now();
    return Math.max(...['d:' + c.dev, 'i:' + c.ip].map((k) => { const b = this.bans.get(k); return b && b.until > now ? b.until : 0; }));
  }

  message(id, d) {
    const c = this.clients.get(id), now = this.now();
    if (!c || !d || typeof d.t !== 'string') return;
    if (d.t !== 'hi' && !c.ok) return;
    if (GROUP_OPS.has(d.t)) return this.groupMsg(c, d, now);
    switch (d.t) {
      case 'hi': return this.hello(c, d, now);
      case 'ping': return;
      case 'name': {
        const n = this.cleanName(d.n);
        if (!n) return this.send(c, { t: 'err', x: 'Pick a name with 2 to 24 letters, no links or handles.' });
        if (now - c.nameT < 10e3) return this.send(c, { t: 'err', x: 'One name change every 10 seconds.' });
        c.nameT = now; c.n = n;
        for (const gid of this.devGroups.get(c.dev) || []) { const g = this.groups.get(gid), m = g && this.gmember(g, c.dev); if (m) { m.n = n; this.store.putGroup(g); } }
        return this.send(c, { t: 'ok', x: 'You are now ' + n + '.' });
      }
      case 'join': return this.join(c, str(d.key, 48), now);
      case 'leave': return this.leaveRoom(c);
      case 'say': return this.say(c, d, now);
      case 'report': return this.reportPerson(c, str(d.who, 40), now);
      case 'seek': {
        this.unpair(c, 'left');
        c.mode = d.mode === 'near' ? 'near' : 'any'; c.seekT = now;
        if (c.mode === 'near' && !c.at) { c.mode = null; return this.send(c, { t: 'err', x: "We couldn't tell your area. Try Anywhere." }); }
        if (!this.queue.includes(c.id)) this.queue.push(c.id);
        return this.match();
      }
      case 'unseek': c.mode = null; this.queue = this.queue.filter((q) => q !== c.id); return;
      case 'psay': {
        const p = c.partner && this.clients.get(c.partner), x = str(d.x, LIMITS.text);
        if (!p || !x) return;
        if (now - c.pLast < LIMITS.psayGap) return this.send(c, { t: 'err', x: 'Slow down a little.' });
        const why = checkText(x);
        if (why) return this.send(c, { t: 'err', x: why });
        c.pLast = now;
        return this.send(p, { t: 'pmsg', x, ts: now });
      }
      case 'type': { const p = c.partner && this.clients.get(c.partner); if (p) this.send(p, { t: 'ptype' }); return; }
      case 'next': return this.unpair(c, 'next');
      case 'preport': {
        const p = c.partner && this.clients.get(c.partner);
        if (!p) return;
        this.noPair.add(c.dev + '|' + p.dev); this.noPair.add(p.dev + '|' + c.dev);
        this.unpair(c, 'left');
        this.countReport(c, p, now, '1-on-1');
        return this.send(c, { t: 'ok', x: "Reported. You won't be matched with them again." });
      }
      case 'drop': return this.drop(c, d, now);
      case 'space': return this.space(c, d, now);
      case 'going': return this.going(c, str(d.id, 90), now);
      case 'ireport': return this.reportItem(c, str(d.id, 90), now);
      case 'del': {
        const it = this.items.get(str(d.id, 90));
        if (!it || !it.dev || it.dev !== c.dev) return;
        this.remove([it.id]);
        return this.send(c, { t: 'ok', x: 'Deleted.' });
      }
      case 'contact': return this.contact(c, d, now);
      case 'keep': return this.keepInTouch(c, now);
      default: return;
    }
  }

  hello(c, d, now) {
    c.dev = c.dev || str(d.dev, 40);
    c.n = this.cleanName(d.n) || c.n;
    const until = this.banUntil(c);
    if (until) { this.send(c, { t: 'banned', until }); try { c.sock.close(); } catch { /* */ } return; }
    if (c.ok) return;
    c.ok = true;
    if (c.at) this.bump(c.at[0], c.at[1], 1); // someone opened the app from here
    this.send(c, { t: 'init', id: c.id, me: { n: c.n, at: c.at, city: c.city, cc: c.cc }, stats: this.stats(), banner: this.store.get('banner') || '' });
    if (c.dev) this.send(c, { t: 'groups', list: this.myGroups(c.dev) });
    const since = +d.since || 0;
    if (since > 0) {
      const newer = [];
      for (const it of this.items.values()) if ((it.u || it.ts) > since) newer.push(this.pub(it));
      if (newer.length) this.send(c, { t: 'items', items: newer.slice(-1500) });
    }
  }
  cleanName(v) {
    const n = str(v, 24);
    return n.length >= 2 && !checkText(n) ? n : '';
  }
  close(id) {
    const c = this.clients.get(id);
    if (!c) return;
    this.leaveRoom(c); this.unpair(c, 'left');
    this.queue = this.queue.filter((q) => q !== id);
    this.clients.delete(id);
  }

  /* --------------------------------------------------------------- rooms */
  room(key) {
    let r = this.rooms.get(key);
    if (!r) { r = { members: new Set(), hist: [] }; this.rooms.set(key, r); }
    return r;
  }
  join(c, key, now) {
    if (!ROOM_RX.test(key)) return this.send(c, { t: 'err', x: "That room doesn't exist." });
    this.leaveRoom(c);
    const r = this.room(key);
    r.members.add(c.id); c.room = key;
    r.hist = r.hist.filter((m) => now - m.ts < LIMITS.histAge);
    this.send(c, { t: 'room', key, n: r.members.size, hist: r.hist });
    this.roomCount(key);
  }
  leaveRoom(c) {
    const key = c.room, r = key && this.rooms.get(key);
    c.room = null;
    if (!r) return;
    r.members.delete(c.id);
    if (!r.members.size && !r.hist.length) this.rooms.delete(key);
    this.roomCount(key);
  }
  roomCount(key) {
    const r = this.rooms.get(key);
    if (!r) return;
    for (const mid of r.members) { const o = this.clients.get(mid); if (o) this.send(o, { t: 'rcount', key, n: r.members.size }); }
  }
  /** Shared by rooms and groups: rate limits, no repeats, and the posting rules. Returns why not, or null. */
  sayLimit(c, x, now) {
    c.times = c.times.filter((t) => now - t < LIMITS.burstWin);
    if (now - (c.times[c.times.length - 1] || 0) < LIMITS.sayGap || c.times.length >= LIMITS.burst) return 'Slow down a little.';
    const key = x.toLowerCase().slice(0, 80);
    if (key === c.last && now - c.lastAt < LIMITS.repeatWin) return 'You just said that.';
    const why = checkText(x);
    if (why) return why;
    c.times.push(now); c.last = key; c.lastAt = now;
    return null;
  }
  say(c, d, now) {
    const r = c.room && this.rooms.get(c.room);
    const x = str(d.x, LIMITS.text);
    if (!r || !x) return;
    const why = this.sayLimit(c, x, now);
    if (why) return this.send(c, { t: 'err', x: why });
    const m = { key: c.room, id: rid(), from: c.id, n: c.n, x, ts: now };
    r.hist.push(m);
    if (r.hist.length > LIMITS.hist) r.hist.shift();
    this.store.putChat(m);
    for (const mid of r.members) { const o = this.clients.get(mid); if (o) this.send(o, { t: 'msg', ...m }); }
  }
  reportPerson(c, who, now) {
    const t = this.clients.get(who);
    if (!t || t.id === c.id) return;
    if (c.reported.has(t.id)) return this.send(c, { t: 'err', x: 'You already reported them.' });
    c.reported.add(t.id);
    this.noPair.add(c.dev + '|' + t.dev); this.noPair.add(t.dev + '|' + c.dev);
    this.countReport(c, t, now, 'room ' + (c.room || ''));
    this.send(c, { t: 'ok', x: 'Reported. Thanks for keeping it chill.' });
  }
  /** Three different people reporting someone within a day removes them for a while. */
  countReport(c, t, now, where) {
    this.log({ ts: now, what: 'person', where, by: c.dev, about: t.dev, n: t.n });
    if (!t.dev || (c.ip && c.ip === t.ip)) return;
    const set = this.reports.get(t.dev) || new Map();
    set.set(c.ip || c.dev, now);
    for (const [k, ts] of set) if (now - ts > D) set.delete(k);
    this.reports.set(t.dev, set);
    if (set.size >= LIMITS.reportsToAct) { this.reports.delete(t.dev); this.strike(t.dev, t.ip, 'reported by ' + set.size + ' people'); }
  }
  strike(dev, ip, why) {
    const now = this.now(), prev = this.bans.get('d:' + dev);
    const recent = prev && prev.until > now - 30 * D ? prev.strikes || 0 : 0;
    const strikes = Math.min(recent + 1, BAN_DEV.length);
    const devBan = { k: 'd:' + dev, until: now + BAN_DEV[strikes - 1], strikes };
    this.bans.set(devBan.k, devBan); this.store.putBan(devBan);
    if (ip) { const ipBan = { k: 'i:' + ip, until: now + BAN_IP[strikes - 1], strikes }; this.bans.set(ipBan.k, ipBan); this.store.putBan(ipBan); }
    this.log({ ts: now, what: 'ban', about: dev, why, strikes });
    for (const o of [...this.clients.values()]) {
      if ((dev && o.dev === dev) || (ip && o.ip === ip)) {
        const until = this.banUntil(o);
        if (!until) continue;
        this.send(o, { t: 'banned', until });
        try { o.sock.close(); } catch { /* */ }
        this.close(o.id);
      }
    }
  }
  log(e) {
    this.repLog.push(e);
    if (this.repLog.length > 120) this.repLog.splice(0, this.repLog.length - 120);
    this.store.set('replog', JSON.stringify(this.repLog));
  }

  /* --------------------------------------------------------- 1-on-1 */
  compat(a, b) {
    if (a.dev && a.dev === b.dev) return false;
    if (this.noPair.has(a.dev + '|' + b.dev)) return false;
    if (a.mode === 'near' || b.mode === 'near') return !!(a.at && b.at && miles(a.at[0], a.at[1], b.at[0], b.at[1]) <= LIMITS.nearMiles);
    return true;
  }
  match() {
    const q = this.queue.map((id) => this.clients.get(id)).filter((c) => c && c.mode && !c.partner).sort((a, b) => a.seekT - b.seekT);
    const used = new Set();
    for (let i = 0; i < q.length; i++) {
      if (used.has(q[i].id)) continue;
      for (let j = i + 1; j < q.length; j++) {
        if (used.has(q[j].id) || !this.compat(q[i], q[j])) continue;
        used.add(q[i].id); used.add(q[j].id);
        this.pair(q[i], q[j]);
        break;
      }
    }
    this.queue = this.queue.filter((id) => !used.has(id) && this.clients.has(id) && this.clients.get(id).mode);
  }
  pair(a, b) {
    a.partner = b.id; b.partner = a.id; a.mode = b.mode = null;
    const d = a.at && b.at ? Math.round(miles(a.at[0], a.at[1], b.at[0], b.at[1])) : null;
    const where = (c) => c.city || (c.at && nearest(c.at[0], c.at[1], 200)?.n) || '';
    this.send(a, { t: 'paired', partner: { n: b.n, city: where(b), cc: b.cc, d } });
    this.send(b, { t: 'paired', partner: { n: a.n, city: where(a), cc: a.cc, d } });
    if (a.at && b.at) this.broadcast({ t: 'arc', a: a.at, b: b.at });
  }
  unpair(c, why) {
    const p = c.partner && this.clients.get(c.partner);
    c.partner = null; c.keep = false;
    if (p) p.keep = false;
    if (p && p.partner === c.id) { p.partner = null; this.send(p, { t: 'unpaired', why }); }
  }

  /* ------------------------------------------------- drops and spaces */
  placeAt(c, at) {
    if (okAt(at)) return [+at[0].toFixed(4), +at[1].toFixed(4)]; // about 10 m: enough to land on the right venue
    if (!c.at) return null;
    // "my area": the rough area the network says, spread a little so drops don't stack
    return [+(c.at[0] + (this.random() - 0.5) * 0.08).toFixed(3), +(c.at[1] + (this.random() - 0.5) * 0.08).toFixed(3)];
  }
  mine(c, src) { let n = 0; for (const it of this.items.values()) if (it.src === src && it.dev && it.dev === c.dev) n++; return n; }
  drop(c, d, now) {
    const x = str(d.x, LIMITS.dropText);
    if (x.length < 3) return this.send(c, { t: 'err', x: "Say what's happening." });
    const why = checkText(x);
    if (why) return this.send(c, { t: 'err', x: why });
    const link = d.link ? okLink(String(d.link)) : '';
    if (d.link && !link) return this.send(c, { t: 'err', x: 'That link doesn’t look right. Use a full https:// address.' });
    const at = this.placeAt(c, d.at);
    if (!at) return this.send(c, { t: 'err', x: 'Tap the globe where it’s happening first.' });
    if (now - c.dropT < LIMITS.dropGap) return this.send(c, { t: 'err', x: 'One drop a minute.' });
    if (c.dev && this.mine(c, 'drop') >= LIMITS.dropsLive) return this.send(c, { t: 'err', x: 'You have 5 live drops. Delete one or let it expire.' });
    let start = +d.start || now;
    if (start < now - H || start > now + 7 * D) start = now;
    c.dropT = now;
    const id = 'drop:' + rid(), p = nearest(at[0], at[1], 150);
    const kind = DROP_KINDS.includes(d.k) ? d.k : 'event', isPlace = PLACE_KINDS.includes(kind);
    if (isPlace) start = now;
    // How long it glows (Dec 18 2026): 1 hour, 3 hours, or until the end of the poster's day (their clock sends `until`).
    let exp = isPlace ? now + 7 * D : Math.min(now + 8 * D, Math.max(now + 24 * H, start + 4 * H)), done = isPlace ? 'for 7 days' : 'for 24 hours';
    if (d.dur === '1h' || d.dur === '3h') { exp = now + (d.dur === '1h' ? H : 3 * H); done = d.dur === '1h' ? 'for an hour' : 'for 3 hours'; start = now; }
    else if (d.dur === 'today') { exp = Math.min(now + 24 * H, Math.max(now + H, +d.until || 0)); done = 'until the end of today'; start = now; }
    // a public venue picked from the map (its name comes from the map data, but the page could send anything, so it is checked like a post)
    let venue = str(d.venue, 60);
    if (venue && checkText(venue)) venue = '';
    const it = { id, src: 'drop', kind, title: x, text: '', url: link, lat: at[0], lng: at[1], venue,
      place: p ? p.n : 'Somewhere', cc: p ? p.cc : '', who: c.n, start, end: null, exp,
      ts: now, u: now, room: eventRoom(id), going: 0, goers: [], dev: c.dev, ip: c.ip };
    this.ingest([it]);
    this.send(c, { t: 'ok', x: `Dropped! It glows on the map ${done}.`, id });
  }
  space(c, d, now) {
    const name = str(d.name, LIMITS.spaceName), x = str(d.x, LIMITS.spaceText), price = str(d.price, 40);
    if (name.length < 3) return this.send(c, { t: 'err', x: 'Give your space a name.' });
    for (const t of [name, x, price]) { const why = checkText(t); if (why) return this.send(c, { t: 'err', x: why }); }
    const link = d.link ? okLink(String(d.link)) : '';
    if (d.link && !link) return this.send(c, { t: 'err', x: 'That link doesn’t look right. Use a full https:// address.' });
    const at = this.placeAt(c, d.at);
    if (!at) return this.send(c, { t: 'err', x: 'Tap the globe where your space is first.' });
    if (now - c.spaceT < LIMITS.spaceGap) return this.send(c, { t: 'err', x: 'One listing every 10 minutes.' });
    if (c.dev && this.mine(c, 'space') >= LIMITS.spacesLive) return this.send(c, { t: 'err', x: 'You have 3 live listings. Delete one first.' });
    c.spaceT = now;
    const id = 'space:' + rid(), p = nearest(at[0], at[1], 150);
    const cap = Math.max(0, Math.min(100000, Math.round(+d.cap || 0)));
    const it = { id, src: 'space', kind: SPACE_KINDS.includes(d.k) ? d.k : 'other', title: name, text: x, price, cap, url: link, lat: at[0], lng: at[1],
      place: p ? p.n : 'Somewhere', cc: p ? p.cc : '', who: c.n, start: now, end: null, exp: now + 7 * D, ts: now, u: now, room: eventRoom(id), dev: c.dev, ip: c.ip };
    this.ingest([it]);
    this.send(c, { t: 'ok', x: 'Listed! Your space shows for 7 days.', id });
  }
  going(c, id, now) {
    const it = this.items.get(id);
    if (!it || !c.dev) return;
    if (now - c.goT < 800) return;
    c.goT = now;
    const set = new Set(it.goers || []);
    if (set.has(c.dev)) set.delete(c.dev);
    else {
      set.add(c.dev);
      it.conf = now; // "I'm here": the last time someone said it is still happening (the map keeps it warm)
      // Still happening: a live drop near its end gets another hour, up to a day after it was posted
      if (it.src === 'drop' && it.exp - now < H) it.exp = Math.max(it.exp, Math.min(now + H, it.ts + 24 * H));
    }
    it.goers = [...set].slice(-5000); it.going = it.goers.length; it.u = now;
    this.save(it);
    this.broadcast({ t: 'items', items: [this.pub(it)] });
  }
  reportItem(c, id, now) {
    const it = this.items.get(id);
    if (!it) return;
    if (it.dev && it.dev === c.dev) return;
    const set = this.itemReports.get(id) || new Map();
    if (set.has(c.ip || c.dev)) return this.send(c, { t: 'err', x: 'You already reported this.' });
    set.set(c.ip || c.dev, now); this.itemReports.set(id, set);
    this.log({ ts: now, what: 'item', id, title: it.title, by: c.dev, n: set.size });
    this.send(c, { t: 'ok', x: 'Reported. Thanks.' });
    if (set.size >= LIMITS.reportsToAct) {
      this.itemReports.delete(id);
      this.remove([id]);
      if (it.dev) this.strike(it.dev, it.ip, 'item removed after reports: ' + it.title.slice(0, 60));
    }
  }
  contact(c, d, now) {
    c.contactT = c.contactT.filter((t) => now - t < H);
    if (c.contactT.length >= LIMITS.contactPerHour) return this.send(c, { t: 'err', x: 'Thanks! You can send more in a little while.' });
    const x = str(d.x, 1500);
    if (x.length < 5) return this.send(c, { t: 'err', x: 'Write a few words first.' });
    const email = str(d.email, 120);
    const row = { ts: now, kind: ['feedback', 'problem', 'legal', 'business'].includes(d.kind) ? d.kind : 'feedback', x,
      email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) ? email : '', about: str(d.about, 90), dev: c.dev, n: c.n, city: c.city };
    c.contactT.push(now);
    this.store.inboxAdd(row);
    this.send(c, { t: 'ok', x: 'Sent. Thank you!' });
  }

  /* ----------------------------------------------------------- the feed */
  pub(it) { const o = {}; for (const k in it) if (!PRIVATE.includes(k)) o[k] = it[k]; return o; }
  ingest(list, report) {
    const now = this.now(), fresh = [];
    for (const it of Array.isArray(list) ? list : []) {
      if (!it || !it.id || !(it.exp > now) || typeof it.lat !== 'number' || typeof it.lng !== 'number') continue;
      const old = this.items.get(it.id);
      if (old && old.title === it.title && old.start === it.start && old.exp === it.exp && old.text === it.text) continue;
      const next = old ? { ...it, ts: old.ts, u: now, going: old.going, goers: old.goers, conf: old.conf } : { ...it, u: now };
      if (!old) this.bump(it.lat, it.lng, heatWeight(it));
      this.items.set(it.id, next);
      this.save(next);
      fresh.push(next);
    }
    if (fresh.length) this.dirty = true;
    const gone = this.trim(now);
    const out = fresh.filter((it) => !gone.has(it.id));
    if (out.length) this.broadcast({ t: 'items', items: out.map((it) => this.pub(it)) });
    if (report) { this.vol.srclog = { ...this.vol.srclog, ...report }; this.snapDirty = true; }
    this.snapshot(now);
    return { fresh: out.length, total: this.items.size };
  }
  srclog() { return this.vol.srclog || {}; }
  remove(ids) {
    const gone = ids.filter((id) => this.items.delete(id));
    if (!gone.length) return;
    this.dropRows(gone);
    this.broadcast({ t: 'gone', ids: gone });
  }
  dropRows(ids) {
    const rows = ids.filter(userId);
    if (rows.length) this.store.delItems(rows);
    if (rows.length < ids.length) this.snapDirty = true;
    this.dirty = true;
  }
  /** Drop expired items, keep posts spread out (at most N per place), and cap the total. */
  trim(now) {
    const gone = new Set();
    for (const [id, it] of this.items) if (it.exp <= now) gone.add(id);
    const perPlace = new Map();
    for (const it of this.items.values()) {
      if (gone.has(it.id) || (it.src !== 'bluesky' && it.src !== 'mastodon')) continue;
      const k = it.place || 'x';
      (perPlace.get(k) || perPlace.set(k, []).get(k)).push(it);
    }
    for (const list of perPlace.values()) {
      if (list.length <= LIMITS.perPlaceSocial) continue;
      list.sort((a, b) => b.start - a.start).slice(LIMITS.perPlaceSocial).forEach((it) => gone.add(it.id));
    }
    if (this.items.size - gone.size > LIMITS.itemsMax) {
      const extra = [...this.items.values()].filter((it) => !gone.has(it.id) && it.src !== 'drop' && it.src !== 'space').sort((a, b) => a.u - b.u);
      extra.slice(0, this.items.size - gone.size - LIMITS.itemsMax).forEach((it) => gone.add(it.id));
    }
    if (gone.size) {
      const ids = [...gone];
      ids.forEach((id) => this.items.delete(id));
      this.dropRows(ids);
      this.broadcast({ t: 'gone', ids });
    }
    return gone;
  }
  /** What a page loads first. Rebuilt at most every 10 s, since it is the biggest thing the hub makes. */
  feedJSON() {
    const now = this.now();
    if (this.feedCache && (!this.dirty || now - this.feedAt < 10e3)) return this.feedCache;
    const rank = (it) => (it.src === 'drop' || it.src === 'space' ? 0 : 1) * 1e13 + Math.abs((it.start || it.ts) - now);
    const items = [...this.items.values()].filter((it) => it.exp > now).sort((a, b) => rank(a) - rank(b)).slice(0, LIMITS.feedMax).map((it) => this.pub(it));
    this.feedCache = JSON.stringify({ ts: now, items, iss: this.vol.iss || null, heat: { since: this.heatSince, cells: this.heatTop() } });
    this.feedAt = now; this.dirty = false;
    return this.feedCache;
  }
  stats() {
    const cells = new Map(), rooms = [];
    let people = 0, searching = 0;
    for (const c of this.clients.values()) {
      if (!c.ok) continue;
      people++;
      if (c.mode) searching++;
      if (c.at) { const k = c.at.join(','); cells.set(k, (cells.get(k) || 0) + 1); }
    }
    for (const [key, r] of this.rooms) if (r.members.size) rooms.push([key, r.members.size]);
    rooms.sort((a, b) => b[1] - a[1]);
    return { people, searching, cells: [...cells].map(([k, n]) => [...k.split(',').map(Number), n]), rooms: rooms.slice(0, 80) };
  }
  tick() {
    const now = this.now();
    this.trim(now);
    for (const [key, r] of this.rooms) {
      r.hist = r.hist.filter((m) => now - m.ts < LIMITS.histAge);
      if (!r.members.size && !r.hist.length) this.rooms.delete(key);
    }
    this.store.trimChat(now - LIMITS.histAge);
    this.gTick(now);
    const st = this.stats(), sig = JSON.stringify(st);
    if (sig !== this.lastStats) { this.lastStats = sig; this.broadcast({ t: 'stats', ...st }); }
  }

  /* --------------------------------------------------------- feed jobs */
  /** Which sources are due: the most overdue first, at most `max`. Marks them as run. */
  due(schedule, max) {
    const now = this.now(), late = [];
    for (const [name, every] of Object.entries(schedule)) {
      const last = +(this.vol.run[name] || 0);
      if (now - last >= every) late.push([name, (now - last) / every]);
    }
    late.sort((a, b) => b[1] - a[1]);
    const pick = late.slice(0, max).map((x) => x[0]);
    for (const n of pick) this.vol.run[n] = now;
    return pick;
  }
  plan(schedule, max) { this.vol.lastrun = this.now(); return { due: this.due(schedule, max), keys: this.keys() }; }
  /** A visitor arrived: true if the feed job hasn't run for a while (cron late or not started yet), so run it now. */
  kick(staleMs = 70e3) {
    const now = this.now(), last = Math.max(this.vol.lastrun || 0, this.vol.lastkick || 0);
    if (now - last < staleMs) return false;
    this.vol.lastkick = now;
    return true;
  }
  /** Public health check: which sources ran when, and how many things are on the globe. No private data. */
  status() {
    const bySrc = {};
    for (const it of this.items.values()) bySrc[it.src] = (bySrc[it.src] || 0) + 1;
    return { lastRun: this.vol.lastrun || 0, people: this.stats().people, total: this.items.size, items: bySrc, sources: this.srclog(),
      saved: this.snapAt, storage: this.store.meter ? this.store.meter() : null };
  }
  /** A source failed: try it again in `delay` instead of waiting a full interval. */
  retrySoon(name, every, delay) { this.vol.run[name] = this.now() - every + delay; }
  keys() {
    const out = {};
    for (const k of ['TICKETMASTER_KEY', 'SEATGEEK_CLIENT_ID']) { const v = this.store.get('key:' + k); if (v) out[k] = v; }
    return out;
  }
  setIss(tle) { if (tle && tle.l1 && tle.l2) { this.vol.iss = { l1: String(tle.l1), l2: String(tle.l2) }; this.dirty = true; this.snapDirty = true; } }

  /* --------------------------------------------------------------- admin */
  admin(op, a = {}) {
    const now = this.now();
    switch (op) {
      case 'stats': {
        const bySrc = {};
        for (const it of this.items.values()) bySrc[it.src] = (bySrc[it.src] || 0) + 1;
        let bans = 0;
        for (const b of this.bans.values()) if (b.until > now) bans++;
        const st = this.stats();
        return { people: st.people, searching: st.searching, rooms: st.rooms.slice(0, 20), items: bySrc, total: this.items.size,
          inbox: this.store.inboxCount(), bans, sources: this.srclog(), banner: this.store.get('banner') || '', groups: this.groups.size,
          keys: { TICKETMASTER_KEY: !!this.store.get('key:TICKETMASTER_KEY'), SEATGEEK_CLIENT_ID: !!this.store.get('key:SEATGEEK_CLIENT_ID') } };
      }
      case 'inbox': return { rows: this.store.inboxList(150) };
      case 'inbox_del': this.store.inboxDel(+a.id); return { ok: true };
      case 'user_items': return { items: [...this.items.values()].filter((it) => it.src === 'drop' || it.src === 'space').sort((x, y) => y.ts - x.ts).slice(0, 300)
        .map((it) => ({ ...this.pub(it), dev: it.dev, reports: (this.itemReports.get(it.id) || new Map()).size })) };
      case 'reports': return { log: this.repLog.slice().reverse(), bans: [...this.bans.values()].filter((b) => b.until > now) };
      case 'remove': { const id = str(a.id, 90); if (!this.items.has(id)) return { ok: false }; this.remove([id]); return { ok: true }; }
      case 'ban': {
        const dev = str(a.dev, 40);
        if (!dev) return { ok: false };
        this.strike(dev, '', 'by admin');
        return { ok: true };
      }
      case 'unban': { const k = str(a.k, 50); this.bans.delete(k); this.store.delBan(k); return { ok: true }; }
      case 'banner': {
        const x = str(a.x, 200);
        this.store.set('banner', x);
        this.broadcast({ t: 'banner', x });
        return { ok: true, banner: x };
      }
      case 'keys': {
        for (const k of ['TICKETMASTER_KEY', 'SEATGEEK_CLIENT_ID']) {
          if (typeof a[k] !== 'string') continue;
          const v = a[k].trim().slice(0, 120);
          if (v) this.store.set('key:' + k, v); else this.store.del('key:' + k);
        }
        return { ok: true, keys: Object.fromEntries(['TICKETMASTER_KEY', 'SEATGEEK_CLIENT_ID'].map((k) => [k, !!this.store.get('key:' + k)])) };
      }
      case 'rerun': { const n = str(a.name, 30); delete this.vol.run[n]; return { ok: true }; }
      case 'groups': {
        const online = this.onlineDevs();
        return { groups: [...this.groups.values()].sort((x, y) => (y.last || 0) - (x.last || 0)).slice(0, 300).map((g) => ({ id: g.id, kind: g.kind, name: g.name,
          emoji: g.emoji, open: !!g.open, place: g.place, n: g.members.length, online: g.members.filter((m) => online.has(m.dev)).length, last: g.last,
          msgs: (this.gmsgs.get(g.id) || []).length })) };
      }
      case 'gdel': { const g = this.groups.get(str(a.id, 30)); if (!g) return { ok: false }; this.gdelete(g, 'removed by DRIP DROP'); return { ok: true }; }
      default: return { error: 'unknown op' };
    }
  }
  /** Slow down anyone guessing the admin key: after 8 wrong keys in 10 minutes, a network waits. */
  adminGate(ip, failed) {
    const now = this.now();
    this.gate = this.gate || new Map();
    const list = (this.gate.get(ip) || []).filter((t) => now - t < 10 * M);
    if (failed) list.push(now);
    this.gate.set(ip, list);
    return list.length < 8;
  }
}

/** In-memory storage with the same shape as the SQLite one (tests). */
export function memoryStore() {
  const items = new Map(), bans = new Map(), chat = new Map(), meta = new Map(), inbox = [], groups = new Map(), gmsg = new Map();
  const clone = (o) => JSON.parse(JSON.stringify(o));
  let seq = 0;
  const writes = { n: 0 }; // tests count these to keep the feed job cheap
  return {
    init() {}, items: (now) => [...items.values()].filter((i) => i.exp > now).map((i) => JSON.parse(JSON.stringify(i))),
    putItem: (it) => { items.set(it.id, JSON.parse(JSON.stringify(it))); writes.n++; }, delItems: (ids) => ids.forEach((i) => { items.delete(i); writes.n++; }),
    purgeFeed: () => { for (const k of [...items.keys()]) if (!/^(drop|space):/.test(k)) items.delete(k); },
    writes,
    bans: (now) => [...bans.values()].filter((b) => b.until > now), putBan: (b) => bans.set(b.k, { ...b }), delBan: (k) => bans.delete(k),
    chat: (since) => [...chat.values()].filter((m) => m.ts > since), putChat: (m) => chat.set(m.id, { ...m }),
    trimChat: (before) => { for (const [k, m] of chat) if (m.ts < before) chat.delete(k); },
    inboxAdd: (r) => { inbox.push({ id: ++seq, ...r }); if (inbox.length > 500) inbox.shift(); }, inboxList: (n) => inbox.slice(-n).reverse(),
    inboxDel: (id) => { const i = inbox.findIndex((r) => r.id === id); if (i >= 0) inbox.splice(i, 1); }, inboxCount: () => inbox.length,
    get: (k) => (meta.has(k) ? meta.get(k) : null), set: (k, v) => { meta.set(k, String(v)); writes.n++; }, del: (k) => meta.delete(k),
    groups: () => [...groups.values()].map(clone), putGroup: (g) => groups.set(g.id, clone(g)),
    delGroup: (id) => { groups.delete(id); for (const [k, m] of gmsg) if (m.gid === id) gmsg.delete(k); },
    gmsgs: (since) => [...gmsg.values()].filter((m) => m.ts > since).map(clone), putGmsg: (m) => gmsg.set(m.id, clone(m)),
    trimGmsgs: (before) => { for (const [k, m] of gmsg) if (m.ts < before) gmsg.delete(k); },
  };
}

Object.assign(HubCore.prototype, groupMethods);
