// Where the globe's live items come from. All free, no keys needed, each fails on its own:
// a slow or broken site never stops the others. Every item has the same shape:
// { id, src, kind, title, text, url, lat, lng, place, who, start, end, exp, ts } (+ mag for quakes)
//
// People:  Bluesky (public search), Mastodon (public hashtag timelines), placed by the city they name
// Events:  NYC permitted street events, notable festivals and exhibitions (Wikidata), rocket launches
// Nature:  USGS earthquakes, NASA EONET wildfires/storms/volcanoes, GDACS disaster alerts
// Sky:     the International Space Station's orbit (CelesTrak)
// Optional with a free key (set in /admin): Ticketmaster, SeatGeek
import { geoparse, byId, nearest, CREATIVE_HUBS } from '../public/places.js';
import { CURATED } from './curated.js';
import { badContent } from '../public/moderation.js';

const H = 36e5, M = 6e4, D = 864e5;
export const UA = 'DRIP-DROP/1.0 (+https://github.com/VootaIF/dripdrop-world)';
const s = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const num = (v) => { const x = typeof v === 'string' ? parseFloat(v) : v; return typeof x === 'number' && isFinite(x) ? x : null; };
const https = (u) => (typeof u === 'string' && /^https:\/\/[^\s<>"']{4,400}$/.test(u) ? u : '');
const okLL = (lat, lng) => lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
/** A small fixed offset from a seed, so posts about one city spread around it instead of stacking. */
export const jitter = (seed, size = 0.06) => { let h = 7; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) | 0; return ((Math.abs(h) % 1000) / 1000 - 0.5) * size; };
const decode = (t) => String(t || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const strip = (html) => decode(String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' ').replace(/<[^>]+>/g, ' '));

async function get(url, init = {}, ms = 12000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: c.signal, headers: { 'user-agent': UA, ...(init.headers || {}) } });
    if (!r.ok) throw Object.assign(new Error(url.split('?')[0] + ' -> ' + r.status), { status: r.status });
    return r;
  } finally { clearTimeout(t); }
}
export const getJSON = async (url, init, ms) => (await get(url, { ...init, headers: { accept: 'application/json', ...((init && init.headers) || {}) } }, ms)).json();
/** Read at most maxBytes of a big text feed, then stop: keeps the job light on CPU. */
export async function getText(url, init, ms, maxBytes = 2e6) {
  const r = await get(url, init, ms);
  if (!r.body || !r.body.getReader) return (await r.text()).slice(0, maxBytes);
  const reader = r.body.getReader(), dec = new TextDecoder();
  let out = '', n = 0;
  while (n < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length; out += dec.decode(value, { stream: true });
  }
  try { await reader.cancel(); } catch { /* done */ }
  return out;
}

export function item(o, now) {
  const lat = num(o.lat), lng = num(o.lng);
  if (!okLL(lat, lng) || !o.id || !o.title) return null;
  const it = {
    id: String(o.id).slice(0, 90), src: o.src, kind: o.kind || 'event', title: s(o.title, 140), text: s(o.text, 300),
    url: https(o.url), lat: +lat.toFixed(4), lng: +lng.toFixed(4), place: s(o.place, 70), who: s(o.who, 50),
    start: num(o.start), end: num(o.end), exp: Math.max(now + 20 * M, num(o.exp) || now + 3 * H), ts: now,
  };
  if (o.mag != null) it.mag = num(o.mag);
  if (o.cc) it.cc = s(o.cc, 2);
  return it;
}

/* ------------------------------------------------------------- people */
// Is a post about something happening (rather than an opinion or a link dump)?
export const HAPPENING = /\b(tonight|today|right now|happening|this (weekend|morning|afternoon|evening)|live (music|show|set)|show|concert|gig|festival|fest|parade|march|rally|protest|strike|vigil|market|fair|opening|exhibit\w*|party|game|match|meet ?up|open mic|karaoke|\bdj\b|screening|premiere|performance|fireworks|storm|snow\w*|blizzard|flood\w*|fire|smoke|earthquake|quake|outage|traffic|closed|crowd|line (around|out)|sold out|tickets|doors open|pop[- ]?up|food truck|block party|celebrat\w*|holiday lights|christmas market|tree lighting|countdown)\b/i;
const BAD_LABELS = /^(porn|sexual|sexual-figurative|nudity|graphic-media|gore|nsfl|!hide|!warn|!no-unauthenticated|spam|impersonation|intolerant|threat|rude)$/;
const kindOf = (t) => (/concert|gig|live music|\bdj\b|band|set tonight|open mic|karaoke|festival|fest\b|show tonight/i.test(t) ? 'music'
  : /\bgame\b|match|race|marathon|tournament|playoff|stadium/i.test(t) ? 'sports'
    : /gallery|exhibit|\bart\b|opening|museum|theat|comedy|film|screening|premiere|drag show/i.test(t) ? 'arts'
      : /food truck|food fest|tasting|brunch|happy hour|\bbbq\b|cook-?off|supper club/i.test(t) ? 'food'
        : /market|fair|pop[- ]?up|night market|bazaar/i.test(t) ? 'market'
          : /\bparty\b|club night|\brave\b|after ?party|watch party/i.test(t) ? 'party'
        : /protest|march|rally|strike|vigil|election|police|outage|closed|traffic/i.test(t) ? 'news'
          : /fire|smoke|storm|flood|quake|tornado|snow|blizzard|hurricane|heat ?wave/i.test(t) ? 'weather' : 'post');

/* --------------------------------------------------------------- art */
// DRIP DROP shows the art world only: a public post has to be about art to get on the map.
export const ART = /\b(art (show|opening|fair|walk|week|market|exhibit\w*|gallery|museum|studio|auction|festival)|art basel|frieze (london|new york|los angeles|seoul|masters|week|art)|tefaf|armory show|biennial|gallery|galleries|exhibit(ion|ions|s)?|museum|vernissage|biennale?|artists?' reception|opening reception|open studios?|sculpture|sculptor|paintings?|painter|plein air|live painting|mural|printmaking|ceramics|pottery show|watercolou?rs?|oil on canvas|fine art|street art|art auction|installation art|artist talk|solo show|group show|new work)\b/i;
export const artKind = (t) => (/(gallery|art|exhibition|exhibit|grand|show) opening|opening (night|reception|tonight|today)|reception|vernissage|first friday|art walk|opens (tonight|today|friday|saturday)/i.test(t) ? 'opening'
  : /live painting|painting live|plein air|demo(nstration)?\b|open studios?|artist at work/i.test(t) ? 'livepaint'
    : /sculpt|bronze|ceramic|pottery|installation/i.test(t) ? 'sculpture'
      : /auction|art fair|biennale?|biennial|art market|art week|art basel|frieze|tefaf|armory show/i.test(t) ? 'fair'
        : /artist talk|lecture|panel|in conversation|book signing/i.test(t) ? 'talk'
          : /exhibit|museum|on view|solo show|group show|retrospective/i.test(t) ? 'exhibition'
            : /new (work|painting|piece|print)|just finished|available now|for sale|oil on|acrylic on|watercolou?r/i.test(t) ? 'newart' : 'art');

/* ------------------------------------------------- music and the stage */
// Music is art too (Jeffrey, Dec 16 2026): the map is for all creative events. A public post gets on it when it is about
// art, live music, a festival, the stage or film.
export const MUSIC = /\b(live music|concert|gig tonight|playing (tonight|live)|live (band|set|show|jazz)|dj set|open mic|jazz (night|club|festival)|music festival|festival line-?up|album release (show|party)|record release show|listening party|symphony|orchestra|philharmonic|opera|recital|chamber music|choir concert|sound ?check|on tour|tour (dates|stop|kicks off)|headlin(ing|er)|residency|songwriters? (night|round)|karaoke night|rave|theat(er|re) (premiere|opening|production|festival)|opening night|ballet|dance performance|contemporary dance|stand-?up (show|night)|comedy (show|night)|improv show|poetry (reading|slam)|spoken word|film (screening|festival|premiere)|screening tonight|short film|art(s)? festival|street festival|fringe festival|carnival|block party)\b/i;
// Food & Drink events only (Dec 18 2026), not people's lunches: tastings, pop-ups, happy hours, food trucks, night markets.
export const FOOD = /\b(wine tasting|beer tasting|whiskey tasting|mezcal tasting|tasting menu|tasting room|happy hour|pop-?up (dinner|kitchen|restaurant|bar|brunch|bakery)|supper club|chef'?s table|food truck|food festival|food hall|night market|farmers'? market|wine dinner|beer garden|brewery (opening|release)|cocktail (night|class|pop-?up))\b/i;
// Photography and fashion (Jeffrey, Dec 18 2026): shows, walks, runway and pop-ups; not every photo or outfit post.
export const PHOTO = /\b(photo(graphy)? (exhibition|exhibit|show|opening|festival|walk|fair|talk|workshop|contest)|photowalk|photographers? (talk|meetup|showcase)|portrait (session|day|pop-?up)|darkroom (workshop|class|open house)|camera club|film photography (meetup|walk|workshop))\b/i;
export const FASHION = /\b(fashion (show|week|event|pop-?up|market|night|exhibition)|runway show|trunk show|sample sale|vintage (market|fair|pop-?up|clothing sale)|designer pop-?up|lookbook (launch|release)|clothing swap|style swap|thrift (market|pop-?up)|textile (show|exhibition))\b/i;
export const CREATIVE = { test: (t) => ART.test(t) || MUSIC.test(t) || FOOD.test(t) || PHOTO.test(t) || FASHION.test(t) };
export const stageKind = (t) => (/film (screening|festival|premiere)|screening|short film|cinema/i.test(t) ? 'film'
  : /theat(er|re)|ballet|dance|opening night|stand-?up|comedy|improv|poetry|spoken word/i.test(t) ? 'performance'
    : /festival|carnival|block party|fringe/i.test(t) ? 'festival' : 'music');
/** Which section a public post belongs in: the art sections when it is about art, otherwise music, festival, performance or film. */
export const creativeKind = (t) => (FASHION.test(t) ? 'fashion' : PHOTO.test(t) ? 'photo' : ART.test(t) ? artKind(t) : MUSIC.test(t) ? stageKind(t) : 'food');

/* ------------------------------------------------- researched events */
// Real events looked up on organizers' own pages (see src/curated.js): the facts (name, dates, venue), a line in our own
// words, and a link to the official page. On the map from three weeks before they start until they end.
const CUR_KINDS = new Set(['exhibition', 'fair', 'opening', 'sculpture', 'talk', 'art', 'livepaint', 'music', 'festival', 'performance', 'film', 'photo', 'fashion']);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? Date.parse(iso + 'T00:00:00Z') : NaN);
const md = (t) => { const d = new Date(t); return MON[d.getUTCMonth()] + ' ' + d.getUTCDate(); };
export function curatedWhen(start, end, now) {
  if (end - start < 24 * H) return (start > now ? '' : 'Today · ') + md(start);
  if (start <= now) return 'Through ' + md(end);
  return new Date(start).getUTCMonth() === new Date(end).getUTCMonth() ? md(start) + ' – ' + new Date(end).getUTCDate() : md(start) + ' – ' + md(end);
}
export function normCurated(list, now) {
  const exp6 = Math.ceil((now + 26 * H) / (6 * H)) * 6 * H; // steady for hours at a time, so unchanged events are not re-sent every run
  return (Array.isArray(list) ? list : []).map((e, i) => {
    if (!e || !e.id || !CUR_KINDS.has(e.kind)) return null;
    const start = dayOf(e.start), end = dayOf(e.end);
    if (!(start <= end)) return null;
    const over = end + 36 * H; // the last day, with room for every time zone
    if (over < now || start > now + 21 * 24 * H) return null;
    const city = String(e.city || '').split(',')[0].trim();
    const it = item({ id: 'cur:' + e.id, src: 'curated', kind: e.kind, title: e.title, text: e.text, url: e.url, lat: e.lat, lng: e.lng,
      place: [e.venue, city].filter(Boolean).join(', '), who: '', start: start > now ? start : null, end: over, exp: Math.min(exp6, over) }, now);
    if (!it || !it.url) return null; // every researched event links to its official page
    it.ts = now - i * 1000;
    it.when = curatedWhen(start, end, now);
    return it;
  }).filter(Boolean);
}

/* ---------------------------------------------- Acosta Strong Fine Art */
// New artwork straight from the gallery's own website (WooCommerce Store API, public, no key). Shown with the gallery's
// permission (Jeffrey, Dec 16 2026). The spot is 200 Canyon Road; the page snaps it to the gallery's pin on the map.
// where OpenStreetMap puts the gallery (its dot on the map), so the artwork sits on it
export const ACOSTA_AT = { lat: 35.68354, lng: -105.93388, name: 'Acosta Strong Fine Art', addr: '200 Canyon Road, Santa Fe' };
const shouty = (t) => (t.match(/[A-ZÀ-Þ]/g) || []).length > (t.match(/[a-zß-ÿ]/g) || []).length;
const nice = (t) => (shouty(t) ? t.toLowerCase().replace(/(^|[\s\-(“"'/])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Of|The|In|On|At|And|For|To|A|An|De|Del|La|El|Y)\b/g, (w, _1, i) => (i ? w.toLowerCase() : w)) : t);
/** The gallery writes titles a few ways: “TITLE” BY ARTIST, TITLE – By Artist, TITLE By Artist, TITLE – ARTIST. → [title, artist] */
export function artParts(raw) {
  const name = decode(String(raw || '')).replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
  const unq = (t) => t.replace(/^[“"'‘\s]+|[”"'’\s]+$/g, '').replace(/\s*[–—-]\s*$/, '').replace(/[”"]$/, '').trim();
  let cut = -1, skip = 0;
  for (const m of name.matchAll(/\s+(?:[–—-]\s*)?by\s+/gi)) { cut = m.index; skip = m[0].length; } // the last "by"
  if (cut < 0) { const m = /\s[–—-]\s+(?=[^–—-]+$)/.exec(name); if (m) { cut = m.index; skip = m[0].length; } } // or the last dash
  const tidy = (t) => { const u = unq(t); return (u.match(/[“”"]/g) || []).length % 2 ? u.replace(/[“”"]/g, '') : u; }; // a quote mark left without its pair
  if (cut < 1) return [tidy(name), ''];
  return [tidy(name.slice(0, cut)), name.slice(cut + skip).trim()];
}
/** A picture sized for a phone (about 600 px wide) when the website offers one, so the full-size photo is not downloaded. */
export function artImg(im) {
  if (!im) return '';
  let best = '', bw = 0;
  for (const part of String(im.srcset || '').split(',')) {
    const m = /^\s*(\S+)\s+(\d+)w\s*$/.exec(part);
    if (!m || !https(m[1])) continue;
    const w = +m[2];
    if (!best || (bw < 500 && w > bw) || (w >= 500 && w < bw)) { best = m[1]; bw = w; }
  }
  return best || im.thumbnail || im.src || '';
}
export function normAcosta(list, now) {
  const exp = Math.ceil((now + 26 * H) / (6 * H)) * 6 * H; // steady for hours at a time, so unchanged pieces are not re-sent every run
  return (Array.isArray(list) ? list : []).map((p, i) => {
    if (!p || !p.id || !p.name || p.is_in_stock === false) return null;
    if (p.type === 'grouped') return null; // a page of many pieces, not one artwork
    const [t0, a0] = artParts(p.name);
    const title = nice(t0), artist = nice(a0);
    const pr = p.prices || {}, minor = +pr.currency_minor_unit || 0, raw = +pr.price;
    const amount = raw > 0 ? raw / 10 ** minor : 0;
    const img = artImg(p.images && p.images[0]);
    const it = item({ id: 'acosta:' + p.id, src: 'acosta', kind: 'artwork', title, text: s(strip(p.short_description), 200), url: p.permalink,
      lat: ACOSTA_AT.lat, lng: ACOSTA_AT.lng, place: ACOSTA_AT.name, cc: 'US', who: artist, start: null, exp }, now);
    if (!it) return null;
    it.ts = now - i * 1000; // the website lists newest first; keep that order
    if (amount) it.price = (pr.currency_prefix || '$') + amount.toLocaleString('en-US', { maximumFractionDigits: amount % 1 ? 2 : 0 });
    if (https(img)) it.img = img;
    return it;
  }).filter(Boolean);
}

export function normBluesky(j, now, hint) {
  return (j && Array.isArray(j.posts) ? j.posts : []).map((p) => {
    const rec = p.record || {}, a = p.author || {};
    const text = s(rec.text, 300);
    if (text.length < 20 || rec.reply) return null;
    const labels = [...(p.labels || []), ...(a.labels || [])].map((l) => String((l && l.val) || ''));
    if (labels.some((v) => BAD_LABELS.test(v))) return null;
    const at = Date.parse(rec.createdAt || p.indexedAt || '') || now;
    if (now - at > 3 * H || at - now > 10 * M) return null;
    if (!CREATIVE.test(text) || badContent(text)) return null;
    const pl = geoparse(text, hint);
    if (!pl) return null;
    const handle = a.handle || '', rkey = String(p.uri || '').split('/').pop();
    if (!handle || !rkey) return null;
    return item({ id: 'bsky:' + rkey, src: 'bluesky', kind: creativeKind(text), title: text, text, url: `https://bsky.app/profile/${handle}/post/${rkey}`,
      lat: pl.lat + jitter(rkey), lng: pl.lng + jitter(handle), place: pl.n, cc: pl.cc, who: '@' + handle, start: at, exp: at + 3 * H }, now);
  }).filter(Boolean);
}

export function normMastodon(list, now, fromCityTag) {
  return (Array.isArray(list) ? list : []).map((st) => {
    const a = st.account || {};
    if (st.sensitive || st.spoiler_text || st.visibility !== 'public' || st.in_reply_to_id) return null;
    if (a.noindex === true || a.discoverable === false || (fromCityTag && a.bot)) return null;
    const text = s(strip(st.content), 300), at = Date.parse(st.created_at || '') || now;
    if (text.length < 20 || now - at > 3 * H || badContent(text)) return null;
    if (!CREATIVE.test(text)) return null;
    const pl = geoparse(text);
    if (!pl) return null;
    return item({ id: 'masto:' + s(st.uri || st.id, 80), src: 'mastodon', kind: creativeKind(text), title: text, text, url: st.url || st.uri,
      lat: pl.lat + jitter(st.id), lng: pl.lng + jitter(st.uri), place: pl.n, cc: pl.cc, who: a.acct ? '@' + a.acct : '', start: at, exp: at + 3 * H }, now);
  }).filter(Boolean);
}

/* ------------------------------------------------------------- nature */
export function normUSGS(j, now) {
  return (j && Array.isArray(j.features) ? j.features : []).map((f) => {
    const p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [];
    const mag = num(p.mag), t = num(p.time) || now;
    if (mag == null || mag < 1.5 || now - t > 24 * H) return null;
    return item({ id: 'usgs:' + f.id, src: 'usgs', kind: 'quake', title: 'M' + mag.toFixed(1) + ' earthquake', text: s(p.place, 120), mag,
      url: p.url, lat: c[1], lng: c[0], place: s(p.place, 70), start: t, exp: t + 24 * H }, now);
  }).filter(Boolean);
}
const EONET_KIND = { wildfires: 'fire', severeStorms: 'storm', volcanoes: 'volcano', floods: 'flood', earthquakes: 'quake', dustHaze: 'nature',
  snow: 'storm', seaLakeIce: 'ice', landslides: 'nature', tempExtremes: 'nature', drought: 'nature', manmade: 'nature', waterColor: 'nature' };
export function normEONET(j, now) {
  return (j && Array.isArray(j.events) ? j.events : []).map((e) => {
    const g = (Array.isArray(e.geometry) ? e.geometry : []).filter((x) => x && x.type === 'Point').pop();
    if (!g) return null;
    const cat = (e.categories && e.categories[0]) || {};
    const t = Date.parse(g.date) || now;
    return item({ id: 'eonet:' + e.id, src: 'eonet', kind: EONET_KIND[cat.id] || 'nature', title: e.title, text: cat.title || '',
      url: (e.sources && e.sources[0] && e.sources[0].url) || e.link, lat: g.coordinates[1], lng: g.coordinates[0], start: t, exp: now + 3 * H }, now);
  }).filter(Boolean);
}
const GDACS_KIND = { TC: 'storm', FL: 'flood', VO: 'volcano', DR: 'nature', WF: 'fire', EQ: 'quake', TS: 'flood' };
const GDACS_NAME = { TC: 'Tropical cyclone', FL: 'Flood', VO: 'Volcano', DR: 'Drought', WF: 'Wildfire', EQ: 'Earthquake', TS: 'Tsunami' };
const TAG_RX = {};
const tag = (blk, t) => {
  const rx = TAG_RX[t] || (TAG_RX[t] = new RegExp('<' + t + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + t + '>'));
  const m = blk.match(rx);
  return m ? decode(m[1]).trim() : '';
};
export function normGDACS(xml, now) {
  const out = [];
  for (const blk of String(xml || '').split(/<item[\s>]/).slice(1)) {
    if (!blk.includes('</item>')) break; // cut off by the size limit
    const type = tag(blk, 'gdacs:eventtype'), level = tag(blk, 'gdacs:alertlevel');
    if (!GDACS_KIND[type] || (type === 'EQ' && level === 'Green')) continue; // small quakes come from USGS
    const lat = num(tag(blk, 'geo:lat')), lng = num(tag(blk, 'geo:long'));
    const to = Date.parse(tag(blk, 'gdacs:todate')) || now, from = Date.parse(tag(blk, 'gdacs:fromdate')) || now;
    if (now - to > 4 * D) continue;
    const country = tag(blk, 'gdacs:country');
    const id = tag(blk, 'gdacs:eventid') || tag(blk, 'guid');
    out.push(item({ id: 'gdacs:' + type + id, src: 'gdacs', kind: GDACS_KIND[type], title: (level ? level + ' alert: ' : '') + (GDACS_NAME[type] || type) + (country ? ' in ' + country : ''),
      text: s(strip(tag(blk, 'description')), 240) || s(tag(blk, 'title'), 160), url: tag(blk, 'link'), lat, lng, place: country, start: from, exp: now + 3 * H }, now));
  }
  return out.filter(Boolean);
}

/* ------------------------------------------------------------- events */
export function normLaunches(j, now) {
  return (j && Array.isArray(j.results) ? j.results : []).map((l) => {
    const t = Date.parse(l.net || '') || null;
    if (!t || t < now - 2 * H || t > now + 48 * H) return null;
    const pad = l.pad || {}, loc = pad.location || {};
    const who = (l.launch_service_provider && l.launch_service_provider.name) || '';
    const status = (l.status && (l.status.abbrev || l.status.name)) || '';
    return item({ id: 'll2:' + l.id, src: 'launch', kind: 'launch', title: 'Rocket launch: ' + s(l.name, 100),
      text: [who, pad.name, loc.name, status].filter(Boolean).join(' · '), url: 'https://www.google.com/search?q=' + encodeURIComponent(l.name + ' launch'),
      lat: pad.latitude, lng: pad.longitude, place: s(loc.name, 70), start: t, exp: t + 3 * H }, now);
  }).filter(Boolean);
}
const BOROUGH = { Manhattan: [40.7831, -73.9712], Brooklyn: [40.6782, -73.9442], Queens: [40.7282, -73.7949], Bronx: [40.8448, -73.8648], 'Staten Island': [40.5795, -74.1502] };
const NYC_SKIP_NAME = /closure|construction|maintenance|film|shoot|load[- ]?(in|out)|crane|sidewalk|utility|repair|paving|permit|tree|cleanup|street work/i;
const NYC_SKIP_TYPE = /sport|construction|production|filming|stationary|clean|maintenance/i;
/** NYC's times have no zone: read them as New York local time. */
export function nyTime(local, now) {
  const t = Date.parse(String(local || '').slice(0, 19) + 'Z');
  if (!t) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(t)).reduce((o, p) => ((o[p.type] = p.value), o), {});
  const asNY = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}:00Z`);
  return t + (t - asNY);
}
export function normNYC(list, now) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((e) => {
    const name = s(e.event_name, 100), type = s(e.event_type, 60), boro = BOROUGH[e.event_borough];
    if (!name || !boro || NYC_SKIP_NAME.test(name) || NYC_SKIP_TYPE.test(type)) return null;
    const key = (name + '|' + e.event_borough).toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const st = nyTime(e.start_date_time, now), en = nyTime(e.end_date_time, now);
    if (en && en < now) return null;
    const loc = s(String(e.event_location || '').split(':')[0], 80);
    return item({ id: 'nyc:' + (e.event_id || key), src: 'nyc', kind: /parade/i.test(type + name) ? 'party' : /market/i.test(type + name) ? 'market' : 'event',
      title: name.replace(/\b([A-Z])([A-Z]+)\b/g, (m, a, b) => a + b.toLowerCase()), text: [type, loc].filter(Boolean).join(' · '),
      url: 'https://data.cityofnewyork.us/City-Government/NYC-Permitted-Event-Information/tvpp-9vvx',
      lat: boro[0] + jitter(key + 'a', 0.05), lng: boro[1] + jitter(key + 'b', 0.05), place: e.event_borough + ', New York', cc: 'US', start: st, end: en, exp: en || now + 6 * H }, now);
  }).filter(Boolean);
}
const WD_KIND = { Q868557: 'music', Q132241: 'party', Q220505: 'arts', Q667276: 'arts', Q464980: 'arts', Q57305: 'market', Q2020153: 'event', Q4618: 'party', Q1407225: 'event' };
export const WIKIDATA_QUERY = `SELECT ?e ?eLabel ?cls ?s ?en ?coord ?locLabel WHERE {
  VALUES ?cls { wd:Q132241 wd:Q868557 wd:Q220505 wd:Q667276 wd:Q464980 wd:Q57305 wd:Q2020153 wd:Q4618 wd:Q1407225 }
  ?e wdt:P31 ?cls; wdt:P580 ?s; wdt:P582 ?en.
  FILTER(?s <= NOW() && ?en >= NOW() && ?en < NOW() + "P120D"^^xsd:duration)
  OPTIONAL { ?e wdt:P276 ?loc. }
  { ?e wdt:P625 ?coord } UNION { ?e wdt:P276/wdt:P625 ?coord } UNION { ?e wdt:P131/wdt:P625 ?coord }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} LIMIT 300`;
export function normWikidata(j, now) {
  const seen = new Set();
  return ((j && j.results && j.results.bindings) || []).map((b) => {
    const qid = String((b.e && b.e.value) || '').split('/').pop(), title = b.eLabel && b.eLabel.value;
    if (!qid || seen.has(qid) || !title || /^Q\d+$/.test(title)) return null;
    const m = String((b.coord && b.coord.value) || '').match(/Point\(([-\d.eE]+) ([-\d.eE]+)\)/);
    if (!m) return null;
    seen.add(qid);
    const en = Date.parse((b.en && b.en.value) || '') || now + D;
    const lat = +m[2], lng = +m[1], p = nearest(lat, lng, 120);
    return item({ id: 'wd:' + qid, src: 'wikidata', kind: WD_KIND[String(b.cls && b.cls.value).split('/').pop()] || 'event', title,
      text: [b.locLabel && b.locLabel.value, 'until ' + new Date(en).toISOString().slice(0, 10)].filter(Boolean).join(' · '),
      url: 'https://www.wikidata.org/wiki/' + qid, lat, lng, place: (b.locLabel && b.locLabel.value) || (p ? p.n : ''), cc: p ? p.cc : '',
      start: Date.parse((b.s && b.s.value) || '') || null, end: en, exp: Math.min(en + 6 * H, now + 12 * H) }, now);
  }).filter(Boolean);
}
const TM_KIND = { Music: 'music', 'Arts & Theatre': 'performance', Film: 'film' }; // creative events only: sports and the rest are left out
export function normTicketmaster(j, now) {
  return ((j && j._embedded && j._embedded.events) || []).map((e) => {
    const v = (e._embedded && e._embedded.venues && e._embedded.venues[0]) || {}, loc = v.location || {};
    const st = Date.parse((e.dates && e.dates.start && (e.dates.start.dateTime || e.dates.start.localDate)) || '') || null;
    const en = Date.parse((e.dates && e.dates.end && e.dates.end.dateTime) || '') || null;
    const seg = e.classifications && e.classifications[0] && e.classifications[0].segment && e.classifications[0].segment.name;
    const place = [v.name, v.city && v.city.name].filter(Boolean).join(', ');
    if (!TM_KIND[seg]) return null;
    return item({ id: 'tm:' + e.id, src: 'ticketmaster', kind: TM_KIND[seg], title: e.name, text: place, url: e.url,
      lat: loc.latitude, lng: loc.longitude, place, start: st, end: en, exp: en || (st ? st + 5 * H : now + 12 * H) }, now);
  }).filter(Boolean);
}
const SG_SPORT = /nba|nfl|mlb|nhl|ncaa|soccer|mls|wnba|hockey|baseball|football|basketball|tennis|golf|boxing|mma|wrestling|racing|sports/;
export function normSeatGeek(j, now) {
  return (j && Array.isArray(j.events) ? j.events : []).map((e) => {
    const v = e.venue || {}, loc = v.location || {}, t = String(e.type || '');
    const st = e.datetime_utc ? Date.parse(e.datetime_utc + 'Z') : null;
    const kind = t === 'concert' ? 'music' : t === 'music_festival' ? 'festival' : SG_SPORT.test(t) ? '' : /classical|opera/.test(t) ? 'music' : /film/.test(t) ? 'film' : /theater|broadway|comedy|dance/.test(t) ? 'performance' : '';
    if (!kind) return null; // creative events only
    const place = [v.name, v.city].filter(Boolean).join(', ');
    return item({ id: 'sg:' + e.id, src: 'seatgeek', kind, title: e.title || e.short_title, text: place, url: e.url,
      lat: loc.lat, lng: loc.lon, place, start: st, exp: st ? st + 5 * H : now + 12 * H }, now);
  }).filter(Boolean);
}
export function parseTLE(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => l.startsWith('1 '));
  if (i < 0 || !lines[i + 1] || !lines[i + 1].startsWith('2 ') || lines[i].length < 60) return null;
  return { name: i > 0 ? lines[i - 1] : 'ISS', l1: lines[i], l2: lines[i + 1] };
}

/* ----------------------------------------------------------- the jobs */
// How often each source runs (the cron fires every minute; a few sources run each time).
// What runs on a timer in DRIP DROP (Bluesky runs every minute on top of this). The general-interest sources further up
// (earthquakes, storms, launches, NYC events, Wikidata, the space station) are no longer scheduled.
// Ticketmaster and SeatGeek only run once their free key has been added in /admin.
export const SCHEDULE = { acosta: 60 * M, curated: 60 * M, mastodon: 2 * M, ticketmaster: 30 * M, seatgeek: 60 * M };
export const EVENT_QUERIES = ['live music tonight', 'happening now', 'concert tonight', 'show tonight', 'festival today', 'parade today',
  'street fair', 'farmers market', 'art opening tonight', 'gallery opening', 'open mic tonight', 'comedy show tonight', 'dj set tonight',
  'block party', 'night market', 'pop up today', 'protest today', 'rally today', 'march today', 'fireworks tonight', 'power outage',
  'snow storm today', 'wildfire smoke', 'earthquake felt', 'watch party tonight', 'meetup tonight', 'free event today', 'this weekend festival',
  'sold out show tonight', 'crowd downtown', 'game tonight', 'christmas market', 'holiday lights tonight', 'tree lighting tonight',
  'drag show tonight', 'karaoke tonight', 'food truck today', 'grand opening today', 'record store', 'gig tonight'];
// One of these is searched each minute, so every category on the globe (music, arts, sports, food, parties, news) keeps getting fresh posts.
export const EVENT_WORDS = ['festival', 'concert', 'downtown', 'live music', 'protest', 'parade', 'fireworks', 'tonight', 'street fair', 'night market',
  'gig', 'art opening', 'marathon', 'power outage', 'snow', 'earthquake', 'block party', 'farmers market', 'open mic', 'christmas market',
  'gallery opening', 'food truck', 'game tonight', 'watch party', 'dj set', 'film screening', 'karaoke', 'pop up', 'rally', 'match today'];
export const CITY_ROTATION = ['new-york', 'los-angeles', 'chicago', 'london', 'toronto', 'san-francisco', 'austin', 'seattle', 'portland', 'denver',
  'santa-fe', 'albuquerque', 'boston', 'philadelphia', 'washington-dc', 'atlanta', 'miami', 'new-orleans', 'nashville', 'detroit', 'minneapolis',
  'houston', 'dallas', 'phoenix', 'las-vegas', 'san-diego', 'oakland', 'honolulu', 'pittsburgh', 'baltimore', 'montreal', 'vancouver', 'mexico-city',
  'dublin', 'manchester', 'glasgow', 'edinburgh', 'paris', 'berlin', 'amsterdam', 'barcelona', 'madrid', 'lisbon', 'rome', 'milan', 'stockholm',
  'copenhagen', 'oslo', 'helsinki', 'vienna', 'prague', 'warsaw', 'istanbul', 'tel-aviv', 'dubai', 'mumbai', 'delhi', 'bangalore', 'singapore',
  'tokyo', 'osaka', 'seoul', 'taipei', 'hong-kong', 'manila', 'jakarta', 'bangkok', 'sydney', 'melbourne', 'brisbane', 'auckland', 'wellington',
  'sao-paulo', 'rio-de-janeiro', 'buenos-aires', 'santiago', 'bogota', 'lima', 'lagos', 'nairobi', 'johannesburg', 'cape-town', 'cairo',
  'salt-lake-city', 'kansas-city', 'st-louis', 'cleveland', 'columbus', 'tampa', 'orlando', 'charlotte', 'raleigh', 'richmond', 'sacramento'];
export const MASTO_TAGS = ['art', 'exhibition', 'gallery', 'contemporaryart', 'painting', 'sculpture', 'museum', 'artopening', 'streetart', 'artfair', 'artbasel', 'artweek', 'livemusic', 'concert', 'jazz', 'musicfestival', 'theatre', 'filmfestival'];
export const MASTO_CITY_TAGS = ['nyc', 'london', 'berlin', 'paris', 'tokyo', 'toronto', 'sanfrancisco', 'seattle', 'portland', 'chicago', 'losangeles',
  'amsterdam', 'vienna', 'hamburg', 'munich', 'melbourne', 'sydney', 'montreal', 'vancouver', 'dublin', 'glasgow', 'manchester', 'brooklyn',
  'philadelphia', 'boston', 'austin', 'denver', 'minneapolis', 'barcelona', 'madrid', 'lisbon', 'rome', 'milan', 'copenhagen', 'stockholm', 'oslo',
  'helsinki', 'zurich', 'prague', 'warsaw', 'cologne', 'leipzig', 'brussels', 'auckland', 'wellington', 'oakland', 'atlanta', 'neworleans'];

export const ART_CITY_WORDS = ['gallery', 'live music', 'art', 'concert', 'exhibition', 'music festival', 'museum', 'jazz', 'art opening', 'theatre'];
export const ART_QUERIES = ['photography exhibition', 'fashion show', 'gallery opening', 'art exhibition', 'opening reception', 'new painting', 'art fair', 'museum exhibition', 'sculpture',
  'live painting', 'open studio', 'art walk', 'solo show', 'group show', 'plein air', 'artist talk', 'art auction', 'mural', 'now on view', 'first friday art', 'Art Basel', 'Frieze art fair', 'art week', 'biennale', 'gallery weekend'];
export const MUSIC_QUERIES = ['live music tonight', 'concert tonight', 'open mic tonight', 'dj set tonight', 'jazz night', 'album release show', 'music festival',
  'symphony tonight', 'opera tonight', 'film screening tonight', 'poetry reading', 'dance performance', 'opening night theatre', 'comedy show tonight'];
// New Mexico is home, so it is looked at more often than anywhere else (Jeffrey, Dec 16 2026): one search in every four minutes.
export const NM_QUERIES = [['Canyon Road gallery', 'santa-fe'], ['Santa Fe art', 'santa-fe'], ['Taos art', 'taos'], ['Santa Fe gallery opening', 'santa-fe'], ['Albuquerque art', 'albuquerque'], ['Santa Fe exhibition', 'santa-fe']];
/** The searches for this minute: two cities paired with an art word, and one art phrase anywhere (every fourth minute, a New Mexico search instead). */
export function bskyPlan(minute) {
  const out = [];
  for (const k of [0, 1]) {
    // first a major art market (each comes round about every half hour), then the next city of the whole list
    const city = byId.get(k ? CITY_ROTATION[minute % CITY_ROTATION.length] : CREATIVE_HUBS[minute % CREATIVE_HUBS.length]);
    if (city) out.push({ q: city.n + ' ' + ART_CITY_WORDS[(minute + k) % ART_CITY_WORDS.length], hint: city.id, limit: 60 });
  }
  if (minute % 4 === 2) { const [q, hint] = NM_QUERIES[Math.floor(minute / 4) % NM_QUERIES.length]; out.push({ q, hint, limit: 50 }); }
  else { const half = Math.floor(minute / 2); out.push({ q: minute % 2 ? MUSIC_QUERIES[half % MUSIC_QUERIES.length] : ART_QUERIES[half % ART_QUERIES.length], limit: 50 }); } // art one minute, music the next
  return out;
}
export function mastoPlan(minute, instances) {
  const inst = instances[Math.floor(minute / 2) % instances.length];
  const useCity = Math.floor(minute / 2) % 2 === 0;
  const list = useCity ? MASTO_CITY_TAGS : MASTO_TAGS;
  return { inst, tag: list[Math.floor(minute / 4) % list.length], city: useCity };
}

export const fetchers = {
  acosta: async (ctx) => normAcosta(await getJSON('https://acostastrong.com/wp-json/wc/store/v1/products?per_page=30&orderby=date&order=desc', {}, 15000), ctx.now),
  async bluesky(ctx) {
    const out = [];
    for (const { q, hint, limit } of bskyPlan(ctx.minute)) {
      const u = `https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?sort=latest&limit=${limit || 50}&q=` + encodeURIComponent(q);
      out.push(...normBluesky(await getJSON(u), ctx.now, hint));
    }
    return out;
  },
  async mastodon(ctx) {
    // mstdn.social is left out: it only shows hashtags to signed-in users (it answered 422).
    const insts = String(ctx.env.MASTODON_INSTANCES || 'mastodon.social,mas.to').split(',').map((x) => x.trim()).filter(Boolean);
    const { inst, tag, city } = mastoPlan(ctx.minute, insts);
    // If a server starts asking for sign-in (401, 403 or 422), read the same hashtag from the next one instead.
    let last;
    for (const host of [inst, ...insts.filter((x) => x !== inst)]) {
      try { return normMastodon(await getJSON(`https://${host}/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`), ctx.now, city); }
      catch (e) { last = e; if (![401, 403, 422].includes(e && e.status)) throw e; }
    }
    throw last;
  },
  usgs: async (ctx) => normUSGS(await getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson'), ctx.now),
  eonet: async (ctx) => normEONET(await getJSON('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=60&limit=300'), ctx.now),
  gdacs: async (ctx) => normGDACS(await getText('https://www.gdacs.org/xml/rss.xml', {}, 15000, 600000), ctx.now),
  launches: async (ctx) => normLaunches(await getJSON('https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=15&mode=normal'), ctx.now),
  async nyc(ctx) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ctx.now)); // YYYY-MM-DD
    const where = encodeURIComponent(`start_date_time <= '${day}T23:59:59' AND end_date_time >= '${day}T00:00:00'`);
    return normNYC(await getJSON(`https://data.cityofnewyork.us/resource/tvpp-9vvx.json?$limit=600&$where=${where}`), ctx.now);
  },
  wikidata: async (ctx) => normWikidata(await getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(WIKIDATA_QUERY),
    { headers: { accept: 'application/sparql-results+json' } }, 25000), ctx.now),
  async iss(ctx) {
    let tle = null;
    try { tle = parseTLE(await getText('https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE', {}, 8000, 4000)); } catch { tle = null; }
    if (!tle) { // backup source
      const j = await getJSON('https://api.wheretheiss.at/v1/satellites/25544/tles?format=json', {}, 8000);
      if (j && j.line1 && j.line2) tle = { name: 'ISS', l1: j.line1, l2: j.line2 };
    }
    if (tle) ctx.iss = { ...tle, ts: ctx.now };
    return [];
  },
  curated: async (ctx) => normCurated(CURATED, ctx.now),
  async ticketmaster(ctx) {
    const key = ctx.keys.TICKETMASTER_KEY;
    if (!key) return [];
    const cc = ['US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'MX', 'DE', 'ES', 'NL', 'FR', 'BE'];
    const pick = [cc[(ctx.minute / 30 | 0) % cc.length], cc[((ctx.minute / 30 | 0) + 6) % cc.length]];
    const iso = (t) => new Date(t).toISOString().slice(0, 19) + 'Z';
    const out = [];
    for (const c of pick) {
      const u = `https://app.ticketmaster.com/discovery/v2/events.json?apikey=${encodeURIComponent(key)}&countryCode=${c}&startDateTime=${iso(ctx.now - 3 * H)}&endDateTime=${iso(ctx.now + 24 * H)}&size=150&sort=date,asc`;
      out.push(...normTicketmaster(await getJSON(u), ctx.now));
    }
    return out;
  },
  async seatgeek(ctx) {
    const id = ctx.keys.SEATGEEK_CLIENT_ID;
    if (!id) return [];
    const iso = (t) => new Date(t).toISOString().slice(0, 19);
    const u = `https://api.seatgeek.com/2/events?client_id=${encodeURIComponent(id)}&datetime_utc.gte=${iso(ctx.now - 3 * H)}&datetime_utc.lte=${iso(ctx.now + 24 * H)}&per_page=150&page=${(ctx.minute / 60 | 0) % 3 + 1}&sort=datetime_utc.asc`;
    return normSeatGeek(await getJSON(u), ctx.now);
  },
};
