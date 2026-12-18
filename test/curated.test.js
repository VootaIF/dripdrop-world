import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURATED } from '../src/curated.js';
import { normCurated, curatedWhen, SCHEDULE } from '../src/sources.js';

const KINDS = ['exhibition', 'fair', 'opening', 'sculpture', 'talk', 'art', 'livepaint', 'music', 'festival', 'performance', 'film', 'photo', 'fashion'];
const DAY = 864e5;
const day = (s) => Date.parse(s + 'T00:00:00Z');

test('every researched event is complete, linked to an official page and sanely dated', () => {
  assert.ok(Array.isArray(CURATED));
  const ids = new Set();
  for (const e of CURATED) {
    const at = 'event ' + JSON.stringify(e && e.id);
    assert.match(String(e.id), /^[a-z0-9][a-z0-9-]{2,69}$/, at + ': id is a lowercase slug');
    assert.ok(!ids.has(e.id), at + ': id is used twice');
    ids.add(e.id);
    assert.ok(KINDS.includes(e.kind), at + ': unknown kind ' + e.kind);
    assert.ok(typeof e.title === 'string' && e.title.trim().length >= 3 && e.title.length <= 90, at + ': title 3 to 90 characters');
    assert.ok(typeof e.text === 'string' && e.text.trim().length >= 10 && e.text.length <= 170, at + ': text 10 to 170 characters');
    assert.match(String(e.url), /^https:\/\/[^\s/]+\.[^\s/]+/, at + ': url must be https');
    assert.ok(typeof e.venue === 'string' && e.venue.trim().length >= 2 && e.venue.length <= 70, at + ': venue');
    assert.match(String(e.city), /^[^,]{2,40}, [^,]{2,40}$/, at + ': city is "City, Country"');
    assert.ok(typeof e.lat === 'number' && typeof e.lng === 'number' && Math.abs(e.lat) <= 85 && Math.abs(e.lng) <= 180 && (Math.abs(e.lat) > 0.01 || Math.abs(e.lng) > 0.01), at + ': lat/lng');
    assert.match(String(e.start), /^\d{4}-\d{2}-\d{2}$/, at + ': start is YYYY-MM-DD');
    assert.match(String(e.end), /^\d{4}-\d{2}-\d{2}$/, at + ': end is YYYY-MM-DD');
    assert.ok(day(e.start) <= day(e.end), at + ': ends before it starts');
    assert.ok(day(e.end) - day(e.start) <= 800 * DAY, at + ': runs longer than two years');
    assert.ok(!/<|>|\bhttps?:/i.test(e.title + e.text + e.venue), at + ': no markup or links inside the words');
  }
  assert.ok(CURATED.length <= 600, 'the list is kept to 600 events so the hourly job stays light');
});

test('researched events go on the map from three weeks before until they end', () => {
  const now = day('2026-12-16') + 12 * 36e5;
  const ev = (o) => ({ id: 'x-' + o.start, kind: 'exhibition', title: 'A show', text: 'A show about things.', url: 'https://example.org/show', venue: 'The Museum', city: 'Paris, France', lat: 48.86, lng: 2.35, ...o });
  const out = normCurated([
    ev({ id: 'on-now', start: '2026-10-01', end: '2027-01-12' }), ev({ id: 'soon', kind: 'fair', start: '2027-01-02', end: '2027-01-05' }), ev({ id: 'far', start: '2027-02-10', end: '2027-02-12' }),
    ev({ id: 'over', start: '2026-11-01', end: '2026-12-10' }), ev({ id: 'tonight', kind: 'music', start: '2026-12-16', end: '2026-12-16' }), ev({ id: 'bad-kind', kind: 'sports', start: '2026-12-16', end: '2026-12-20' }),
    ev({ id: 'no-link', url: 'http://example.org', start: '2026-12-16', end: '2026-12-20' }), ev({ id: 'backwards', start: '2026-12-20', end: '2026-12-16' }),
  ], now);
  assert.deepEqual(out.map((i) => i.id), ['cur:on-now', 'cur:soon', 'cur:tonight']);
  const [a, b, c] = out;
  assert.equal(a.src, 'curated');
  assert.equal(a.when, 'Through Jan 12');
  assert.equal(a.start, null, 'something already open has no start time to count down to');
  assert.equal(a.place, 'The Museum, Paris');
  assert.equal(a.url, 'https://example.org/show');
  assert.equal(b.when, 'Jan 2 – 5');
  assert.equal(b.start, day('2027-01-02'));
  assert.equal(c.when, 'Today · Dec 16');
  assert.ok(c.exp <= day('2026-12-16') + 36 * 36e5 + 1, 'a one-night event leaves the map soon after');
  assert.equal(normCurated([ev({ id: 'on-now', start: '2026-10-01', end: '2027-01-12' })], now + 36e5)[0].exp, a.exp, 'an unchanged event is not re-sent every hour');
  assert.equal(curatedWhen(day('2027-01-28'), day('2027-02-02'), now), 'Jan 28 – Feb 2');
  assert.deepEqual(normCurated(null, now), []);
  assert.ok(SCHEDULE.curated >= 30 * 6e4, 'the list is read on a slow timer, never every minute');
});
