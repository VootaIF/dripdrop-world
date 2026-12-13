import test from 'node:test';
import assert from 'node:assert';
import * as S from '../src/sources.js';

const now = Date.parse('2026-12-13T01:00:00Z');
test('USGS quakes become items', () => {
  const j = { features: [{ id: 'us7000abcd', properties: { mag: 4.6, place: '12 km S of Taos, NM', time: now - 6e5, url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd' }, geometry: { coordinates: [-105.6, 36.3, 8] } },
    { id: 'tiny', properties: { mag: 1.1, place: 'x', time: now }, geometry: { coordinates: [0, 1, 0] } }] };
  const it = S.normUSGS(j, now);
  assert.strictEqual(it.length, 1);
  assert.strictEqual(it[0].kind, 'quake'); assert.strictEqual(it[0].title, 'M4.6 earthquake'); assert.strictEqual(it[0].lat, 36.3);
});
test('NASA EONET uses the latest point', () => {
  const j = { events: [{ id: 'EONET_1', title: 'Wildfire near Ruidoso', link: 'https://eonet.gsfc.nasa.gov/api/v3/events/EONET_1', categories: [{ id: 'wildfires', title: 'Wildfires' }],
    sources: [{ url: 'https://inciweb.nwcg.gov/x' }], geometry: [{ date: '2026-12-11T00:00:00Z', type: 'Point', coordinates: [-105.7, 33.3] }, { date: '2026-12-12T00:00:00Z', type: 'Point', coordinates: [-105.8, 33.4] }] }] };
  const it = S.normEONET(j, now)[0];
  assert.strictEqual(it.kind, 'fire'); assert.strictEqual(it.lng, -105.8); assert.strictEqual(it.url, 'https://inciweb.nwcg.gov/x');
});
test('Ticketmaster events keep venue coordinates and kind', () => {
  const j = { _embedded: { events: [{ id: 'G5v', name: 'Jazz at the Lensic', url: 'https://www.ticketmaster.com/event/G5v', dates: { start: { dateTime: '2026-12-13T03:00:00Z' } },
    classifications: [{ segment: { name: 'Music' } }], _embedded: { venues: [{ name: 'Lensic', city: { name: 'Santa Fe' }, location: { latitude: '35.6887', longitude: '-105.9406' } }] } }, { id: 'nolocation', name: 'x', _embedded: { venues: [{}] } }] } };
  const it = S.normTicketmaster(j, now);
  assert.strictEqual(it.length, 1); assert.strictEqual(it[0].kind, 'music'); assert.strictEqual(it[0].place, 'Lensic, Santa Fe');
  assert.strictEqual(it[0].exp, Date.parse('2026-12-13T03:00:00Z') + 5 * 36e5);
});
test('SeatGeek events', () => {
  const it = S.normSeatGeek({ events: [{ id: 9, title: 'Nuggets vs Suns', url: 'https://seatgeek.com/x', datetime_utc: '2026-12-13T02:00:00', type: 'nba', venue: { name: 'Ball Arena', city: 'Denver', location: { lat: 39.7487, lon: -105.0077 } } }] }, now);
  assert.strictEqual(it[0].kind, 'sports'); assert.strictEqual(it[0].start, Date.parse('2026-12-13T02:00:00Z'));
});
test('Bluesky posts are placed by the city they name, others are skipped', () => {
  const post = (rkey, text, extra = {}) => ({ uri: 'at://did:plc:abc/app.bsky.feed.post/' + rkey, author: { handle: 'maria.bsky.social' }, record: { text, createdAt: new Date(now - 6e5).toISOString() }, ...extra });
  const it = S.normBluesky({ posts: [post('3k1', 'Live music tonight in Austin on Red River, come through!'), post('3k2', 'live music tonight, so tired'),
    post('3k3', 'Party tonight in Berlin', { labels: [{ val: 'porn' }] }), post('3k4', 'Farmers market today #santafe')] }, now);
  assert.deepStrictEqual(it.map((x) => x.place), ['Austin', 'Santa Fe']);
  assert.strictEqual(it[0].url, 'https://bsky.app/profile/maria.bsky.social/post/3k1'); assert.strictEqual(it[0].kind, 'music'); assert.strictEqual(it[0].who, '@maria.bsky.social');
});
test('Mastodon statuses: HTML stripped, sensitive skipped', () => {
  const it = S.normMastodon([{ id: '1', uri: 'https://mastodon.social/users/a/statuses/1', url: 'https://mastodon.social/@a/1', created_at: new Date(now - 6e4).toISOString(), content: '<p>Big <b>protest</b> today in London</p>', account: { acct: 'a' } },
    { id: '2', sensitive: true, content: '<p>in Paris</p>', created_at: new Date(now).toISOString() }], now);
  assert.strictEqual(it.length, 1); assert.strictEqual(it[0].text, 'Big protest today in London'); assert.strictEqual(it[0].kind, 'news');
});
test('web finds keep sane coordinates and fall back to the area', () => {
  const area = { n: 'Santa Fe', lat: 35.69, lng: -105.94 };
  const it = S.normWeb([{ title: 'Canyon Road walk', url: 'https://example.org/a', start: '2026-12-13T00:00:00Z', cat: 'art', lat: 35.68, lng: -105.92 }, { title: 'Far', url: 'https://example.org/b', lat: 51, lng: 0 }, { title: 'bad', url: 'http://x' }], area, now);
  assert.strictEqual(it.length, 2); assert.strictEqual(it[0].kind, 'arts'); assert.ok(Math.abs(it[1].lat - 35.69) < 0.05);
});
test('area picking prefers live hot spots, then rotates big cities', () => {
  const a = S.pickAreas([{ lat: 35.5, lng: -106, w: 5 }], 0);
  assert.strictEqual(a[0].n, 'Santa Fe'); assert.strictEqual(a.length, 6);
});
