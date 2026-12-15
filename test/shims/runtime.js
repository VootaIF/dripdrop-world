// Just enough of the Workers runtime to run src/index.js in Node: WebSocketPair, 101 responses,
// Durable Object SQLite storage (backed by node:sqlite), and a Hub namespace with RPC-style calls.
import { DatabaseSync } from 'node:sqlite';

class FakeSocket {
  constructor() { this.listeners = {}; this.peer = null; this.open = true; }
  accept() { this.accepted = true; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  send(data) { if (!this.open) throw new Error('socket closed'); this.peer.emit('message', { data }); }
  close(code, reason) {
    if (!this.open) return;
    this.open = false; this.peer.open = false;
    this.peer.emit('close', { code, reason }); this.emit('close', { code, reason });
  }
  emit(t, e) { for (const fn of this.listeners[t] || []) fn(e); }
}
globalThis.WebSocketPair = class { constructor() { const a = new FakeSocket(), b = new FakeSocket(); a.peer = b; b.peer = a; this[0] = a; this[1] = b; } };

const Real = globalThis.Response;
globalThis.Response = class extends Real {
  constructor(body, init = {}) {
    if (init && init.status === 101) {
      super(null, { ...init, status: 200 });
      Object.defineProperty(this, 'status', { value: 101 });
      Object.defineProperty(this, 'webSocket', { value: init.webSocket });
    } else super(body, init);
  }
};

export function sqlFor(db) {
  return {
    exec(q, ...binds) {
      const st = db.prepare(q);
      const sel = /^\s*select/i.test(q);
      const rows = sel ? st.all(...binds) : [];
      const changes = sel ? 0 : Number(st.run(...binds).changes) || 0;
      return {
        rowsRead: rows.length, rowsWritten: /^\s*(insert|delete|update)/i.test(q) ? changes : 0,
        toArray: () => rows,
        one: () => { if (rows.length !== 1) throw new Error('one() got ' + rows.length + ' rows'); return rows[0]; },
        [Symbol.iterator]: () => rows[Symbol.iterator](),
      };
    },
  };
}

export function makeEnv(Hub, db = new DatabaseSync(':memory:'), extra = {}) {
  const live = new Map();
  const env = { ASSETS: { fetch: async (req) => new Real('asset ' + new URL(req.url).pathname) }, ...extra };
  env.HUB = {
    idFromName: (n) => 'id:' + n,
    get(id) {
      if (!live.has(id)) live.set(id, new Hub({ storage: { sql: sqlFor(db) } }, env));
      const obj = live.get(id);
      // Every call goes through structured clone and comes back as a promise, like Durable Object RPC.
      return new Proxy({}, {
        get: (_, k) => (k === 'fetch'
          ? async (r) => obj.fetch(r) // stub.fetch() is a request, not RPC
          : async (...args) => structuredClone(await obj[k](...args.map((a) => structuredClone(a))))),
      });
    },
  };
  return { env, live, db, restart: () => { for (const o of live.values()) if (o.timer) clearInterval(o.timer); live.clear(); } };
}
