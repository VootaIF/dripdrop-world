import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HubCore, memoryStore } from '../src/hub.js';
import { GROUP_LIMITS } from '../src/groups.js';

const H = 36e5, D = 864e5;
function world(start = 1797130000000) {
  let t = start;
  const store = memoryStore();
  const hub = new HubCore({ store, now: () => t });
  hub.load();
  let k = 0;
  const join = (opts = {}) => {
    const p = { got: [], closed: false, n: opts.n || 'Person ' + k, dev: opts.dev || 'dev-' + k };
    p.sock = { send: (o) => p.got.push(JSON.parse(JSON.stringify(o))), sendRaw: (s) => p.got.push(JSON.parse(s)), close: () => { p.closed = true; } };
    p.id = hub.connect(p.sock, { ip: opts.ip || 'ip-' + k, at: opts.at === undefined ? [35.69, -105.94] : opts.at, city: 'Santa Fe', cc: 'US' });
    k++;
    p.say = (d) => hub.message(p.id, d);
    p.last = (type) => [...p.got].reverse().find((m) => m.t === type);
    p.all = (type) => p.got.filter((m) => m.t === type);
    p.groups = () => (p.last('groups') || { list: [] }).list;
    p.say({ t: 'hi', dev: p.dev, n: p.n });
    return p;
  };
  return { hub, store, join, tick: (ms) => { t += ms; }, now: () => t };
}
const newGroup = (p, extra = {}) => { p.say({ t: 'gnew', name: extra.name || 'Night Owls', emoji: '🌙', ...extra }); return p.last('gnew_ok').id; };

test('start a group, invite a friend by link, chat together', () => {
  const w = world(), a = w.join({ n: 'Ana' }), b = w.join({ n: 'Ben' });
  assert.deepEqual(a.groups(), [], 'everyone gets their (empty) group list on arrival');
  const id = newGroup(a);
  const mine = a.groups()[0];
  assert.equal(mine.name, 'Night Owls');
  assert.equal(mine.owner, true);
  assert.ok(mine.code && mine.code.length === 10, 'invite code to share');
  b.say({ t: 'gpeek', code: mine.code });
  assert.equal(b.last('gpeek').group.name, 'Night Owls');
  assert.equal(b.last('gpeek').group.member, false);
  b.say({ t: 'gjoin', code: mine.code });
  assert.equal(b.last('gjoin_ok').id, id);
  assert.equal(b.groups()[0].n, 2);
  assert.ok(a.all('gmsg').some((m) => m.m.sys && /Ben joined/.test(m.m.x)), 'the group hears who joined');
  b.say({ t: 'gopen', id });
  const h = b.last('ghist');
  assert.equal(h.members.length, 2);
  assert.ok(h.members.find((m) => m.n === 'Ana').owner);
  assert.ok(h.members.find((m) => m.me).n === 'Ben');
  assert.ok(!JSON.stringify(h).includes('dev-'), 'device ids never leave the server');
  b.say({ t: 'gsay', id, x: 'hey crew!' });
  assert.equal(a.last('gmsg').m.x, 'hey crew!');
  assert.equal(b.last('gmsg').m.x, 'hey crew!', 'the sender sees it too (other tabs stay in sync)');
  w.tick(1000);
  a.say({ t: 'gsay', id, x: 'add me on snap: ana' });
  assert.match(a.last('err').x, /socials/, 'same posting rules as everywhere');
  b.say({ t: 'gtype', id });
  assert.equal(a.last('gtype').n, 'Ben');
});

test('strangers cannot read or post in a private group', () => {
  const w = world(), a = w.join(), x = w.join();
  const id = newGroup(a);
  x.say({ t: 'gopen', id });
  assert.match(x.last('err').x, /not in that group/);
  x.say({ t: 'gsay', id, x: 'let me in' });
  assert.equal(a.all('gmsg').filter((m) => m.m.x === 'let me in').length, 0);
  x.say({ t: 'gjoin', id });
  assert.match(x.last('err').x, /gone|reset/, 'private groups need the invite link');
  x.say({ t: 'gdisc' });
  assert.equal(x.last('gdisc').list.length, 0, 'private groups are not listed');
});

test('creator controls: rename, reset link, remove someone, delete', () => {
  const w = world(), a = w.join({ n: 'Ana' }), b = w.join({ n: 'Ben' }), c = w.join({ n: 'Cat' });
  const id = newGroup(a), code = a.groups()[0].code;
  b.say({ t: 'gjoin', code }); c.say({ t: 'gjoin', code });
  b.say({ t: 'gedit', id, name: 'Bens crew' });
  assert.match(b.last('err').x, /creator/);
  a.say({ t: 'gedit', id, name: 'Sunset Club', emoji: '🔥' });
  assert.equal(b.last('gupd').group.name, 'Sunset Club');
  assert.equal(b.last('gupd').group.emoji, '🔥');
  a.say({ t: 'greset', id });
  const code2 = a.last('gupd').group.code;
  assert.notEqual(code2, code);
  const late = w.join({ n: 'Dee' });
  late.say({ t: 'gjoin', code });
  assert.match(late.last('err').x, /reset/, 'old links stop working');
  late.say({ t: 'gjoin', code: code2 });
  assert.equal(late.last('gjoin_ok').id, id);
  a.say({ t: 'gopen', id });
  const cMid = a.last('ghist').members.find((m) => m.n === 'Cat').mid;
  a.say({ t: 'gkick', id, mid: cMid });
  assert.equal(c.last('gbye').why, 'removed');
  c.say({ t: 'gjoin', code: code2 });
  assert.match(c.last('err').x, /removed/, 'removed people cannot come back with the link');
  a.say({ t: 'gdel', id });
  for (const p of [b, late]) assert.equal(p.last('gbye').why, 'deleted');
  assert.equal(w.hub.groups.has(id), false);
});

test('when the creator leaves, the longest-standing member takes over; last one out deletes it', () => {
  const w = world(), a = w.join({ n: 'Ana' }), b = w.join({ n: 'Ben' });
  const id = newGroup(a);
  b.say({ t: 'gjoin', code: a.groups()[0].code });
  a.say({ t: 'gleave', id });
  assert.equal(a.last('gbye').why, 'left');
  assert.equal(b.last('gupd').group.owner, true);
  b.say({ t: 'gleave', id });
  assert.equal(w.hub.groups.has(id), false);
});

test('open groups show up for people nearby and anyone can join', () => {
  const w = world(), a = w.join({ n: 'Ana' }), near = w.join({ at: [35.08, -106.65] }), far = w.join({ at: [48.85, 2.35] });
  a.say({ t: 'gnew', name: 'Santa Fe Painters', open: true, at: [35.69, -105.94] });
  const id = a.last('gnew_ok').id;
  far.say({ t: 'gnew', name: 'Paris Runners', open: true });
  near.say({ t: 'gdisc' });
  const list = near.last('gdisc').list;
  assert.equal(list[0].name, 'Santa Fe Painters', 'closest first');
  assert.equal(list[0].place, 'Santa Fe');
  assert.ok(list[0].dist < 100);
  assert.equal(list[1].name, 'Paris Runners');
  near.say({ t: 'gjoin', id: list[0].id });
  assert.equal(near.last('gjoin_ok').id, id);
  const noArea = w.join({ at: null });
  noArea.say({ t: 'gnew', name: 'Nowhere club', open: true });
  assert.match(noArea.last('err').x, /pick where/);
});

test('crews meet crews: a shared mixer chat for 24 hours', () => {
  const w = world();
  const a1 = w.join({ n: 'Ana' }), a2 = w.join({ n: 'Al' }), b1 = w.join({ n: 'Bo', at: [35.1, -106.6] }), b2 = w.join({ n: 'Bea', at: [35.1, -106.6] });
  const A = newGroup(a1, { name: 'Night Owls' });
  a2.say({ t: 'gjoin', code: a1.groups()[0].code });
  const B = newGroup(b1, { name: 'Desert Rats' });
  b2.say({ t: 'gjoin', code: b1.groups().find((g) => g.id === B).code });
  a2.say({ t: 'gmeet', id: A, mode: 'near' });
  assert.ok(a1.all('gmsg').some((m) => /looking for another crew/.test(m.m.x)));
  assert.equal(a1.last('gupd').group.looking, true, 'the group shows it is looking');
  b1.say({ t: 'gmeet', id: B, mode: 'any' });
  const match = a1.last('gmatch');
  assert.ok(match, 'members of both crews are told');
  assert.equal(match.name, 'Night Owls × Desert Rats');
  assert.equal(b2.last('gmatch').id, match.id);
  const mix = w.hub.groups.get(match.id);
  assert.equal(mix.kind, 'mix');
  assert.equal(mix.members.length, 4);
  assert.equal(mix.code, null, 'no invite link for mixers');
  assert.ok(mix.exp - w.now() === 24 * H);
  b2.say({ t: 'gsay', id: match.id, x: 'hi owls!' });
  assert.equal(a2.last('gmsg').m.x, 'hi owls!');
  assert.ok(a1.groups().some((g) => g.id === match.id), 'the mixer is in everyone’s list');
  assert.equal(a1.groups().find((g) => g.id === A).looking, false, 'looking ends once matched');
  // never the same two crews twice
  a1.say({ t: 'gmeet', id: A, mode: 'any' }); b1.say({ t: 'gmeet', id: B, mode: 'any' });
  assert.equal(a1.all('gmatch').length, 1);
  // a mixer ends after a day
  w.tick(24 * H + 61e3); w.hub.tick();
  assert.equal(w.hub.groups.has(match.id), false);
  assert.equal(a1.last('gbye').why, 'expired');
});

test('nearby crew matching respects distance', () => {
  const w = world(), a = w.join({ at: [35.69, -105.94] }), b = w.join({ at: [48.85, 2.35] });
  const A = newGroup(a, { name: 'Santa Fe crew' }), B = newGroup(b, { name: 'Paris crew' });
  a.say({ t: 'gmeet', id: A, mode: 'near' }); b.say({ t: 'gmeet', id: B, mode: 'near' });
  assert.equal(a.all('gmatch').length, 0);
  a.say({ t: 'gunmeet', id: A });
  assert.equal(w.hub.gqueue.length, 1);
});

test('keep in touch after a 1-on-1 makes a lasting friend chat', () => {
  const w = world(), a = w.join({ n: 'Ana' }), b = w.join({ n: 'Ben' });
  a.say({ t: 'seek', mode: 'any' }); b.say({ t: 'seek', mode: 'any' });
  assert.ok(a.last('paired'));
  a.say({ t: 'keep' });
  assert.equal(b.last('pkeep').n, 'Ana', 'the other person is asked');
  assert.match(a.last('ok').x, /If they tap/);
  b.say({ t: 'keep' });
  const ka = a.last('kept'), kb = b.last('kept');
  assert.ok(ka && kb && ka.id === kb.id);
  const g = w.hub.groups.get(ka.id);
  assert.equal(g.kind, 'dm');
  assert.equal(g.members.length, 2);
  assert.equal(a.groups()[0].id, ka.id);
  // meeting again and keeping again reuses the same chat
  a.say({ t: 'next' });
  a.say({ t: 'seek', mode: 'any' }); b.say({ t: 'seek', mode: 'any' });
  a.say({ t: 'keep' }); b.say({ t: 'keep' });
  assert.equal(a.last('kept').id, ka.id);
  assert.equal([...w.hub.groups.values()].filter((x) => x.kind === 'dm').length, 1);
});

test('limits: 3 new groups an hour, 50 members per group', () => {
  const w = world(), a = w.join();
  for (let i = 0; i < 4; i++) a.say({ t: 'gnew', name: 'Group ' + i });
  assert.match(a.last('err').x, /3 groups an hour/);
  const id = a.groups()[0].id, code = a.groups()[0].code;
  for (let i = 0; i < GROUP_LIMITS.members - 1; i++) w.join().say({ t: 'gjoin', code });
  assert.equal(w.hub.groups.get(id).members.length, GROUP_LIMITS.members);
  const extra = w.join();
  extra.say({ t: 'gjoin', code });
  assert.match(extra.last('err').x, /full/);
});

test('three members reporting someone in a group removes them for a while', () => {
  const w = world(), owner = w.join(), bad = w.join({ n: 'Troll', ip: 'bad-ip', dev: 'troll' });
  const id = newGroup(owner);
  const code = owner.groups()[0].code;
  bad.say({ t: 'gjoin', code });
  const reporters = ['r1', 'r2', 'r3'].map((ip) => { const p = w.join({ ip }); p.say({ t: 'gjoin', code }); return p; });
  owner.say({ t: 'gopen', id });
  const trollMid = owner.last('ghist').members.find((m) => m.n === 'Troll').mid;
  for (const r of reporters) r.say({ t: 'greport', id, mid: trollMid });
  assert.ok(bad.closed, 'out for a while');
  assert.ok(w.hub.bans.get('d:troll').until > w.now() + H);
});

test('groups and their messages survive a restart; old groups and messages fade', () => {
  const w = world(), a = w.join({ n: 'Ana' });
  const id = newGroup(a);
  a.say({ t: 'gsay', id, x: 'remember me' });
  const code = a.groups()[0].code;
  const again = new HubCore({ store: w.store, now: w.now });
  again.load();
  assert.equal(again.groups.get(id).name, 'Night Owls');
  assert.ok(again.gmsgs.get(id).some((m) => m.x === 'remember me'));
  assert.equal(again.byCode.get(code), id, 'invite links still work');
  // a week later the message is gone, a month of silence removes the group
  w.tick(8 * D); w.hub.tick();
  assert.ok(!(w.hub.gmsgs.get(id) || []).some((m) => m.x === 'remember me'));
  w.tick(31 * D); w.hub.tick();
  assert.equal(w.hub.groups.has(id), false);
});

test('a new name shows up in your groups; admin can see and remove groups', () => {
  const w = world(), a = w.join({ n: 'Ana' });
  const id = newGroup(a, { open: true, at: [35.7, -105.9], name: 'Open Mic Crew' });
  w.tick(11e3);
  a.say({ t: 'name', n: 'Ana B' });
  assert.equal(w.hub.groups.get(id).members[0].n, 'Ana B');
  const list = w.hub.admin('groups').groups;
  assert.equal(list[0].name, 'Open Mic Crew');
  assert.equal(w.hub.admin('stats').groups, 1);
  assert.equal(w.hub.admin('gdel', { id }).ok, true);
  assert.equal(a.last('gbye').why, 'removed by DRIP DROP');
});
