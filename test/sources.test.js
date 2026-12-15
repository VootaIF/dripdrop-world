import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/sources.js';
import { geoparse, byId } from '../public/places.js';

const NOW = 1797130000000;
const fx = (f) => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const j = (f) => JSON.parse(fx(f));

test('bluesky: keeps posts about something happening in a named place, skips the rest', () => {
  const out = S.normBluesky(j('bluesky.json'), NOW);
  const places = out.map((i) => i.place).sort();
  assert.deepEqual(places, ['Austin', 'Chicago', 'Denver']);
  const a = out.find((i) => i.place === 'Austin');
  assert.equal(a.url, 'https://bsky.app/profile/alice.bsky.social/post/3aaa');
  assert.equal(a.who, '@alice.bsky.social');
  assert.equal(a.kind, 'music');
  assert.ok(Math.abs(a.lat - 30.27) < 0.05 && Math.abs(a.lng + 97.74) < 0.05, 'placed near the city');
  assert.ok(a.exp <= NOW + 3 * 36e5, 'posts expire within 3 hours');
  // skipped: author opted out of logged-out apps, porn label, reply, opinion post, too old
  for (const h of ['bob', 'carol', 'dan', 'fay', 'gus']) assert.ok(!out.some((i) => i.who.startsWith('@' + h)), h);
});

test('bluesky city search: hint places a capitalised city name that is also a common word', () => {
  const post = { posts: [{ uri: 'at://x/app.bsky.feed.post/3zz', author: { handle: 'z.bsky.social' }, record: { text: 'Denver tonight is packed for the show', createdAt: new Date(NOW - 6e4).toISOString() } }] };
  assert.equal(S.normBluesky(post, NOW).length, 0, 'Denver alone is ambiguous');
  assert.equal(S.normBluesky(post, NOW, 'denver')[0].place, 'Denver');
});

test('mastodon: respects opt-outs and content warnings, city hashtags place posts', () => {
  const out = S.normMastodon(j('mastodon.json'), NOW, false);
  assert.deepEqual(out.map((i) => i.place), ['Berlin'], 'noindex and sensitive posts are skipped; non-event post needs a city tag run');
  const city = S.normMastodon(j('mastodon.json'), NOW, true);
  assert.deepEqual(city.map((i) => i.place).sort(), ['Amsterdam', 'Berlin']);
});

test('mastodon: a server that asks for sign-in is skipped for the next one; other errors still show', async () => {
  const real = globalThis.fetch, asked = [];
  const run = (badStatus) => {
    globalThis.fetch = async (url) => {
      asked.push(new URL(url).host);
      return url.includes('a.example') ? new Response('{"error":"This method requires an authenticated user"}', { status: badStatus })
        : new Response(fx('mastodon.json'), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    return S.fetchers.mastodon({ env: { MASTODON_INSTANCES: 'a.example,b.example' }, minute: 0, now: NOW });
  };
  try {
    const out = await run(422);
    assert.deepEqual(asked, ['a.example', 'b.example']);
    assert.ok(out.length > 0, 'items come from the second server');
    asked.length = 0;
    await assert.rejects(run(500), /a\.example.* -> 500/);
    assert.deepEqual(asked, ['a.example'], 'a server error is reported, not retried elsewhere');
  } finally { globalThis.fetch = real; }
});

test('usgs, eonet, gdacs', () => {
  const q = S.normUSGS(j('usgs.json'), NOW);
  assert.equal(q.length, 2);
  assert.equal(q[0].title, 'M2.9 earthquake');
  assert.equal(q[0].mag, 2.9);
  const e = S.normEONET(j('eonet.json'), NOW);
  assert.deepEqual(e.map((x) => x.kind), ['fire', 'ice']);
  assert.equal(e[1].lat, -59, 'latest position');
  const g = S.normGDACS(fx('gdacs.xml'), NOW);
  assert.deepEqual(g.map((x) => x.kind), ['storm', 'fire'], 'green quakes skipped, cut-off item ignored');
  assert.match(g[0].title, /Tropical cyclone in American Samoa/);
  assert.equal(g[0].url, 'https://www.gdacs.org/report.aspx?eventid=1001&eventtype=TC');
});

test('launches, nyc, wikidata, tle', () => {
  const l = S.normLaunches(j('launches.json'), NOW);
  assert.equal(l.length, 1);
  assert.equal(l[0].kind, 'launch');
  assert.ok(Math.abs(l[0].lat - 28.56) < 1e-6);
  const n = S.normNYC(j('nyc.json'), Date.parse('2026-12-12T17:00:00Z'));
  assert.deepEqual(n.map((x) => x.title), ['Holiday Market At Union Square', 'Dumbo Holiday Parade']);
  assert.equal(n[1].kind, 'party');
  assert.equal(n[0].end, Date.parse('2026-12-13T04:00:00Z'), '11pm New York = 4am UTC in December');
  const w = S.normWikidata(j('wikidata.json'), NOW);
  assert.equal(w.length, 1);
  assert.equal(w[0].kind, 'arts');
  assert.equal(w[0].url, 'https://www.wikidata.org/wiki/Q1');
  const t = S.parseTLE(fx('tle.txt'));
  assert.ok(t.l1.startsWith('1 25544') && t.l2.startsWith('2 25544'));
});

test('item() rejects bad coordinates and non-https links', () => {
  assert.equal(S.item({ id: 'x', title: 't', lat: 0, lng: 0 }, NOW), null);
  assert.equal(S.item({ id: 'x', title: 't', lat: 95, lng: 0 }, NOW), null);
  assert.equal(S.item({ id: 'x', title: 't', lat: 10, lng: 10, url: 'javascript:alert(1)' }, NOW).url, '');
});

test('search plan rotates events and cities', () => {
  for (const id of S.CITY_ROTATION) assert.ok(byId.has(id), 'unknown city in rotation: ' + id);
  const a = S.bskyPlan(0), b = S.bskyPlan(1);
  assert.equal(a.length, 3);
  assert.notEqual(a[0].q, b[0].q);
  assert.ok(a[0].hint && a[1].hint && !a[2].hint, 'two cities with hints, then one event word');
  assert.equal(a[0].q, byId.get(a[0].hint).n);
  const seen = new Set();
  for (let m = 0; m < 400; m++) { seen.add(S.bskyPlan(m)[0].hint); seen.add(S.bskyPlan(m)[1].hint); }
  assert.ok(seen.size >= 90, 'every city comes up');
  const mp = S.mastoPlan(5, ['a', 'b']);
  assert.ok(['a', 'b'].includes(mp.inst) && typeof mp.tag === 'string');
});

test('geoparse basics', () => {
  assert.equal(geoparse('Huge parade happening in Paris right now').n, 'Paris');
  assert.equal(geoparse('Paris Hilton is wild'), null);
  assert.equal(geoparse('I love LA so much').n, 'Los Angeles');
  assert.equal(geoparse('la la land'), null);
  assert.equal(geoparse('#NYC tonight').n, 'New York');
  assert.equal(geoparse('Festival in São Paulo hoje').n, 'Sao Paulo');
});
