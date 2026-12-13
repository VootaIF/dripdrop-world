// The live world: one instance holds every open globe. Plain JS (no Cloudflare imports) so it can be
// tested anywhere; src/index.js wraps it in a Durable Object.
//
// Client -> server: hi {n, at, c, dev} · join {key} · leave · say {x} · drop {x, k, at, place} ·
//   seek {mode} · unseek · psay {x} · type · next · report · block {who}
// Server -> client: init {id, items, stats} · items {items} · gone {ids} · stats {...} · room {key, n, hist} ·
//   rcount {key, n} · msg {key, id, from, n, x, ts} · paired {partner} · pmsg {x, ts} · ptype · unpaired {why} ·
//   banned · err {x}
const H = 36e5, M = 6e4;
const BLOCKED_TEXT = /https?:|www\.|\.(com|net|org|io|gg|me|ly)\b|@\w{2,}|(\d[\s().-]?){7,}/i;
const ROOM = /^(w|c\.[a-z0-9-]{1,40}|g\.-?\d{1,3}_-?\d{1,3})$/;
const CATS = ['event', 'music', 'art', 'food', 'party', 'hang'];
const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const okAt = (a) => Array.isArray(a) && a.length === 2 && a.every((x) => typeof x === 'number' && isFinite(x)) && Math.abs(a[0]) <= 90 && Math.abs(a[1]) <= 180;
const half = (a) => [Math.round(a[0] * 2) / 2, Math.round(a[1] * 2) / 2];
const miles = (a, b) => { const r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 7917.6 * Math.asin(Math.sqrt(x)); };

export class HubCore {
  constructor({ store, now = () => Date.now() }) {
    this.store = store; this.now = now;
    this.clients = new Map(); this.rooms = new Map(); this.items = new Map(); this.queue = [];
    this.bans = new Map(); this.reports = new Map(); this.noPair = new Set(); this.seq = 0; this.lastStats = ''; this.claims = new Map();
  }
  load() {
    this.store.init();
    const now = this.now();
    for (const it of this.store.all(now)) this.items.set(it.id, it);
    for (const b of this.store.bans(now)) this.bans.set(b.dev, b.until);
  }
  connect(sock) {
    const id = 'c' + (++this.seq).toString(36) + Math.random().toString(36).slice(2, 6);
    this.clients.set(id, { id, sock, n: 'Someone', at: null, c: '', dev: '', room: null, mode: null, seekT: 0, partner: null, last: 0, dropT: 0, ok: false });
    return id;
  }
  send(c, o) { try { c.sock.send(o); } catch (e) { /* closed */ } }
  each(fn) { for (const c of this.clients.values()) if (c.ok) fn(c); }
  banned(dev) { const u = dev && this.bans.get(dev); return !!(u && u > this.now()); }

  message(id, d) {
    const c = this.clients.get(id), now = this.now();
    if (!c || !d || typeof d.t !== 'string') return;
    if (d.t !== 'hi' && !c.ok) return;
    const slow = (ms) => { if (now - c.last < ms) { this.send(c, { t: 'err', x: 'Slow down a little.' }); return true; } c.last = now; return false; };
    switch (d.t) {
      case 'hi': {
        c.n = str(d.n, 24) || 'Someone'; c.at = okAt(d.at) ? half(d.at) : null; c.c = str(d.c, 40); c.dev = c.dev || str(d.dev, 40);
        if (this.banned(c.dev)) { this.send(c, { t: 'banned' }); c.sock.close(); return; }
        if (!c.ok) { c.ok = true; this.send(c, { t: 'init', id, items: this.snapshot(), stats: this.stats() }); }
        return;
      }
      case 'join': {
        const key = str(d.key, 48);
        if (!ROOM.test(key)) return this.send(c, { t: 'err', x: 'That room name doesn’t work.' });
        this.leaveRoom(c);
        const r = this.rooms.get(key) || { members: new Set(), hist: [] };
        this.rooms.set(key, r); r.members.add(c.id); c.room = key;
        r.hist = r.hist.filter((m) => now - m.ts < 30 * M);
        this.send(c, { t: 'room', key, n: r.members.size, hist: r.hist });
        this.roomCount(key);
        return;
      }
      case 'leave': return this.leaveRoom(c);
      case 'say': {
        const r = c.room && this.rooms.get(c.room), x = str(d.x, 240);
        if (!r || !x || slow(600)) return;
        if (BLOCKED_TEXT.test(x)) return this.send(c, { t: 'err', x: 'Links, handles and phone numbers stay out of drip drop.' });
        const m = { key: c.room, id: id + now.toString(36), from: id, n: c.n, x, ts: now };
        r.hist.push(m); if (r.hist.length > 30) r.hist.shift();
        for (const mid of r.members) { const o = this.clients.get(mid); if (o) this.send(o, { t: 'msg', ...m }); }
        return;
      }
      case 'drop': {
        const x = str(d.x, 120);
        if (!x || !okAt(d.at)) return;
        if (now - c.dropT < 60 * 1000) return this.send(c, { t: 'err', x: 'One drop a minute.' });
        if (BLOCKED_TEXT.test(x)) return this.send(c, { t: 'err', x: 'Links, handles and phone numbers stay out of drops.' });
        const mine = [...this.items.values()].filter((it) => it.src === 'drop' && it.dev === c.dev && c.dev);
        if (mine.length >= 5) return this.send(c, { t: 'err', x: 'You have 5 live drops. Let one expire first.' });
        c.dropT = now;
        this.ingest([{ id: 'drop:' + id + now.toString(36), src: 'drop', kind: 'drop', k: CATS.includes(d.k) ? d.k : 'event', title: x, text: '', url: '',
          lat: +d.at[0].toFixed(3), lng: +d.at[1].toFixed(3), place: str(d.place, 60), who: c.n, start: now, end: null, exp: now + 24 * H, ts: now, dev: c.dev }]);
        return;
      }
      case 'seek': {
        this.unpair(c, 'left');
        c.mode = d.mode === 'near' ? 'near' : 'any'; c.seekT = now;
        if (c.mode === 'near' && !c.at) { c.mode = null; return this.send(c, { t: 'err', x: 'Set your city first.' }); }
        if (!this.queue.includes(c.id)) this.queue.push(c.id);
        return this.match();
      }
      case 'unseek': c.mode = null; this.queue = this.queue.filter((q) => q !== c.id); return;
      case 'psay': {
        const p = c.partner && this.clients.get(c.partner), x = str(d.x, 240);
        if (!p || !x || slow(500)) return;
        if (BLOCKED_TEXT.test(x)) return this.send(c, { t: 'err', x: 'Links, handles and phone numbers stay out of drip drop.' });
        return this.send(p, { t: 'pmsg', x, ts: now });
      }
      case 'type': { const p = c.partner && this.clients.get(c.partner); if (p) this.send(p, { t: 'ptype' }); return; }
      case 'next': return this.unpair(c, 'next');
      case 'report': {
        const p = c.partner && this.clients.get(c.partner);
        if (!p) return;
        this.noPair.add(c.dev + '|' + p.dev); this.noPair.add(p.dev + '|' + c.dev);
        if (p.dev && c.dev) {
          const set = this.reports.get(p.dev) || new Map();
          set.set(c.dev, now); this.reports.set(p.dev, set);
          for (const [k, t] of set) if (now - t > 24 * H) set.delete(k);
          if (set.size >= 3) { const until = now + 24 * H; this.bans.set(p.dev, until); this.store.ban(p.dev, until); this.unpair(c, 'left'); this.send(p, { t: 'banned' }); p.sock.close(); return; }
        }
        return this.unpair(c, 'left');
      }
      case 'block': { const o = this.clients.get(str(d.who, 40)); if (o && o.dev && c.dev) { this.noPair.add(c.dev + '|' + o.dev); this.noPair.add(o.dev + '|' + c.dev); } return; }
      default: return;
    }
  }
  close(id) {
    const c = this.clients.get(id);
    if (!c) return;
    this.leaveRoom(c); this.unpair(c, 'left');
    this.queue = this.queue.filter((q) => q !== id);
    this.clients.delete(id);
  }
  leaveRoom(c) {
    const key = c.room, r = key && this.rooms.get(key);
    c.room = null;
    if (!r) return;
    r.members.delete(c.id);
    if (!r.members.size && !r.hist.length) this.rooms.delete(key);
    this.roomCount(key);
  }
  roomCount(key) { const r = this.rooms.get(key); if (!r) return; for (const mid of r.members) { const o = this.clients.get(mid); if (o) this.send(o, { t: 'rcount', key, n: r.members.size }); } }
  compat(a, b) {
    if (a.dev && a.dev === b.dev) return false;
    if (this.noPair.has(a.dev + '|' + b.dev)) return false;
    if (a.mode === 'near' || b.mode === 'near') return !!(a.at && b.at && miles(a.at, b.at) <= 150);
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
    this.queue = this.queue.filter((id) => !used.has(id) && this.clients.has(id));
  }
  pair(a, b) {
    a.partner = b.id; b.partner = a.id; a.mode = b.mode = null;
    const d = a.at && b.at ? Math.round(miles(a.at, b.at)) : null;
    this.send(a, { t: 'paired', partner: { n: b.n, c: b.c, d } });
    this.send(b, { t: 'paired', partner: { n: a.n, c: a.c, d } });
  }
  unpair(c, why) {
    const p = c.partner && this.clients.get(c.partner);
    c.partner = null;
    if (p && p.partner === c.id) { p.partner = null; this.send(p, { t: 'unpaired', why }); }
  }

  pub(it) { const { dev, ...rest } = it; return rest; }
  ingest(list) {
    const now = this.now(), fresh = [];
    for (const it of Array.isArray(list) ? list : []) {
      if (!it || !it.id || !(it.exp > now)) continue;
      const old = this.items.get(it.id);
      if (old && old.title === it.title && old.start === it.start && old.exp === it.exp) continue;
      this.items.set(it.id, old ? { ...it, ts: old.ts } : it);
      this.store.put(it);
      if (!old) fresh.push(it);
    }
    this.trim(now);
    if (fresh.length) this.each((c) => this.send(c, { t: 'items', items: fresh.map((it) => this.pub(it)) }));
    return { fresh: fresh.length, total: this.items.size };
  }
  trim(now) {
    const gone = [];
    for (const [id, it] of this.items) if (it.exp <= now) { this.items.delete(id); gone.push(id); }
    if (this.items.size > 5000) {
      const extra = [...this.items.values()].filter((it) => it.src !== 'drop').sort((a, b) => a.ts - b.ts).slice(0, this.items.size - 5000);
      for (const it of extra) { this.items.delete(it.id); gone.push(it.id); }
    }
    if (gone.length) { this.store.del(gone); this.each((c) => this.send(c, { t: 'gone', ids: gone })); }
  }
  snapshot() {
    const now = this.now();
    const rank = (it) => (it.src === 'drop' ? -1e15 : 0) + Math.abs((it.start || it.ts) - now);
    return [...this.items.values()].filter((it) => it.exp > now).sort((a, b) => rank(a) - rank(b)).slice(0, 2500).map((it) => this.pub(it));
  }
  stats() {
    const cells = new Map(), rooms = [];
    let people = 0;
    for (const c of this.clients.values()) {
      if (!c.ok) continue;
      people++;
      if (c.at) { const k = c.at.join(','); cells.set(k, (cells.get(k) || 0) + 1); }
    }
    for (const [key, r] of this.rooms) if (r.members.size) rooms.push([key, r.members.size]);
    return { people, cells: [...cells].map(([k, n]) => [...k.split(',').map(Number), n]), rooms };
  }
  hot() {
    const st = this.stats(), out = st.cells.map(([lat, lng, n]) => ({ lat, lng, w: n }));
    for (const it of this.items.values()) if (it.src === 'drop') out.push({ lat: it.lat, lng: it.lng, w: 3 });
    return out.sort((a, b) => b.w - a.w).slice(0, 30);
  }
  tick() {
    const now = this.now();
    this.trim(now);
    for (const [key, r] of this.rooms) { r.hist = r.hist.filter((m) => now - m.ts < 30 * M); if (!r.members.size && !r.hist.length) this.rooms.delete(key); }
    const st = this.stats(), sig = JSON.stringify(st);
    if (sig !== this.lastStats) { this.lastStats = sig; this.each((c) => this.send(c, { t: 'stats', ...st })); }
  }
  /** At most one run of `name` every `everyMs` (feed jobs), remembered across restarts. */
  claim(name, everyMs) {
    const now = this.now(), last = +(this.store.get('claim:' + name) || 0);
    if (now - last < everyMs) return false;
    this.store.set('claim:' + name, now);
    return true;
  }
}

export function memoryStore() {
  const items = new Map(), bans = new Map(), meta = new Map();
  return {
    init() {}, all: (now) => [...items.values()].filter((i) => i.exp > now), put: (it) => items.set(it.id, it), del: (ids) => ids.forEach((i) => items.delete(i)),
    bans: (now) => [...bans].filter(([, u]) => u > now).map(([dev, until]) => ({ dev, until })), ban: (d, u) => bans.set(d, u), get: (k) => meta.get(k), set: (k, v) => meta.set(k, v),
  };
}
