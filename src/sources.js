// Where the globe's live items come from. Every source is optional and fails on its own:
// a down API or a missing key never stops the others. All items share one shape:
// { id, src, kind, title, text, url, lat, lng, place, who, start, end, exp, ts }
import { geoparse, nearest } from './places.js';

const H = 36e5, M = 6e4;
const s = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const num = (v) => { const x = typeof v === 'string' ? parseFloat(v) : v; return typeof x === 'number' && isFinite(x) ? x : null; };
const https = (u) => (typeof u === 'string' && /^https:\/\/[^\s<>"']{4,400}$/.test(u) ? u : '');
const okLL = (lat, lng) => lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const jitter = (seed) => { let h = 0; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h % 1000) / 1000 - 0.5) * 0.06; };
const isoZ = (t) => new Date(t).toISOString().slice(0, 19) + 'Z';
const isoNoZ = (t) => new Date(t).toISOString().slice(0, 19);

export async function getJSON(url, init = {}, ms = 9000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: c.signal, headers: { 'user-agent': 'dripdrop-live/1.0', accept: 'application/json', ...(init.headers || {}) } });
    if (!r.ok) throw Object.assign(new Error(url.split('?')[0] + ' -> ' + r.status), { status: r.status });
    return await r.json();
  } finally { clearTimeout(t); }
}

function item(o, now) {
  const lat = num(o.lat), lng = num(o.lng);
  if (!okLL(lat, lng) || !o.id || !o.title) return null;
  return {
    id: String(o.id).slice(0, 80), src: o.src, kind: o.kind || 'event', title: s(o.title, 120), text: s(o.text, 280),
    url: https(o.url), lat: +lat.toFixed(4), lng: +lng.toFixed(4), place: s(o.place, 60), who: s(o.who, 40),
    start: num(o.start), end: num(o.end), exp: Math.max(now + 30 * M, num(o.exp) || now + 6 * H), ts: now,
  };
}

/* ---------------------------------------------------------------- nature */
export function normUSGS(j, now) {
  return (j && Array.isArray(j.features) ? j.features : []).map((f) => {
    const p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [];
    const mag = num(p.mag);
    if (mag == null || mag < 2.5) return null;
    return item({ id: 'usgs:' + f.id, src: 'usgs', kind: 'quake', title: 'M' + mag.toFixed(1) + ' earthquake', text: s(p.place, 120),
      url: p.url, lat: c[1], lng: c[0], place: s(p.place, 60), start: num(p.time), exp: (num(p.time) || now) + 24 * H }, now);
  }).filter(Boolean);
}
const EONET_KIND = { wildfires: 'fire', severeStorms: 'storm', volcanoes: 'volcano', floods: 'storm', earthquakes: 'quake', dustHaze: 'nature', snow: 'storm', seaLakeIce: 'nature', landslides: 'nature', tempExtremes: 'nature' };
export function normEONET(j, now) {
  return (j && Array.isArray(j.events) ? j.events : []).map((e) => {
    const g = (Array.isArray(e.geometry) ? e.geometry : []).filter((x) => x && x.type === 'Point').pop();
    if (!g) return null;
    const cat = (e.categories && e.categories[0] && e.categories[0].id) || '';
    const t = Date.parse(g.date) || now;
    return item({ id: 'eonet:' + e.id, src: 'eonet', kind: EONET_KIND[cat] || 'nature', title: e.title, text: (e.categories && e.categories[0] && e.categories[0].title) || '',
      url: (e.sources && e.sources[0] && e.sources[0].url) || e.link, lat: g.coordinates[1], lng: g.coordinates[0], start: t, exp: now + 26 * H }, now);
  }).filter(Boolean);
}

/* ------------------------------------------------------------- listings */
const TM_KIND = { Music: 'music', Sports: 'sports', 'Arts & Theatre': 'arts', Film: 'arts' };
export function normTicketmaster(j, now) {
  const evs = (j && j._embedded && j._embedded.events) || [];
  return evs.map((e) => {
    const v = (e._embedded && e._embedded.venues && e._embedded.venues[0]) || {}, loc = v.location || {};
    const st = Date.parse((e.dates && e.dates.start && (e.dates.start.dateTime || e.dates.start.localDate)) || '') || null;
    const en = Date.parse((e.dates && e.dates.end && e.dates.end.dateTime) || '') || null;
    const seg = e.classifications && e.classifications[0] && e.classifications[0].segment && e.classifications[0].segment.name;
    const place = [v.name, v.city && v.city.name].filter(Boolean).join(', ');
    return item({ id: 'tm:' + e.id, src: 'ticketmaster', kind: TM_KIND[seg] || 'event', title: e.name, text: place, url: e.url,
      lat: loc.latitude, lng: loc.longitude, place, start: st, end: en, exp: en || (st ? st + 5 * H : now + 12 * H) }, now);
  }).filter(Boolean);
}
const SG_SPORT = /nba|nfl|mlb|nhl|ncaa|soccer|mls|wnba|hockey|baseball|football|basketball|tennis|golf|boxing|mma|wrestling|racing|sports/;
export function normSeatGeek(j, now) {
  return (j && Array.isArray(j.events) ? j.events : []).map((e) => {
    const v = e.venue || {}, loc = v.location || {}, t = String(e.type || '');
    const st = e.datetime_utc ? Date.parse(e.datetime_utc + 'Z') : null;
    const kind = t === 'concert' || t === 'music_festival' ? 'music' : SG_SPORT.test(t) ? 'sports' : /theater|broadway|comedy|classical|dance|opera|film/.test(t) ? 'arts' : 'event';
    const place = [v.name, v.city].filter(Boolean).join(', ');
    return item({ id: 'sg:' + e.id, src: 'seatgeek', kind, title: e.title || e.short_title, text: place, url: e.url,
      lat: loc.lat, lng: loc.lon, place, start: st, exp: st ? st + 5 * H : now + 12 * H }, now);
  }).filter(Boolean);
}

/* ------------------------------------------------- posts from people */
const NSFW = /porn|sexual|nudity|graphic|gore|nsfw/;
const kindOf = (t) => /concert|gig|live music|\bdj\b|band|set tonight|open mic|karaoke|festival/i.test(t) ? 'music'
  : /game|match|race|marathon|tournament/i.test(t) ? 'sports' : /gallery|exhibit|art |opening|museum|theat|comedy|film|screening/i.test(t) ? 'arts'
    : /protest|march|rally|strike/i.test(t) ? 'news' : /fire|smoke|storm|flood|quake|tornado/i.test(t) ? 'nature' : 'post';

export function normBluesky(j, now) {
  return (j && Array.isArray(j.posts) ? j.posts : []).map((p) => {
    const rec = p.record || {}, text = s(rec.text, 300);
    if (!text) return null;
    if ((p.labels || []).some((l) => NSFW.test(String(l.val || '')))) return null;
    const at = Date.parse(rec.createdAt || p.indexedAt || '') || now;
    if (now - at > 6 * H || at - now > 10 * M) return null;
    const pl = geoparse(text);
    if (!pl) return null;
    const handle = (p.author && p.author.handle) || '', rkey = String(p.uri || '').split('/').pop();
    return item({ id: 'bsky:' + rkey + ':' + handle, src: 'bluesky', kind: kindOf(text), title: text.slice(0, 120), text,
      url: handle && rkey ? `https://bsky.app/profile/${handle}/post/${rkey}` : '', lat: pl.lat + jitter(rkey), lng: pl.lng + jitter(handle),
      place: pl.n, who: handle ? '@' + handle : '', start: at, exp: at + 6 * H }, now);
  }).filter(Boolean);
}
const strip = (html) => String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export function normMastodon(list, now) {
  return (Array.isArray(list) ? list : []).map((st) => {
    if (st.sensitive || st.spoiler_text) return null;
    const text = s(strip(st.content), 300), at = Date.parse(st.created_at || '') || now;
    if (!text || now - at > 6 * H) return null;
    const pl = geoparse(text);
    if (!pl) return null;
    return item({ id: 'masto:' + st.id + ':' + s(st.uri, 60), src: 'mastodon', kind: kindOf(text), title: text.slice(0, 120), text,
      url: st.url || st.uri, lat: pl.lat + jitter(st.id), lng: pl.lng + jitter(st.uri), place: pl.n,
      who: st.account && st.account.acct ? '@' + st.account.acct : '', start: at, exp: at + 6 * H }, now);
  }).filter(Boolean);
}

/* --------------------------------------------------------------- fetchers */
export const fetchUSGS = async (now) => normUSGS(await getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson'), now);
export const fetchEONET = async (now) => normEONET(await getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=10&limit=150'), now);

export async function fetchTicketmaster(env, countries, now) {
  if (!env.TICKETMASTER_KEY) return [];
  const out = [];
  for (const cc of countries) {
    const u = `https://app.ticketmaster.com/discovery/v2/events.json?apikey=${encodeURIComponent(env.TICKETMASTER_KEY)}&countryCode=${cc}`
      + `&startDateTime=${isoZ(now - 3 * H)}&endDateTime=${isoZ(now + 24 * H)}&size=200&sort=date,asc`;
    out.push(...normTicketmaster(await getJSON(u), now));
  }
  return out;
}
export async function fetchSeatGeek(env, page, now) {
  if (!env.SEATGEEK_CLIENT_ID) return [];
  const u = `https://api.seatgeek.com/2/events?client_id=${encodeURIComponent(env.SEATGEEK_CLIENT_ID)}&datetime_utc.gte=${isoNoZ(now - 3 * H)}`
    + `&datetime_utc.lte=${isoNoZ(now + 24 * H)}&per_page=200&page=${page}&sort=datetime_utc.asc`;
  return normSeatGeek(await getJSON(u), now);
}
let bskyToken = null, bskyTokenAt = 0;
async function bskyAuth(env) {
  if (!env.BSKY_HANDLE || !env.BSKY_APP_PASSWORD) return null;
  if (bskyToken && Date.now() - bskyTokenAt < 60 * M) return bskyToken;
  const r = await getJSON('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: env.BSKY_HANDLE, password: env.BSKY_APP_PASSWORD }),
  });
  bskyToken = r.accessJwt; bskyTokenAt = Date.now();
  return bskyToken;
}
export async function fetchBluesky(env, queries, since, now) {
  const token = await bskyAuth(env).catch(() => null);
  const base = token ? 'https://bsky.social/xrpc' : 'https://public.api.bsky.app/xrpc';
  const out = [];
  for (const q of queries) {
    const u = `${base}/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=latest&limit=100&since=${encodeURIComponent(new Date(since).toISOString())}`;
    out.push(...normBluesky(await getJSON(u, token ? { headers: { authorization: 'Bearer ' + token } } : {}), now));
  }
  return out;
}
export async function fetchMastodon(env, tags, now) {
  const out = [];
  for (const inst of String(env.MASTODON_INSTANCES || 'mastodon.social').split(',').map((x) => x.trim()).filter(Boolean)) {
    for (const tag of tags) out.push(...normMastodon(await getJSON(`https://${inst}/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`), now));
  }
  return out;
}

/* ------------------------------------------- Claude web search (listings) */
// Docs: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
const WEB_KIND = { music: 'music', art: 'arts', food: 'event', party: 'music', hang: 'event', exercise: 'sports', work: 'event', dating: 'event' };
export function normWeb(list, area, now) {
  return (Array.isArray(list) ? list : []).slice(0, 20).map((x) => {
    if (!x || typeof x !== 'object' || !https(x.url)) return null; // every web find links to its source
    const st = Date.parse(x.start || '') || null, en = Date.parse(x.end || '') || null;
    if (st && (st < now - 24 * H || st > now + 7 * 24 * H)) return null;
    let lat = num(x.lat), lng = num(x.lng);
    if (!okLL(lat, lng) || Math.hypot(lat - area.lat, (lng - area.lng) * Math.cos(area.lat * Math.PI / 180)) > 2.2) { lat = area.lat + jitter(x.url); lng = area.lng + jitter(x.title); }
    return item({ id: 'web:' + s(x.url, 200), src: 'web', kind: WEB_KIND[x.cat] || 'event', title: x.title, text: [s(x.place, 60), s(x.summary, 200)].filter(Boolean).join(' · '),
      url: x.url, lat, lng, place: s(x.place, 60) || area.n, start: st, end: en, exp: en || (st ? st + 6 * H : now + 24 * H) }, now);
  }).filter(Boolean);
}
export async function fetchWebFinds(env, area, now) {
  if (!env.ANTHROPIC_API_KEY) return [];
  const today = new Date(now).toISOString().slice(0, 10);
  const prompt = `Find public events happening in or near ${area.n} (around ${area.lat.toFixed(2)}, ${area.lng.toFixed(2)}) today, ${today}, and over the next 3 days: concerts, art openings, markets, festivals, sports, meetups, community events. Search the web. Only include events with a specific date and their own public web page. Reply with only a JSON array of up to 12 objects with keys "title", "start" (ISO 8601), "end" (ISO 8601 or null), "place" (venue), "url", "summary" (one short sentence in your own words), "cat" (one of music, art, food, party, hang, exercise, work), "lat", "lng" (venue coordinates or null).`;
  const messages = [{ role: 'user', content: prompt }];
  let text = '';
  for (let turn = 0; turn < 3; turn++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': env.ANTHROPIC_VERSION || '2026-10-21', 'content-type': 'application/json' },
      body: JSON.stringify({ model: env.WEBFINDS_MODEL || 'claude-haiku-5-5', max_tokens: 3000, messages,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4, user_location: { type: 'approximate', city: area.n } }] }),
    });
    if (!r.ok) throw new Error('anthropic ' + r.status);
    const m = await r.json();
    text += (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (m.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: m.content });
  }
  const a = text.indexOf('['), b = text.lastIndexOf(']');
  let list = [];
  try { list = a >= 0 && b > a ? JSON.parse(text.slice(a, b + 1)) : []; } catch (e) { list = []; }
  return normWeb(list, area, now);
}

/** Areas worth a web search: where people, chats and drops are, else a rotating set of big cities. */
export function pickAreas(hot, tick) {
  const seen = new Set(), out = [];
  for (const h of hot) { const p = nearest(h.lat, h.lng); if (p && !seen.has(p.n)) { seen.add(p.n); out.push(p); } }
  const ROT = ['Santa Fe', 'Albuquerque', 'New York', 'Los Angeles', 'London', 'Tokyo', 'Mexico City', 'Berlin', 'Sao Paulo', 'Lagos', 'Mumbai', 'Sydney', 'Paris', 'Seoul', 'Toronto', 'Chicago'];
  for (let i = 0; out.length < 6 && i < ROT.length; i++) {
    const n = ROT[(tick * 3 + i) % ROT.length];
    if (!seen.has(n)) { const p = nearest(...coords(n)); if (p) { seen.add(n); out.push(p); } }
  }
  return out.slice(0, 6);
}
const coords = (n) => { const m = { 'Santa Fe': [35.69, -105.94], Albuquerque: [35.08, -106.65], 'New York': [40.71, -74.01], 'Los Angeles': [34.05, -118.24], London: [51.51, -0.13], Tokyo: [35.68, 139.69], 'Mexico City': [19.43, -99.13], Berlin: [52.52, 13.4], 'Sao Paulo': [-23.55, -46.63], Lagos: [6.52, 3.38], Mumbai: [19.08, 72.88], Sydney: [-33.87, 151.21], Paris: [48.86, 2.35], Seoul: [37.57, 126.98], Toronto: [43.65, -79.38], Chicago: [41.88, -87.63] }; return m[n] || [0, 0]; };

export const BSKY_QUERIES = ['live music tonight', 'happening now', 'concert tonight', 'show tonight', 'festival today', 'market today', 'parade today',
  'protest today', 'fireworks tonight', 'open mic tonight', 'pop up today', 'art opening tonight', 'block party', 'meetup tonight', 'game tonight'];
export const MASTO_TAGS = ['livemusic', 'concert', 'festival', 'protest', 'events', 'gig'];
