import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HubCore, memoryStore, LIMITS } from '../src/hub.js';

const H = 36e5, M = 6e4;
function world(start = 1797130000000) {
  let t = start;
  const store = memoryStore();
  const hub = new HubCore({ store, now: () => t });
  hub.load();
  const people = [];
  const join = (opts = {}) => {
    const p = { got: [], closed: false };
    p.sock = { send: (o) => p.got.push(JSON.parse(JSON.stringify(o))), sendRaw: (s) => p.got.push(JSON.parse(s)), close: () => { p.closed = true; } };
    p.id = hub.connect(p.sock, { ip: opts.ip || 'ip-' + people.length, at: opts.at === undefined ? [35.69, -105.94] : opts.at, city: opts.city || 'Santa Fe', cc: 'US' });
    p.say = (d) => hub.message(p.id, d);
    p.last = (type) => [...p.got].reverse().find((m) => m.t === type);
    p.all = (type) => p.got.filter((m) => m.t === type);
    p.say({ t: 'hi', dev: opts.dev || 'dev-' + people.length, n: opts.n || 'Person ' + people.length, since: opts.since });
    people.push(p);
    return p;
  };
  return { hub, store, join, tick: (ms) => { t += ms; }, now: () => t };
}

test('hello gives an init with a coarse area and stats', () => {
  const w = world(), a = w.join();
  const init = a.last('init');
  assert.ok(init && init.id);
  assert.deepEqual(init.me.at, [35.5, -106], 'rounded to half a degree');
  assert.equal(init.stats.people, 1);
});

test('rooms: join, chat, history, filters and rate limits', () => {
  const w = world(), a = w.join(), b = w.join(), c = w.join();
  a.say({ t: 'join', key: 'c.tokyo' });
  b.say({ t: 'join', key: 'c.tokyo' });
  c.say({ t: 'join', key: 'c.paris' });
  a.say({ t: 'say', x: 'hello tokyo' });
  assert.equal(b.last('msg').x, 'hello tokyo');
  assert.equal(c.all('msg').length, 0, 'other rooms hear nothing');
  w.tick(100); a.say({ t: 'say', x: 'too fast' });
  assert.equal(a.last('err').x, 'Slow down a little.');
  w.tick(1000); a.say({ t: 'say', x: 'hello tokyo' });
  assert.equal(a.last('err').x, 'You just said that.');
  w.tick(1000); a.say({ t: 'say', x: 'add me on snap: me123' });
  assert.match(a.last('err').x, /socials/);
  w.tick(1000); a.say({ t: 'say', x: 'visit www.spam.com' });
  assert.match(a.last('err').x, /Links/);
  a.say({ t: 'join', key: 'bad room!' });
  assert.match(a.last('err').x, /doesn't exist/);
  const d = w.join();
  d.say({ t: 'join', key: 'c.tokyo' });
  assert.equal(d.last('room').hist.length, 1, 'newcomers see recent messages');
  assert.equal(d.last('room').n, 3);
  w.tick(31 * M); w.hub.tick();
  const e = w.join(); e.say({ t: 'join', key: 'c.tokyo' });
  assert.equal(e.last('room').hist.length, 0, 'messages fade after 30 minutes');
});

test('three different people reporting someone removes them; one person cannot do it alone', () => {
  const w = world();
  const bad = w.join({ ip: 'bad', dev: 'bad-dev' });
  const r1 = w.join({ ip: 'x1' }), r2 = w.join({ ip: 'x2' }), r3 = w.join({ ip: 'x3' });
  for (const p of [bad, r1, r2, r3]) p.say({ t: 'join', key: 'w' });
  r1.say({ t: 'report', who: bad.id });
  r1.say({ t: 'report', who: bad.id });
  assert.match(r1.last('err').x, /already/);
  r2.say({ t: 'report', who: bad.id });
  assert.equal(bad.closed, false);
  r3.say({ t: 'report', who: bad.id });
  assert.equal(bad.closed, true);
  assert.ok(bad.last('banned').until > w.now() + H);
  const back = w.join({ ip: 'other-net', dev: 'bad-dev' });
  assert.ok(back.last('banned'), 'the device stays out');
  assert.equal(back.all('init').length, 0);
  // the network ban is short: a different device on that network gets back in after 15 minutes
  w.tick(16 * M);
  const neighbour = w.join({ ip: 'bad', dev: 'neighbour' });
  assert.ok(neighbour.last('init'));
});

test('1-on-1: any, nearby within 100 miles, arcs, next, report blocks rematch', () => {
  const w = world();
  const a = w.join({ at: [35.69, -105.94] }), b = w.join({ at: [35.08, -106.65] }), far = w.join({ at: [35.68, 139.69] });
  far.say({ t: 'seek', mode: 'near' });
  a.say({ t: 'seek', mode: 'near' });
  assert.equal(far.all('paired').length, 0, 'Tokyo is not near Santa Fe');
  b.say({ t: 'seek', mode: 'any' });
  assert.equal(a.last('paired').partner.n, 'Person 1');
  assert.ok(a.last('paired').partner.d < 100);
  assert.ok(far.last('arc'), 'everyone sees an arc when two people meet');
  a.say({ t: 'psay', x: 'hey!' });
  assert.equal(b.last('pmsg').x, 'hey!');
  a.say({ t: 'next' });
  assert.equal(b.last('unpaired').why, 'next');
  b.say({ t: 'seek', mode: 'any' }); a.say({ t: 'seek', mode: 'any' });
  b.say({ t: 'preport' });
  assert.match(b.last('ok').x, /won't be matched/);
  a.say({ t: 'seek', mode: 'any' }); b.say({ t: 'seek', mode: 'any' });
  const pairsA = a.all('paired').length;
  far.say({ t: 'unseek' });
  assert.equal(a.all('paired').length, pairsA, 'reported pair is never matched again');
  const noArea = w.join({ at: null });
  noArea.say({ t: 'seek', mode: 'near' });
  assert.match(noArea.last('err').x, /area/);
});

test('drops: post, see it live, RSVP, limits, report to remove, delete own', () => {
  const w = world();
  const a = w.join({ dev: 'author' }), b = w.join({ dev: 'b' });
  a.say({ t: 'drop', x: 'Rooftop show at 9', k: 'music', at: [35.687, -105.938], link: 'tickets.example.com/x' });
  const ok = a.last('ok');
  assert.ok(ok && ok.id.startsWith('drop:'));
  const seen = b.last('items').items[0];
  assert.equal(seen.title, 'Rooftop show at 9');
  assert.equal(seen.place, 'Santa Fe');
  assert.equal(seen.url, 'https://tickets.example.com/x');
  assert.ok(seen.exp >= w.now() + 24 * H - 1);
  assert.equal(seen.dev, undefined, 'device ids never leave the server');
  assert.ok(JSON.parse(w.hub.feedJSON()).items.some((i) => i.id === ok.id));
  // posts about a place (restaurant, club, park, business, place) stay a week instead of a day
  const loc = w.join({ dev: 'local' });
  loc.say({ t: 'drop', x: 'Best tacos in town, cash only', k: 'restaurant', at: [35.66, -105.96], start: w.now() + 3 * H });
  assert.match(loc.last('ok').x, /7 days/);
  const spot = b.last('items').items[0];
  assert.equal(spot.kind, 'restaurant');
  assert.ok(spot.exp >= w.now() + 7 * 24 * H - 1 && spot.start <= w.now(), 'a week on the map, starting now');
  loc.say({ t: 'drop', x: 'Made up section falls back to event', k: 'nonsense', at: [35.66, -105.96] });
  assert.match(loc.last('err').x, /minute/);
  b.say({ t: 'going', id: ok.id });
  assert.equal(a.last('items').items[0].going, 1);
  a.say({ t: 'drop', x: 'another one', at: [35, -106] });
  assert.equal(a.last('err').x, 'One drop a minute.');
  w.tick(61e3); a.say({ t: 'drop', x: 'bad link', at: [35, -106], link: 'javascript:alert(1)' });
  assert.match(a.last('err').x, /link/);
  a.say({ t: 'drop', x: 'in my area', k: 'party' });
  const mine = a.last('ok');
  const it = w.hub.items.get(mine.id);
  assert.ok(Math.abs(it.lat - 35.5) < 0.1, 'no tap: placed in the rough area the network says');
  const noArea = w.join({ at: null, dev: 'nowhere' });
  noArea.say({ t: 'drop', x: 'where am i' });
  assert.match(noArea.last('err').x, /Tap the globe/);
  // the simple post (Dec 18 2026): a category, a public venue, and how long it glows
  const q = w.join({ dev: 'quick' });
  q.say({ t: 'drop', x: 'Live painting demo, come watch', k: 'art', at: [35.68354, -105.93388], venue: 'Acosta Strong Fine Art', dur: '1h' });
  assert.match(q.last('ok').x, /for an hour/);
  const d1 = w.hub.items.get(q.last('ok').id);
  assert.equal(d1.venue, 'Acosta Strong Fine Art');
  assert.ok(Math.abs(d1.lat - 35.6835) < 0.0002, 'a venue lands on the venue, not 100 m off');
  assert.ok(Math.abs(d1.exp - (w.now() + H)) < 1000, 'an hour');
  // still happening: a confirmation near the end keeps it on the map another hour, never past a day
  w.tick(50 * 6e4);
  b.say({ t: 'going', id: d1.id });
  assert.ok(d1.exp >= w.now() + H - 1000 && d1.conf === w.now() && d1.going === 1, 'another hour after a confirmation');
  w.tick(61e3);
  q.say({ t: 'drop', x: 'Tasting tonight', k: 'food', at: [35.68, -105.94], dur: 'today', until: w.now() + 30 * 24 * H, venue: 'Kill yourself' });
  const d2 = w.hub.items.get(q.last('ok').id);
  assert.ok(d2.exp <= w.now() + 24 * H && d2.venue === '', 'today is at most a day; a venue name with abuse in it is dropped');
  w.tick(61e3);
  q.say({ t: 'drop', x: 'Late set', k: 'music', at: [35.68, -105.94], dur: 'today', until: w.now() + 60e3 });
  assert.ok(w.hub.items.get(q.last('ok').id).exp >= w.now() + H - 1, 'and at least an hour');
  // three reports remove it and the author gets a timeout
  for (const ip of ['r1', 'r2', 'r3']) w.join({ ip, dev: 'rep-' + ip }).say({ t: 'ireport', id: ok.id });
  assert.equal(w.hub.items.has(ok.id), false);
  assert.ok(b.last('gone').ids.includes(ok.id));
  assert.ok(a.closed, 'author removed for a while');
  // delete own
  const c = w.join({ dev: 'c' });
  c.say({ t: 'drop', x: 'temporary', at: [40, -74] });
  const cid = c.last('ok').id;
  b.say({ t: 'del', id: cid });
  assert.ok(w.hub.items.has(cid), "can't delete someone else's");
  c.say({ t: 'del', id: cid });
  assert.equal(w.hub.items.has(cid), false);
});

test('drops: five live per device', () => {
  const w = world(), a = w.join({ dev: 'many' });
  for (let i = 0; i < 6; i++) { a.say({ t: 'drop', x: 'drop number ' + i, at: [10, 10 + i] }); w.tick(61e3); }
  assert.match(a.last('err').x, /5 live drops/);
});

test('spaces: list a creative space', () => {
  const w = world(), a = w.join({ dev: 'host' }), b = w.join();
  a.say({ t: 'space', name: 'Canyon Road Studio', k: 'studio', x: 'Sunny painting studio, easels included', price: '$25/hr', cap: 12, at: [35.68, -105.92], link: 'https://example.com/studio' });
  const s = b.last('items').items[0];
  assert.equal(s.src, 'space');
  assert.equal(s.kind, 'studio');
  assert.equal(s.price, '$25/hr');
  assert.equal(s.cap, 12);
  assert.ok(s.exp >= w.now() + 7 * 864e5 - 1);
  a.say({ t: 'space', name: 'Second', at: [35, -105] });
  assert.match(a.last('err').x, /10 minutes/);
});

test('contact goes to the inbox, a few per hour', () => {
  const w = world(), a = w.join();
  a.say({ t: 'contact', kind: 'legal', x: 'Please remove my post', email: 'me@example.com' });
  assert.equal(w.store.inboxCount(), 1);
  assert.equal(w.store.inboxList(5)[0].email, 'me@example.com');
  a.say({ t: 'contact', x: 'two two two' }); a.say({ t: 'contact', x: 'three three' }); a.say({ t: 'contact', x: 'four four four' });
  assert.equal(w.store.inboxCount(), 3);
  assert.match(a.last('err').x, /little while/);
});

test('feed: dedupe, updates, per-place cap, expiry, catch-up on hello', () => {
  const w = world(), now = w.now();
  const post = (i, place) => ({ id: 'bsky:' + i, src: 'bluesky', kind: 'post', title: 'post ' + i, text: '', lat: 1, lng: 1, place, start: now - i * 1000, exp: now + H, ts: now });
  const first = w.hub.ingest([post(1, 'A'), post(2, 'A')]);
  assert.equal(first.fresh, 2);
  assert.equal(w.hub.ingest([post(1, 'A')]).fresh, 0, 'same item again is ignored');
  const many = Array.from({ length: 40 }, (_, i) => post(100 + i, 'Busy'));
  w.hub.ingest(many);
  const busy = [...w.hub.items.values()].filter((i) => i.place === 'Busy');
  assert.equal(busy.length, LIMITS.perPlaceSocial, 'one city cannot flood the globe');
  const since = w.now();
  w.tick(5000);
  w.hub.ingest([{ id: 'usgs:1', src: 'usgs', kind: 'quake', title: 'M3', lat: 2, lng: 2, start: now, exp: now + 2 * H, ts: now }]);
  const late = w.join({ since });
  assert.deepEqual(late.last('items').items.map((i) => i.id), ['usgs:1'], 'a page that already has the feed only gets what is newer');
  w.tick(2 * H); w.hub.tick();
  assert.equal(w.hub.items.has('usgs:1'), false);
});

test('a visitor starts the feed job when the schedule is late, but not twice in a row', () => {
  const w = world();
  assert.equal(w.hub.kick(), true);
  assert.equal(w.hub.kick(), false);
  w.tick(80e3);
  w.hub.plan({ a: M }, 1); // the cron ran
  assert.equal(w.hub.kick(), false);
  w.tick(80e3);
  assert.equal(w.hub.kick(), true);
  const st = w.hub.status();
  assert.ok('lastRun' in st && 'sources' in st && !JSON.stringify(st).includes('dev-'));
});

test('scheduling: most overdue sources first, retry soon after a failure', () => {
  const w = world();
  const sched = { a: 5 * M, b: 30 * M, c: 60 * M };
  assert.deepEqual(w.hub.due(sched, 2).sort(), ['a', 'b']);
  assert.deepEqual(w.hub.due(sched, 2), ['c']);
  w.tick(6 * M);
  assert.deepEqual(w.hub.due(sched, 2), ['a']);
  w.hub.retrySoon('c', 60 * M, 5 * M);
  w.tick(5 * M);
  assert.ok(w.hub.due(sched, 3).includes('c'));
});

test('admin: stats, inbox, remove, ban/unban, banner, keys never returned', () => {
  const w = world(), a = w.join({ dev: 'troll' });
  a.say({ t: 'drop', x: 'spammy drop', at: [1, 1] });
  const id = a.last('ok').id;
  assert.equal(w.hub.admin('stats').items.drop, 1);
  assert.equal(w.hub.admin('user_items').items[0].dev, 'troll');
  assert.equal(w.hub.admin('remove', { id }).ok, true);
  w.hub.admin('ban', { dev: 'troll' });
  assert.ok(a.closed);
  const bans = w.hub.admin('reports').bans;
  assert.ok(bans.some((b) => b.k === 'd:troll'));
  w.hub.admin('unban', { k: 'd:troll' });
  assert.ok(w.join({ dev: 'troll', ip: 'new' }).last('init'));
  const viewer = w.join();
  w.hub.admin('banner', { x: 'Welcome to DRIP DROP!' });
  assert.equal(viewer.last('banner').x, 'Welcome to DRIP DROP!');
  assert.equal(w.join().last('init').banner, 'Welcome to DRIP DROP!');
  const k = w.hub.admin('keys', { TICKETMASTER_KEY: 'secret-key-123' });
  assert.equal(k.keys.TICKETMASTER_KEY, true);
  assert.ok(!JSON.stringify(w.hub.admin('stats')).includes('secret-key-123'));
  assert.equal(w.hub.keys().TICKETMASTER_KEY, 'secret-key-123');
  for (let i = 0; i < 7; i++) assert.equal(w.hub.adminGate('ip', true), true);
  assert.equal(w.hub.adminGate('ip', true), false, 'eighth wrong key locks that network out');
  assert.equal(w.hub.adminGate('ip', false), false);
  w.tick(11 * M);
  assert.equal(w.hub.adminGate('ip', false), true);
});

test('everything survives a restart', () => {
  const w = world(), a = w.join();
  a.say({ t: 'join', key: 'c.berlin' });
  a.say({ t: 'say', x: 'still here?' });
  a.say({ t: 'drop', x: 'persisted drop', at: [52.5, 13.4] });
  const b = w.join({ dev: 'gone', ip: 'g' });
  w.hub.admin('ban', { dev: 'gone' });
  const again = new HubCore({ store: w.store, now: w.now });
  again.load();
  assert.ok([...again.items.values()].some((i) => i.title === 'persisted drop'));
  assert.equal(again.rooms.get('c.berlin').hist[0].x, 'still here?');
  assert.ok(again.bans.get('d:gone').until > w.now());
  assert.ok(b.closed);
});
