import test from 'node:test';
import assert from 'node:assert';
import { HubCore, memoryStore } from '../src/hub.js';

function world() {
  let t = Date.parse('2026-12-13T01:00:00Z');
  const hub = new HubCore({ store: memoryStore(), now: () => t });
  hub.load();
  const mk = (n, at, dev) => { const box = []; const id = hub.connect({ send: (o) => box.push(o), close: () => box.push({ t: 'closed' }) }); hub.message(id, { t: 'hi', n, at, c: 'X', dev }); return { id, box, last: (k) => box.filter((m) => m.t === k).pop(), say: (d) => hub.message(id, d) }; };
  return { hub, mk, adv: (ms) => { t += ms; } };
}
test('hello gets the feed and stats', () => {
  const { hub, mk } = world();
  hub.ingest([{ id: 'a', src: 'usgs', kind: 'quake', title: 'M5', lat: 1, lng: 2, exp: Date.parse('2026-12-14T00:00:00Z'), ts: 1 }]);
  const a = mk('Teal Otter', [35.7, -105.9], 'd1');
  const init = a.last('init');
  assert.strictEqual(init.items.length, 1); assert.strictEqual(init.stats.people, 1); assert.deepStrictEqual(init.stats.cells[0], [35.5, -106, 1]);
});
test('place rooms: join, history for late joiners, filtered links', () => {
  const { mk, adv } = world();
  const a = mk('A', null, 'd1'), b = mk('B', null, 'd2');
  a.say({ t: 'join', key: 'c.tokyo' }); a.say({ t: 'say', x: 'anyone up late?' }); adv(1000);
  a.say({ t: 'say', x: 'see www.spam.com' });
  assert.match(a.last('err').x, /Links/);
  b.say({ t: 'join', key: 'c.tokyo' });
  const r = b.last('room');
  assert.strictEqual(r.n, 2); assert.deepStrictEqual(r.hist.map((m) => m.x), ['anyone up late?']);
  adv(1000); b.say({ t: 'say', x: 'yes!' });
  assert.strictEqual(a.last('msg').x, 'yes!'); assert.strictEqual(a.last('rcount').n, 2);
  b.say({ t: 'join', key: 'BAD KEY' }); assert.match(b.last('err').x, /room/);
});
test('1-on-1: nearby respects distance, pairs, relays, next', () => {
  const { mk } = world();
  const sf = mk('SF', [35.7, -105.9], 'd1'), abq = mk('ABQ', [35.1, -106.6], 'd2'), ny = mk('NY', [40.7, -74], 'd3');
  ny.say({ t: 'seek', mode: 'any' }); sf.say({ t: 'seek', mode: 'near' });
  assert.strictEqual(sf.last('paired'), undefined, 'NY is too far for nearby');
  abq.say({ t: 'seek', mode: 'near' });
  assert.strictEqual(sf.last('paired').partner.n, 'ABQ'); assert.ok(sf.last('paired').partner.d < 100);
  sf.say({ t: 'psay', x: 'hey neighbor' }); assert.strictEqual(abq.last('pmsg').x, 'hey neighbor');
  abq.say({ t: 'type' }); assert.ok(sf.last('ptype'));
  sf.say({ t: 'next' }); assert.strictEqual(abq.last('unpaired').why, 'next');
});
test('three reports ban a device for a day', () => {
  const { mk, adv } = world();
  const bad = mk('Bad', null, 'evil');
  for (const dev of ['r1', 'r2', 'r3']) {
    const r = mk('R', null, dev); r.say({ t: 'seek', mode: 'any' }); bad.say({ t: 'seek', mode: 'any' });
    assert.ok(r.last('paired'), 'paired with ' + dev); r.say({ t: 'report' }); adv(1000);
  }
  assert.ok(bad.box.some((m) => m.t === 'banned'));
  const again = mk('Bad again', null, 'evil'); assert.ok(again.box.some((m) => m.t === 'banned'));
});
test('drops are stored for 24h and pushed to everyone; ingest pushes only new items; expiry sends gone', () => {
  const { hub, mk, adv } = world();
  const a = mk('A', [35.7, -105.9], 'd1'), b = mk('B', null, 'd2');
  a.say({ t: 'drop', x: 'Farolitos on Canyon Road', k: 'art', at: [35.68, -105.92], place: 'Santa Fe' });
  const got = b.last('items').items[0];
  assert.strictEqual(got.src, 'drop'); assert.strictEqual(got.dev, undefined, 'device id never leaves the server');
  a.say({ t: 'drop', x: 'again', k: 'art', at: [35.68, -105.92] }); assert.match(a.last('err').x, /minute/);
  const n = b.box.filter((m) => m.t === 'items').length;
  hub.ingest([{ id: got.id, ...got }]); assert.strictEqual(b.box.filter((m) => m.t === 'items').length, n, 'unchanged item not re-sent');
  adv(25 * 36e5); hub.tick();
  assert.deepStrictEqual(b.last('gone').ids, [got.id]);
});
test('claims space out feed runs', () => {
  const { hub, adv } = world();
  assert.strictEqual(hub.claim('ingest', 48e4), true); assert.strictEqual(hub.claim('ingest', 48e4), false); adv(5e5); assert.strictEqual(hub.claim('ingest', 48e4), true);
});
