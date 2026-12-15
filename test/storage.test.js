// Cloudflare's free plan allows 100,000 rows written a day. The whole app went down on Dec 14, 2026 when the
// feed job used them up, so these tests run a full day of feed runs against real SQLite and count the writes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { makeEnv, sqlFor } from './shims/runtime.js';

register('./shims/loader.mjs', import.meta.url);
const W = await import('../src/index.js');

const NOW = 1797130000000, M = 6e4, H = 36e5;
let clock = NOW;
const realNow = Date.now;
Date.now = () => clock;
after(() => { Date.now = realNow; });

const post = (i, t) => ({ id: 'bluesky:p' + i, src: 'bluesky', kind: 'post', title: 'Post number ' + i + ' from the plaza tonight', text: 'x'.repeat(200), url: 'https://bsky.app/p/' + i,
  lat: 35.68 + (i % 50) * 0.5, lng: -105.94 + (i % 70), place: 'City ' + (i % 300), who: '@someone', start: t, end: null, exp: t + 3 * H, ts: t });
const quake = (i, t) => ({ id: 'usgs:q' + i, src: 'usgs', kind: 'quake', title: 'M 2.' + (i % 9) + ' earthquake', text: '', url: 'https://earthquake.usgs.gov/q' + i,
  lat: 10 + (i % 40), lng: 20 + (i % 90), place: 'Somewhere', who: 'USGS', start: t, end: null, exp: t + 24 * H, ts: t });

test('a full day of feed runs stays far under the free daily write limit, and the globe survives a restart', async () => {
  const db = new DatabaseSync(':memory:');
  const rt = makeEnv(W.Hub, db);
  const hub = () => rt.env.HUB.get(rt.env.HUB.idFromName('earth'));
  let n = 0;
  for (let min = 0; min < 1440; min++) {
    clock = NOW + min * M;
    await hub().plan({ usgs: 5 * M, eonet: 30 * M }, 2);
    const items = [];
    for (let k = 0; k < 15; k++) items.push(post(n++, clock));
    if (min % 5 === 0) for (let k = 0; k < 200; k++) items.push(quake(k + Math.floor(min / 60), NOW)); // mostly the same quakes again
    await hub().ingest(items, { bluesky: { at: clock, n: 15 } });
  }
  const st = await hub().health();
  assert.ok(st.total > 1500, 'the globe is full: ' + st.total);
  assert.ok(st.storage.w < 10000, 'rows written in a day: ' + st.storage.w);
  assert.equal(st.storage.fail, 0);
  console.log('rows written in a simulated day:', st.storage.w, 'read:', st.storage.r);
  assert.ok(st.saved > NOW + 1420 * M, 'a snapshot was saved in the last 20 minutes');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM feed").get().n, 0, 'outside items are not stored one row each');

  rt.restart();
  const back = await hub().health();
  assert.ok(back.total > 1500, 'after a restart the globe comes back from the snapshot: ' + back.total);
  assert.ok(back.lastRun > NOW + 1420 * M, 'and so does the feed job bookkeeping (as of the last snapshot)');
  rt.restart();
});

test('old per-row copies of outside items are cleared once; drops keep their own rows', async () => {
  const db = new DatabaseSync(':memory:');
  W.sqlStore(sqlFor(db)).init();
  const ins = db.prepare('INSERT INTO feed (id, exp, j) VALUES (?, ?, ?)');
  clock = NOW;
  for (let i = 0; i < 40; i++) { const it = post(i, NOW); ins.run(it.id, it.exp, JSON.stringify(it)); }
  const drop = { id: 'drop:abc', src: 'drop', kind: 'party', title: 'Rooftop show', text: '', url: '', lat: 35.7, lng: -105.9, place: 'Santa Fe', who: 'Neon Otter 12', start: NOW, end: null, exp: NOW + 24 * H, ts: NOW, u: NOW, dev: 'd1' };
  ins.run(drop.id, drop.exp, JSON.stringify(drop));
  db.prepare("INSERT INTO meta (k, v) VALUES ('lastrun', '1'), ('run:usgs', '1'), ('banner', 'hello')").run();
  const rt = makeEnv(W.Hub, db);
  const hub = () => rt.env.HUB.get(rt.env.HUB.idFromName('earth'));
  assert.equal((await hub().health()).total, 41, 'everything already on the globe is kept');
  await hub().ingest([post(99, NOW)], { bluesky: { at: NOW, n: 1 } });
  assert.deepEqual(db.prepare('SELECT id FROM feed').all().map((r) => r.id), ['drop:abc']);
  assert.deepEqual(db.prepare("SELECT k FROM meta WHERE k IN ('lastrun', 'run:usgs', 'banner')").all().map((r) => r.k), ['banner']);
  rt.restart();
  assert.equal((await hub().health()).total, 42, 'and it all comes back after a restart');
  rt.restart();
});

test('if storage refuses writes (daily limit reached), the app keeps running from memory', async () => {
  const db = new DatabaseSync(':memory:');
  const sql = sqlFor(db);
  let broken = false;
  const flaky = { exec: (q, ...b) => { if (broken && /^\s*(insert|delete|update)/i.test(q)) throw new Error('Exceeded allowed rows written in Durable Objects free tier.'); return sql.exec(q, ...b); } };
  const hubObj = new W.Hub({ storage: { sql: flaky } }, {});
  clock = NOW;
  hubObj.ingest([post(1, NOW)], {});
  broken = true;
  clock = NOW + 11 * M;
  const out = hubObj.ingest([post(2, clock), post(3, clock)], { bluesky: { at: clock, n: 2 } });
  assert.equal(out.total, 3);
  assert.equal(JSON.parse(hubObj.feed()).items.length, 3, 'the globe still shows everything');
  const st = hubObj.health();
  assert.ok(st.storage.fail > 0 && /Exceeded/.test(st.storage.err), 'and the status page says storage is refusing writes');
});

test('reads failing at startup do not take the hub down', () => {
  const dead = { exec: () => { throw new Error('storage unavailable'); } };
  const hubObj = new W.Hub({ storage: { sql: dead } }, {});
  assert.equal(JSON.parse(hubObj.feed()).items.length, 0);
  assert.ok(hubObj.health().storage.fail > 0);
});

test('all-time popularity: counts build up per area, ride along in the snapshot, and survive a restart', async () => {
  const db = new DatabaseSync(':memory:');
  const rt = makeEnv(W.Hub, db);
  const hub = () => rt.env.HUB.get(rt.env.HUB.idFromName('earth'));
  clock = NOW;
  const at = (i, lat, lng) => ({ ...post(i, clock), lat, lng });
  await hub().ingest([at(1, 35.69, -105.94), at(2, 35.7, -105.9), at(3, 48.86, 2.35)], {});
  await hub().ingest([at(1, 35.69, -105.94)], {}); // the same post again does not count twice
  let feed = JSON.parse(await hub().feed());
  assert.equal(feed.heat.since, NOW);
  assert.deepEqual(feed.heat.cells.slice(0, 2), [[36, -106, 2], [49, 2, 1]]);
  clock = NOW + 4 * H; // the posts have expired, the history has not
  await hub().ingest([at(4, 35.6, -106.1)], {});
  rt.restart();
  clock = NOW + 4 * H + M;
  feed = JSON.parse(await hub().feed());
  assert.deepEqual(feed.heat.cells[0], [36, -106, 3], 'history is still there after a restart');
  assert.equal(feed.heat.since, NOW);
  const st = await hub().health();
  assert.ok(st.storage.w < 40, 'and it cost only a handful of writes: ' + st.storage.w);
  rt.restart();
});
