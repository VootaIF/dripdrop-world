// DRIP DROP: the page. A live 3D Earth (globe.gl) with everything happening right now, plus place chats,
// strangers to meet, drops and creative spaces. Talks to the server over one WebSocket (/live) and loads
// the current globe from /feed.json. Add ?demo to the address to run on sample data with no server.
import { byId, nearest, miles, roomsAt, legacyRoom, eventRoom, CONTINENTS, flag } from './places.js';
import { checkText, okLink } from './moderation.js';

const H = 36e5, M = 6e4, D = 864e5;
const TEX = 'https://cdn.jsdelivr.net/npm/three-globe/example/img/';
const SAT_JS = 'https://cdn.jsdelivr.net/npm/satellite.js@5.0.0/dist/satellite.min.js';
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo') || /githack\.com$/.test(location.hostname);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const rid = (n = 16) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const nf = new Intl.NumberFormat('en-US');

/* ------------------------------------------------------------ identity */
const ADJ = ['Misty', 'Neon', 'Glassy', 'Salty', 'Sunny', 'Lunar', 'Fizzy', 'Breezy', 'Mellow', 'Cosmic', 'Chrome', 'Velvet', 'Electric', 'Frosty', 'Golden',
  'Hazy', 'Lucky', 'Quiet', 'Rapid', 'Wavy', 'Bubbly', 'Shiny', 'Sleepy', 'Stormy', 'Tidal', 'Aqua', 'Coral', 'Indigo', 'Minty', 'Polar'];
const NOUN = ['Otter', 'Koi', 'Dolphin', 'Orca', 'Jelly', 'Squid', 'Puffer', 'Seal', 'Heron', 'Manta', 'Crab', 'Turtle', 'Narwhal', 'Axolotl', 'Pelican',
  'Walrus', 'Shark', 'Raindrop', 'Wave', 'Comet', 'Pebble', 'Cloud', 'Splash', 'Ripple', 'Current', 'Lagoon', 'Geyser', 'Glacier', 'Monsoon', 'Drizzle'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const dev = store.get('dd.dev') || rid(16);
store.set('dd.dev', dev);
let myName = store.get('dd.name') || `${pick(ADJ)} ${pick(NOUN)} ${10 + Math.floor(Math.random() * 90)}`;
store.set('dd.name', myName);
const listGet = (k) => { try { return JSON.parse(store.get(k) || '[]'); } catch { return []; } };
const mine = new Set(listGet('dd.mine'));
const going = new Set(listGet('dd.going'));
const hiddenItems = new Set(listGet('dd.hidden'));
const saveSet = (k, set, max = 300) => store.set(k, JSON.stringify([...set].slice(-max)));

/* ------------------------------------------------------------- kinds */
const K = (label, icon, color, group) => ({ label, icon, color, group });
const KIND = {
  quake: K('Earthquake', '〰️', '#ffb35f', 'nature'), fire: K('Wildfire', '🔥', '#ff6b4a', 'nature'), storm: K('Storm', '🌀', '#b9a6ff', 'nature'),
  flood: K('Flood', '🌊', '#5fa8ff', 'nature'), volcano: K('Volcano', '🌋', '#ff4f7b', 'nature'), ice: K('Ice', '🧊', '#d6f8ff', 'nature'),
  nature: K('Nature', '🌍', '#9be7a8', 'nature'), weather: K('Weather', '🌨️', '#9fd4ff', 'people'), news: K('News', '📣', '#ff8a8a', 'people'),
  post: K('Post', '💬', '#a6f7ff', 'people'), ask: K('Question', '❓', '#c3b5ff', 'people'),
  music: K('Music', '🎵', '#ff7ad9', 'events'), arts: K('Arts', '🎨', '#ffd166', 'events'), art: K('Art', '🎨', '#ffd166', 'events'),
  sports: K('Sports', '🏟️', '#7dffcf', 'events'), party: K('Party', '🎉', '#ff9f43', 'events'), market: K('Market', '🛍️', '#ffe08a', 'events'),
  food: K('Food', '🍜', '#ffb38a', 'events'), event: K('Event', '📍', '#5fe3ff', 'events'), launch: K('Launch', '🚀', '#ffffff', 'events'),
  hang: K('Hangout', '🛋️', '#7dd3ff', 'events'),
  studio: K('Studio', '🎨', '#ffd166', 'spaces'), venue: K('Venue', '🎤', '#ff7ad9', 'spaces'), gallery: K('Gallery', '🖼️', '#ffe08a', 'spaces'),
  restaurant: K('Restaurant', '🍽️', '#ffa56b', 'places'), club: K('Club or bar', '🪩', '#d48bff', 'places'), park: K('Park or outdoors', '🌳', '#8ef58e', 'places'),
  biz: K('Business', '🏪', '#ffd84d', 'places'), place: K('Place', '📌', '#6fb6ff', 'places'),
  rehearsal: K('Rehearsal room', '🥁', '#7dffcf', 'spaces'), workshop: K('Workshop', '🛠️', '#ffb38a', 'spaces'), other: K('Space', '🏠', '#5fe3ff', 'spaces'),
};
const kindOf = (it) => KIND[it.kind] || KIND.event;
const SRC = { bluesky: 'Bluesky', mastodon: 'Mastodon', usgs: 'USGS', eonet: 'NASA EONET', gdacs: 'GDACS', launch: 'Launch Library 2', nyc: 'NYC Open Data',
  wikidata: 'Wikidata', ticketmaster: 'Ticketmaster', seatgeek: 'SeatGeek', drop: 'DRIP DROP', space: 'DRIP DROP' };
// The sections people can post in. The first group is things happening (24 hours); the PLACE ones are spots worth knowing (7 days).
const DROP_KINDS = [['event', '📍 Event'], ['party', '🎉 Party'], ['music', '🎵 Music'], ['art', '🎨 Art'], ['sports', '🏟️ Sports'], ['food', '🍜 Food'],
  ['market', '🛍️ Market'], ['hang', '🛋️ Hangout'], ['nature', '🌿 Nature'], ['restaurant', '🍽️ Restaurant'], ['club', '🪩 Club or bar'], ['park', '🌳 Park'],
  ['biz', '🏪 Business'], ['place', '📌 Place'], ['ask', '❓ Question']];
const PLACE_KINDS = new Set(['restaurant', 'club', 'park', 'biz', 'place']);
/** Guess the section from what someone typed, so posting is one box and one button. They can still tap another section. */
function guessKind(t) {
  t = t.toLowerCase();
  const T = [['ask', /\?\s*$|^(anyone|does anybody|where can|who knows|what's|whats|is there)\b/],
    ['music', /concert|live music|\bband\b|\bdj\b|\bgig\b|open mic|karaoke|\bset\b|festival|\bshow\b/], ['party', /party|rave|kickback|birthday|celebrat/],
    ['art', /gallery|exhibit|\bart\b|opening night|museum|theat(er|re)|comedy|film|screening|poetry/], ['sports', /\bgame\b|match|\brace\b|marathon|tournament|pickup|stadium|\bgym\b/],
    ['market', /market|flea|bazaar|pop[- ]?up|yard sale|garage sale|craft fair/],
    ['restaurant', /restaurant|diner|cafe|café|coffee shop|taqueria|pizzeria|bakery|best (tacos|pizza|burgers?|ramen|sushi|bbq|coffee)|menu\b/],
    ['food', /food truck|cookout|bbq|potluck|brunch|tacos|pizza|free food|tasting/],
    ['club', /\b(club|bar|pub|brewery|lounge|speakeasy|tavern|cantina|happy hour)\b/], ['park', /\b(park|trail|hike|hiking|beach|lake|river|campground|playground|garden|overlook|skate ?park)\b/],
    ['nature', /sunset|sunrise|snow|storm|rainbow|wildlife|aurora|meteor|bloom|wildflower|\belk\b|\bdeer\b|\bbear\b|eagle/],
    ['biz', /\b(shop|store|sale|grand opening|now open|hiring|salon|barber|studio|boutique|repair)\b/],
    ['place', /\b(venue|hall|plaza|library|church|community center)\b/], ['hang', /hang ?out|chill|meet ?up|game night|study group/]];
  for (const [k, rx] of T) if (rx.test(t)) return k;
  return 'event';
}
const SPACE_KINDS = [['studio', '🎨 Studio'], ['venue', '🎤 Venue'], ['gallery', '🖼️ Gallery'], ['rehearsal', '🥁 Rehearsal'], ['workshop', '🛠️ Workshop'], ['other', '🏠 Other']];
const EVENTY = new Set(['event', 'party', 'music', 'art', 'food', 'sports', 'hang', 'market']);
const groupOf = (it) => (it.src === 'space' ? 'spaces' : it.src === 'drop' ? 'drops' : kindOf(it).group);
// The category chips. Each one is a plain test on an item, so adding a category is one line here and one chip in index.html.
const FILTERS = {
  all: () => true,
  events: (it) => it.src !== 'space' && (it._g === 'events' || EVENTY.has(it.kind)),
  music: (it) => it.kind === 'music',
  arts: (it) => it.src !== 'space' && (it.kind === 'arts' || it.kind === 'art'),
  sports: (it) => it.kind === 'sports',
  food: (it) => it.kind === 'food' || it.kind === 'market' || it.kind === 'restaurant',
  night: (it) => it.kind === 'club' || it.kind === 'party',
  parks: (it) => it.kind === 'park' || (it.src === 'drop' && it.kind === 'nature'),
  biz: (it) => it.kind === 'biz',
  places: (it) => PLACE_KINDS.has(it.kind) || it.src === 'space',
  news: (it) => it.kind === 'news' || it.kind === 'weather',
  nature: (it) => kindOf(it).group === 'nature' && it.src !== 'drop',
  people: (it) => it.kind === 'post' || it.kind === 'ask',
  drops: (it) => it.src === 'drop',
  spaces: (it) => it.src === 'space',
};
const CHIP_IDS = { all: 'cAll', events: 'cEvents', music: 'cMusic', arts: 'cArts', sports: 'cSports', food: 'cFood', night: 'cNight', parks: 'cParks', biz: 'cBiz', places: 'cPlaces',
  news: 'cNews', nature: 'cNature', people: 'cPeople', drops: 'cDrops' };
const WEIGHT = (it) => (it.src === 'drop' ? 5 : it.src === 'space' ? 2 : it.kind === 'quake' ? (it.mag >= 4.5 ? 3 : it.mag >= 3 ? 1.2 : 0.5)
  : it._g === 'events' ? 2.5 : it._g === 'nature' ? 1.8 : it.kind === 'news' ? 1.5 : 1);
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };

/* -------------------------------------------------------------- state */
const S = {
  items: new Map(), feedTs: 0, me: null, myId: null, stats: { people: 0, searching: 0, cells: [], rooms: [] }, roomN: new Map(),
  filter: 'all', ws: null, live: false, retry: 0, banned: false, view: { lat: 25, lng: -40, altitude: 2.4 },
  sel: null, tier: 0, shown: 40, item: null, room: null, hidden: new Set(), menuFor: null,
  meet: 'idle', meetMode: 'any', partner: null, picking: null, dropAt: null, spaceAt: null, dropKind: 'event', spaceKind: 'studio',
  dropWhen: 'now', dropAuto: true, heat: [], heatSince: 0, heatMax: 1, heatMode: 'now', contactKind: 'feedback', spaceFilter: 'all', recent: [], arcs: [], taps: [], tickQ: [], tickI: 0, hydrated: false,
  feedTries: 0, entered: false, areaShown: false,
};

/* -------------------------------------------------------------- small UI */
let toastT;
function toast(text, bad) {
  const t = $('toast');
  t.textContent = text; t.classList.toggle('bad', !!bad); t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), Math.max(4000, 90 * String(text || '').length)); // long enough to read: 4 s, more for long notes
}
function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : Math.floor(s / 86400) + 'd ago';
}
const timeFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const clockFmt = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
/** Add a chat line, keep long chats from growing forever, stay scrolled to the newest. */
function addLine(id, li) { const box = $(id); box.append(li); while (box.childElementCount > 300) box.firstElementChild.remove(); box.scrollTop = box.scrollHeight; }
const STILL = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const LITE = () => document.documentElement.classList.contains('lite');
function whenText(it) {
  const now = Date.now();
  if (it.src === 'space') return 'Listed ' + ago(it.ts);
  if (it.src === 'drop' && PLACE_KINDS.has(it.kind)) return 'Posted ' + ago(it.ts);
  if (it.start && it.start > now + 10 * M) return 'Starts ' + timeFmt.format(it.start);
  if (it.start && it.end && it.end > now && it.start <= now) return 'Happening now';
  if (it.start && ['drop', 'nyc', 'launch', 'ticketmaster', 'seatgeek', 'wikidata'].includes(it.src) && now - it.start < 3 * H) return it.start > now - 10 * M ? 'Now' : 'Started ' + ago(it.start);
  return ago(it.start || it.ts);
}
const distText = (it) => (S.me && S.me.at ? Math.round(miles(S.me.at[0], S.me.at[1], it.lat, it.lng)) : null);
const placeLabel = (it) => it.place || (nearest(it.lat, it.lng, 200) || {}).n || '';
function roomTitle(key) {
  if (key === 'w') return '🌍 Whole World';
  const [t, rest] = [key.slice(0, 1), key.slice(2)];
  if (t === 'k') return '🗺️ ' + (CONTINENTS[rest] || 'Continent');
  if (t === 'n') { let n = rest.toUpperCase(); try { n = new Intl.DisplayNames(['en'], { type: 'region' }).of(n) || n; } catch { /* old browser */ } return flag(rest.toUpperCase()) + ' ' + n; }
  if (t === 'c') { const p = byId.get(rest); return p ? flag(p.cc) + ' ' + p.n : rest; }
  if (t === 'g') { const [a, b] = rest.split('_').map(Number); const p = nearest(a + 0.5, b + 0.5, 150); return '📍 ' + (p ? 'Around ' + p.n : `Spot ${a}°, ${b}°`); }
  if (t === 'e') { for (const it of S.items.values()) if (eventRoom(it.id) === key) return kindOf(it).icon + ' ' + it.title.slice(0, 48); return '💬 Event chat'; }
  return key;
}
function share(title, url) {
  const text = `${title} · DRIP DROP: watch the whole planet live`;
  if (navigator.share) { navigator.share({ title: 'DRIP DROP', text, url }).catch(() => {}); return; }
  if (navigator.clipboard) { navigator.clipboard.writeText(url).then(() => toast('Link copied! Paste it in a text, email or post.'), () => {}); return; }
  window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, '_blank', 'noopener');
}
const linkFor = (q) => location.origin + location.pathname + '?' + q;

/* --------------------------------------------------------------- sun */
function sunAt(t = Date.now()) {
  const r = Math.PI / 180, d = t / D - 10957.5;
  const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 3.6e-7 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  return { lat: dec / r, lng: ((((ra / r - gmst * 15) % 360) + 540) % 360) - 180 };
}
const isNight = (lat, lng) => { const s = sunAt(); return miles(lat, lng, s.lat, s.lng) > 6250; }; // > ~90° from the sun

/* -------------------------------------------------------------- globe */
let globe = null, mat = null, sunUniform = null, pointBucket = -1, globeStarted = false;
const g = (name, ...a) => { if (globe && typeof globe[name] === 'function') globe[name](...a); };
function webglOk() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }

function initGlobe() {
  if (typeof window.Globe !== 'function' || !webglOk()) return fallbackList();
  try {
    const el = $('globe');
    globe = new window.Globe(el, { animateIn: true, rendererConfig: { antialias: true, alpha: true, powerPreference: 'high-performance' } });
    earlyTex = [loadImg(TEX + 'earth-night.jpg'), loadImg(TEX + 'earth-water.png')]; // start now, not after the photo has arrived
    g('globeImageUrl', TEX + 'earth-blue-marble.jpg'); if (!LITE()) g('bumpImageUrl', TEX + 'earth-topology.png'); g('backgroundColor', 'rgba(0,0,0,0)'); // the page's water shows through
    g('showAtmosphere', true); g('atmosphereColor', '#7df0ff'); g('atmosphereAltitude', 0.22);
    g('width', innerWidth); g('height', innerHeight);
    g('enablePointerInteraction', false);
    g('pointsData', []); g('pointLat', 'lat'); g('pointLng', 'lng'); g('pointColor', pointColor); g('pointAltitude', (it) => (it.src === 'drop' ? 0.014 : 0.006));
    g('pointRadius', pointRadius); g('pointResolution', 6); g('pointsMerge', true); g('pointsTransitionDuration', 0);
    g('hexBinPointsData', []); g('hexBinPointLat', 'lat'); g('hexBinPointLng', 'lng'); g('hexBinPointWeight', 'w'); g('hexBinResolution', 3); g('hexMargin', 0.22);
    g('hexAltitude', (d) => (S.heatMode === 'all' ? Math.min(0.2, 0.012 + Math.sqrt(d.sumWeight) * 0.014) : Math.min(0.11, 0.005 + Math.sqrt(d.sumWeight) * 0.0062))); g('hexTopColor', (d) => heat(d.sumWeight, 0.92));
    g('hexSideColor', (d) => heat(d.sumWeight, 0.32)); g('hexBinMerge', true); g('hexTransitionDuration', 0);
    g('ringsData', []); g('ringLat', 'lat'); g('ringLng', 'lng'); g('ringColor', (r) => (t) => `rgba(${r.rgb},${((1 - t) * r.o).toFixed(3)})`);
    g('ringMaxRadius', 'r'); g('ringPropagationSpeed', 's'); g('ringRepeatPeriod', 'p'); g('ringAltitude', 0.004); g('ringResolution', 32);
    g('labelsData', []); g('labelLat', 'lat'); g('labelLng', 'lng'); g('labelText', 'text'); g('labelSize', 'size'); g('labelDotRadius', 0.26);
    g('labelColor', () => 'rgba(255,255,255,0.96)'); g('labelResolution', 2); g('labelAltitude', 0.013);
    g('arcsData', []); g('arcStartLat', (d) => d.a[0]); g('arcStartLng', (d) => d.a[1]); g('arcEndLat', (d) => d.b[0]); g('arcEndLng', (d) => d.b[1]);
    g('arcColor', () => ['rgba(125,255,207,0.15)', 'rgba(125,255,207,1)', 'rgba(95,227,255,0.15)']); g('arcDashLength', 0.5); g('arcDashGap', 1.1);
    g('arcDashAnimateTime', 1500); g('arcStroke', 0.7); g('arcAltitudeAutoScale', 0.45); g('arcsTransitionDuration', 0);
    g('htmlElementsData', []); g('htmlLat', 'lat'); g('htmlLng', 'lng'); g('htmlAltitude', 'alt'); g('htmlElement', (d) => d.el);
    const c = globe.controls();
    c.autoRotate = !STILL; c.autoRotateSpeed = 0.32; c.enableDamping = true;
    try { globe.renderer().setPixelRatio(Math.min(devicePixelRatio || 1, LITE() ? 1.5 : 2)); } catch { /* fine */ }
    g('pointOfView', { lat: 22, lng: -40, altitude: 2.5 });
    let shownGlobe = false;
    const show = () => { if (!shownGlobe) { shownGlobe = true; el.classList.add('ready'); } };
    const reveal = () => { requestAnimationFrame(() => requestAnimationFrame(show)); setTimeout(show, 500); }; // the timer covers a tab opened in the background
    g('onGlobeReady', () => { setTimeout(() => setupDayNight().then(reveal, reveal), 50); setTimeout(reveal, 3000); });
    setTimeout(reveal, 8000); // whatever happens, never leave the globe hidden
    if (typeof globe.onZoom === 'function') globe.onZoom((pov) => onView(pov));
    else setInterval(() => onView(globe.pointOfView()), 600);
    let sizeT = 0;
    addEventListener('resize', () => { clearTimeout(sizeT); sizeT = setTimeout(fitGlobe, 150); });
    wireTaps(el);
  } catch (err) {
    console.warn('Globe failed, showing a list instead', err);
    globe = null;
    fallbackList();
  }
}
function heat(w, a) {
  const t = clamp(Math.log2(1 + w) / 6, 0, 1);
  const stops = [[95, 227, 255], [125, 255, 207], [255, 255, 255], [255, 138, 122]];
  const x = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const c = stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
const BUCKET_SIZE = [1.3, 0.85, 0.5, 0.3];
const bucketOf = (alt) => (alt > 1.8 ? 0 : alt > 0.9 ? 1 : alt > 0.45 ? 2 : 3);
function pointRadius(it) {
  const s = BUCKET_SIZE[bucketOf(S.view.altitude)];
  const base = it.src === 'drop' ? 0.42 : it.src === 'space' ? 0.36 : it.kind === 'quake' ? 0.1 + (it.mag || 2) * 0.06 : it._g === 'events' ? 0.26 : it._g === 'nature' ? 0.26 : 0.17;
  return base * s;
}
function pointColor(it) { return it.id === (S.item && S.item.id) ? '#ffffff' : kindOf(it).color; }

let earlyTex = [];
/** One picture from the CDN, decoded off the main thread; null if it can't load, so the globe still works without it. */
function loadImg(url) {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => (img.decode ? img.decode().then(() => res(img), () => res(img)) : res(img));
    img.onerror = () => res(null);
    img.src = url;
  });
}
/** Picture to texture. Phones get at most a 2048-wide copy: a quarter of the memory and upload time. */
function toTex(img, Tex, like) {
  if (!img) return null;
  try {
    let src = img;
    const max = innerWidth < 900 ? 2048 : 4096;
    if (img.naturalWidth > max) {
      src = document.createElement('canvas');
      src.width = max; src.height = Math.round(max * img.naturalHeight / img.naturalWidth);
      src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
    }
    const t = new Tex(src); if ('colorSpace' in like) t.colorSpace = like.colorSpace; t.needsUpdate = true; return t;
  } catch { return null; }
}
/** The water look. The satellite photo is only used to tell land from sea and for relief; the colors are ours:
 *  a pool-blue ocean with slow moving light on it, glassy teal land with a glowing shoreline, and real day and night
 *  (city lights on the dark side, where the sun really is right now). */
const WATER_GLSL = `
  {
    vec3 ddN = normalize(vWorldN);
    vec3 ddPhoto = diffuseColor.rgb;
    float ddLum = dot(ddPhoto, vec3(0.299, 0.587, 0.114));
    float ddByColor = smoothstep(0.0, 0.02, ddPhoto.b - max(ddPhoto.r, ddPhoto.g) * 1.05);
    float ddW = mix(ddByColor, texture2D(waterMap, vUvN).r, ddHasMask);
    float ddR1 = sin(ddN.x * 56.0 + ddTime * 0.55 + sin(ddN.y * 43.0 - ddTime * 0.35) * 1.9);
    float ddR2 = sin(ddN.z * 51.0 - ddTime * 0.45 + sin(ddN.x * 39.0 + ddTime * 0.30) * 1.9);
    float ddR3 = sin(ddN.y * 63.0 + ddTime * 0.40 + sin(ddN.z * 35.0 - ddTime * 0.25) * 1.9);
    float ddC = clamp((ddR1 * ddR2 + ddR2 * ddR3 + ddR3 * ddR1) / 3.0 * 0.5 + 0.5, 0.0, 1.0);
    float ddCaustic = ddC * ddC * ddC;
    float ddSwell = 0.5 + 0.5 * sin(ddN.y * 6.0 + ddTime * 0.12 + ddN.x * 3.0);
    vec3 ddSea = mix(vec3(0.002, 0.023, 0.139), vec3(0.005, 0.156, 0.578), clamp(ddSwell * 0.6 + ddLum * 2.0, 0.0, 1.0));
    ddSea += ddCaustic * vec3(0.10, 0.45, 0.55) * 0.4;
    vec3 ddLand = mix(vec3(0.019, 0.305, 0.376), vec3(0.188, 0.680, 0.644), smoothstep(0.02, 0.35, ddLum));
    float ddCoast = 1.0 - abs(ddW * 2.0 - 1.0);
    vec3 ddCol = mix(ddLand, ddSea, ddW) + ddCoast * vec3(0.30, 0.80, 0.90) * 0.3;
    ddNight = 1.0 - smoothstep(-0.2, 0.08, dot(ddN, sunDir));
    diffuseColor.rgb = ddCol * mix(1.0, 0.28, ddNight);
  }`;
async function setupDayNight() {
  try {
    mat = globe.globeMaterial();
    if (!mat || !mat.map || mat.userData.dd) return;
    mat.userData.dd = true;
    const V3 = globe.camera().position.constructor, Tex = mat.map.constructor;
    const [nightImg, waterImg] = await Promise.all(earlyTex);
    const night = toTex(nightImg, Tex, mat.map), water = toTex(waterImg, Tex, mat.map);
    const blank = () => { const c = document.createElement('canvas'); c.width = c.height = 1; c.getContext('2d').fillRect(0, 0, 1, 1); const t = new Tex(c); t.needsUpdate = true; return t; };
    sunUniform = { value: new V3(1, 0, 0) };
    const time = { value: 0 };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.nightMap = { value: night || blank() };
      shader.uniforms.waterMap = { value: water || blank() };
      shader.uniforms.ddHasMask = { value: water ? 1 : 0 };
      shader.uniforms.ddTime = time;
      shader.uniforms.sunDir = sunUniform;
      // World-space surface direction vs. the sun's direction: no camera math involved.
      shader.vertexShader = 'varying vec2 vUvN;\nvarying vec3 vWorldN;\n' + shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vUvN = uv;\n  vWorldN = normalize(mat3(modelMatrix) * normal);');
      shader.fragmentShader = 'uniform sampler2D nightMap;\nuniform sampler2D waterMap;\nuniform vec3 sunDir;\nuniform float ddTime;\nuniform float ddHasMask;\nvarying vec2 vUvN;\nvarying vec3 vWorldN;\nfloat ddNight = 0.0;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + WATER_GLSL)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += texture2D(nightMap, vUvN).rgb * vec3(1.0, 0.93, 0.78) * ddNight * 1.5;');
    };
    try { // a soft glint where the light hits open water
      if (water && mat.specular && 'shininess' in mat) { mat.specularMap = water; mat.specular.set(0x2f6f8f); mat.shininess = 24; }
    } catch { /* plain water is fine */ }
    mat.needsUpdate = true;
    setTimeout(watchFrames, 4000);
    updateSun();
    setInterval(updateSun, 60e3);
    const still = matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const flow = () => { time.value = (performance.now() / 1000) % 3600; if (!still) requestAnimationFrame(flow); };
    flow();
  } catch (e) { console.warn('water look off', e); }
}
function applyLite() {
  if (!globe) return;
  try {
    globe.renderer().setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    g('width', innerWidth); g('height', innerHeight);
    const m = globe.globeMaterial();
    if (m && m.bumpMap) { m.bumpMap = null; m.needsUpdate = true; }
  } catch { /* fine */ }
}
/** Time real frames once the globe is up. If this phone keeps missing them, switch to the light look (a little less sharp,
 *  no blur, still backdrop) and remember it for two days. */
function watchFrames() {
  if (LITE()) return;
  let last = 0, n = 0, slow = 0;
  const step = (t) => {
    if (document.visibilityState !== 'visible' || globePaused) last = 0;
    else { if (last) { n++; if (t - last > 25) slow++; } last = t; }
    if (n < 300) return requestAnimationFrame(step);
    if (slow > 75) { document.documentElement.classList.add('lite'); store.set('dd.lite', String(Date.now())); applyLite(); }
  };
  requestAnimationFrame(step);
}
function updateSun() {
  if (!sunUniform || !globe) return;
  const s = sunAt(), p = globe.getCoords(s.lat, s.lng, 0), n = Math.hypot(p.x, p.y, p.z) || 1;
  sunUniform.value.set(p.x / n, p.y / n, p.z / n);
}

function wireTaps(el) {
  const ptrs = new Map();
  let down = null, multi = false;
  el.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, 1);
    if (ptrs.size > 1) multi = true;
    if (ptrs.size === 1) { down = { x: e.clientX, y: e.clientY, t: performance.now() }; multi = false; }
    idle();
  }, { passive: true });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (!down || ptrs.size) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t, wasMulti = multi;
    down = null;
    if (wasMulti || moved > 9 || dt > 650 || e.type === 'pointercancel') return;
    const c = globe && globe.toGlobeCoords(e.clientX, e.clientY);
    if (c) tapAt(c.lat, c.lng);
  };
  el.addEventListener('pointerup', up, { passive: true });
  el.addEventListener('pointercancel', up, { passive: true });
  el.addEventListener('wheel', idle, { passive: true });
}
let idleT;
function idle() {
  const c = globe && globe.controls();
  if (c) c.autoRotate = false;
  if (store.get('dd.tap') || (!globe && globeStarted)) $('hint').classList.add('gone');
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (c && !document.body.classList.contains('sheet-open') && !document.querySelector('.panel.show')) c.autoRotate = !STILL; }, 45e3);
}
function tapAt(lat, lng) {
  store.set('dd.tap', '1'); $('hint').classList.add('gone');
  S.taps.push({ lat, lng, until: Date.now() + 1400 });
  drawRings();
  if (S.picking) {
    const p = nearest(lat, lng, 150), label = p ? 'Near ' + p.n : `${lat.toFixed(2)}°, ${lng.toFixed(2)}°`;
    if (S.picking === 'drop') { S.dropAt = { lat, lng, label }; openDrop(true); } else if (S.picking === 'group') { S.gAt = { lat, lng, label }; openGroupForm(S.gEdit, true); } else { S.spaceAt = { lat, lng, label }; openSpaceForm(true); }
    S.picking = null;
    return;
  }
  openPlace(lat, lng);
}
let zoomT = 0, zoomWait = false, lastAlt = 0;
function onView(pov) {
  if (!pov) return;
  const b = bucketOf(pov.altitude);
  S.view = pov;
  // dot sizes change with zoom: rebuild them once the pinch or fly-to has settled, not in the middle of it
  const moving = Math.abs(pov.altitude - lastAlt) > 0.002;
  lastAlt = pov.altitude;
  if (b !== pointBucket) { pointBucket = b; zoomWait = true; }
  if (zoomWait && (moving || !zoomT)) { clearTimeout(zoomT); zoomT = setTimeout(() => { zoomT = 0; zoomWait = false; draw(true); }, 180); }
}
function flyTo(lat, lng, altitude, ms = 1100) { if (globe) { idle(); g('pointOfView', { lat, lng, altitude: altitude ?? Math.min(S.view.altitude, 1.4) }, ms); } }

let drawQueued = false, drawForced = false, drawT = 0, lastHeavy = -1e9, lastSlow = -1e9, itemsRev = 0, itemsGrew = false;
const shown = { pts: '', heat: '', lbl: '' };
/** Redraw the globe layers. A layer is rebuilt only when what it shows changed. New things show within 2.5 s; changes that are
 *  only things expiring or people coming and going wait up to 30 s; anything the person does is immediate. */
function draw(force) {
  if (force) drawForced = true;
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    if (!globe) { if (globeStarted) renderFallback(); return; }
    if (globePaused) return; // hidden behind a full-screen panel; it redraws on resume
    const now = performance.now(), forced = drawForced;
    if (!forced && now - lastHeavy < 2500) { clearTimeout(drawT); drawT = setTimeout(() => draw(), 2500 - (now - lastHeavy)); return; }
    drawForced = false; lastHeavy = now;
    const slowOk = forced || now - lastSlow > 30000, far = S.view.altitude > 1.15;
    const base = `${itemsRev}|${S.filter}|${hiddenItems.size}`;
    const ptsSig = `${base}|${bucketOf(S.view.altitude)}|${S.item ? S.item.id : ''}`;
    const heatSig = S.heatMode === 'all' ? `all|${S.heatRev}|${S.view.altitude > 0.5}` : far ? `now|${base}` : 'off';
    const doPts = ptsSig !== shown.pts && (slowOk || itemsGrew);
    const doHeat = heatSig !== shown.heat && (slowOk || heatSig === 'off');
    if ((ptsSig !== shown.pts && !doPts) || (heatSig !== shown.heat && !doHeat)) { clearTimeout(drawT); drawT = setTimeout(() => draw(), 30100 - (now - lastSlow)); }
    if (doPts || doHeat || slowOk) {
      const vis = visible();
      if (doPts) { shown.pts = ptsSig; itemsGrew = false; g('pointsData', vis.length > 2600 ? vis.slice(0, 2600) : vis); }
      if (doHeat) {
        shown.heat = heatSig;
        let heatPts = [];
        if (S.heatMode === 'all') { // all time: every area's running total, whatever section is picked
          if (S.view.altitude > 0.5) heatPts = S.heat.map(([lat, lng, n]) => ({ lat, lng, w: 1 + 62 * n / S.heatMax }));
        } else if (far) {
          heatPts = vis.map((it) => ({ lat: it.lat, lng: it.lng, w: WEIGHT(it) }));
          for (const [lat, lng, n] of S.stats.cells) heatPts.push({ lat, lng, w: 3 * n });
        }
        g('hexBinPointsData', heatPts);
      }
      if (slowOk) {
        lastSlow = now;
        const kept = [], gap = far ? 260 : S.view.altitude > 0.6 ? 70 : 25;
        for (const h of hotPlaces(vis)) {
          if (kept.length >= (far ? 12 : 18)) break;
          if (kept.some((k) => miles(k.p.lat, k.p.lng, h.p.lat, h.p.lng) < gap)) continue; // no labels on top of each other
          kept.push(h);
        }
        const labels = kept.map((h) => ({ lat: h.p.lat, lng: h.p.lng, text: `${h.p.n} ${h.n}`, size: clamp(0.55 + Math.log2(h.n + 1) * 0.16, 0.6, 1.25) * (far ? 1 : 0.55) }));
        const lblSig = labels.map((l) => l.text + '@' + l.size.toFixed(2)).join('|');
        if (lblSig !== shown.lbl) { shown.lbl = lblSig; g('labelsData', labels); }
      }
    }
    drawRings();
  });
}
function visible() {
  const f = FILTERS[S.filter] || FILTERS.all, out = [];
  for (const it of S.items.values()) if (!hiddenItems.has(it.id) && f(it)) out.push(it);
  return out;
}
function hotPlaces(vis) {
  const m = new Map();
  for (const it of vis) { if (!it._p) continue; const h = m.get(it._p) || { p: byId.get(it._p), n: 0, w: 0 }; h.n++; h.w += WEIGHT(it); m.set(it._p, h); }
  for (const [lat, lng, n] of S.stats.cells) { const p = nearest(lat, lng, 120); if (!p) continue; const h = m.get(p.id) || { p, n: 0, w: 0 }; h.w += 4 * n; m.set(p.id, h); }
  return [...m.values()].filter((h) => h.p && h.n > 0).sort((a, b) => b.w - a.w);
}
const ringObj = new Map();
let ringKey = '';
function ring(k, lat, lng, r, s, p, rgb, o) { let x = ringObj.get(k); if (!x) ringObj.set(k, x = { k, lat, lng, r, s, p, rgb, o }); return x; }
/** Ripples: new things, people's posts, taps and the picked spot. The same ripple keeps its object, so it keeps flowing instead of restarting. */
function drawRings() {
  if (!globe) return;
  const now = Date.now(), rings = [];
  S.recent = S.recent.filter((r) => now - r.at < 90e3);
  for (const r of S.recent.slice(-16)) { const it = S.items.get(r.id); if (it) rings.push(ring('n' + it.id, it.lat, it.lng, 4, 2.6, 1700, hexRgb(kindOf(it).color), 0.95)); }
  let n = 0;
  for (const it of S.items.values()) if (it.src === 'drop' && n++ < 30 && !hiddenItems.has(it.id)) rings.push(ring('d' + it.id, it.lat, it.lng, 2.4, 1.1, 2600, '95,227,255', 0.85));
  S.taps = S.taps.filter((t) => t.until > now);
  for (const t of S.taps) rings.push(ring('t' + t.until + t.lat, t.lat, t.lng, 5, 4, 700, '255,255,255', 1));
  if (S.sel) rings.push(ring('s' + S.sel.lat + ',' + S.sel.lng, S.sel.lat, S.sel.lng, 3, 1.4, 1400, '255,255,255', 0.7));
  const key = rings.map((x) => x.k).join(' ');
  if (key === ringKey) return; // same ripples as last time: leave them running
  ringKey = key;
  const keep = new Set(rings.map((x) => x.k));
  for (const k of ringObj.keys()) if (!keep.has(k)) ringObj.delete(k);
  g('ringsData', rings);
}
setInterval(() => {
  const now = Date.now();
  const before = S.arcs.length;
  S.arcs = S.arcs.filter((a) => a.until > now);
  if (before !== S.arcs.length) g('arcsData', S.arcs);
  if (S.taps.length || S.recent.some((r) => now - r.at > 90e3)) drawRings();
}, 1000);

/* ------------------------------------------------- the space station */
let issTle = null, issEl = null, satLoading = false;
function setupISS(tle) {
  if (!tle || !tle.l1 || !globe || DEMO) return;
  issTle = tle;
  if (window.satellite || satLoading) return;
  satLoading = true;
  const s = document.createElement('script');
  s.src = SAT_JS; s.async = true; s.onload = moveISS;
  document.head.appendChild(s);
}
function moveISS() {
  if (!window.satellite || !issTle || !globe) return;
  try {
    const sat = window.satellite, rec = sat.twoline2satrec(issTle.l1, issTle.l2), now = new Date();
    const pv = sat.propagate(rec, now);
    if (!pv || !pv.position) return;
    const gd = sat.eciToGeodetic(pv.position, sat.gstime(now));
    if (!issEl) { issEl = document.createElement('div'); issEl.className = 'iss'; issEl.innerHTML = '<i></i>ISS'; }
    g('htmlElementsData', [{ lat: sat.degreesLat(gd.latitude), lng: sat.degreesLong(gd.longitude), alt: gd.height / 6371, el: issEl }]);
  } catch (e) { console.warn('iss', e); }
}
setInterval(moveISS, 2000);

/* ------------------------------------------------- the list (no WebGL) */
function fallbackList() {
  $('placeList').hidden = false;
  $('hint').textContent = 'Tap a place';
  renderFallback();
}
function renderFallback() {
  const box = $('placeList');
  if (box.hidden) return;
  const hot = hotPlaces(visible()).slice(0, 60);
  box.replaceChildren(...hot.map((h) => {
    const b = document.createElement('button');
    b.className = 'chip'; b.style.textAlign = 'left';
    b.textContent = `${flag(h.p.cc)} ${h.p.n} · ${h.n} happening`;
    b.onclick = () => openPlace(h.p.lat, h.p.lng);
    return b;
  }));
  if (!hot.length) box.innerHTML = '<div class="empty">Loading what’s happening…</div>';
}

/* ---------------------------------------------------------------- feed */
function addItems(list, live) {
  const now = Date.now();
  for (const raw of list || []) {
    if (!raw || !raw.id || typeof raw.lat !== 'number') continue;
    const old = S.items.get(raw.id);
    const it = { ...raw, _g: groupOf(raw), _p: old ? old._p : (nearest(raw.lat, raw.lng, 150) || {}).id };
    S.items.set(it.id, it);
    if (!old) { itemsRev++; itemsGrew = true; } else if (old.lat !== it.lat || old.lng !== it.lng || old.kind !== it.kind || old.mag !== it.mag) itemsRev++;
    if (live && !old && S.hydrated) {
      S.recent.push({ id: it.id, at: now });
      S.tickQ.unshift(it.id);
    }
    if (S.item && S.item.id === it.id) { S.item = it; renderItem(); }
  }
  if (S.tickQ.length > 80) S.tickQ.length = 80;
  counts(); draw();
  if (S.sel && $('placeSheet').classList.contains('show')) renderPlaceList();
  if ($('spaces').classList.contains('show')) renderSpaces();
}
function removeItems(ids) {
  for (const id of ids || []) if (S.items.delete(id)) itemsRev++;
  counts(); draw();
  if (S.item && !S.items.has(S.item.id)) closeSheet('itemSheet');
  if (S.sel && $('placeSheet').classList.contains('show')) renderPlaceList();
}
function counts() {
  const c = {};
  for (const k in CHIP_IDS) c[k] = 0;
  for (const it of S.items.values()) { if (hiddenItems.has(it.id)) continue; for (const k in c) if (FILTERS[k](it)) c[k]++; }
  for (const k in CHIP_IDS) {
    const el = $(CHIP_IDS[k]);
    el.textContent = c[k] ? nf.format(c[k]) : '';
    // a category with nothing in it right now stays out of the way (All and Drops always show)
    el.parentNode.hidden = !c[k] && k !== 'all' && k !== 'drops' && S.filter !== k;
  }
  liveText();
}
/** All-time popularity from the server: [[lat, lng, count], ...] for the busiest areas, and when counting began. */
function setHeat(h) {
  if (!h || !Array.isArray(h.cells)) return;
  S.heat = h.cells; S.heatSince = h.since || 0; S.heatRev = (S.heatRev || 0) + 1;
  S.heatMax = Math.max(1, ...h.cells.slice(0, 50).map((c) => c[2]));
}
function heatNear(lat, lng, r) {
  let n = 0;
  for (const c of S.heat) if (Math.abs(c[0] - lat) < 4 && miles(lat, lng, c[0], c[1]) <= r) n += c[2];
  return n;
}
$('heatBtn').onclick = () => {
  const all = S.heatMode !== 'all';
  S.heatMode = all ? 'all' : 'now';
  $('heatBtn').classList.toggle('on', all);
  $('heatBtn').setAttribute('aria-pressed', all);
  $('heatBtn').textContent = all ? '🔥 Busiest: all time' : '🔥 Busiest: now';
  const since = S.heatSince ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(S.heatSince) : '';
  toast(all ? `Where the most has happened${since ? ' since ' + since : ''}. The brighter and taller, the more popular.` : 'Showing what is happening right now.');
  g('hexBinResolution', all ? 2 : 3); g('hexMargin', all ? 0.12 : 0.22); // all time: bigger, bolder tiles
  if (all && S.view.altitude < 1.6) flyTo(S.view.lat, S.view.lng, 2.2);
  draw(true);
};
async function loadFeed() {
  try {
    let j;
    if (DEMO) j = (await import('./demo.js')).demoFeed();
    else { const r = await fetch('/feed.json', { cache: 'no-store' }); j = await r.json(); }
    S.feedTs = j.ts || Date.now();
    setHeat(j.heat);
    addItems(j.items, false);
    S.hydrated = true;
    // the newest things go first on the ticker, and a few ripple in so the world looks awake from the start
    const newest = [...S.items.values()].sort((a, b) => (b.start || b.ts) - (a.start || a.ts)).filter((it) => it.src !== 'space' && (it.start || it.ts) <= Date.now() + 5 * M);
    S.tickQ = newest.slice(0, 60).map((it) => it.id);
    newest.slice(0, 12).forEach((it, i) => setTimeout(() => { S.recent.push({ id: it.id, at: Date.now() }); drawRings(); }, 600 + i * 450));
    tick(true);
    if (j.iss) { S.iss = j.iss; setupISS(j.iss); }
    deepLinkItem();
    if (!S.items.size && !DEMO) setTimeout(loadFeed, 5000); // the server had nothing yet: ask again shortly
  } catch (e) { console.warn('feed', e); setTimeout(loadFeed, S.feedTries++ < 5 ? 3000 : 10000); }
}

/* -------------------------------------------------------------- ticker */
function tick(now) {
  const q = S.tickQ.filter((id) => S.items.has(id) && !hiddenItems.has(id));
  if (!q.length) return;
  S.tickI = now ? 0 : (S.tickI + 1) % q.length;
  const it = S.items.get(q[S.tickI]);
  const span = $('tickText');
  span.classList.add('swap');
  setTimeout(() => {
    span.textContent = `${kindOf(it).icon} ${it.title}${placeLabel(it) ? ' · ' + placeLabel(it) : ''} · ${whenText(it)}`;
    span.dataset.id = it.id;
    span.classList.remove('swap');
  }, now ? 0 : 300);
}
setInterval(() => tick(false), 4500);
$('ticker').onclick = () => { const it = S.items.get($('tickText').dataset.id); if (it) { flyTo(it.lat, it.lng, 1.1); openItem(it); } };

/* --------------------------------------------------------- sheets/panels */
const SHEETS = ['placeSheet', 'itemSheet', 'dropSheet', 'spaceSheet', 'contactSheet', 'gNewSheet', 'gMembersSheet'];
function showSheet(id) {
  S.picking = null; document.body.classList.remove('picking'); // opening any card ends "tap the globe to choose the spot"
  for (const s of SHEETS) if (s !== id && !(id === 'itemSheet' && s === 'placeSheet')) $(s).classList.remove('show');
  $(id).classList.add('show');
  $(id).style.zIndex = id === 'placeSheet' ? 10 : 11; // above full-screen panels (9), below overlays (20)
  document.body.classList.add('sheet-open'); guardBack();
  idle();
}
function closeSheet(id) {
  $(id).classList.remove('show');
  if (id === 'placeSheet') { S.sel = null; drawRings(); }
  if (id === 'itemSheet') { const was = S.item; S.item = null; if (was) setTimeout(() => draw(true), 380); }
  if (!SHEETS.some((s) => $(s).classList.contains('show'))) document.body.classList.remove('sheet-open');
  document.body.classList.toggle('picking', !!S.picking); // keeps the "tap the globe" note up until they tap
}
let globePaused = false, pauseT = 0;
/** On a phone a full-screen panel hides the globe completely, so stop drawing it until the panel closes. */
function setGlobePaused() {
  const want = innerWidth < 900 && !!document.querySelector('.panel.show');
  clearTimeout(pauseT);
  if (want) { pauseT = setTimeout(() => { globePaused = true; g('pauseAnimation'); }, 400); return; } // after the slide-in
  if (globePaused) { globePaused = false; g('resumeAnimation'); fitGlobe(); draw(true); }
}
function fitGlobe() { if (globe && !globePaused) { g('width', innerWidth); g('height', innerHeight); } }
function showPanel(id) { $(id).classList.add('show'); guardBack(); idle(); setGlobePaused(); }
function hidePanel(id) { $(id).classList.remove('show'); setGlobePaused(); }
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => closeSheet(b.dataset.close); });
/** Close whatever is on top. Used by the Esc key and by the phone's Back button or back swipe. */
function closeTop() {
  const open = SHEETS.filter((s) => $(s).classList.contains('show'));
  if (!$('actions').hidden) $('actions').hidden = true;
  else if (!$('gMenu').hidden) $('gMenu').hidden = true;
  else if (open.length) closeSheet(open.includes('itemSheet') ? 'itemSheet' : open[open.length - 1]);
  else for (const [p, b] of [['gchat', 'gcBack'], ['chat', 'chBack'], ['meet', 'mBack'], ['groups', 'grBack'], ['spaces', 'spBack'], ['docs', 'docBack']]) if ($(p).classList.contains('show')) { $(b).click(); break; }
}
const anyOpen = () => !!document.querySelector('.sheet.show, .panel.show') || !$('actions').hidden || !$('gMenu').hidden;
// One extra step in the browser's history while something is open, so Back closes it instead of leaving DRIP DROP.
function guardBack() { try { if (!(history.state && history.state.dd)) history.pushState({ dd: 1 }, ''); } catch { /* fine without it */ } }
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTop(); });
addEventListener('popstate', () => { if (!anyOpen()) return; closeTop(); if (anyOpen()) guardBack(); });

/* ---------------------------------------------------------- place card */
function openPlace(lat, lng, opts = {}) {
  const alt = S.view.altitude || 2.4;
  const radius = opts.radius || clamp(alt * 380, 30, 450);
  const p = nearest(lat, lng, radius + 60);
  const snap = p && !opts.exact && miles(lat, lng, p.lat, p.lng) < radius;
  const c = snap ? { lat: p.lat, lng: p.lng } : { lat, lng };
  const rooms = roomsAt(c.lat, c.lng);
  S.sel = { ...c, p: snap || opts.exact ? p : nearest(lat, lng, 120), radius, rooms, title: opts.title, wide: radius > 120 && !opts.exact };
  S.tier = Math.max(0, rooms.findIndex((r) => r.tier === 'City'));
  S.shown = 40;
  renderPlace();
  showSheet('placeSheet');
  if (!opts.noFly) flyTo(c.lat, c.lng, Math.min(alt, 1.7));
  drawRings();
}
function placeItems() {
  const s = S.sel, f = FILTERS[S.filter] || FILTERS.all, now = Date.now(), out = [];
  for (const it of S.items.values()) {
    if (hiddenItems.has(it.id) || !f(it)) continue;
    const d = miles(s.lat, s.lng, it.lat, it.lng);
    if (d <= s.radius) out.push([it, d]);
  }
  const score = ([it]) => (it.src === 'drop' ? 0 : it.src === 'space' ? 2e13 : 1e13) + (it.start && it.start > now - H && it.src !== 'bluesky' && it.src !== 'mastodon' ? Math.abs(it.start - now) : now - (it.start || it.ts) + 1e11);
  return out.sort((a, b) => score(a) - score(b)).map((x) => x[0]);
}
function renderPlace() {
  const s = S.sel, p = s.p;
  $('pFlag').textContent = p ? flag(p.cc) : '🌊';
  $('pName').textContent = s.title || (p ? (s.wide ? 'Around ' + p.n : p.n) : 'Out here');
  const list = placeItems();
  let people = 0;
  for (const [lat, lng, n] of S.stats.cells) if (miles(s.lat, s.lng, lat, lng) <= Math.max(s.radius, 40)) people += n;
  const hot = heatNear(s.lat, s.lng, Math.max(s.radius, 50));
  $('pSub').textContent = [isNight(s.lat, s.lng) ? '🌙 Night' : '☀️ Day', `${nf.format(list.length)} happening`, people ? `${people} here now` : 'within ' + Math.round(s.radius) + ' mi', ...(hot ? [`🔥 ${nf.format(hot)} all time`] : [])].join(' · ');
  renderTiers();
  renderPlaceList(list);
}
function renderTiers() {
  const box = $('pTiers');
  box.replaceChildren(...S.sel.rooms.map((r, i) => {
    const b = document.createElement('button');
    const n = S.roomN.get(r.key) || 0;
    b.className = 'chip' + (i === S.tier ? ' on' : '');
    b.textContent = `${r.tier}: ${r.tier === 'World' ? 'everyone' : r.tier === 'Spot' ? 'right here' : roomTitle(r.key).replace(/^\S+\s/, '')}${n ? ' · ' + n + ' chatting' : ''}`;
    b.onclick = () => { S.tier = i; renderTiers(); };
    return b;
  }));
  const r = S.sel.rooms[S.tier], n = S.roomN.get(r.key) || 0;
  $('pJoin').textContent = `💬 Join ${r.tier === 'World' ? 'World' : r.tier} chat${n ? ' (' + n + ')' : ''}`;
}
function itemCard(it) {
  const li = document.createElement('li'), b = document.createElement('button'), k = kindOf(it), d = distText(it);
  b.className = 'card';
  const tag = it.src === 'drop' ? `<span class="tag drop">💧 ${esc(k.label)}</span>` : it.src === 'space' ? '<span class="tag space">Space</span>' : `<span class="tag">${esc(k.label)}</span>`;
  // the dot goes at the end of each piece, so a wrapped line never starts with one
  const bits = [esc(whenText(it)), it.place ? esc(it.place) : '', d != null && d < 3000 ? `${nf.format(d)} mi` : '', it.going ? `🙋 ${it.going}` : '', it.price ? esc(it.price) : '',
    it.src === 'drop' || it.src === 'space' ? '' : `via ${esc(SRC[it.src] || it.src)}`].filter(Boolean);
  b.innerHTML = `<span class="k">${k.icon}</span><span style="min-width:0;flex:1"><span class="t">${esc(it.title)}</span><span class="m">${tag}${bits.map((x, n) => `<span>${x}${n < bits.length - 1 ? ' ·' : ''}</span>`).join('')}</span></span>`;
  b.onclick = () => openItem(it);
  li.append(b);
  return li;
}
function renderPlaceList(list) {
  list = list || placeItems();
  const ul = $('pList');
  const sig = S.shown + '|' + list.length + '|' + list.slice(0, S.shown).map((it) => it.id + ':' + (it.going || 0) + ':' + whenText(it)).join(',');
  if (ul.dataset.sig === sig) return; // nothing in the list changed: don't rebuild it under someone's finger
  ul.dataset.sig = sig;
  if (!list.length) {
    const hot = hotPlaces(visible())[0];
    ul.innerHTML = `<li class="empty">Quiet around here right now.<br>Be the first: tap <b>💧 Drop here</b> to put something on the map, or say hi in the chat.`
      + (hot ? `<br><button class="btn small" id="pHot" style="margin-top:10px">🔥 Take me to ${esc(hot.p.n)} (${hot.n} happening)</button>` : '') + '</li>';
    if (hot) $('pHot').onclick = () => openPlace(hot.p.lat, hot.p.lng);
    $('pMore').hidden = true;
    return;
  }
  ul.replaceChildren(...list.slice(0, S.shown).map(itemCard));
  $('pMore').hidden = list.length <= S.shown;
}
$('pMore').onclick = () => { S.shown += 40; renderPlaceList(); };
$('pJoin').onclick = () => { const r = S.sel.rooms[S.tier]; openRoom(r.key); };
$('pDrop').onclick = () => { const p = S.sel.p; S.dropAt = { lat: S.sel.lat, lng: S.sel.lng, label: p ? p.n : 'This spot' }; openDrop(true); };
$('pShare').onclick = () => { const r = S.sel.rooms[S.tier]; share((S.sel.p ? 'What’s happening in ' + S.sel.p.n : 'What’s happening here') + ' right now', linkFor('room=' + encodeURIComponent(r.key))); };

/* --------------------------------------------------------------- item */
function openItem(it) {
  S.item = it;
  renderItem();
  showSheet('itemSheet');
  setTimeout(() => draw(true), 380); // recolor the picked dot after the card has slid in
}
function renderItem() {
  const it = S.item, k = kindOf(it), d = distText(it), isMine = mine.has(it.id);
  $('iIcon').textContent = k.icon;
  $('iKind').textContent = `${k.label} · ${SRC[it.src] || it.src}`;
  $('iWhen').textContent = whenText(it);
  $('iTitle').textContent = it.src === 'bluesky' || it.src === 'mastodon' ? it.text || it.title : it.title;
  const facts = [];
  if (it.place || it.lat) facts.push(`📍 <b>${esc(placeLabel(it) || 'On the map')}</b>${d != null ? ` · ${nf.format(d)} mi from you` : ''}`);
  if (it.start && it.start > Date.now() + 10 * M) facts.push(`🕒 <b>${esc(timeFmt.format(it.start))}</b>`);
  if (it.who) facts.push(`👤 ${esc(it.who)}`);
  if (it.text && it.src !== 'bluesky' && it.src !== 'mastodon') facts.push(esc(it.text));
  if (it.price) facts.push(`💲 <b>${esc(it.price)}</b>`);
  if (it.cap) facts.push(`👥 Fits ${nf.format(it.cap)}`);
  if (it.going) facts.push(`🙋 ${it.going} going`);
  $('iFacts').innerHTML = facts.map((f) => `<div>${f}</div>`).join('');
  const acts = [];
  if (it.url) acts.push(`<a class="btn primary" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer nofollow ugc">${it.src === 'drop' || it.src === 'space' ? '🔗 Open link' : 'Open on ' + esc(SRC[it.src] || 'source')}</a>`);
  if (it.src === 'drop' || it.src === 'space' || it._g === 'events') acts.push(`<button class="btn${going.has(it.id) ? ' primary' : ''}" data-a="going">🙋 ${going.has(it.id) ? 'Going' : 'I’m going'}${it.going ? ' · ' + it.going : ''}</button>`);
  acts.push('<button class="btn" data-a="chat">💬 Chat about it</button>', '<button class="btn" data-a="share">↗ Share</button>');
  acts.push(isMine ? '<button class="btn danger" data-a="del">🗑 Delete</button>' : '<button class="btn ghost" data-a="report">⚑ Report</button>');
  $('iActions').innerHTML = acts.join('');
  $('iNote').textContent = it.src === 'drop' || it.src === 'space' ? 'Posted anonymously on DRIP DROP. Not checked by us; meet in public places.'
    : it.src === 'bluesky' || it.src === 'mastodon' ? `A public post from ${SRC[it.src]}. It belongs to its author; open it to see the original.`
      : `Data from ${SRC[it.src] || it.src}. Open it for the official details.`;
}
$('iActions').onclick = (e) => {
  const a = e.target.closest('[data-a]');
  if (!a || !S.item) return;
  const it = S.item;
  switch (a.dataset.a) {
    case 'going':
      if (send({ t: 'going', id: it.id })) { if (going.has(it.id)) going.delete(it.id); else going.add(it.id); saveSet('dd.going', going); renderItem(); }
      break;
    case 'chat': openRoom(eventRoom(it.id), kindOf(it).icon + ' ' + it.title.slice(0, 48)); break;
    case 'share': share(it.title.slice(0, 100), linkFor('item=' + encodeURIComponent(it.id))); break;
    case 'report':
      send({ t: 'ireport', id: it.id });
      hiddenItems.add(it.id); saveSet('dd.hidden', hiddenItems);
      closeSheet('itemSheet'); counts(); draw(true);
      break;
    case 'del': send({ t: 'del', id: it.id }); mine.delete(it.id); saveSet('dd.mine', mine); break;
    default:
  }
};

/* ---------------------------------------------------------------- chat */
const hereText = (n) => (n > 1 ? `${n} here now` : 'Just you so far · tap ↗ to invite someone');
function openRoom(key, title) {
  closeSheet('placeSheet'); closeSheet('itemSheet');
  S.room = { key, title: title || roomTitle(key) };
  $('chName').textContent = S.room.title;
  $('chSub').textContent = S.live ? 'Joining…' : 'Connecting…';
  $('chList').innerHTML = '';
  showPanel('chat');
  send({ t: 'join', key }, true);
  history.replaceState(history.state, '', '?room=' + encodeURIComponent(key));
}
function chatLine(m) {
  if (S.hidden.has(m.from)) return null;
  const li = document.createElement('li'), mineMsg = m.from === S.myId;
  li.className = 'msg' + (mineMsg ? ' mine' : '');
  const t = clockFmt.format(m.ts);
  li.innerHTML = `<div class="meta"><span>${esc(mineMsg ? 'You' : m.n)}</span><span>${t}</span>${mineMsg ? '' : '<button class="dots" aria-label="More">⋯</button>'}</div><div class="bubble"></div>`;
  li.querySelector('.bubble').textContent = m.x;
  const dots = li.querySelector('.dots');
  if (dots) dots.onclick = () => { S.menuFor = m; $('aTitle').textContent = m.n; $('actions').hidden = false; };
  return li;
}
function sysLine(list, text) { const li = document.createElement('li'); li.className = 'sys'; li.textContent = text; $(list).append(li); $(list).scrollTop = 1e9; }
$('chForm').onsubmit = (e) => {
  e.preventDefault();
  const x = $('chInput').value.trim();
  if (!x) return;
  const why = checkText(x);
  if (why) return toast(why, true);
  if (send({ t: 'say', x })) $('chInput').value = '';
};
$('chBack').onclick = () => { send({ t: 'leave' }, true); S.room = null; hidePanel('chat'); history.replaceState(history.state, '', location.pathname); };
$('chShare').onclick = () => S.room && share('Come chat in ' + S.room.title.replace(/^\S+\s/, ''), linkFor('room=' + encodeURIComponent(S.room.key)));
$('aCancel').onclick = () => { $('actions').hidden = true; };
$('aHide').onclick = () => {
  const m = S.menuFor;
  if (m && m.kind === 'g') { S.ghidden.add(m.mid); $('gcList').querySelectorAll(`[data-mid="${m.mid}"]`).forEach((li) => li.remove()); toast('Hidden. You won’t see them again this visit.'); }
  else if (m) { S.hidden.add(m.from); [...$('chList').children].forEach((li) => li.remove()); send({ t: 'join', key: S.room.key }, true); toast('Hidden. You won’t see them again this visit.'); }
  $('actions').hidden = true;
};
$('aReport').onclick = () => {
  const m = S.menuFor;
  if (m && m.kind === 'g') send({ t: 'greport', id: m.gid, mid: m.mid }); else if (m) send({ t: 'report', who: m.from });
  $('actions').hidden = true;
};

/* ---------------------------------------------------------------- meet */
function meetUI(state) {
  S.meet = state;
  const chatting = state === 'paired' || state === 'left';
  $('mStart').style.display = chatting ? 'none' : 'flex';
  $('mList').hidden = !chatting; $('mForm').hidden = state !== 'paired'; $('mBar').hidden = !chatting; $('mTyping').hidden = state !== 'paired';
  $('mReport').hidden = state !== 'paired';
  $('mKeep').hidden = state !== 'paired'; $('mKeep').classList.remove('keep-ask'); $('mKeep').textContent = '🤝 Keep in touch';
  $('mModes').hidden = state === 'searching'; $('mCancel').hidden = state !== 'searching';
  $('mStartInner').classList.toggle('searching', state === 'searching');
  $('mHeadline').textContent = state === 'searching' ? 'Looking for someone…' : 'Meet someone new';
  $('mLine').textContent = state === 'searching' ? (S.meetMode === 'near' ? 'Someone within 100 miles' : 'Anyone, anywhere on Earth') : 'Random, anonymous, 1-on-1. Skip anytime.';
  if (!chatting) { $('mName').textContent = 'Meet someone'; $('mSub').textContent = 'Anonymous 1-on-1 with a stranger'; }
  meetCount();
}
function meetCount() {
  const st = S.stats;
  $('mCount').textContent = st.people > 1 ? `${nf.format(st.people)} people on DRIP DROP now${st.searching ? ` · ${st.searching} looking to meet` : ''}` : 'It’s early days here. Invite a friend and try it together.';
}
let seekT;
function seek(mode) {
  S.meetMode = mode;
  if (mode === 'near' && !(S.me && S.me.at)) return toast('We couldn’t tell your area. Try Anywhere.', true);
  if (!send({ t: 'seek', mode })) return;
  meetUI('searching');
  clearTimeout(seekT);
  seekT = setTimeout(() => { if (S.meet === 'searching') $('mLine').textContent = 'Nobody is free this second. Keep this open and you’ll be matched as soon as someone taps Meet.'; }, 12e3);
}
$('meetBtn').onclick = () => { closeSheet('placeSheet'); showPanel('meet'); if (S.meet === 'idle' || S.meet === 'left') meetUI('idle'); };
$('mAny').onclick = () => seek('any');
$('mNear').onclick = () => seek('near');
$('mCancel').onclick = () => { send({ t: 'unseek' }, true); meetUI('idle'); };
$('mBack').onclick = () => { if (S.meet === 'searching') send({ t: 'unseek' }, true); if (S.meet === 'paired') send({ t: 'next' }, true); meetUI('idle'); hidePanel('meet'); };
$('mLeave').onclick = () => { if (S.meet === 'paired') send({ t: 'next' }, true); meetUI('idle'); };
$('mNext').onclick = () => { if (S.meet === 'paired') send({ t: 'next' }, true); seek(S.meetMode); };
let reportT = 0; // two taps, so a stray tap on ⚑ can't report someone and end the chat
$('mReport').onclick = () => {
  if (!reportT) { reportT = setTimeout(() => { reportT = 0; }, 5000); return toast('Tap ⚑ again to report this person and leave the chat.'); }
  clearTimeout(reportT); reportT = 0;
  send({ t: 'preport' }); seek(S.meetMode);
};
$('mKeep').onclick = () => { if (send({ t: 'keep' })) { $('mKeep').textContent = '🤝 Sent'; $('mKeep').classList.remove('keep-ask'); } };
let typeT = 0;
$('mInput').oninput = () => { if (Date.now() - typeT > 2000) { typeT = Date.now(); send({ t: 'type' }, true); } };
$('mForm').onsubmit = (e) => {
  e.preventDefault();
  const x = $('mInput').value.trim();
  if (!x) return;
  const why = checkText(x);
  if (why) return toast(why, true);
  if (send({ t: 'psay', x })) { $('mInput').value = ''; meetLine(x, true); }
};
function meetLine(x, me) {
  const li = document.createElement('li');
  li.className = 'msg' + (me ? ' mine' : '');
  li.innerHTML = `<div class="meta">${me ? 'You' : esc(S.partner ? S.partner.n : 'Stranger')}</div><div class="bubble"></div>`;
  li.querySelector('.bubble').textContent = x;
  addLine('mList', li);
}
let typingT;

/* ---------------------------------------------------------------- drop */
function chipRow(box, opts, cur, onPick) {
  box.replaceChildren(...opts.map(([v, label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (v === cur ? ' on' : ''); b.textContent = label;
    b.onclick = () => { onPick(v); chipRow(box, opts, v, onPick); };
    return b;
  }));
}
const WHEN = [['now', 'Right now'], ['1h', 'In an hour'], ['tonight', 'Tonight'], ['tomorrow', 'Tomorrow'], ['pick', 'Pick a time']];
function startTime() {
  const now = new Date();
  switch (S.dropWhen) {
    case '1h': return Date.now() + H;
    case 'tonight': { const t = new Date(now); t.setHours(20, 0, 0, 0); return t > now ? +t : Date.now() + H; }
    case 'tomorrow': { const t = new Date(now); t.setDate(t.getDate() + 1); t.setHours(19, 0, 0, 0); return +t; }
    case 'pick': { const v = Date.parse($('dPick').value); return isFinite(v) ? v : Date.now(); }
    default: return Date.now();
  }
}
function whereLabel(at) {
  if (at) return '📍 ' + at.label;
  if (S.me && S.me.at) return '📍 Your area' + (S.me.city ? ` (${S.me.city})` : '');
  return 'Tap “Pick on globe”';
}
function dropKinds() {
  chipRow($('dKinds'), DROP_KINDS, S.dropKind, (v) => { S.dropKind = v; S.dropAuto = false; $('dAuto').textContent = ''; });
  const on = $('dKinds').querySelector('.chip.on');
  if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
}
function openDrop(keepWhere) {
  if (!keepWhere) S.dropAt = null;
  if (!$('dText').value.trim()) { S.dropAuto = true; S.dropKind = 'event'; $('dAuto').textContent = ''; if (!$('dLink').value) $('dMore').open = false; }
  dropKinds();
  chipRow($('dWhen'), WHEN, S.dropWhen, (v) => { S.dropWhen = v; $('dPick').hidden = v !== 'pick'; });
  $('dPick').hidden = S.dropWhen !== 'pick';
  $('dWhere').textContent = whereLabel(S.dropAt);
  closeSheet('placeSheet');
  showSheet('dropSheet');
}
$('dText').oninput = () => {
  $('dCount').textContent = $('dText').value.length + '/140';
  if (!S.dropAuto) return;
  const k = guessKind($('dText').value);
  if (k !== S.dropKind) { S.dropKind = k; dropKinds(); }
  $('dAuto').textContent = $('dText').value.trim().length > 2 ? '· picked for you, tap to change' : '';
};
$('dropBtn').onclick = () => openDrop(false);
$('dMove').onclick = () => { S.picking = 'drop'; closeSheet('dropSheet'); toast('Tap the globe where it’s happening'); };
$('dGo').onclick = () => {
  const x = $('dText').value.trim(), link = $('dLink').value.trim();
  if (x.length < 3) return toast('Say what’s happening first.', true);
  const why = checkText(x);
  if (why) return toast(why, true);
  if (link && !okLink(link)) return toast('That link doesn’t look right. Use a full https:// address.', true);
  if (!S.dropAt && !(S.me && S.me.at)) { S.picking = 'drop'; closeSheet('dropSheet'); return toast('Tap the globe where it’s happening'); }
  if (send({ t: 'drop', x, k: S.dropKind, start: startTime(), at: S.dropAt ? [S.dropAt.lat, S.dropAt.lng] : null, link: link ? okLink(link) : '' })) {
    $('dGo').disabled = true;
    S.pending = 'drop';
    setTimeout(() => { $('dGo').disabled = false; }, 2500);
  }
};

/* --------------------------------------------------------------- spaces */
function openSpaceForm(keepWhere) {
  if (!keepWhere) S.spaceAt = null;
  chipRow($('sKinds'), SPACE_KINDS, S.spaceKind, (v) => { S.spaceKind = v; });
  $('sWhere').textContent = whereLabel(S.spaceAt);
  hidePanel('spaces');
  showSheet('spaceSheet');
}
const openSpaces = () => { closeSheet('placeSheet'); renderSpaces(); showPanel('spaces'); };
$('spBack').onclick = () => hidePanel('spaces');
$('spNew').onclick = () => openSpaceForm(false);
$('sMove').onclick = () => { S.picking = 'space'; closeSheet('spaceSheet'); toast('Tap the globe where your space is'); };
$('sGo').onclick = () => {
  const name = $('sName').value.trim(), x = $('sText').value.trim(), price = $('sPrice').value.trim(), link = $('sLink').value.trim();
  if (name.length < 3) return toast('Give your space a name.', true);
  for (const t of [name, x, price]) { const why = checkText(t); if (why) return toast(why, true); }
  if (link && !okLink(link)) return toast('That link doesn’t look right. Use a full https:// address.', true);
  if (!S.spaceAt && !(S.me && S.me.at)) { S.picking = 'space'; closeSheet('spaceSheet'); return toast('Tap the globe where your space is'); }
  if (send({ t: 'space', name, k: S.spaceKind, x, price, cap: parseInt($('sCap').value, 10) || 0, at: S.spaceAt ? [S.spaceAt.lat, S.spaceAt.lng] : null, link: link ? okLink(link) : '' })) {
    $('sGo').disabled = true; S.pending = 'space';
    setTimeout(() => { $('sGo').disabled = false; }, 2500);
  }
};
function renderSpaces() {
  chipRow($('spKinds'), [['all', '✨ All'], ...SPACE_KINDS], S.spaceFilter, (v) => { S.spaceFilter = v; renderSpaces(); });
  const from = S.me && S.me.at ? S.me.at : [S.view.lat, S.view.lng];
  const list = [...S.items.values()].filter((it) => it.src === 'space' && !hiddenItems.has(it.id) && (S.spaceFilter === 'all' || it.kind === S.spaceFilter))
    .sort((a, b) => miles(from[0], from[1], a.lat, a.lng) - miles(from[0], from[1], b.lat, b.lng));
  $('spList').replaceChildren(...(list.length ? list.slice(0, 120).map(itemCard) : [Object.assign(document.createElement('li'), { className: 'empty', innerHTML: 'No spaces listed here yet.<br>Have a studio, venue or room? List it free.' })]));
}

$('mInvite').onclick = () => share('Come say hi on DRIP DROP', location.origin + location.pathname);

/* ---------------------------------------------------------------- near me */
function showMyArea() {
  const [lat, lng] = S.me.at;
  flyTo(innerWidth < 900 ? Math.max(-80, lat - 10) : lat, lng, 0.9); // aim a little south so your area shows above the card
  openPlace(lat, lng, { radius: 100, exact: true, noFly: true, title: 'Within 100 miles of you' });
}
$('nearBtn').onclick = () => {
  if (!(S.me && S.me.at)) return toast('We couldn’t tell your area. Tap the globe instead.', true);
  showMyArea();
};
/** Your area first, then the world: once you're in and we know roughly where you are, open what's near you. */
function areaFirst() {
  if (S.areaShown || !S.entered || !(S.me && S.me.at)) return;
  if (['room', 'item', 'at', 'g'].some((k) => params.get(k))) return; // a shared link opens what it points at instead
  S.areaShown = true;
  setTimeout(() => { if (!S.sel && !S.item && !document.querySelector('.panel.show')) showMyArea(); }, 900);
}
// Chat button: straight into the chat for your city (or the whole world if we can't tell where you are).
$('chatBtn').onclick = () => {
  closeSheet('placeSheet');
  const rooms = S.me && S.me.at ? roomsAt(S.me.at[0], S.me.at[1]) : [];
  const r = rooms.find((x) => x.tier === 'City') || rooms.find((x) => x.tier === 'Country');
  openRoom(r ? r.key : 'w');
};

/* ---------------------------------------------------------------- menu & docs */
const DOCS = {
  how: ['How DRIP DROP works', `
    <p>DRIP DROP is a live globe of what's happening on Earth right now, and a way to talk to the people there.</p>
    <h3>🌍 Watch</h3><ul><li>Every glow is something happening: events, people posting about their city, earthquakes, storms, wildfires, rocket launches and drops from people on DRIP DROP.</li><li>New things ripple in as they happen. The ticker up top shows the latest. Tap it to fly there.</li><li>Day and night move across the globe in real time, and the dot zooming around is the International Space Station.</li></ul>
    <h3>💧 Drop</h3><ul><li>Something going on? Drop it. It glows on the globe for 24 hours and shows for everyone within 100 miles.</li><li>Pick the kind, the time, and tap the spot. Add a link for tickets if there is one.</li></ul>
    <h3>💬 Chat</h3><ul><li>Tap any place to join its chat: that spot, the city, the country, the continent or the whole world. Every event and drop has its own chat too.</li><li>Messages fade after 30 minutes.</li></ul>
    <h3>👋 Meet</h3><ul><li>Get matched 1-on-1 with someone anywhere, or within 100 miles. Skip anytime.</li><li>Hit it off? Both tap 🤝 Keep in touch and you get a friend chat that stays.</li></ul>
    <h3>👥 Groups</h3><ul><li>Start a group for your crew and send friends the invite link. Group chats keep a week of history.</li><li>Make it open and people nearby can find and join it.</li><li>Friends meet friends: tap “Meet another crew” and your group gets matched with another group in a shared chat for 24 hours.</li></ul>
    <h3>🏠 Spaces</h3><ul><li>Studios, venues, galleries and rehearsal rooms people rent or share. Find them under Creative spaces in the menu. Listing is free.</li></ul>`],
  rules: ['Rules', `
    <ul><li>18+ only.</li><li>No harassment, hate, threats or bullying.</li><li>No sexual content. None.</li><li>No links, socials, emails or phone numbers in chat (drops and spaces get one link field).</li><li>Don't post anyone's private info, home address or photos of them.</li><li>No spam, scams, selling drugs or anything illegal.</li><li>Meet people in public places and tell a friend where you're going.</li></ul>
    <p>Three reports from different people and you're out: 2 hours, then a day, then a week. Every drop and message has a Report button. In an emergency, call your local emergency number.</p>`],
};
function openDoc(key) {
  const [title, html] = DOCS[key];
  $('docTitle').textContent = title; $('docSub').textContent = ''; $('docBody').innerHTML = html;
  showPanel('docs');
}
function sourcesDoc() {
  const by = {};
  for (const it of S.items.values()) by[it.src] = (by[it.src] || 0) + 1;
  const label = { ...SRC, drop: 'Drops from people on DRIP DROP', space: 'Spaces listed on DRIP DROP', launch: 'Rocket launches (The Space Devs)' };
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div><span>${esc(label[k] || k)}</span><b>${nf.format(n)}</b></div>`).join('');
  $('docTitle').textContent = 'Where the live feed comes from';
  $('docSub').textContent = nf.format(S.items.size) + ' things on the globe now';
  $('docBody').innerHTML = `<p>Updated every minute, from public sources that allow it:</p><div class="src-list">${rows || '<div><span>Loading…</span></div>'}</div>
    <ul><li><b>Bluesky</b> and <b>Mastodon</b>: public posts about things happening, placed by the city they mention. Only short excerpts, always linked to the original, gone after 3 hours. People who opt out of apps like this are skipped.</li>
    <li><b>USGS</b> earthquakes · <b>NASA EONET</b> wildfires, storms, volcanoes and ice · <b>GDACS</b> disaster alerts</li>
    <li><b>NYC Open Data</b> permitted street events · <b>Wikidata</b> festivals and exhibitions · <b>The Space Devs</b> rocket launches · <b>CelesTrak</b> space station orbit</li>
    <li>Drops, spaces and chats from people on DRIP DROP</li></ul>
    <p class="note">Is something of yours here that shouldn't be? Use Contact us and we'll take it down.</p>`;
  showPanel('docs');
}
function menuDoc() {
  $('docTitle').textContent = 'DRIP DROP'; $('docSub').textContent = 'What’s happening on Earth right now';
  $('docBody').innerHTML = `<div class="menu-list">
    <div class="field" style="margin:0 0 6px"><span>Your name (anonymous)</span><div class="row" style="margin:0"><input class="input grow" id="nameInput" maxlength="24" value="${esc(myName)}" style="flex:1"><button class="btn" id="nameSave">Save</button></div></div>
    <button class="btn primary" data-m="share">↗ Share DRIP DROP with a friend</button>
    <button class="btn" data-m="world">🌍 Whole World chat</button>
    <button class="btn" data-m="groups">👥 Groups</button>
    <button class="btn" data-m="near">📍 What's near me</button>
    <button class="btn" data-m="how">❓ How DRIP DROP works</button>
    <button class="btn" data-m="sources">📡 Where the live feed comes from</button>
    <button class="btn" data-m="rules">📜 Rules</button>
    <button class="btn" data-m="spaces">🏠 Creative spaces</button>
    <button class="btn" data-m="contact">✉️ Contact us</button>
    <a class="btn" href="terms.html" target="_blank" rel="noopener">Terms of Use</a>
    <a class="btn" href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>
    <p class="note" style="text-align:center">Free, anonymous, made in Santa Fe. 💧</p></div>`;
  showPanel('docs');
  $('nameSave').onclick = () => {
    const n = $('nameInput').value.trim();
    if (n.length < 2) return toast('At least 2 letters.', true);
    const why = checkText(n);
    if (why) return toast(why, true);
    myName = n; store.set('dd.name', n); send({ t: 'name', n });
  };
}
$('menuBtn').onclick = menuDoc;
$('docBack').onclick = () => hidePanel('docs');
$('docBody').onclick = (e) => {
  const b = e.target.closest('[data-m]');
  if (!b) return;
  const m = b.dataset.m;
  if (m === 'share') share('See what’s happening near you right now', location.origin + location.pathname);
  else if (m === 'world') { hidePanel('docs'); openRoom('w'); } else if (m === 'spaces') { hidePanel('docs'); openSpaces(); } else if (m === 'groups') { hidePanel('docs'); $('groupsBtn').click(); } else if (m === 'near') { hidePanel('docs'); $('nearBtn').click(); } else if (m === 'sources') sourcesDoc();
  else if (m === 'contact') { hidePanel('docs'); openContact(); } else openDoc(m);
};
$('livePill').onclick = () => openRoom('w');
function openContact(about) {
  S.contactAbout = about || '';
  chipRow($('cKinds'), [['feedback', '💡 Feedback'], ['problem', '🐞 Problem'], ['legal', '⚖️ Takedown / legal'], ['business', '💼 Business']], S.contactKind, (v) => { S.contactKind = v; });
  showSheet('contactSheet');
}
$('cGo').onclick = () => {
  const x = $('cText').value.trim();
  if (x.length < 5) return toast('Write a few words first.', true);
  if (send({ t: 'contact', kind: S.contactKind, x, email: $('cEmail').value.trim(), about: S.contactAbout })) { $('cText').value = ''; closeSheet('contactSheet'); }
};

/* ----------------------------------------------------------------- filters */
$('filters').onclick = (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  S.filter = b.dataset.f;
  document.querySelectorAll('#filters .chip').forEach((c) => c.classList.toggle('on', c === b));
  draw(true);
  if (S.sel && $('placeSheet').classList.contains('show')) renderPlace();
  if (!visible().length) toast('Nothing here right now. Tap 🌍 All to see everything again.');
};

/* -------------------------------------------------------------- connection */
function liveText() {
  const n = S.stats.people || 0;
  $('liveDot').className = 'dot' + (S.live ? ' live' : ' off');
  $('liveText').textContent = S.live ? `${nf.format(n)} here · ${nf.format(S.items.size)} live` : S.banned ? 'Away' : S.retry > 4 ? 'No connection' : S.retry > 2 ? 'Reconnecting…' : 'Connecting…';
}
function send(o, quiet) {
  if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(o)); return true; }
  if (!quiet) toast(S.retry > 4 ? 'No connection. Check your Wi-Fi or signal, then try again.' : 'Reconnecting… try again in a second.', true);
  return false;
}
let pingT;
async function connect() {
  let ws;
  if (DEMO) ws = (await import('./demo.js')).demoSocket();
  else ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live');
  S.ws = ws;
  ws.onopen = () => {
    S.retry = 0;
    ws.send(JSON.stringify({ t: 'hi', dev, n: myName, since: S.feedTs || 0 }));
    clearInterval(pingT);
    pingT = setInterval(() => send({ t: 'ping' }, true), 25e3);
  };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } try { onMsg(m); } catch (err) { console.warn('msg', m && m.t, err); } };
  ws.onclose = () => {
    S.live = false; liveText(); clearInterval(pingT);
    if (S.banned) return;
    if (S.room) $('chSub').textContent = 'Reconnecting…';
    if (S.meet === 'paired') { sysLine('mList', 'Connection dropped.'); meetUI('left'); }
    setTimeout(connect, Math.min(15e3, 700 * 2 ** S.retry++));
  };
  ws.onerror = () => {};
}
function onMsg(m) {
  switch (m.t) {
    case 'init':
      S.myId = m.id; S.me = m.me; S.live = true;
      setStats(m.stats);
      setBanner(m.banner);
      if (S.room) send({ t: 'join', key: S.room.key }, true);
      if (S.meet === 'searching') send({ t: 'seek', mode: S.meetMode }, true);
      if (S.gid) send({ t: 'gopen', id: S.gid }, true);
      if (S.peekCode) send({ t: 'gpeek', code: S.peekCode }, true);
      areaFirst();
      liveText();
      break;
    case 'items': addItems(m.items, true); break;
    case 'gone': removeItems(m.ids); break;
    case 'stats': setStats(m); break;
    case 'banner': setBanner(m.x); break;
    case 'room':
      if (!S.room || m.key !== S.room.key) return;
      $('chList').innerHTML = '';
      sysLine('chList', `You’re “${myName}” here. Change your name anytime in the ☰ menu.`);
      sysLine('chList', m.hist.length ? 'Messages from the last 30 minutes' : 'You’re the first one here. Say hi! Your message stays for 30 minutes, so the next person will see it. 👋');
      for (const msg of m.hist) { const li = chatLine(msg); if (li) $('chList').append(li); }
      if (m.n < 2 && m.key !== 'w') { // alone in a small room: point at where people are
        const w = S.roomN.get('w') || 0, li = document.createElement('li'), b = document.createElement('button');
        li.className = 'sys'; b.className = 'btn small';
        b.textContent = '🌍 Go to the Whole World chat' + (w ? ` (${w} there now)` : '');
        b.onclick = () => openRoom('w');
        li.append(b); $('chList').append(li);
      }
      $('chList').scrollTop = 1e9;
      $('chSub').textContent = hereText(m.n);
      break;
    case 'rcount': if (S.room && m.key === S.room.key) $('chSub').textContent = hereText(m.n); break;
    case 'msg': {
      if (!S.room || m.key !== S.room.key) return;
      const li = chatLine(m);
      if (li) addLine('chList', li);
      break;
    }
    case 'paired':
      S.partner = m.partner;
      $('mList').innerHTML = '';
      meetUI('paired');
      $('mName').textContent = m.partner.n;
      $('mSub').textContent = [m.partner.city, m.partner.d != null ? `${nf.format(m.partner.d)} miles away` : ''].filter(Boolean).join(' · ') || 'Somewhere on Earth';
      sysLine('mList', `You're talking to ${m.partner.n}${m.partner.city ? ' from ' + m.partner.city : ''}. Say hi! Be kind; you can skip anytime.`);
      if (navigator.vibrate) navigator.vibrate(30);
      break;
    case 'pmsg': meetLine(m.x, false); $('mTyping').textContent = ''; break;
    case 'ptype': $('mTyping').textContent = `${S.partner ? S.partner.n : 'They'} is typing…`; clearTimeout(typingT); typingT = setTimeout(() => { $('mTyping').textContent = ''; }, 2500); break;
    case 'unpaired':
      if (S.meet !== 'paired') return;
      sysLine('mList', m.why === 'next' ? 'They moved on.' : 'They left.');
      meetUI('left');
      break;
    case 'arc': S.arcs.push({ a: m.a, b: m.b, until: Date.now() + 9000 }); g('arcsData', S.arcs); break;
    case 'groups': case 'gupd': case 'gbye': case 'ghist': case 'gmsg': case 'gtype': case 'gnew_ok': case 'gjoin_ok':
    case 'gpeek': case 'gdisc': case 'gmatch': case 'pkeep': case 'kept': onGroupMsg(m); break;
    case 'ok':
      toast(m.x);
      if (m.id && S.pending) {
        mine.add(m.id); saveSet('dd.mine', mine);
        if (S.pending === 'drop') { $('dText').value = ''; $('dLink').value = ''; $('dCount').textContent = '0/140'; closeSheet('dropSheet'); }
        else { ['sName', 'sText', 'sPrice', 'sCap', 'sLink'].forEach((id) => { $(id).value = ''; }); closeSheet('spaceSheet'); }
        S.pending = null;
        setTimeout(() => { const it = S.items.get(m.id); if (it) { flyTo(it.lat, it.lng, 1.2); S.taps.push({ lat: it.lat, lng: it.lng, until: Date.now() + 2500 }); drawRings(); } }, 300);
      }
      break;
    case 'err': toast(m.x, true); S.pending = null; $('dGo').disabled = false; $('sGo').disabled = false; $('gnGo').disabled = false; break;
    case 'banned': {
      S.banned = true; S.live = false; liveText();
      const mins = Math.max(1, Math.round((m.until - Date.now()) / M));
      $('bannedText').textContent = `Other people reported you. Come back in ${mins >= 120 ? Math.round(mins / 60) + ' hours' : mins + ' minutes'} and keep it kind.`;
      $('banned').hidden = false;
      break;
    }
    default:
  }
}
function setStats(st) {
  if (!st) return;
  S.stats = { people: st.people || 0, searching: st.searching || 0, cells: st.cells || [], rooms: st.rooms || [] };
  S.roomN = new Map(S.stats.rooms);
  liveText(); meetCount();
  if (S.sel && $('placeSheet').classList.contains('show')) renderTiers();
  draw();
}
function setBanner(x) {
  const dismissed = store.get('dd.banner') === x;
  $('bannerText').textContent = x || '';
  $('banner').hidden = !x || dismissed;
}
$('bannerX').onclick = () => { store.set('dd.banner', $('bannerText').textContent); $('banner').hidden = true; };

/* ---------------------------------------------------------------- groups */
const GEMOJI = ['💧', '🌊', '🔥', '🎉', '🎵', '🎨', '⚽', '🏀', '🎮', '🍕', '🌮', '🍻', '☕', '📚', '🌲', '🏄', '🛹', '🎤', '🎬', '💃', '🧘', '🚴', '🐾', '✨', '🌙', '🌵'];
const gread = (() => { try { return JSON.parse(store.get('dd.gread') || '{}'); } catch { return {}; } })();
const saveRead = () => store.set('dd.gread', JSON.stringify(gread));
Object.assign(S, { groups: new Map(), gid: null, gtab: 'mine', gmine: {}, gmembers: [], ghidden: new Set(), gEdit: null, gnEmoji: '💧', gnOpen: false, gAt: null, peekCode: null, gdisc: [], pendingOpen: null });
const unread = (gs) => !!(gs.last && gs.last.ts > (gread[gs.id] || 0) && gs.id !== S.gid);
function gBadge() {
  let n = 0;
  for (const gs of S.groups.values()) if (unread(gs)) n++;
  $('gBadge').hidden = !n; $('gBadge').textContent = n > 9 ? '9+' : String(n);
}
function hoursLeft(t) { const h = Math.max(0, (t - Date.now()) / H); return h >= 1 ? Math.round(h) + 'h' : Math.max(1, Math.round(h * 60)) + 'm'; }
function gsSub(gs) {
  const bits = [`${gs.n} member${gs.n === 1 ? '' : 's'}`];
  if (gs.online) bits.push(`${gs.online} online`);
  if (gs.kind === 'mix') bits.push('Crew mixer · ends in ' + hoursLeft(gs.exp));
  else if (gs.kind === 'dm') bits.push('Friends');
  else bits.push(gs.open ? 'Open · ' + gs.place : 'Invite only');
  return bits.join(' · ');
}
function setGroups(list) {
  S.groups = new Map((list || []).map((x) => [x.id, x]));
  gBadge();
  if ($('groups').classList.contains('show')) renderGroups();
  if (S.gid && !S.groups.has(S.gid)) closeGroup();
  if (S.pendingOpen && S.groups.has(S.pendingOpen)) { const id = S.pendingOpen; S.pendingOpen = null; openGroup(id); }
}
function groupCard(gs) {
  const li = document.createElement('li'), b = document.createElement('button');
  b.className = 'card';
  const last = gs.last ? (gs.last.n ? gs.last.n + ': ' : '') + gs.last.x : 'No messages yet';
  b.innerHTML = `<span class="k">${esc(gs.emoji)}</span><span style="min-width:0;flex:1"><span class="t">${esc(gs.name)}</span>`
    + `<span class="m">${gs.online ? '<span class="on-dot"></span>' : ''}<span>${esc(gsSub(gs))}</span></span><span class="m" style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(last)}</span></span>`
    + (unread(gs) ? '<span class="unread">new</span>' : '');
  b.onclick = () => openGroup(gs.id);
  li.append(b);
  return li;
}
function discCard(d) {
  const li = document.createElement('li'), b = document.createElement('button');
  b.className = 'card';
  const bits = [`${d.n} member${d.n === 1 ? '' : 's'}`, d.online ? `${d.online} online` : '', d.place, d.dist != null && d.dist < 5000 ? nf.format(d.dist) + ' mi' : ''].filter(Boolean);
  b.innerHTML = `<span class="k">${esc(d.emoji)}</span><span style="min-width:0;flex:1"><span class="t">${esc(d.name)}</span><span class="m">${esc(bits.join(' · '))}</span></span>`
    + `<span class="tag ${d.member ? 'drop' : ''}" style="align-self:center">${d.member ? 'Joined' : d.full ? 'Full' : 'Join'}</span>`;
  b.onclick = () => { if (d.member) openGroup(d.id); else if (!d.full && send({ t: 'gjoin', id: d.id })) S.pendingOpen = d.id; };
  li.append(b);
  return li;
}
function renderGroups() {
  document.querySelectorAll('[data-gtab]').forEach((b) => b.classList.toggle('on', b.dataset.gtab === S.gtab));
  const ul = $('grList');
  if (S.gtab === 'mine') {
    const list = [...S.groups.values()];
    $('grTip').hidden = list.length > 2;
    ul.replaceChildren(...(list.length ? list.map(groupCard) : [Object.assign(document.createElement('li'), { className: 'empty', innerHTML: 'No groups yet.<br>Start one for your friends, or find one near you.' })]));
  } else {
    $('grTip').hidden = true;
    ul.replaceChildren(...(S.gdisc.length ? S.gdisc.map(discCard) : [Object.assign(document.createElement('li'), { className: 'empty', innerHTML: 'No open groups yet.<br>Start one and make it open so people nearby can join.' })]));
  }
}
document.querySelectorAll('[data-gtab]').forEach((b) => { b.onclick = () => { S.gtab = b.dataset.gtab; if (S.gtab === 'find') send({ t: 'gdisc', at: S.me && S.me.at }, true); renderGroups(); }; });
$('groupsBtn').onclick = () => { closeSheet('placeSheet'); S.gtab = 'mine'; renderGroups(); showPanel('groups'); send({ t: 'glist' }, true); };
$('grBack').onclick = () => hidePanel('groups');
$('grNew').onclick = () => openGroupForm(null);

function openGroup(id) {
  const gs = S.groups.get(id);
  if (!gs) return;
  S.gid = id; gread[id] = Date.now(); saveRead(); gBadge();
  $('gcName').textContent = gs.emoji + ' ' + gs.name;
  $('gcSub').textContent = gsSub(gs);
  $('gcList').innerHTML = ''; $('gcTyping').textContent = '';
  $('gcLooking').hidden = !gs.looking;
  $('gcInvite').hidden = !gs.code;
  showPanel('gchat');
  send({ t: 'gopen', id }, true);
}
function closeGroup() { S.gid = null; hidePanel('gchat'); closeSheet('gMembersSheet'); $('gMenu').hidden = true; if ($('groups').classList.contains('show')) renderGroups(); }
function gLine(m) {
  const li = document.createElement('li');
  if (m.sys) { li.className = 'sys'; li.textContent = m.x; return li; }
  if (S.ghidden.has(m.mid)) return null;
  const mineMsg = m.mid === S.gmine[m.gid];
  li.className = 'msg' + (mineMsg ? ' mine' : '');
  li.dataset.mid = m.mid;
  const t = clockFmt.format(m.ts);
  li.innerHTML = `<div class="meta"><span>${esc(mineMsg ? 'You' : m.n)}</span><span>${t}</span>${mineMsg ? '' : '<button class="dots" aria-label="More">⋯</button>'}</div><div class="bubble"></div>`;
  li.querySelector('.bubble').textContent = m.x;
  const dots = li.querySelector('.dots');
  if (dots) dots.onclick = () => { S.menuFor = { kind: 'g', gid: m.gid, mid: m.mid, n: m.n }; $('aTitle').textContent = m.n; $('actions').hidden = false; };
  return li;
}
function gHeader(gs) {
  if (!gs || gs.id !== S.gid) return;
  $('gcName').textContent = gs.emoji + ' ' + gs.name;
  $('gcSub').textContent = gsSub(gs);
  $('gcLooking').hidden = !gs.looking;
  $('gcInvite').hidden = !gs.code;
}
function onGroupMsg(m) {
  switch (m.t) {
    case 'groups': setGroups(m.list); break;
    case 'gupd': S.groups.set(m.group.id, m.group); gHeader(m.group); gBadge(); if ($('groups').classList.contains('show')) renderGroups(); break;
    case 'gbye': {
      const gs = S.groups.get(m.id);
      S.groups.delete(m.id);
      const name = gs ? gs.name : 'The group';
      if (m.why === 'removed') toast(`You were removed from ${name}.`, true);
      else if (m.why === 'deleted') toast(`${name} was deleted.`);
      else if (m.why === 'expired') toast(`The ${name} mixer ended.`);
      else if (m.why && m.why !== 'left' && m.why !== 'empty') toast(`${name}: ${m.why}`);
      if (S.gid === m.id) closeGroup();
      gBadge();
      if ($('groups').classList.contains('show')) renderGroups();
      break;
    }
    case 'ghist': {
      if (m.id !== S.gid) return;
      const me = m.members.find((x) => x.me);
      S.gmine[m.id] = me ? me.mid : null;
      S.gmembers = m.members;
      S.groups.set(m.id, m.group); gHeader(m.group);
      const box = $('gcList');
      box.innerHTML = '';
      for (const msg of m.msgs) { const li = gLine(msg); if (li) box.append(li); }
      box.scrollTop = 1e9;
      if ($('gMembersSheet').classList.contains('show')) renderMembers();
      break;
    }
    case 'gmsg': {
      const gs = S.groups.get(m.id);
      if (gs) gs.last = { n: m.m.sys ? '' : m.m.n, x: m.m.x, ts: m.m.ts };
      const viewing = m.id === S.gid && $('gchat').classList.contains('show');
      if (viewing) {
        const li = gLine(m.m);
        if (li) addLine('gcList', li);
        $('gcTyping').textContent = '';
        gread[m.id] = m.m.ts; saveRead();
      } else if (gs && !m.m.sys && m.m.mid !== S.gmine[m.id]) toast(`${gs.emoji} ${gs.name}: ${m.m.n}: ${m.m.x}`.slice(0, 90));
      gBadge();
      if ($('groups').classList.contains('show')) renderGroups();
      break;
    }
    case 'gtype': if (m.id === S.gid) { $('gcTyping').textContent = `${m.n} is typing…`; clearTimeout(typingT); typingT = setTimeout(() => { $('gcTyping').textContent = ''; }, 2500); } break;
    case 'gnew_ok': closeSheet('gNewSheet'); $('gnGo').disabled = false; S.pendingOpen = m.id; if (S.groups.has(m.id)) setGroups([...S.groups.values()]); break;
    case 'gjoin_ok': $('gJoinBox').hidden = true; S.peekCode = null; S.pendingOpen = m.id; if (S.groups.has(m.id)) setGroups([...S.groups.values()]); history.replaceState(history.state, '', location.pathname); break;
    case 'gpeek': {
      const d = m.group;
      if (d.member) { S.peekCode = null; history.replaceState(history.state, '', location.pathname); S.pendingOpen = null; if (S.groups.has(d.id)) openGroup(d.id); else { send({ t: 'gjoin', code: m.code }, true); } break; }
      $('gjEmoji').textContent = d.emoji; $('gjName').textContent = d.name;
      $('gjSub').textContent = [`${d.n} member${d.n === 1 ? '' : 's'}`, d.online ? `${d.online} online now` : '', d.place].filter(Boolean).join(' · ') + (d.full ? ' · this group is full' : '');
      $('gjYes').disabled = !!d.full;
      $('gjYes').onclick = () => send({ t: 'gjoin', code: m.code });
      $('gJoinBox').hidden = false;
      break;
    }
    case 'gdisc': S.gdisc = m.list || []; if ($('groups').classList.contains('show') && S.gtab === 'find') renderGroups(); break;
    case 'gmatch':
      toast(`🤝 Your crew matched! ${m.name}`);
      if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
      if ($('gchat').classList.contains('show')) { if (S.groups.has(m.id)) openGroup(m.id); else S.pendingOpen = m.id; }
      break;
    case 'pkeep': toast(`${m.n} wants to keep in touch. Tap 🤝 to be friends.`); $('mKeep').classList.add('keep-ask'); break;
    case 'kept': sysLine('mList', `You and ${m.n} are friends now 🤝 Your chat is in Groups, and it stays after this ends.`); toast('Friends! Find your chat in 👥 Groups.'); $('mKeep').textContent = '🤝 Friends'; break;
    default:
  }
}
$('gjNo').onclick = () => { $('gJoinBox').hidden = true; S.peekCode = null; history.replaceState(history.state, '', location.pathname); };
$('gcBack').onclick = closeGroup;
$('gcStop').onclick = () => S.gid && send({ t: 'gunmeet', id: S.gid });
$('gcInvite').onclick = () => { const gs = S.groups.get(S.gid); if (gs && gs.code) share(`Join ${gs.name} on DRIP DROP`, linkFor('g=' + gs.code)); };
$('gcTitleBox').onclick = () => openMembers();
let gtypeT = 0;
$('gcInput').oninput = () => { if (S.gid && Date.now() - gtypeT > 2000) { gtypeT = Date.now(); send({ t: 'gtype', id: S.gid }, true); } };
$('gcForm').onsubmit = (e) => {
  e.preventDefault();
  const x = $('gcInput').value.trim();
  if (!x || !S.gid) return;
  const why = checkText(x);
  if (why) return toast(why, true);
  if (send({ t: 'gsay', id: S.gid, x })) $('gcInput').value = '';
};
function openMembers() {
  const gs = S.groups.get(S.gid);
  if (!gs) return;
  $('gmTitle').textContent = gs.emoji + ' ' + gs.name;
  $('gmSub').textContent = gsSub(gs);
  renderMembers();
  showSheet('gMembersSheet');
  send({ t: 'gopen', id: S.gid }, true); // fresh list of who's online
}
function renderMembers() {
  const gs = S.groups.get(S.gid);
  if (!gs) return;
  $('gmList').replaceChildren(...S.gmembers.slice().sort((a, b) => (b.online - a.online) || a.n.localeCompare(b.n)).map((mb) => {
    const row = document.createElement('div');
    row.className = 'member';
    row.innerHTML = `<span class="${mb.online ? 'on-dot' : 'off-dot'}"></span><b>${esc(mb.n)}${mb.me ? ' (you)' : ''}${mb.owner ? ' 👑' : ''}</b>`
      + (!mb.me && gs.owner ? '<button class="btn small danger" data-kick>Remove</button>' : '') + (!mb.me ? '<button class="btn small ghost" data-rep>Report</button>' : '');
    const k = row.querySelector('[data-kick]'), r = row.querySelector('[data-rep]');
    if (k) k.onclick = () => { send({ t: 'gkick', id: S.gid, mid: mb.mid }); S.gmembers = S.gmembers.filter((x) => x.mid !== mb.mid); renderMembers(); };
    if (r) r.onclick = () => { send({ t: 'greport', id: S.gid, mid: mb.mid }); r.disabled = true; };
    return row;
  }));
}
$('gcMenuBtn').onclick = () => {
  const gs = S.groups.get(S.gid);
  if (!gs) return;
  const b = (a, label, cls = '') => `<button class="btn wide ${cls}" data-gm="${a}">${label}</button>`;
  const items = [`<div class="sub" style="text-align:center">${esc(gs.emoji + ' ' + gs.name)}</div>`];
  if (gs.code) items.push(b('invite', '＋ Invite friends'));
  items.push(b('members', `👥 Members (${gs.n})`));
  if (gs.kind !== 'mix') items.push(gs.looking ? b('unmeet', '✋ Stop looking for a crew') : b('meet', '🤝 Meet another crew: anywhere') + b('meetnear', '📍 Meet a crew within 100 miles'));
  if (gs.owner) items.push(b('edit', '✏️ Rename or change icon'), b('open', gs.open ? '🔒 Make it invite-only' : '🌍 Make it open to people nearby'), b('reset', '🔄 Reset invite link'));
  items.push(b('leave', '🚪 Leave group', 'danger'));
  if (gs.owner) items.push(b('del', '🗑 Delete group', 'danger'));
  items.push(b('cancel', 'Cancel', 'ghost'));
  $('gMenuCard').innerHTML = items.join('');
  $('gMenu').hidden = false;
};
$('gMenu').onclick = (e) => {
  const t = e.target.closest('[data-gm]');
  if (!t && e.target !== $('gMenu')) return;
  $('gMenu').hidden = true;
  if (!t) return;
  const gs = S.groups.get(S.gid);
  if (!gs) return;
  switch (t.dataset.gm) {
    case 'invite': $('gcInvite').click(); break;
    case 'members': openMembers(); break;
    case 'meet': send({ t: 'gmeet', id: gs.id, mode: 'any' }); break;
    case 'meetnear': send({ t: 'gmeet', id: gs.id, mode: 'near' }); break;
    case 'unmeet': send({ t: 'gunmeet', id: gs.id }); break;
    case 'edit': openGroupForm(gs.id); break;
    case 'open': if (gs.open) send({ t: 'gedit', id: gs.id, open: false }); else openGroupForm(gs.id, false, true); break;
    case 'reset': send({ t: 'greset', id: gs.id }); toast('New invite link made. Old links no longer work.'); break;
    case 'leave': send({ t: 'gleave', id: gs.id }); break;
    case 'del': send({ t: 'gdel', id: gs.id }); break;
    default:
  }
};
function openGroupForm(editId, keepWhere, makeOpen) {
  const gs = editId ? S.groups.get(editId) : null;
  S.gEdit = gs ? gs.id : null;
  if (!keepWhere) {
    S.gAt = null;
    $('gnName').value = gs ? gs.name : '';
    S.gnEmoji = gs ? gs.emoji : '💧';
    S.gnOpen = gs ? (makeOpen ? true : gs.open) : false;
  }
  $('gnTitle').textContent = gs ? 'Edit group' : 'Start a group';
  $('gnSub').textContent = gs ? gs.name : 'For your crew, your friends, or anyone nearby';
  $('gnGo').textContent = gs ? 'Save' : 'Start group';
  $('gnEmojiBig').textContent = S.gnEmoji;
  $('gnEmojis').replaceChildren(...GEMOJI.map((em) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = em; btn.className = em === S.gnEmoji ? 'on' : '';
    btn.onclick = () => { S.gnEmoji = em; $('gnEmojiBig').textContent = em; $('gnEmojis').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === btn)); };
    return btn;
  }));
  chipRow($('gnType'), [['private', '🔒 Invite only (friends)'], ['open', '🌍 Open: people nearby can join']], S.gnOpen ? 'open' : 'private', (v) => { S.gnOpen = v === 'open'; $('gnWhereRow').hidden = !S.gnOpen; });
  $('gnWhereRow').hidden = !S.gnOpen;
  $('gnWhere').textContent = S.gAt ? '📍 ' + S.gAt.label : gs && gs.place ? '📍 ' + gs.place : whereLabel(null);
  hidePanel('groups');
  showSheet('gNewSheet');
}
$('gnMove').onclick = () => { S.picking = 'group'; closeSheet('gNewSheet'); hidePanel('gchat'); hidePanel('groups'); toast('Tap the globe where your group meets'); };
$('gnGo').onclick = () => {
  const name = $('gnName').value.trim();
  if (name.length < 2) return toast('Give your group a name.', true);
  const why = checkText(name);
  if (why) return toast(why, true);
  if (S.gnOpen && !S.gAt && !(S.me && S.me.at) && !(S.gEdit && S.groups.get(S.gEdit).place)) { S.picking = 'group'; closeSheet('gNewSheet'); hidePanel('gchat'); hidePanel('groups'); return toast('Tap the globe where your group meets'); }
  const at = S.gAt ? [S.gAt.lat, S.gAt.lng] : null;
  if (S.gEdit) {
    if (send({ t: 'gedit', id: S.gEdit, name, emoji: S.gnEmoji, open: S.gnOpen, at })) closeSheet('gNewSheet');
  } else if (send({ t: 'gnew', name, emoji: S.gnEmoji, open: S.gnOpen, at })) $('gnGo').disabled = true;
  setTimeout(() => { $('gnGo').disabled = false; }, 2500);
};

/* ---------------------------------------------------------------- deep links */
function deepLinkItem() {
  const id = params.get('item');
  if (!id || S.linked) return;
  const it = S.items.get(id);
  if (!it) return;
  S.linked = true;
  setTimeout(() => { flyTo(it.lat, it.lng, 1.1); openItem(it); }, 1200);
}
function afterGate() {
  const code = (params.get('g') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  if (code) { S.peekCode = code; send({ t: 'gpeek', code }, true); }
  const room = legacyRoom(params.get('room'));
  if (room) setTimeout(() => openRoom(room), 400);
  const at = (params.get('at') || '').split(',').map(Number);
  if (at.length === 2 && at.every(isFinite)) setTimeout(() => openPlace(at[0], at[1], { exact: true }), 1500);
  deepLinkItem();
}

/* ------------------------------------------------------------------- start */
function gate() {
  const enter = () => { S.entered = true; afterGate(); areaFirst(); };
  if (store.get('dd.gate') === '2') return enter();
  $('gate').hidden = false;
  $('enterBtn').onclick = () => { store.set('dd.gate', '2'); $('gate').hidden = true; enter(); };
}
if (DEMO) $('demoNote').hidden = false;
/** The 3D library loads in the background so the Enter button, the feed and chat never wait for it. */
function startGlobe() {
  if (globeStarted) return;
  globeStarted = true;
  initGlobe();
  if (!globe) return;
  draw(true);
  if (S.iss) setupISS(S.iss);
  if (S.sel) flyTo(innerWidth < 900 ? Math.max(-80, S.sel.lat - 10) : S.sel.lat, S.sel.lng, 0.9);
}
gate();
loadFeed();
connect();
if (typeof window.Globe === 'function' || window.__ddGlobeErr) startGlobe();
else { window.__ddGlobe = startGlobe; setTimeout(startGlobe, 20000); } // no library after 20 s: show the plain list
setInterval(() => { if (!DEMO && document.visibilityState === 'visible') fetch('/feed.json', { cache: 'no-store' }).then((r) => r.json()).then((j) => { setHeat(j.heat); addItems(j.items, false); }).catch(() => {}); }, 15 * M);
window.__ddBoot = 1; // tells the plain script in index.html that the app started
if ($('bootHelp')) $('bootHelp').hidden = true;
window.__dd = { S, onMsg, openPlace, openItem, openGroup, tapAt, draw, sunAt, get globe() { return globe; }, get sun() { return sunUniform; } }; // handy for tests and debugging
