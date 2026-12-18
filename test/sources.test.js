import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/sources.js';
import { geoparse, byId, ART_MARKETS, CREATIVE_HUBS } from '../public/places.js';

const NOW = 1797130000000;
const fx = (f) => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const j = (f) => JSON.parse(fx(f));

test('bluesky: keeps posts about art, music and shows in a named place, skips the rest', () => {
  const out = S.normBluesky(j('bluesky.json'), NOW);
  const places = out.map((i) => i.place).sort();
  assert.deepEqual(places, ['Austin', 'Chicago', 'Denver', 'Seattle']);
  assert.equal(out.find((i) => i.place === 'Seattle').kind, 'music', 'music is art too: live music in Seattle is on the map');
  const a = out.find((i) => i.place === 'Austin');
  assert.equal(a.url, 'https://bsky.app/profile/alice.bsky.social/post/3aaa');
  assert.equal(a.who, '@alice.bsky.social');
  assert.equal(a.kind, 'opening');
  assert.equal(out.find((i) => i.place === 'Chicago').kind, 'sculpture');
  assert.ok(Math.abs(a.lat - 30.27) < 0.05 && Math.abs(a.lng + 97.74) < 0.05, 'placed near the city');
  assert.ok(a.exp <= NOW + 3 * 36e5, 'posts expire within 3 hours');
  // skipped: author opted out of logged-out apps, porn label, reply, opinion post, too old
  for (const h of ['bob', 'carol', 'dan', 'fay', 'gus']) assert.ok(!out.some((i) => i.who.startsWith('@' + h)), h);
});

test('bluesky city search: hint places a capitalised city name that is also a common word', () => {
  const post = { posts: [{ uri: 'at://x/app.bsky.feed.post/3zz', author: { handle: 'z.bsky.social' }, record: { text: 'Denver tonight is packed for the gallery opening', createdAt: new Date(NOW - 6e4).toISOString() } }] };
  assert.equal(S.normBluesky(post, NOW).length, 0, 'Denver alone is ambiguous');
  assert.equal(S.normBluesky(post, NOW, 'denver')[0].place, 'Denver');
});

test('mastodon: respects opt-outs and content warnings, city hashtags place posts', () => {
  const out = S.normMastodon(j('mastodon.json'), NOW, false);
  assert.deepEqual(out.map((i) => i.place), ['Berlin'], 'noindex and sensitive posts are skipped, and so is a post that is not about art');
  assert.equal(out[0].kind, 'art');
  const city = S.normMastodon(j('mastodon.json'), NOW, true);
  assert.deepEqual(city.map((i) => i.place), ['Berlin'], 'a city hashtag alone is not enough: the post still has to be about art');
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

test('search plan rotates art phrases and cities', () => {
  for (const id of S.CITY_ROTATION) assert.ok(byId.has(id), 'unknown city in rotation: ' + id);
  const a = S.bskyPlan(0), b = S.bskyPlan(1);
  assert.equal(a.length, 3);
  assert.notEqual(a[0].q, b[0].q);
  assert.ok(a[0].hint && a[1].hint && !a[2].hint, 'two cities with hints, then one art phrase');
  for (const id of ART_MARKETS) assert.ok(byId.has(id));
  for (const id of ['new-york', 'los-angeles', 'san-francisco', 'chicago', 'miami', 'santa-fe', 'basel', 'hong-kong', 'paris', 'doha']) assert.ok(ART_MARKETS.includes(id), 'a major art market is missing: ' + id);
  const first = new Set();
  for (const id of ['nashville', 'austin', 'new-orleans']) assert.ok(CREATIVE_HUBS.includes(id), 'a music city is missing: ' + id);
  for (const id of ART_MARKETS) assert.ok(CREATIVE_HUBS.includes(id));
  for (let m = 0; m < CREATIVE_HUBS.length; m++) first.add(S.bskyPlan(m)[0].hint);
  assert.equal(first.size, CREATIVE_HUBS.length, 'every creative hub is searched about once an hour');
  assert.ok(a[0].q.startsWith(byId.get(a[0].hint).n + ' ') && S.ART_QUERIES.includes(a[2].q));
  assert.deepEqual(Object.keys(S.SCHEDULE).sort(), ['acosta', 'curated', 'mastodon', 'seatgeek', 'ticketmaster'], 'earthquakes, storms and launches are no longer scheduled');
  const nm = new Set();
  for (let m = 0; m < 48; m++) { const p = S.bskyPlan(m)[2]; if (m % 4 === 2) { assert.ok(byId.has(p.hint), 'a New Mexico search names its city'); nm.add(p.q); } else assert.ok((m % 2 ? S.MUSIC_QUERIES : S.ART_QUERIES).includes(p.q), 'art one minute, music the next'); }
  assert.equal(nm.size, S.NM_QUERIES.length, 'New Mexico gets one search in four, and every one of them comes up');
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

test('acosta strong: new artwork becomes map items with title, artist, price and photo', () => {
  const out = S.normAcosta(j('acosta.json'), NOW);
  assert.deepEqual(out.map((i) => i.id), ['acosta:99111', 'acosta:99002', 'acosta:97000', 'acosta:99109', 'acosta:99099', 'acosta:99090', 'acosta:99080'], 'sold pieces and whole-collection pages are left out');
  const a = out[0];
  assert.equal(a.title, 'Rez Dogs in Moonlit Flurry');
  assert.equal(a.who, 'Blair Robbins');
  assert.equal(a.kind, 'artwork');
  assert.equal(a.price, '$2,800');
  assert.equal(a.text, '12x16x2.5, mixed media on panel');
  assert.equal(a.img, 'https://acostastrong.com/app/wp-content/uploads/2026/12/IMG_8488-600x800.jpg', 'a phone-sized picture, not the full-size photo');
  assert.equal(a.url, 'https://acostastrong.com/product/rez-dogs-in-moonlit-flurry-by-blair-robbins/');
  assert.equal(a.place, 'Acosta Strong Fine Art');
  assert.ok(Math.abs(a.lat - 35.68) < 0.02 && Math.abs(a.lng + 105.93) < 0.02, 'placed on Canyon Road');
  assert.ok(a.ts > out[1].ts, 'newest first, as the website lists them');
  assert.equal(out[1].title, 'Rain Over Pedernal');
  assert.equal(out[1].who, 'Rick Young');
  assert.equal(out[1].img, 'https://acostastrong.com/app/wp-content/uploads/2026/11/rain-300x300.jpg', 'the small picture when there is one');
  const b = out[2];
  assert.equal(b.title, 'Untitled bronze');
  assert.equal(b.price, undefined, 'no price shown when the site has none');
  assert.equal(b.img, undefined, 'only real https pictures');
  // the gallery writes titles several ways
  assert.deepEqual(out.slice(3).map((i) => [i.title, i.who]), [['Face Reflections (Mexico)', 'Bill Baker'], ['End of Days', 'Jim Jennings'], ['Time Worn', 'David Kassan'], ['Outrider – Study', 'Brad Richards']]);
  assert.deepEqual(S.artParts('“STAND BY ME” – BY  SOME ARTIST'), ['STAND BY ME', 'SOME ARTIST']);
  assert.deepEqual(S.artParts('Untitled'), ['Untitled', '']);
  assert.deepEqual(S.artParts('#50 &#8211; &#8220;TAOS MORADA IN THE SUMMER&#8221; By Evelyne Boren'), ['#50 – TAOS MORADA IN THE SUMMER', 'Evelyne Boren']);
  assert.equal(S.artImg({ src: 'https://x.test/a.jpg', srcset: 'https://x.test/a-150.jpg 150w, https://x.test/a-300.jpg 300w' }), 'https://x.test/a-300.jpg', 'the biggest when all are small');
  assert.deepEqual(S.normAcosta({ message: 'error' }, NOW), []);
  assert.equal(S.normAcosta(j('acosta.json'), NOW + 36e5)[0].exp, a.exp, 'an unchanged piece is not re-sent every hour');
});

test('music, the stage and film count as creative; everyday chatter does not', () => {
  for (const t of ['Live music tonight at the Blue Note', 'Opening night at the theatre', 'Film screening at the old cinema tonight', 'The symphony plays Mahler on Friday', 'Jazz night downtown'])
    assert.ok(S.CREATIVE.test(t), t);
  for (const t of ['Traffic on the bridge is terrible again', 'Best tacos in town', 'The game went to overtime']) assert.ok(!S.CREATIVE.test(t), t);
  assert.equal(S.creativeKind('Live music tonight at the Blue Note'), 'music');
  assert.equal(S.creativeKind('Street festival all weekend'), 'festival');
  assert.equal(S.creativeKind('Opening night at the theatre'), 'performance');
  assert.equal(S.creativeKind('Film screening at the old cinema tonight'), 'film');
  assert.equal(S.creativeKind('Gallery opening reception with live jazz'), 'opening', 'art sections win when a post is about both');
  assert.equal(S.creativeKind('Wine tasting tonight at the bistro, 5 to 7'), 'food', 'food and drink events count too');
  assert.equal(S.creativeKind('Pop-up dinner in the old train depot Saturday'), 'food');
  assert.equal(S.creativeKind('Photography exhibition opens at the Railyard tonight'), 'photo');
  assert.equal(S.creativeKind('Vintage market and runway show this Saturday downtown'), 'fashion');
  for (const t of ['New photo of my cat', 'Love this outfit']) assert.ok(!S.CREATIVE.test(t), t + ': not an event');
  for (const t of ['Had great tacos for lunch', 'I love coffee']) assert.ok(!S.CREATIVE.test(t), t + ': not an event');
});
