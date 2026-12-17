// Runs the real Worker entry (src/index.js) in Node with a simulated Workers runtime and real SQLite.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { makeEnv } from './shims/runtime.js';

register('./shims/loader.mjs', import.meta.url);
const W = await import('../src/index.js');
const worker = W.default;

const NOW = 1797130000000;
let clock = NOW;
const realNow = Date.now;
Date.now = () => clock;
after(() => { Date.now = realNow; });

const fx = (f) => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const ROUTES = [
  ['api.bsky.app', () => fx('bluesky.json')], ['/api/v1/timelines/tag/', () => fx('mastodon.json')], ['earthquake.usgs.gov', () => fx('usgs.json')],
  ['eonet.gsfc.nasa.gov', () => fx('eonet.json')], ['gdacs.org', () => fx('gdacs.xml')], ['thespacedevs.com', () => fx('launches.json')],
  ['data.cityofnewyork.us', () => fx('nyc.json')], ['query.wikidata.org', () => fx('wikidata.json')], ['celestrak.org', () => fx('tle.txt')],
  ['acostastrong.com', () => fx('acosta.json')],
];
const calls = [];
globalThis.fetch = async (url) => {
  url = String(url);
  calls.push(url);
  const r = ROUTES.find(([k]) => url.includes(k));
  if (!r) return new Response('not found', { status: 404 });
  return new Response(r[1](), { status: 200 });
};

const db = new DatabaseSync(':memory:');
const rt = makeEnv(W.Hub, db, { ADMIN_KEY: 'test-admin-key-0123456789' });
after(() => rt.restart());
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const req = (path, init) => new Request('https://dripdrop.test' + path, init);

async function minuteRuns(n) {
  for (let i = 0; i < n; i++) {
    clock = NOW + i * 6e4;
    await worker.scheduled({ scheduledTime: clock }, rt.env, ctx);
    await Promise.all(pending.splice(0));
  }
  clock = NOW;
}

test('the cron fills the map with art: public posts and the gallery\'s new artwork', async () => {
  await minuteRuns(6);
  const res = await worker.fetch(req('/feed.json'), rt.env, ctx);
  assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
  const feed = await res.json();
  const srcs = new Set(feed.items.map((i) => i.src));
  assert.deepEqual([...srcs].sort(), ['acosta', 'bluesky', 'mastodon']);
  const art = feed.items.find((i) => i.id === 'acosta:99111');
  assert.ok(art.img && art.price === '$2,800' && art.who === 'Blair Robbins', 'artwork carries its photo, price and artist');
  assert.ok(!calls.some((u) => /usgs|eonet|gdacs|spacedevs|cityofnewyork|wikidata|celestrak/.test(u)), 'earthquakes, storms, launches and the rest are not fetched');
  assert.ok(!calls.some((u) => u.includes('ticketmaster') || u.includes('seatgeek')), 'keyed sources stay off without keys');
});

test('a WebSocket visitor gets init, live items, chat and drops', async () => {
  const r = req('/live', { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': '203.0.113.9', Origin: 'https://dripdrop.test' } });
  Object.defineProperty(r, 'cf', { value: { city: 'São Paulo', latitude: '-23.55', longitude: '-46.63', country: 'BR' } });
  const res = await worker.fetch(r, rt.env, ctx);
  assert.equal(res.status, 101);
  const ws = res.webSocket, got = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  ws.send(JSON.stringify({ t: 'hi', dev: 'tester-1', n: 'Tester', since: NOW - 1 }));
  const init = got.find((m) => m.t === 'init');
  assert.equal(init.me.city, 'São Paulo', 'non-ASCII city names survive the trip');
  assert.deepEqual(init.me.at, [-23.5, -46.5]);
  assert.ok(got.some((m) => m.t === 'items'), 'catches up on items newer than its feed');
  ws.send(JSON.stringify({ t: 'join', key: 'c.sao-paulo' }));
  ws.send(JSON.stringify({ t: 'say', x: 'oi from the test' }));
  assert.equal(got.filter((m) => m.t === 'msg').pop().x, 'oi from the test');
  ws.send(JSON.stringify({ t: 'drop', x: 'Samba in the square tonight', k: 'music' }));
  assert.ok(got.find((m) => m.t === 'ok' && m.id), 'drop accepted (placed in the network area)');
  ws.send('not json');
  ws.send(JSON.stringify({ t: 'nonsense' }));
  ws.close(1000, 'bye');
});

test('websockets from other sites are refused; old DRIP DROP World pages are told to refresh', async () => {
  const bad = await worker.fetch(req('/live', { headers: { Upgrade: 'websocket', Origin: 'https://evil.example' } }), rt.env, ctx);
  assert.equal(bad.status, 403);
  const plain = await worker.fetch(req('/live'), rt.env, ctx);
  assert.equal(plain.status, 426);
  const old = await worker.fetch(req('/ws', { headers: { Upgrade: 'websocket' } }), rt.env, ctx);
  assert.equal(old.status, 101);
});

test('admin API: right key works, wrong keys are throttled', async () => {
  const post = (body, ip = '198.51.100.1') => worker.fetch(req('/admin/api', { method: 'POST', headers: { 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }), rt.env, ctx);
  const ok = await post({ key: 'test-admin-key-0123456789', op: 'stats' });
  assert.equal(ok.status, 200);
  const st = await ok.json();
  assert.ok(st.total > 5 && st.items.drop === 1);
  assert.ok(st.sources.acosta && st.sources.acosta.n >= 1, 'source log is visible');
  const banner = await (await post({ key: 'test-admin-key-0123456789', op: 'banner', args: { x: 'Hello world' } })).json();
  assert.equal(banner.banner, 'Hello world');
  for (let i = 0; i < 8; i++) assert.equal((await post({ key: 'wrong-wrong-wrong-wrong', op: 'stats' }, '192.0.2.7')).status, 403);
  assert.equal((await post({ key: 'test-admin-key-0123456789', op: 'stats' }, '192.0.2.7')).status, 429, 'locked out after 8 wrong keys');
  assert.equal((await worker.fetch(req('/admin/api'), rt.env, ctx)).status, 405);
});

test('status page and the visitor kick', async () => {
  const st = await (await worker.fetch(req('/status.json'), rt.env, ctx)).json();
  assert.ok(st.total > 5 && st.sources.bluesky);
  clock = NOW + 3600e3; // an hour with no cron: the next visitor starts the job
  const before = calls.length;
  await worker.fetch(req('/feed.json'), rt.env, ctx);
  await Promise.all(pending.splice(0));
  assert.ok(calls.length > before, 'feed job ran because the schedule was late');
  const again = calls.length;
  await worker.fetch(req('/feed.json'), rt.env, ctx);
  await Promise.all(pending.splice(0));
  assert.equal(calls.length, again, 'not twice within a minute');
  clock = NOW;
});

test('static files fall through to assets', async () => {
  assert.equal(await (await worker.fetch(req('/terms.html'), rt.env, ctx)).text(), 'asset /terms.html');
});

async function socket(dev, ip, n) {
  const r = req('/live', { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip } });
  const res = await worker.fetch(r, rt.env, ctx);
  const ws = res.webSocket, got = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  ws.send(JSON.stringify({ t: 'hi', dev, n }));
  return { ws, got, send: (o) => ws.send(JSON.stringify(o)), last: (t) => [...got].reverse().find((m) => m.t === t) };
}
let groupId = '';
test('groups work through the real Worker and SQLite', async () => {
  const a = await socket('g-ana', '198.51.100.20', 'Ana'), b = await socket('g-ben', '198.51.100.21', 'Ben');
  a.send({ t: 'gnew', name: 'Plaza Crew', emoji: '🎨' });
  groupId = a.last('gnew_ok').id;
  const code = a.last('groups').list[0].code;
  b.send({ t: 'gjoin', code });
  b.send({ t: 'gsay', id: groupId, x: 'see you at the plaza' });
  assert.equal(a.last('gmsg').m.x, 'see you at the plaza');
  a.ws.close(); b.ws.close();
});

test('the world survives a restart (deploys restart the Hub)', async () => {
  rt.restart();
  W.default; // same worker module, fresh Hub instance on the same database
  const feed = JSON.parse(await rt.env.HUB.get(rt.env.HUB.idFromName('earth')).feed());
  assert.ok(feed.items.some((i) => i.title === 'Samba in the square tonight'));
  assert.ok(feed.items.length > 5);
  const back = await socket('g-ana', '198.51.100.20', 'Ana');
  const g = back.last('groups').list.find((x) => x.id === groupId);
  assert.ok(g && g.n === 2, 'the group and its members are still there');
  back.send({ t: 'gopen', id: groupId });
  assert.ok(back.last('ghist').msgs.some((m) => m.x === 'see you at the plaza'), 'and its messages');
  back.ws.close();
});
