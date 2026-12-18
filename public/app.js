// DRIP DROP: the page. A live map of the art world (MapLibre GL on OpenFreeMap tiles): a globe that zooms down to streets
// and 3D buildings, with galleries, new artwork, openings and posts on it. Starts on Canyon Road in Santa Fe.
// Talks to the server over one WebSocket (/live) and loads what is on the map from /feed.json.
// Add ?demo to the address to run on sample data with no server.
import { byId, nearest, miles, roomsAt, legacyRoom, eventRoom, CONTINENTS, flag, CREATIVE_HUBS } from './places.js';
import { checkText, okLink } from './moderation.js';

const H = 36e5, M = 6e4, D = 864e5;
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/dark';
// The flagship: Canyon Road, Santa Fe. HOME is the founding gallery at the start of the road.
const CANYON = { lat: 35.6810, lng: -105.9256, zoom: 15.3, name: 'Canyon Road', radius: 0.6 }; // the middle of the gallery stretch, read from the map
const SANTA_FE = { lat: 35.687, lng: -105.938 };
// Named spots for links and QR signs: ?at=canyon-road opens the map right over Canyon Road with what is happening there.
const SPOTS = { 'canyon-road': { lat: 35.6810, lng: -105.9256, r: 0.6, name: 'Canyon Road, Santa Fe' }, plaza: { lat: 35.6872, lng: -105.9378, r: 0.35, name: 'Santa Fe Plaza' },
  railyard: { lat: 35.6830, lng: -105.9478, r: 0.45, name: 'Santa Fe Railyard' } };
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
const saved = new Set(listGet('dd.saved'));
const saveSet = (k, set, max = 300) => store.set(k, JSON.stringify([...set].slice(-max)));

/* ------------------------------------------------------------- kinds */
const K = (label, icon, color, group) => ({ label, icon, color, group });
const KIND = {
  quake: K('Earthquake', '〰️', '#ffb35f', 'nature'), fire: K('Wildfire', '🔥', '#ff6b4a', 'nature'), storm: K('Storm', '🌀', '#b9a6ff', 'nature'),
  flood: K('Flood', '🌊', '#5fa8ff', 'nature'), volcano: K('Volcano', '🌋', '#ff4f7b', 'nature'), ice: K('Ice', '🧊', '#d6f8ff', 'nature'),
  nature: K('Nature', '🌍', '#9be7a8', 'nature'), weather: K('Weather', '🌨️', '#9fd4ff', 'people'), news: K('News', '📣', '#ff8a8a', 'people'),
  post: K('Post', '💬', '#a6f7ff', 'people'), ask: K('Question', '❓', '#c3b5ff', 'people'),
  // the art world: gold = new artwork, purple = opening, blue = exhibition, red = an artist at work, white = a gallery
  artwork: K('New art', '🖼️', '#ffd166', 'art'), newart: K('New art', '🖼️', '#ffd166', 'art'), opening: K('Opening', '🥂', '#c59bff', 'art'),
  exhibition: K('Exhibition', '🏛️', '#6fb6ff', 'art'), livepaint: K('Live painting', '🎨', '#ff6b6b', 'art'), sculpture: K('Sculpture', '🗿', '#7dffcf', 'art'),
  talk: K('Artist talk', '🎤', '#ff9fd6', 'art'), fair: K('Fair or auction', '🎪', '#ffa56b', 'art'), museum: K('Museum', '🏛️', '#9fd4ff', 'places'),
  music: K('Music', '🎵', '#ff7ad9', 'events'), festival: K('Festival', '🎉', '#ff9f43', 'events'), performance: K('Performance', '🎭', '#d48bff', 'events'),
  film: K('Film', '🎬', '#9fd4ff', 'events'), arts: K('Art', '🎨', '#ffe08a', 'art'), art: K('Art', '🎨', '#ffe08a', 'art'),
  sports: K('Sports', '🏟️', '#7dffcf', 'events'), party: K('Party', '🎉', '#ff9f43', 'events'), market: K('Market', '🛍️', '#ffe08a', 'events'),
  food: K('Food', '🍜', '#ffb38a', 'events'), photo: K('Photography', '📷', '#4cc9f0', 'art'), fashion: K('Fashion', '👗', '#ff6ad5', 'art'), event: K('Event', '📍', '#5fe3ff', 'events'), launch: K('Launch', '🚀', '#ffffff', 'events'),
  hang: K('Hangout', '🛋️', '#7dd3ff', 'events'),
  studio: K('Studio', '🏠', '#ffe9b8', 'spaces'), venue: K('Venue', '🎤', '#ff7ad9', 'spaces'), gallery: K('Gallery', '📍', '#ffffff', 'spaces'),
  restaurant: K('Restaurant', '🍽️', '#ffa56b', 'places'), club: K('Club or bar', '🪩', '#d48bff', 'places'), park: K('Park or outdoors', '🌳', '#8ef58e', 'places'),
  biz: K('Business', '🏪', '#ffd84d', 'places'), place: K('Place', '📌', '#6fb6ff', 'places'),
  rehearsal: K('Rehearsal room', '🥁', '#7dffcf', 'spaces'), workshop: K('Workshop', '🛠️', '#ffb38a', 'spaces'), other: K('Space', '🏠', '#5fe3ff', 'spaces'),
};
// Five categories (Jeffrey, Dec 18 2026): Art (red), Music (purple), Food & Drink (orange), Photography (blue), Fashion (pink). Every kind belongs to one;
// anything that belongs to none stays off the map. Each kind takes its category's color.
const CATS = { art: { label: 'Art', icon: '🎨', color: '#ff5d6c' }, music: { label: 'Music', icon: '🎵', color: '#b57bff' }, food: { label: 'Food & Drink', icon: '🍷', color: '#ffa64d' },
  photo: { label: 'Photography', icon: '📷', color: '#4cc9f0' }, fashion: { label: 'Fashion', icon: '👗', color: '#ff6ad5' } };
const CAT_OF = {};
for (const k of ['newart', 'opening', 'exhibition', 'livepaint', 'sculpture', 'talk', 'fair', 'art', 'arts', 'gallery', 'studio', 'museum', 'performance', 'film', 'artwork']) CAT_OF[k] = 'art';
for (const k of ['music', 'festival', 'party', 'club', 'venue']) CAT_OF[k] = 'music';
for (const k of ['food', 'restaurant', 'market']) CAT_OF[k] = 'food';
CAT_OF.photo = 'photo'; CAT_OF.fashion = 'fashion';
for (const [k, v] of Object.entries(KIND)) if (CAT_OF[k]) v.color = CATS[CAT_OF[k]].color;
const catOf = (it) => CAT_OF[it.kind] || null;
const kindOf = (it) => KIND[it.kind] || KIND.event;
// Hidden for now (Jeffrey, Dec 18 2026): chat, groups, 1-on-1 Meet and creative spaces. The code stays; ?more shows them.
const MORE = params.has('more');
// Scheduled listings (looked up or from ticket feeds) are drawn as rings; live drops from people as filled dots.
const LISTING = new Set(['curated', 'ticketmaster', 'seatgeek']);
const isLive = (it) => it.src === 'drop';
const SRC = { bluesky: 'Bluesky', mastodon: 'Mastodon', usgs: 'USGS', eonet: 'NASA EONET', gdacs: 'GDACS', launch: 'Launch Library 2', nyc: 'NYC Open Data',
  wikidata: 'Wikidata', ticketmaster: 'Ticketmaster', seatgeek: 'SeatGeek', acosta: 'Acosta Strong Fine Art', curated: 'Event guide', drop: 'DRIP DROP', space: 'DRIP DROP' };
// The sections people can post in. Things happening stay 24 hours; the PLACE ones (a gallery, a studio) stay 7 days.
const DROP_KINDS = [['music', '🎵 Music'], ['opening', '🥂 Opening'], ['exhibition', '🏛️ Exhibition'], ['festival', '🎉 Festival'], ['performance', '🎭 Performance'], ['film', '🎬 Film'],
  ['newart', '🖼️ New art'], ['livepaint', '🎨 Live painting'], ['sculpture', '🗿 Sculpture'], ['talk', '🎤 Artist talk'], ['fair', '🎪 Fair or auction'], ['gallery', '📍 Gallery'], ['studio', '🏠 Studio'], ['event', '📅 Event'], ['ask', '❓ Question']];
const PLACE_KINDS = new Set(['gallery', 'studio', 'museum', 'restaurant', 'club', 'park', 'biz', 'place']);
/** Guess the category from what someone typed, so posting is one box and one button. They can still tap another one.
 *  Art words win over music and food (a gallery opening with wine is art), music wins over food (live jazz at a brewery). */
const POST_CATS = [['art', '🎨 Art'], ['music', '🎵 Music'], ['food', '🍷 Food & Drink'], ['photo', '📷 Photography'], ['fashion', '👗 Fashion']];
function guessKind(t) {
  t = t.toLowerCase();
  if (/fashion|runway|catwalk|lookbook|trunk show|sample sale|vintage (market|fair|clothing|pop-?up)|clothing|streetwear|couture|thrift|designer pop-?up|style swap/.test(t)) return 'fashion';
  if (/photograph|photo ?(show|walk|exhibit|exhibition|booth|contest|festival)|portrait (session|day)|darkroom|camera club|polaroid/.test(t)) return 'photo';
  if (/galler|exhibit|opening|reception|paint|artist|\bart\b|artwork|sculpt|mural|museum|studio|print|ceramic|photograph|on view|plein air|drawing/.test(t)) return 'art';
  if (/music|concert|\bband\b|\bdj\b|\bgig\b|open mic|karaoke|jazz|blues|symphony|orchestra|opera|recital|singer|song|guitar|\bset\b|playing (tonight|live)|acoustic|mariachi|choir/.test(t)) return 'music';
  if (/food|drink|tasting|wine|beer|brew|cocktail|happy hour|pop-?up|chef|taco|pizza|brunch|dinner|lunch|coffee|bakery|food truck|menu|restaurant|\bbar\b|mezcal|tequila|chile|dessert/.test(t)) return 'food';
  return 'art';
}
const SPACE_KINDS = [['studio', '🎨 Studio'], ['venue', '🎤 Venue'], ['gallery', '🖼️ Gallery'], ['rehearsal', '🥁 Rehearsal'], ['workshop', '🛠️ Workshop'], ['other', '🏠 Other']];
const EVENTY = new Set(['event', 'party', 'music', 'art', 'food', 'sports', 'hang', 'market']);
const groupOf = (it) => (it.src === 'space' ? 'spaces' : it.src === 'drop' ? 'drops' : kindOf(it).group);
// The category chips. Each one is a plain test on an item, so adding a category is one line here and one chip in index.html.
// On the map: anything in one of the three categories. The gallery's own artwork lives on the gallery's card instead.
const onMap = (it) => !!catOf(it) && it.kind !== 'artwork' && (it.src !== 'space' || MORE);
const FILTERS = {
  all: onMap,
  art: (it) => onMap(it) && catOf(it) === 'art',
  music: (it) => onMap(it) && catOf(it) === 'music',
  food: (it) => onMap(it) && catOf(it) === 'food',
  photo: (it) => onMap(it) && catOf(it) === 'photo',
  fashion: (it) => onMap(it) && catOf(it) === 'fashion',
  newart: (it) => it.kind === 'artwork' || it.kind === 'newart',
  saved: (it) => saved.has(it.id),
  spaces: (it) => it.src === 'space',
};
// The New art tab (bottom bar, chip and picture grid) is switched off for now (Jeffrey, Dec 16 2026): with one gallery's
// artwork in it, a worldwide app looked like it was about that one gallery. The pieces still show on the gallery's own card.
const NEW_ART_TAB = false;
const CHIP_IDS = { all: 'cAll', art: 'cArt', music: 'cMusic', food: 'cFood', photo: 'cPhoto', fashion: 'cFashion' };
// Heat comes only from real activity (Dec 18 2026): a live drop counts most, every "I'm here" adds to it, and it cools
// over 6 hours from the last post or confirmation. Listings and outside posts count a little. Nothing glows for free.
const COOL = 6 * H;
function freshness(it, now = Date.now()) {
  if (!isLive(it) && it.src !== 'bluesky' && it.src !== 'mastodon') return 1;
  return clamp(1 - (now - Math.max(it.ts || 0, it.conf || 0)) / COOL, 0.25, 1);
}
function heatW(it, now = Date.now()) {
  if (!onMap(it)) return 0;
  const base = isLive(it) ? 5 : LISTING.has(it.src) ? 1.5 : 1;
  return base * freshness(it, now) * (1 + Math.log2(1 + (it.going || 0)));
}
const WEIGHT = (it) => heatW(it);
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };

/* -------------------------------------------------------------- state */
const S = {
  items: new Map(), feedTs: 0, me: null, myId: null, stats: { people: 0, searching: 0, cells: [], rooms: [] }, roomN: new Map(),
  filter: 'all', ws: null, live: false, retry: 0, banned: false, view: { lat: 30, lng: -100, altitude: 2.2, zoom: 1.8 }, gal: [], homeAt: null, wantGal: false,
  sel: null, tier: 0, shown: 40, item: null, room: null, hidden: new Set(), menuFor: null,
  meet: 'idle', meetMode: 'any', partner: null, picking: null, dropAt: null, spaceAt: null, dropKind: 'art', dropDur: '3h', here: null, spaceKind: 'studio',
  dropWhen: 'now', dropAuto: true, heat: [], heatSince: 0, heatMax: 1, heatMode: 'now', contactKind: 'feedback', spaceFilter: 'all', recent: [], arcs: [], taps: [], tickQ: [], tickI: 0, hydrated: false,
  feedTries: 0, entered: true, areaShown: false,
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
  if (it.when) return it.when; // a researched event carries its own dates
  if (it.src === 'drop' && !PLACE_KINDS.has(it.kind)) return 'Posted ' + ago(it.ts);
  if (it.src === 'drop' && PLACE_KINDS.has(it.kind)) return 'Posted ' + ago(it.ts);
  if (it.start && it.start > now + 10 * M) return 'Starts ' + timeFmt.format(it.start);
  if (it.start && it.end && it.end > now && it.start <= now) return 'Happening now';
  if (it.start && ['drop', 'nyc', 'launch', 'ticketmaster', 'seatgeek', 'wikidata'].includes(it.src) && now - it.start < 3 * H) return it.start > now - 10 * M ? 'Now' : 'Started ' + ago(it.start);
  return ago(it.start || it.ts);
}
// how far: from where you stand when the phone said (Near me), otherwise from your rough area; tenths of a mile close by
const distText = (it) => {
  const at = S.here ? [S.here.lat, S.here.lng] : S.me && S.me.at;
  if (!at) return null;
  const d = miles(at[0], at[1], it.lat, it.lng);
  return d < 10 ? Math.round(d * 10) / 10 : Math.round(d);
};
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
  const text = `${title} · DRIP DROP: art, music and creative events`;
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

/* ---------------------------------------------------------------- map */
// MapLibre GL on OpenFreeMap vector tiles (OpenStreetMap data, no key): a globe when zoomed out, streets and 3D
// buildings when zoomed in. Everything of ours sits on top as a few data layers.
let map = null, mapReady = false, globeStarted = false;
const layersData = { items: [], heat: [], labels: [] }; // what the map was last given; tests read this
// "altitude" is the unit the rest of the page thinks in: 2.5 = the whole Earth, 0.9 = a region, 0.05 = a street.
const zoomOf = (alt) => 1.3 + Math.log2(2.5 / Math.max(alt, 0.004)) * 2.5;
const altOf = (zoom) => 2.5 / 2 ** ((zoom - 1.3) / 2.5);
const milesPerPx = (lat, zoom) => 24901 * Math.cos(lat * Math.PI / 180) / (512 * 2 ** zoom);
const fc = (features) => ({ type: 'FeatureCollection', features });
const pt = (lat, lng, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties });
function webglOk() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }

function initGlobe() {
  const ML = window.maplibregl;
  if (!ML || typeof ML.Map !== 'function' || !webglOk()) return fallbackList();
  try {
    const el = $('globe');
    map = new ML.Map({ container: el, style: MAP_STYLE, center: [S.view.lng, S.view.lat], zoom: zoomOf(S.view.altitude), minZoom: 0.8, maxZoom: 19, maxPitch: 70,
      attributionControl: { compact: true }, fadeDuration: 150 });
    // Our dots go on as soon as the map's look has arrived; they don't wait for every street to load.
    map.on('style.load', () => { styleMap(); if (mapReady) return; mapReady = true; el.classList.add('ready'); addLayers(); onMove(); draw(true); });
    map.on('styleimagemissing', (e) => { try { if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); } catch { /* a missing texture is fine */ } });
    setTimeout(() => { if (!mapReady) { console.warn('Map did not load, showing a list instead'); fallbackList(); } }, 15000);
    map.on('move', onMove);
    map.on('moveend', () => { onMove(); draw(); });
    map.on('idle', refreshGalleries);
    map.on('click', onMapClick);
    map.on('dragstart', () => { S.followMe = false; });
    map.on('dragstart', idle); map.on('zoomstart', idle);
    map.on('error', (e) => console.warn('map', e && e.error && e.error.message));
    setTimeout(() => el.classList.add('ready'), 6000); // whatever happens, never leave the map hidden
    let sizeT = 0;
    addEventListener('resize', () => { clearTimeout(sizeT); sizeT = setTimeout(() => { try { map.resize(); } catch { /* fine */ } }, 150); });
  } catch (err) {
    console.warn('Map failed, showing a list instead', err);
    map = null;
    fallbackList();
  }
}
/** The minimal look: deep navy land, blue water, quiet streets and soft labels, on a globe. */
function styleMap() {
  try { map.setProjection({ type: 'globe' }); } catch { /* an old library draws it flat */ }
  const paint = (id, prop, v) => { try { if (map.getLayer(id)) map.setPaintProperty(id, prop, v); } catch { /* leave the stock colour */ } };
  paint('background', 'background-color', '#0b1a28');
  paint('water', 'fill-color', '#123a5e');
  let layers = [];
  try { layers = map.getStyle().layers || []; } catch { layers = []; }
  for (const l of layers) {
    if (l.type === 'symbol') { paint(l.id, 'text-color', /country|state|city/.test(l.id) ? '#c9dbe9' : '#8fa8bb'); paint(l.id, 'text-halo-color', '#07121c'); paint(l.id, 'text-halo-width', 1.2); }
    else if (l.type === 'line' && l['source-layer'] === 'transportation') paint(l.id, 'line-color', /motorway/.test(l.id) ? '#3a607d' : /major/.test(l.id) ? '#2e4c63' : /rail/.test(l.id) ? '#22384a' : '#24394c');
    else if (l.type === 'line' && l['source-layer'] === 'boundary') paint(l.id, 'line-color', '#3d5a72');
    else if (l.type === 'line' && l['source-layer'] === 'waterway') paint(l.id, 'line-color', '#123a5e');
    else if (l.type === 'fill' && l['source-layer'] === 'building') paint(l.id, 'fill-color', '#15293a');
    else if (l.type === 'fill' && /park|wood/.test(l.id)) paint(l.id, 'fill-color', '#0e2430');
    else if (l.type === 'fill' && /residential/.test(l.id)) paint(l.id, 'fill-color', '#0d1e2d');
    else if (l.type === 'fill' && /glacier|ice/.test(l.id)) paint(l.id, 'fill-color', '#1b3346');
  }
  try { map.setLight({ anchor: 'viewport', color: '#d5ecff', intensity: 0.5, position: [1.4, 210, 40] }); } catch { /* flat shading is fine */ }
  try { map.setSky({ 'sky-color': '#06121d', 'horizon-color': '#1a4a70', 'fog-color': '#06121d', 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.6, 8, 0] }); } catch { /* no glow on old libraries */ }
}
// galleries and museums that have a name. The map's art_gallery class also holds single public artworks (statues, murals): those stay off.
const GAL_FILTER = ['all', ['has', 'name'], ['any', ['==', ['get', 'class'], 'museum'], ['all', ['==', ['get', 'class'], 'art_gallery'], ['!=', ['get', 'subclass'], 'artwork']]]];
// some places carry two names joined by a semicolon: show the first
const GAL_NAME = ['case', ['>=', ['index-of', ';', ['get', 'name']], 0], ['slice', ['get', 'name'], 0, ['index-of', ';', ['get', 'name']]], ['get', 'name']];
const HOME_GALLERY = /^acosta( strong)?( fine art)?$/i;
/** Our layers: 3D buildings, galleries and museums read from the map's own data, the heat glow, and a dot for each thing. */
let vecSrc = null;
function addLayers() {
  let style = { sources: {}, layers: [] };
  try { style = map.getStyle(); } catch { /* keep the empty one */ }
  const src = Object.keys(style.sources || {}).find((k) => style.sources[k].type === 'vector');
  vecSrc = src || null;
  const firstLabel = ((style.layers || []).find((l) => l.type === 'symbol') || {}).id;
  const font = ((style.layers || []).map((l) => l.layout && l.layout['text-font']).find(Boolean)) || ['Noto Sans Regular'];
  const add = (layer, before) => { try { map.addLayer(layer, before); } catch (e) { console.warn('layer', layer.id, e && e.message); } };
  const byZoom = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 1, ['*', a, ['get', 'r']], 6, ['*', b, ['get', 'r']], 15, ['*', c, ['get', 'r']]];
  if (src) {
    add({ id: 'dd-buildings', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, '#1c3850', 30, '#28516f', 150, '#3a6d93'], 'fill-extrusion-opacity': 0.9, 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.5, ['coalesce', ['get', 'render_height'], 5]] } }, firstLabel);
    add({ id: 'dd-gal', type: 'circle', source: src, 'source-layer': 'poi', minzoom: 12, filter: GAL_FILTER,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 1.8, 15, 4, 17, 6], 'circle-color': ['match', ['get', 'class'], 'museum', '#9fd4ff', '#ffffff'],
        'circle-stroke-color': 'rgba(255, 209, 102, 0.85)', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 15, 1.2] } });
    add({ id: 'dd-gal-name', type: 'symbol', source: src, 'source-layer': 'poi', minzoom: 14.5, filter: GAL_FILTER,
      layout: { 'text-field': GAL_NAME, 'text-font': font, 'text-size': 12, 'text-offset': [0, 0.8], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true, 'text-padding': 4 },
      paint: { 'text-color': '#ffe9b8', 'text-halo-color': '#07121c', 'text-halo-width': 1.4 } });
  }
  try {
    map.addSource('dd-heat', { type: 'geojson', data: fc([]) });
    map.addSource('dd-items', { type: 'geojson', data: fc([]) });
    map.addSource('dd-labels', { type: 'geojson', data: fc([]) });
    map.addSource('dd-me', { type: 'geojson', data: fc([]) });
  } catch (e) { console.warn('sources', e && e.message); }
  add({ id: 'dd-heat', type: 'circle', source: 'dd-heat', maxzoom: 11.5,
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['*', 7, ['get', 's']], 6, ['*', 30, ['get', 's']], 11, ['*', 70, ['get', 's']]],
      'circle-color': ['interpolate', ['linear'], ['get', 't'], 0, '#5fe3ff', 0.4, '#7dffcf', 0.7, '#ffffff', 1, '#ff8a7a'],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.32, 8, 0.2, 11.5, 0], 'circle-blur': 0.85 } });
  // The heat map (like Snapchat's): every thing on the map adds its weight; nearby activity melts into one bigger, hotter glow.
  add({ id: 'dd-heatmap', type: 'heatmap', source: 'dd-items',
    paint: { 'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 1, 1.8, 6, 1.5, 11, 1.3, 15, 1.6],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 1, 24, 4, 34, 8, 42, 12, 48, 15, 60, 18, 84],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.12, 'rgba(70,120,255,0.32)', 0.3, 'rgba(95,227,255,0.55)',
        0.5, 'rgba(125,255,207,0.68)', 0.68, 'rgba(255,214,102,0.8)', 0.84, 'rgba(255,128,80,0.88)', 1, 'rgba(255,70,120,0.95)'],
      'heatmap-opacity': 0.85 } });
  add({ id: 'dd-glow', type: 'circle', source: 'dd-items', paint: { 'circle-radius': byZoom(1.4, 2.4, 3.4), 'circle-color': ['get', 'c'], 'circle-opacity': ['case', ['get', 'live'], ['*', 0.22, ['get', 'f']], 0], 'circle-blur': 1 } });
  // live drops from people: filled dots; scheduled listings and outside posts: rings in the category's color
  add({ id: 'dd-dots', type: 'circle', source: 'dd-items', layout: { 'circle-sort-key': ['get', 'r'] },
    paint: { 'circle-radius': byZoom(0.55, 1, 1.7), 'circle-color': ['case', ['get', 'sel'], '#ffffff', ['get', 'live'], ['get', 'c'], '#0b1a2b'],
      'circle-stroke-color': ['case', ['get', 'live'], 'rgba(255,255,255,0.9)', ['get', 'c']], 'circle-stroke-width': ['case', ['get', 'live'], ['case', ['get', 'big'], 1.4, 0.6], 2],
      'circle-opacity': ['get', 'f'], 'circle-stroke-opacity': ['get', 'f'] } });
  // you are here: the circle is the phone's own accuracy (r0 = meters at zoom 0, doubling each zoom level like the map does)
  add({ id: 'dd-me-acc', type: 'circle', source: 'dd-me', paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, ['get', 'r0'], 22, ['*', ['get', 'r0'], 4194304]],
    'circle-color': 'rgba(77,163,255,0.14)', 'circle-stroke-color': 'rgba(77,163,255,0.5)', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
  add({ id: 'dd-me', type: 'circle', source: 'dd-me', paint: { 'circle-radius': 7, 'circle-color': '#4da3ff', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });
  add({ id: 'dd-labels', type: 'symbol', source: 'dd-labels', maxzoom: 9,
    layout: { 'text-field': ['get', 'text'], 'text-font': font, 'text-size': ['get', 'size'], 'text-offset': [0, 0.8], 'text-anchor': 'top', 'text-optional': true, 'symbol-sort-key': ['case', ['get', 'feat'], 0, 1] },
    paint: { 'text-color': ['case', ['get', 'feat'], '#ffd166', '#ffe9b8'], 'text-halo-color': '#07121c', 'text-halo-width': ['case', ['get', 'feat'], 1.8, 1.4] } });
}
function dotOf(it) {
  const r = it.src === 'drop' ? 6 + Math.min(3, Math.log2(1 + (it.going || 0))) : it.src === 'space' ? 5 : it.src === 'bluesky' || it.src === 'mastodon' ? 3.6 : 4.5;
  const f = freshness(it);
  return pt(it.lat, it.lng, { id: it.id, c: kindOf(it).color, r, big: r >= 5, sel: !!(S.item && S.item.id === it.id), live: isLive(it), f: +(0.35 + 0.65 * f).toFixed(2), w: +clamp(heatW(it) / 3, 0.08, 1).toFixed(3) });
}
function heat01(w) { return clamp(Math.log2(1 + w) / 6, 0, 1); }

let idleT;
function idle() { if (store.get('dd.tap') || (!map && globeStarted)) $('hint').classList.add('gone'); }
function onMove() {
  if (!map) return;
  const c = map.getCenter(), z = map.getZoom();
  S.view = { lat: c.lat, lng: c.lng, zoom: z, altitude: altOf(z) };
}
function onMapClick(e) {
  const { lat, lng } = e.lngLat, z = map.getZoom();
  if (S.picking) return tapAt(lat, lng);
  let hits = [];
  try { hits = map.queryRenderedFeatures([[e.point.x - 11, e.point.y - 11], [e.point.x + 11, e.point.y + 11]], { layers: ['dd-dots', 'dd-gal'].filter((l) => map.getLayer(l)) }); } catch { hits = []; }
  const dots = hits.filter((f) => f.layer.id === 'dd-dots'), gal = hits.find((f) => f.layer.id === 'dd-gal');
  if (gal && z >= 13) { markTap(lat, lng); return openGallery(galOf(gal)); }
  if (dots.length === 1 && z >= 9) { const it = S.items.get(dots[0].properties.id); if (it) { markTap(it.lat, it.lng); return openItem(it); } }
  if (dots.length > 1 && z >= 9) { const [x, y] = dots[0].geometry.coordinates; return tapAt(y, x, { exact: true, radius: Math.max(0.05, milesPerPx(y, z) * 30) }); } // a stack of things on one spot
  tapAt(lat, lng);
}
function markTap(lat, lng) {
  store.set('dd.tap', '1'); $('hint').classList.add('gone');
  S.taps.push({ lat, lng, until: Date.now() + 1400 });
  drawRings();
}
function tapAt(lat, lng, opts) {
  markTap(lat, lng);
  if (S.picking) {
    const p = nearest(lat, lng, 150), label = p ? 'Near ' + p.n : `${lat.toFixed(2)}°, ${lng.toFixed(2)}°`;
    if (S.picking === 'drop') { S.dropAt = { lat, lng, label }; openDrop(true); } else if (S.picking === 'group') { S.gAt = { lat, lng, label }; openGroupForm(S.gEdit, true); } else { S.spaceAt = { lat, lng, label }; openSpaceForm(true); }
    S.picking = null;
    return;
  }
  openPlace(lat, lng, opts);
}
/** Room for the card: on a phone the bottom half is covered, so the spot is centred in the part still showing. */
const cardPad = () => (innerWidth < 900 && document.body.classList.contains('sheet-open') ? { top: 150, bottom: Math.round(innerHeight * 0.52), left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 0 });
function flyTo(lat, lng, altitude, ms = 1100) { flyZoom(lat, lng, zoomOf(altitude ?? Math.min(S.view.altitude, 1.4)), { ms }); }
function flyZoom(lat, lng, zoom, o = {}) {
  if (!map) return;
  idle();
  try { map.flyTo({ center: [lng, lat], zoom, pitch: o.pitch ?? (zoom >= 14.5 ? 50 : 0), bearing: o.bearing ?? 0, duration: STILL ? 0 : o.ms ?? 1400, padding: cardPad(), essential: true }); } catch (e) { console.warn('fly', e && e.message); }
}

let drawQueued = false, drawForced = false, drawT = 0, lastHeavy = -1e9, itemsRev = 0;
const shown = { pts: '', heat: '', lbl: '' };
/** Send the map its data. A layer is only re-sent when what it shows changed; new things show within 2.5 s. */
function draw(force) {
  if (force) drawForced = true;
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    if (!map) { if (globeStarted) renderFallback(); return; }
    if (!mapReady) return;
    const now = performance.now(), forced = drawForced;
    if (!forced && now - lastHeavy < 2500) { clearTimeout(drawT); drawT = setTimeout(() => draw(), 2500 - (now - lastHeavy)); return; }
    drawForced = false; lastHeavy = now;
    const base = `${itemsRev}|${S.filter}|${hiddenItems.size}`;
    const ptsSig = `${base}|${S.item ? S.item.id : ''}`;
    const heatSig = S.heatMode === 'all' ? `all|${S.heatRev}` : 'now';
    const set = (id, feats) => { try { const s = map.getSource(id); if (s) s.setData(fc(feats)); } catch (e) { console.warn('data', id, e && e.message); } };
    let vis = null;
    if (ptsSig !== shown.pts) { shown.pts = ptsSig; vis = visible(); layersData.items = vis.slice(0, 4000).map(dotOf); set('dd-items', layersData.items); }
    if (heatSig !== shown.heat) {
      shown.heat = heatSig;
      // "now": the heat map layer reads the dots themselves (each carries its weight). "all time": one glow per 1-degree square
      // from the server's running count. Nothing else: no city glows unless something real is happening there.
      const all = S.heatMode === 'all';
      layersData.heat = all ? S.heat.map(([lat, lng, n]) => { const w = 1 + 62 * n / S.heatMax; return pt(lat, lng, { t: heat01(w), s: 0.7 + heat01(w) * 1.3 }); }) : [];
      set('dd-heat', layersData.heat);
      try { if (map.getLayer('dd-heatmap')) map.setLayoutProperty('dd-heatmap', 'visibility', all ? 'none' : 'visible'); } catch { /* fine */ }
    }
    // Home is always named on the globe, in gold: Canyon Road in Santa Fe, whether or not anything is posted there right now.
    const hot = hotPlaces(vis || visible()), home = byId.get('santa-fe');
    const kept = home ? [{ ...(hot.find((h) => h.p.id === 'santa-fe') || { p: home, n: 0 }), feat: true }] : [];
    // then the major art markets, always named even on a quiet day, then wherever else is busy
    const markets = CREATIVE_HUBS.map((id) => hot.find((h) => h.p.id === id) || { p: byId.get(id), n: 0, w: 0 }).sort((a, b) => b.w - a.w);
    for (const h of [...markets, ...hot.filter((h) => !CREATIVE_HUBS.includes(h.p.id))]) {
      if (h.p.id === 'santa-fe') continue;
      if (kept.length >= 64) break;
      if (kept.some((k) => miles(k.p.lat, k.p.lng, h.p.lat, h.p.lng) < 180)) continue; // no labels on top of each other
      kept.push(h);
    }
    const lblSig = kept.map((h) => h.p.id + ':' + h.n + (h.feat ? '*' : '')).join('|');
    if (lblSig !== shown.lbl) {
      shown.lbl = lblSig;
      layersData.labels = kept.map((h) => (h.feat
        ? pt(CANYON.lat, CANYON.lng, { text: `Canyon Road · Santa Fe${h.n ? ' · ' + h.n : ''}`, size: 15, feat: true })
        : pt(h.p.lat, h.p.lng, { text: h.n ? `${h.p.n} · ${h.n}` : h.p.n, size: Math.round(clamp(11 + Math.log2(h.n + 1) * 1.6, CREATIVE_HUBS.includes(h.p.id) ? 13 : 11, 17)), feat: false })));
      set('dd-labels', layersData.labels);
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
/** Ripples: a few of the newest things, people's posts, taps and the picked spot. Each is one small page element pinned to the map. */
const ripples = new Map();
function drawRings() {
  const ML = window.maplibregl;
  if (!map || !ML || typeof ML.Marker !== 'function') return;
  const now = Date.now(), want = new Map();
  S.recent = S.recent.filter((r) => now - r.at < 60e3);
  for (const r of S.recent.slice(-8)) { const it = S.items.get(r.id); if (it) want.set('n' + it.id, [it.lat, it.lng, 'new', kindOf(it).color]); }
  let n = 0;
  for (const it of S.items.values()) if (it.src === 'drop' && n++ < 10 && !hiddenItems.has(it.id)) want.set('d' + it.id, [it.lat, it.lng, 'slow', '#5fe3ff']);
  S.taps = S.taps.filter((t) => t.until > now);
  for (const t of S.taps) want.set('t' + t.until + t.lat, [t.lat, t.lng, 'tap', '#ffffff']);
  if (S.sel) want.set('s' + S.sel.lat + ',' + S.sel.lng, [S.sel.lat, S.sel.lng, 'slow', '#ffffff']);
  for (const [k, m] of ripples) if (!want.has(k)) { try { m.remove(); } catch { /* gone already */ } ripples.delete(k); }
  for (const [k, [lat, lng, cls, color]] of want) {
    if (ripples.has(k)) continue;
    const el = document.createElement('div');
    el.className = 'rip ' + cls; el.style.setProperty('--c', color);
    try { ripples.set(k, new ML.Marker({ element: el, opacityWhenCovered: '0' }).setLngLat([lng, lat]).addTo(map)); } catch { /* the dot is still there */ }
  }
}
setInterval(() => { if (S.taps.length || S.recent.length) drawRings(); }, 1000);

/* ------------------------------------------ galleries, read from the map */
// Galleries and museums come from the map's own data (OpenStreetMap), so they are there for every city in the world
// once you zoom in. Nothing is stored on our side.
const galName = (n) => { const s = String(n || 'Gallery').split(';')[0].trim(); return HOME_GALLERY.test(s) ? 'Acosta Strong Fine Art' : s; };
const galOf = (f) => ({ name: galName(f.properties && f.properties.name), cls: f.properties && f.properties.class, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] });
function galleriesInView() {
  if (!map || !mapReady || map.getZoom() < 12.3 || !map.getLayer('dd-gal')) return [];
  let feats = [];
  try { feats = map.queryRenderedFeatures({ layers: ['dd-gal'] }); } catch { feats = []; }
  const seen = new Set(), out = [], c = map.getCenter();
  for (const f of feats) {
    if (!f.geometry || f.geometry.type !== 'Point' || !f.properties || !f.properties.name) continue;
    const g = galOf(f), k = g.name + '|' + g.lat.toFixed(4) + '|' + g.lng.toFixed(4);
    if (seen.has(k)) continue;
    seen.add(k); g.d = miles(c.lat, c.lng, g.lat, g.lng); out.push(g);
  }
  return out.sort((a, b) => a.d - b.d);
}
function refreshGalleries() {
  S.gal = galleriesInView();
  // The gallery's artwork is pinned where the map says the gallery is.
  const home = S.gal.find((g) => g.name === 'Acosta Strong Fine Art');
  if (home && !(S.homeAt && S.homeAt.lat === home.lat && S.homeAt.lng === home.lng)) {
    S.homeAt = { lat: home.lat, lng: home.lng };
    for (const it of S.items.values()) if (it.src === 'acosta') { it.lat = home.lat; it.lng = home.lng; }
    itemsRev++; draw(true);
  }
  if ($('galSheet').classList.contains('show')) renderGalleries();
  if (S.wantGal && S.gal.length) { S.wantGal = false; openGalleries(); }
}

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
    if (it.src === 'acosta' && S.homeAt) { it.lat = S.homeAt.lat; it.lng = S.homeAt.lng; }
    S.items.set(it.id, it);
    if (!old) itemsRev++; else if (old.lat !== it.lat || old.lng !== it.lng || old.kind !== it.kind || old.mag !== it.mag) itemsRev++;
    if (live && !old && S.hydrated) {
      S.recent.push({ id: it.id, at: now });
      if (onMap(it)) S.tickQ.unshift(it.id); // the ticker shows what is on the map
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
    el.parentNode.hidden = false; // All, Art, Music, Food & Drink always show, even when one is empty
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
  toast(all ? `Where the most has happened${since ? ' since ' + since : ''}. The brighter the glow, the busier the place.` : 'Showing what is happening right now.');
  if (S.view.zoom > 8) flyZoom(S.view.lat, S.view.lng, 5, { pitch: 0 }); // the glow is for the wide view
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
    const world = newest.filter(onMap); // the ticker and the first ripples: what is on the map, not one gallery's list
    S.tickQ = world.slice(0, 60).map((it) => it.id);
    world.slice(0, 6).forEach((it, i) => setTimeout(() => { S.recent.push({ id: it.id, at: Date.now() }); drawRings(); }, 600 + i * 450));
    tick(true);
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
$('ticker').onclick = () => { const it = S.items.get($('tickText').dataset.id); if (it) showItem(it); };
/** Go to a thing on the map and open its card. */
function showItem(it) { openItem(it); flyZoom(it.lat, it.lng, it.kind === 'artwork' || it.src === 'drop' ? Math.max(S.view.zoom || 0, 15) : Math.max(S.view.zoom || 0, 9)); }

/* --------------------------------------------------------- sheets/panels */
const SHEETS = ['placeSheet', 'itemSheet', 'dropSheet', 'spaceSheet', 'contactSheet', 'gNewSheet', 'gMembersSheet', 'galSheet', 'artSheet'];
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
function showPanel(id) { $(id).classList.add('show'); guardBack(); idle(); }
function hidePanel(id) { $(id).classList.remove('show'); }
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
// One extra step in the browser's history while something is open, so Back closes it instead of leaving the app.
function guardBack() { try { if (!(history.state && history.state.dd)) history.pushState({ dd: 1 }, ''); } catch { /* fine without it */ } }
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTop(); });
addEventListener('popstate', () => { if (!anyOpen()) return; closeTop(); if (anyOpen()) guardBack(); });

/* ---------------------------------------------------------- place card */
function openPlace(lat, lng, opts = {}) {
  const alt = S.view.altitude || 2.4;
  // how far "here" reaches: about a third of what is on screen (a block when zoomed in, a region when zoomed out)
  const radius = opts.radius || clamp(milesPerPx(lat, S.view.zoom ?? zoomOf(alt)) * Math.min(innerWidth, innerHeight) * 0.35, 0.05, 450);
  const p = nearest(lat, lng, radius + 60);
  const snap = p && !opts.exact && miles(lat, lng, p.lat, p.lng) < radius;
  const c = snap ? { lat: p.lat, lng: p.lng } : { lat, lng };
  const rooms = roomsAt(c.lat, c.lng);
  S.sel = { ...c, p: snap || opts.exact ? p : nearest(lat, lng, 120), radius, rooms, title: opts.title, poi: opts.poi || null, wide: radius > 120 && !opts.exact };
  S.tier = Math.max(0, rooms.findIndex((r) => r.tier === 'City'));
  S.shown = 40;
  $('pChat').open = false;
  $('pChat').hidden = !MORE;
  S.sel.spot = opts.spot || '';
  renderPlace();
  showSheet('placeSheet');
  if (!opts.noFly) flyZoom(c.lat, c.lng, opts.zoom ?? Math.max(S.view.zoom ?? 2, 3.2), { pitch: opts.pitch });
  drawRings();
}
function placeItems() {
  const s = S.sel, f0 = FILTERS[S.filter] || FILTERS.all, now = Date.now(), out = [];
  const f = s.poi ? (it) => it.kind === 'artwork' || f0(it) : f0; // the gallery's own pieces show on its card
  for (const it of S.items.values()) {
    if (hiddenItems.has(it.id) || !f(it)) continue;
    const d = miles(s.lat, s.lng, it.lat, it.lng);
    if (d <= s.radius) out.push([it, d]);
  }
  // people's posts first, then artwork (newest first), then public posts, then listed spaces
  // live drops first, hottest (newest, most confirmed) first; then listings and outside posts by heat; artwork and spaces last
  const score = ([it]) => (it.src === 'drop' ? 0 : it.kind === 'artwork' ? 2e6 : it.src === 'space' ? 3e6 : 1e6) - heatW(it, now) * 1000 + Math.min(999, (now - (it.conf || it.ts)) / M);
  return out.sort((a, b) => score(a) - score(b)).map((x) => x[0]);
}
function renderPlace() {
  const s = S.sel, p = s.p;
  $('pFlag').textContent = s.poi ? (s.poi.cls === 'museum' ? '🏛️' : '🖼️') : p ? flag(p.cc) : '🌊';
  $('pName').textContent = s.title || (p ? (s.wide ? 'Around ' + p.n : s.radius < 3 ? 'Here in ' + p.n : p.n) : 'Out here');
  const list = placeItems();
  let people = 0;
  for (const [lat, lng, n] of S.stats.cells) if (miles(s.lat, s.lng, lat, lng) <= Math.max(s.radius, 40)) people += n;
  const hot = heatNear(s.lat, s.lng, Math.max(s.radius, 50));
  const near = s.radius >= 10 ? 'within ' + Math.round(s.radius) + ' mi' : s.radius >= 0.3 ? 'a short walk around' : 'right here';
  $('pSub').textContent = [s.poi ? (s.poi.cls === 'museum' ? 'Museum' : 'Gallery') + (p ? ' · ' + p.n : '') : near, `${nf.format(list.length)} ${list.length === 1 ? 'thing' : 'things'} to see`, ...(people ? [`${people} here now`] : []), ...(hot && !s.poi ? [`🔥 ${nf.format(hot)} all time`] : [])].join(' · ');
  $('pDir').hidden = !(s.poi || s.radius < 3);
  $('pDir').href = 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + s.lat.toFixed(6) + ',' + s.lng.toFixed(6);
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
  const c = CATS[catOf(it)];
  const tag = it.src === 'drop' ? `<span class="tag drop">💧 Live</span>` : it.src === 'space' ? '<span class="tag space">Space</span>' : LISTING.has(it.src) ? '<span class="tag">📅 Listing</span>' : `<span class="tag${it.kind === 'artwork' ? ' art' : ''}">${esc(k.label)}</span>`;
  // the dot goes at the end of each piece, so a wrapped line never starts with one
  const bits = it.kind === 'artwork' ? [it.who ? esc(it.who) : '', it.price ? `<b>${esc(it.price)}</b>` : '', esc(it.place)].filter(Boolean)
    : [c ? esc(c.label) : '', esc(whenText(it)), it.venue ? esc(it.venue) : it.place ? esc(it.place) : '', d != null && d < 3000 ? `${nf.format(d)} mi` : '', it.going ? `✋ ${it.going}` : '', it.price ? esc(it.price) : '',
      it.src === 'drop' || it.src === 'space' ? '' : `via ${esc(SRC[it.src] || it.src)}`].filter(Boolean);
  const pic = it.img ? `<img class="k th" src="${esc(it.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="k">${k.icon}</span>`;
  b.innerHTML = `${pic}<span style="min-width:0;flex:1"><span class="t">${esc(it.title)}</span><span class="m">${tag}${bits.map((x, n) => `<span>${x}${n < bits.length - 1 ? ' ·' : ''}</span>`).join('')}</span></span>`;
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
    ul.innerHTML = `<li class="empty">${S.sel.poi ? 'Nothing posted about this place yet.' : 'Quiet around here right now.'}<br>Know of a show, an opening or a gig? Tap <b>＋ Post here</b> to put it on the map.`
      + (hot ? `<br><button class="btn small" id="pHot" style="margin-top:10px">🔥 Busiest right now: ${esc(hot.p.n)}</button>` : '') + '</li>';
    if ($('pHot')) $('pHot').onclick = () => tapAt(hot.p.lat, hot.p.lng, { exact: true });
    $('pMore').hidden = true;
    return;
  }
  ul.replaceChildren(...list.slice(0, S.shown).map(itemCard));
  $('pMore').hidden = list.length <= S.shown;
}
$('pMore').onclick = () => { S.shown += 40; renderPlaceList(); };
$('pJoin').onclick = () => { const r = S.sel.rooms[S.tier]; openRoom(r.key); };
$('pDrop').onclick = () => { const p = S.sel.p; S.dropAt = { lat: S.sel.lat, lng: S.sel.lng, label: p ? p.n : 'This spot' }; openDrop(true); };
$('pShare').onclick = () => share(S.sel.title ? S.sel.title.replace(/^\S+\s/, (m) => (/\p{L}/u.test(m) ? m : '')) : S.sel.p ? 'What’s happening in ' + S.sel.p.n : 'What’s happening', linkFor('at=' + (S.sel.spot || S.sel.lat.toFixed(5) + ',' + S.sel.lng.toFixed(5))));

/* --------------------------------------------------------------- item */
function openItem(it) {
  S.item = it;
  renderItem();
  showSheet('itemSheet');
  setTimeout(() => draw(true), 380); // recolor the picked dot after the card has slid in
}
function renderItem() {
  const it = S.item, k = kindOf(it), d = distText(it), isMine = mine.has(it.id);
  const art = it.kind === 'artwork', live = isLive(it), listing = LISTING.has(it.src), c = CATS[catOf(it)];
  $('iIcon').textContent = c && !art ? c.icon : k.icon;
  // what it is, and whether a person just posted it or it is a scheduled listing
  $('iKind').textContent = art ? `${k.label} · ${SRC[it.src] || it.src}` : [c ? c.label : k.label, live ? '💧 Live drop' : listing ? '📅 Scheduled listing' : it.src === 'space' ? 'Space' : 'via ' + (SRC[it.src] || it.src)].join(' · ');
  $('iWhen').textContent = art ? '' : whenText(it);
  const img = $('iImg');
  if (it.img) { if (img.dataset.src !== it.img) { img.dataset.src = it.img; img.src = it.img; } img.alt = it.title; img.hidden = false; } else { img.hidden = true; img.removeAttribute('src'); img.dataset.src = ''; }
  $('iTitle').textContent = it.src === 'bluesky' || it.src === 'mastodon' ? it.text || it.title : it.title;
  const facts = [];
  if (art && it.who) facts.push(`<b class="artist">${esc(it.who)}</b>`);
  if (it.place || it.lat) facts.push(`📍 <b>${esc(it.venue || placeLabel(it) || 'On the map')}</b>${art ? ' · 200 Canyon Road, Santa Fe' : d != null ? ` · ${nf.format(d)} mi away` : ''}`);
  if (it.start && it.start > Date.now() + 10 * M) facts.push(`🕒 <b>${esc(timeFmt.format(it.start))}</b>`);
  if (!art && onMap(it)) facts.push(it.going ? `✋ <b>${nf.format(it.going)} ${it.going === 1 ? 'person' : 'people'} confirmed</b>${it.conf ? ' · last ' + ago(it.conf) : ''}` : '✋ Be the first to confirm it’s happening');
  if (live && it.exp) { const left = it.exp - Date.now(); facts.push(`⏳ Glows for ${left > H ? 'about ' + Math.round(left / H) + ' more hours' : Math.max(1, Math.round(left / M)) + ' more minutes'}`); }
  if (it.text && it.src !== 'bluesky' && it.src !== 'mastodon') facts.push(esc(it.text));
  if (it.price) facts.push(art ? `<b class="price">${esc(it.price)}</b>` : `💲 <b>${esc(it.price)}</b>`);
  if (it.cap) facts.push(`👥 Fits ${nf.format(it.cap)}`);
  $('iFacts').innerHTML = facts.map((f) => `<div>${f}</div>`).join('');
  // I'm here · Get directions · Share (then the link to the original, and report)
  const acts = [];
  if (!art && onMap(it)) acts.push(`<button class="btn${going.has(it.id) ? '' : ' primary'}" data-a="going">${going.has(it.id) ? '✓ You’re here' : '✋ I’m here · still happening'}</button>`);
  acts.push(`<a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${it.lat.toFixed(6)},${it.lng.toFixed(6)}" target="_blank" rel="noopener noreferrer">🧭 Get directions</a>`);
  acts.push('<button class="btn" data-a="share">↗ Share</button>');
  if (it.url) acts.push(`<a class="btn${art ? ' primary' : ''}" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer nofollow ugc">${art ? 'View at the gallery' : live || it.src === 'space' ? '🔗 Open link' : it.src === 'curated' ? 'Official page' : 'Open on ' + esc(SRC[it.src] || 'source')}</a>`);
  if (MORE) acts.push(`<button class="btn${saved.has(it.id) ? ' primary' : ''}" data-a="save">${saved.has(it.id) ? '♥ Saved' : '♡ Save'}</button>`, '<button class="btn" data-a="chat">💬 Chat about it</button>');
  acts.push(isMine ? '<button class="btn danger" data-a="del">🗑 Delete</button>' : '<button class="btn ghost" data-a="report">⚑ Report</button>');
  $('iActions').innerHTML = acts.join('');
  $('iNote').textContent = art ? 'From the gallery’s own website. Ask the gallery to confirm the piece is on display before you visit.'
    : live ? 'A live drop, posted anonymously. Not checked by us; meet in public places. Tap “I’m here” to keep it on the map.'
    : it.src === 'space' ? 'Posted anonymously on DRIP DROP. Not checked by us; meet in public places.'
    : it.src === 'bluesky' || it.src === 'mastodon' ? `A public post from ${SRC[it.src]}. It belongs to its author; open it to see the original.`
      : it.src === 'curated' ? 'A scheduled listing, looked up on the organizer’s own page. Dates and details can change: the official page is the one that counts.'
        : `A scheduled listing from ${SRC[it.src] || it.src}. Open it for the official details.`;
}
$('iActions').onclick = (e) => {
  const a = e.target.closest('[data-a]');
  if (!a || !S.item) return;
  const it = S.item;
  switch (a.dataset.a) {
    case 'going':
      if (send({ t: 'going', id: it.id })) {
        if (going.has(it.id)) going.delete(it.id); else { going.add(it.id); toast('✋ Thanks! You confirmed it’s still happening.'); }
        saveSet('dd.going', going); renderItem();
      }
      break;
    case 'save':
      if (saved.has(it.id)) saved.delete(it.id); else { saved.add(it.id); toast('Saved. Find it under ♡ Saved at the top.'); }
      saveSet('dd.saved', saved); renderItem(); counts();
      break;
    case 'chat': openRoom(eventRoom(it.id), kindOf(it).icon + ' ' + it.title.slice(0, 48)); break;
    case 'share': share(it.title.slice(0, 100) + (it.venue ? ' · ' + it.venue : ''), linkFor('item=' + encodeURIComponent(it.id))); break;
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
/** Browsing is open to everyone. Chat, posting, groups and Meet are for adults: one tap to confirm, remembered after that. */
function needAdult(fn) {
  if (store.get('dd.gate') === '2') return fn();
  S.afterAdult = fn;
  $('gate').hidden = false;
}
$('enterBtn').onclick = () => { store.set('dd.gate', '2'); $('gate').hidden = true; const f = S.afterAdult; S.afterAdult = null; if (f) f(); };
$('gateNo').onclick = () => { $('gate').hidden = true; S.afterAdult = null; };
function openRoom(key, title) {
  if (store.get('dd.gate') !== '2') return needAdult(() => openRoom(key, title));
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
// Posting (Dec 18 2026): what's happening, a category, where (your spot or a public venue nearby), how long. DROP IT.
const DURS = [['1h', '1 hour'], ['3h', '3 hours'], ['today', 'Today']];
const endOfToday = () => { const t = new Date(); t.setHours(23, 59, 0, 0); return +t; };
// public venues from the map's own data (galleries, museums, theatres, cinemas, restaurants, cafes, bars) near a spot
const VENUE_CLASSES = new Set(['art_gallery', 'museum', 'theatre', 'cinema', 'music', 'restaurant', 'cafe', 'bar', 'beer', 'ice_cream', 'bakery', 'fast_food', 'attraction']);
function venuesNear(lat, lng) {
  if (!map || !vecSrc) return [];
  let feats = [];
  try { feats = map.querySourceFeatures(vecSrc, { sourceLayer: 'poi' }); } catch { return []; }
  const seen = new Set(), out = [];
  for (const f of feats) {
    const pr = f.properties || {}, g = f.geometry;
    if (!pr.name || !VENUE_CLASSES.has(pr.class) || pr.subclass === 'artwork' || !g || g.type !== 'Point') continue;
    const name = galName(pr.name), [vlng, vlat] = g.coordinates, d = miles(lat, lng, vlat, vlng);
    if (d > 0.3 || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, lat: vlat, lng: vlng, d });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, 8);
}
function whereLabel(at) {
  if (at) return '📍 ' + at.label;
  if (S.here) return '📍 Where you are now' + (S.here.acc > 100 ? ` (within ${accText(S.here.acc)})` : '');
  if (S.me && S.me.at) return '📍 Your area' + (S.me.city ? ` (${S.me.city})` : '');
  return 'Tap “Pick on map”';
}
function renderWhere() {
  $('dWhere').textContent = whereLabel(S.dropAt);
  const spot = S.dropAt && !S.dropAt.venue ? S.dropAt : S.dropAt && S.dropAt.from ? S.dropAt.from : S.here;
  const list = spot ? venuesNear(spot.lat, spot.lng) : [];
  const box = $('dVenues');
  box.hidden = !list.length;
  box.replaceChildren(...list.map((v) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (S.dropAt && S.dropAt.venue === v.name ? ' on' : ''); b.textContent = '🏛️ ' + v.name;
    b.onclick = () => { S.dropAt = S.dropAt && S.dropAt.venue === v.name ? S.dropAt.from : { lat: v.lat, lng: v.lng, label: v.name, venue: v.name, from: spot }; renderWhere(); };
    return b;
  }));
}
function dropKinds() {
  chipRow($('dKinds'), POST_CATS, S.dropKind, (v) => { S.dropKind = v; S.dropAuto = false; $('dAuto').textContent = ''; });
}
function openDrop(keepWhere) {
  if (store.get('dd.gate') !== '2') return needAdult(() => openDrop(keepWhere));
  if (!keepWhere) S.dropAt = null;
  if (!$('dText').value.trim()) { S.dropAuto = true; S.dropKind = 'art'; $('dAuto').textContent = ''; }
  dropKinds();
  chipRow($('dDur'), DURS, S.dropDur, (v) => { S.dropDur = v; });
  renderWhere();
  closeSheet('placeSheet');
  showSheet('dropSheet');
  // suggest the spot automatically: the phone's location if it is allowed (it stays on the phone until you post)
  if (!S.dropAt && (!S.here || Date.now() - S.here.at > 5 * M)) {
    locate((here) => { S.here = here; showMe(here); if ($('dropSheet').classList.contains('show')) renderWhere(); }, () => {});
  }
}
$('dText').oninput = () => {
  $('dCount').textContent = $('dText').value.length + '/140';
  if (!S.dropAuto) return;
  const k = guessKind($('dText').value);
  if (k !== S.dropKind) { S.dropKind = k; dropKinds(); }
  $('dAuto').textContent = $('dText').value.trim().length > 2 ? '· picked for you, tap to change' : '';
};
$('dropBtn').onclick = () => openDrop(false);
$('dMove').onclick = () => { S.picking = 'drop'; closeSheet('dropSheet'); toast('Tap the map where it is'); };
$('dGo').onclick = () => {
  const x = $('dText').value.trim();
  if (x.length < 3) return toast('Say what’s happening first.', true);
  const why = checkText(x);
  if (why) return toast(why, true);
  const at = S.dropAt || S.here;
  if (!at && !(S.me && S.me.at)) { S.picking = 'drop'; closeSheet('dropSheet'); return toast('Tap the map where it is'); }
  if (send({ t: 'drop', x, k: S.dropKind, at: at ? [at.lat, at.lng] : null, venue: S.dropAt && S.dropAt.venue ? S.dropAt.venue : '', dur: S.dropDur, until: endOfToday() })) {
    $('dGo').disabled = true;
    S.pending = 'drop';
    setTimeout(() => { $('dGo').disabled = false; }, 2500);
  }
};

/* --------------------------------------------------------------- spaces */
function openSpaceForm(keepWhere) {
  if (store.get('dd.gate') !== '2') return needAdult(() => openSpaceForm(keepWhere));
  if (!keepWhere) S.spaceAt = null;
  chipRow($('sKinds'), SPACE_KINDS, S.spaceKind, (v) => { S.spaceKind = v; });
  $('sWhere').textContent = whereLabel(S.spaceAt);
  hidePanel('spaces');
  showSheet('spaceSheet');
}
const openSpaces = () => { closeSheet('placeSheet'); renderSpaces(); showPanel('spaces'); };
$('spBack').onclick = () => hidePanel('spaces');
$('spNew').onclick = () => openSpaceForm(false);
$('sMove').onclick = () => { S.picking = 'space'; closeSheet('spaceSheet'); toast('Tap the map where your space is'); };
$('sGo').onclick = () => {
  const name = $('sName').value.trim(), x = $('sText').value.trim(), price = $('sPrice').value.trim(), link = $('sLink').value.trim();
  if (name.length < 3) return toast('Give your space a name.', true);
  for (const t of [name, x, price]) { const why = checkText(t); if (why) return toast(why, true); }
  if (link && !okLink(link)) return toast('That link doesn’t look right. Use a full https:// address.', true);
  if (!S.spaceAt && !(S.me && S.me.at)) { S.picking = 'space'; closeSheet('spaceSheet'); return toast('Tap the map where your space is'); }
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

/* ------------------------------------------------- where you start: art near you */
const nearSantaFe = () => !(S.me && S.me.at) ? false : miles(S.me.at[0], S.me.at[1], SANTA_FE.lat, SANTA_FE.lng) < 70;
/** The flagship: fly down to Canyon Road and open everything on it. */
function goCanyon() {
  hidePanel('docs');
  openPlace(CANYON.lat, CANYON.lng, { exact: true, radius: CANYON.radius, title: 'Canyon Road, Santa Fe', zoom: CANYON.zoom, pitch: 50, spot: 'canyon-road' });
}
$('canyonBtn').onclick = goCanyon;
// The Canyon Rd tab is off (Jeffrey, Dec 16 2026): the app is not mainly about Canyon Road, and nobody is sent there on arrival.
// Canyon Road keeps its gold name on the globe and a line in the menu.
const CANYON_TAB = false;
$('canyonBtn').hidden = !CANYON_TAB;
/** Where you are. The phone's first answer is often a rough one (Wi-Fi or cell towers, or a reading from minutes ago),
 *  so we keep listening for up to 12 seconds and move to each sharper reading, stopping once it is within about 25 m.
 *  The location stays on the phone; it is only sent if you drop something there. */
let meWatch = null, meStop = 0;
const MPP0 = 40075016.686 / 512; // meters per pixel at zoom 0 on the equator (512-pixel tiles)
function showMe(here) {
  if (!map) return;
  const r0 = Math.max(here.acc || 0, 5) / (MPP0 * Math.cos(here.lat * Math.PI / 180));
  try { const src = map.getSource('dd-me'); if (src) src.setData(fc([pt(here.lat, here.lng, { r0 })])); } catch { /* the map is still loading */ }
}
function locate(onFix, onFail) {
  if (!navigator.geolocation) return onFail();
  if (meWatch != null) navigator.geolocation.clearWatch(meWatch);
  let best = null;
  const stop = () => { if (meWatch != null) { navigator.geolocation.clearWatch(meWatch); meWatch = null; } clearTimeout(meStop); };
  meWatch = navigator.geolocation.watchPosition((pos) => {
    const c = pos.coords, here = { lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy || 9999), at: Date.now() };
    if (best && here.acc >= best.acc * 0.8) return; // not sharper than what we have
    const first = !best;
    best = here;
    onFix(here, first);
    if (here.acc <= 25) stop();
  }, () => { const had = !!best; stop(); if (!had) onFail(); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  clearTimeout(meStop);
  meStop = setTimeout(stop, 12000);
}
const accText = (m) => (m <= 1000 ? `about ${Math.max(5, Math.round(m / 5) * 5)} m` : `about ${Math.round(m / 160.9) / 10} miles`);
/** Near me: center the map on you, show the blue dot, and sharpen it as better readings come in. */
function centerOnMe(precise, first) {
  if (precise) {
    S.here = precise;
    showMe(precise);
    // follow sharper readings only while the person has not moved the map themselves
    if (first) { S.followMe = true; closeSheet('placeSheet'); closeSheet('itemSheet'); markTap(precise.lat, precise.lng); }
    if (first || S.followMe) flyZoom(precise.lat, precise.lng, precise.acc > 1500 ? 13 : precise.acc > 300 ? 14.5 : 16, { pitch: 0, ms: first ? 1400 : 600 });
    if (first) toast(precise.acc > 300 ? `📍 Rough location only (${accText(precise.acc)}). Sharpening…` : `📍 You are here (within ${accText(precise.acc)})`);
    else if (precise.acc <= 300) toast(`📍 You are here (within ${accText(precise.acc)})`);
    return;
  }
  closeSheet('placeSheet'); closeSheet('itemSheet');
  const [lat, lng] = S.me.at, city = nearest(lat, lng, 150) || { lat, lng };
  flyZoom(city.lat, city.lng, 11, { pitch: 0 });
  toast('📍 Your area' + (city.n ? ': ' + city.n : '') + '. Allow location for your exact spot.');
}
$('nearBtn').onclick = () => {
  const rough = () => { if (S.me && S.me.at) centerOnMe(); else toast('We couldn’t tell where you are. Tap the map instead.', true); };
  locate((here, first) => centerOnMe(here, first), rough);
};
/** Happening now: everything going on around you (or around what is on screen when you have zoomed in somewhere), hottest first.
 *  Nothing within reach: look a little wider, then at the whole world, so the first screen is never empty. */
function happeningNow(at, wide) {
  const z = S.view.zoom ?? 2;
  const onScreen = !at && z >= 8;
  const c = at || (onScreen ? { lat: S.view.lat, lng: S.view.lng } : S.here || (S.me && S.me.at ? { lat: S.me.at[0], lng: S.me.at[1] } : null));
  const tries = onScreen ? [clamp(milesPerPx(c.lat, z) * Math.max(innerWidth, innerHeight) * 0.6, 0.3, 80)] : c ? [25, 100] : [];
  const count = (lat, lng, r) => { let n = 0; for (const it of S.items.values()) if (!hiddenItems.has(it.id) && FILTERS.all(it) && miles(lat, lng, it.lat, it.lng) <= r) n++; return n; };
  const r = tries.find((x, i) => i === tries.length - 1 || count(c.lat, c.lng, x) > 0);
  if (c && (count(c.lat, c.lng, r) || !wide)) return openPlace(c.lat, c.lng, { exact: true, radius: r, title: '🔥 Happening now', noFly: onScreen, zoom: r > 30 ? 8.5 : 10.5, pitch: 0 });
  openPlace(S.view.lat, S.view.lng, { exact: true, radius: 12500, title: '🔥 Happening now around the world', noFly: true });
}
$('nowBtn').onclick = () => happeningNow();
$('livePill').onclick = () => happeningNow();
/** First open: what's happening around you, right away. If we can't tell where you are, the world's busiest first. */
function areaFirst() {
  if (S.areaShown || !(S.me && S.me.at)) return;
  if (['room', 'item', 'at', 'g'].some((k) => params.get(k))) return; // a shared link opens what it points at instead
  S.areaShown = true;
  setTimeout(() => { if (S.sel || S.item || document.querySelector('.panel.show, .sheet.show')) return; happeningNow(null, true); }, 700);
}
// Chat: straight into the chat for your city (or the whole world if we can't tell where you are).
$('chatBtn').onclick = () => {
  closeSheet('placeSheet');
  const rooms = S.me && S.me.at ? roomsAt(S.me.at[0], S.me.at[1]) : [];
  const r = rooms.find((x) => x.tier === 'City') || rooms.find((x) => x.tier === 'Country');
  openRoom(r ? r.key : 'w');
};

// A picture that will not load (the gallery's site is down, or it moved) steps aside for the plain icon.
document.addEventListener('error', (e) => {
  const t = e.target;
  if (!t || t.tagName !== 'IMG') return;
  if (t.id === 'iImg') { t.hidden = true; return; }
  if (!t.closest('.card, .art-card')) return;
  const ph = document.createElement('span');
  ph.className = t.classList.contains('th') ? 'k' : 'ph'; ph.textContent = '🖼️';
  t.replaceWith(ph);
}, true);

/* ------------------------------------------------------------ new art */
// the gallery's own pieces first (newest first), then what people posted about new work
const newestArt = () => [...S.items.values()].filter((it) => FILTERS.newart(it) && !hiddenItems.has(it.id)).sort((a, b) => (b.kind === 'artwork') - (a.kind === 'artwork') || b.ts - a.ts);
function openArt() {
  const list = newestArt();
  $('artSub').textContent = list.length ? `${nf.format(list.length)} pieces, newest first` : 'Nothing new yet';
  $('artGrid').replaceChildren(...list.slice(0, 80).map((it) => {
    const b = document.createElement('button');
    b.className = 'art-card';
    b.innerHTML = (it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="ph">${kindOf(it).icon}</span>`)
      + `<span class="t">${esc(it.title)}</span><span class="m">${esc(it.who || it.place || '')}${it.price ? ` · <b>${esc(it.price)}</b>` : ''}</span>`;
    b.onclick = () => showItem(it);
    return b;
  }));
  if (!list.length) $('artGrid').innerHTML = '<div class="empty">No new artwork on the map yet. Check back soon.</div>';
  showSheet('artSheet');
}
$('artBtn').onclick = openArt;
$('artBtn').hidden = !NEW_ART_TAB;

/* ---------------------------------------------------------- galleries */
function openGallery(g) {
  openPlace(g.lat, g.lng, { exact: true, radius: 0.04, title: g.name, poi: g, zoom: Math.max(S.view.zoom || 0, 16.2), pitch: 50 });
}
/** A short walk through the nearest galleries, in order along the street. Opens in Google Maps (it allows five stops from a phone). */
function walkUrl(list) {
  const stops = list.slice(0, 5).sort((a, b) => a.lng - b.lng);
  if (stops.length < 2) return '';
  const ll = (g) => g.lat.toFixed(6) + ',' + g.lng.toFixed(6);
  return 'https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=' + ll(stops[0]) + '&destination=' + ll(stops[stops.length - 1])
    + (stops.length > 2 ? '&waypoints=' + stops.slice(1, -1).map(ll).join('%7C') : '');
}
function renderGalleries() {
  const list = S.gal || [];
  $('galSub').textContent = list.length ? `${nf.format(list.length)} on the map here` : 'Zoom in on a city to see its galleries';
  const walk = walkUrl(list);
  $('galWalk').hidden = !walk;
  if (walk) { $('galWalk').href = walk; $('galWalk').textContent = `🚶 Art walk: ${Math.min(5, list.length)} galleries, in order`; }
  $('galList').replaceChildren(...list.slice(0, 60).map((g) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.className = 'card';
    const art = [...S.items.values()].filter((it) => miles(g.lat, g.lng, it.lat, it.lng) < 0.04).length;
    b.innerHTML = `<span class="k">${g.cls === 'museum' ? '🏛️' : '🖼️'}</span><span style="min-width:0;flex:1"><span class="t">${esc(g.name)}</span><span class="m"><span>${g.cls === 'museum' ? 'Museum' : 'Gallery'}${art ? ' ·' : ''}</span>${art ? `<span><b>${art}</b> on the map</span>` : ''}</span></span>`;
    b.onclick = () => openGallery(g);
    li.append(b);
    return li;
  }));
  if (!list.length) $('galList').innerHTML = '<li class="empty">No galleries in view yet.<br>Zoom in on a city and they appear on the map.</li>';
}
function openGalleries() { renderGalleries(); showSheet('galSheet'); }
$('galBtn').onclick = () => {
  S.gal = galleriesInView();
  if (S.gal.length) return openGalleries();
  // too far out to see any: go to the city in view, or the nearest one to you, and list them once the map has loaded there
  if ((S.view.zoom || 0) < 8 && !(S.me && S.me.at)) return openGalleries();
  S.wantGal = true;
  setTimeout(() => { if (S.wantGal) { S.wantGal = false; openGalleries(); } }, 6000);
  if ((S.view.zoom || 0) < 8 && nearSantaFe()) return flyZoom(CANYON.lat, CANYON.lng, CANYON.zoom); // in Santa Fe, the gallery street is Canyon Road
  const c = (S.view.zoom || 0) >= 8 ? { lat: S.view.lat, lng: S.view.lng } : nearest(S.me.at[0], S.me.at[1], 150) || { lat: S.me.at[0], lng: S.me.at[1] };
  toast('Looking for galleries…');
  flyZoom(c.lat, c.lng, 13.6, { pitch: 0 });
};

/* ---------------------------------------------------------------- menu & docs */
const DOCS = {
  how: ['How DRIP DROP works', `
    <p>DRIP DROP shows what’s happening around you right now: art, music, food and drink. People who are there drop it on the map.</p>
    <h3>🔥 The heat map</h3><ul><li>Every drop glows. More drops close together, and more people saying “I’m here”, make a bigger, hotter glow.</li><li>Glows fade as things get older and disappear when they’re over.</li><li><b>Filled dots</b> are live drops from people. <b>Rings</b> are scheduled listings and posts from elsewhere.</li><li>Red is art, purple is music, orange is food and drink, blue is photography, pink is fashion.</li></ul>
    <h3>💧 Drop something</h3><ul><li>Tap <b>＋ Drop</b>: say what’s happening, pick the category and the place, choose how long (1 hour, 3 hours or today). That’s it.</li></ul>
    <h3>✋ Still happening?</h3><ul><li>At a drop? Tap <b>I’m here</b>. It keeps it on the map and shows others it’s worth going.</li></ul>
    <h3>📍 Find it</h3><ul><li><b>Near me</b> puts the map on you. <b>Happening now</b> lists what’s going on around you, hottest first. Every drop has directions and a link to share.</li></ul>`],
  rules: ['Rules', `
    <ul><li>Looking around is open to everyone. Chat, posting, groups and Meet are for people 18 and older.</li><li>No harassment, hate, threats or bullying.</li><li>No sexual content. None.</li><li>No links, socials, emails or phone numbers in chat (posts get one link field).</li><li>Don't post anyone's private info, home address or photos of them.</li><li>Only post events, art and places that are real.</li></ul>
    <p>Three reports from different people and you're out: 2 hours, then a day, then a week. Every post and message has a Report button. In an emergency, call your local emergency number.</p>`],
};
function openDoc(key) {
  const [title, html] = DOCS[key];
  $('docTitle').textContent = title; $('docSub').textContent = ''; $('docBody').innerHTML = html;
  showPanel('docs');
}
function sourcesDoc() {
  $('docTitle').textContent = 'Where it comes from';
  $('docSub').textContent = nf.format(S.items.size) + ' things on the map now';
  $('docBody').innerHTML = `<div class="doc">
    <ul><li><b>Event guide</b>: exhibitions, art fairs, concerts and festivals looked up on the organizers' own pages. Each one links to its official page; the short description is ours.</li>
    <li><b>Artwork</b>: Acosta Strong Fine Art in Santa Fe, straight from the gallery's own website, refreshed every hour.</li>
    <li><b>Galleries and museums</b>: the map's own data, from OpenStreetMap contributors. They appear once you zoom in on a city.</li>
    <li><b>Public posts about art, music and shows</b>: Bluesky and Mastodon. Short excerpts with a link to the original, gone after 3 hours. Authors who opt out are left out.</li>
    <li><b>Posts, spaces and chats</b>: people on DRIP DROP.</li>
    <li><b>The map</b>: © OpenStreetMap contributors, tiles by OpenFreeMap, drawn with MapLibre.</li></ul>
    <p class="note">Run a gallery and want your new work on the map, or want something removed? Use Contact us in the menu.</p></div>`;
  showPanel('docs');
}
function menuDoc() {
  $('docTitle').textContent = 'DRIP DROP'; $('docSub').textContent = 'Art, music and creative events, everywhere.';
  $('docBody').innerHTML = `<div class="menu-list">
    <button class="btn primary" data-m="share">↗ Share DRIP DROP with a friend</button>
    <button class="btn" data-m="canyon">🎨 Canyon Road, Santa Fe</button>
    <button class="btn" data-m="galleries">🏛️ Galleries on the map here</button>
    <button class="btn" data-m="how">❓ How DRIP DROP works</button>
    <button class="btn" data-m="gallery">📣 Venues: get your events on the map, free</button>
    ${MORE ? `<div class="menu-head">Talk · for adults</div>
    <button class="btn" data-m="chat">💬 Chat with people in your city</button>
    <button class="btn" data-m="groups">👥 Groups${$('gBadge').hidden ? '' : ' · ' + $('gBadge').textContent + ' new'}</button>
    <button class="btn" data-m="meet">👋 Meet an art lover, 1-on-1</button>
    <button class="btn" data-m="spaces">🏠 Studios and spaces to rent or share</button>
    <div class="field" style="margin:6px 0"><span>Your name in chats (anonymous)</span><div class="row" style="margin:0"><input class="input grow" id="nameInput" maxlength="24" value="${esc(myName)}" style="flex:1"><button class="btn" id="nameSave">Save</button></div></div>` : ''}
    <div class="menu-head">About</div>
    <button class="btn" data-m="sources">📡 Where it comes from</button>
    <button class="btn" data-m="rules">📜 Rules</button>
    <button class="btn" data-m="contact">✉️ Contact us</button>
    <a class="btn" href="terms.html" target="_blank" rel="noopener">Terms of Use</a>
    <a class="btn" href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>
    <p class="note" style="text-align:center">Free. Made on Canyon Road, Santa Fe. 💧</p></div>`;
  showPanel('docs');
  if ($('nameSave')) $('nameSave').onclick = () => {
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
  const go = { canyon: goCanyon, galleries: () => { hidePanel('docs'); $('galBtn').click(); }, how: () => openDoc('how'), rules: () => openDoc('rules'), sources: sourcesDoc, contact: () => { hidePanel('docs'); openContact(); },
    share: () => share('What’s happening around you: art, music, food & drink, live on a map', location.origin + location.pathname),
    gallery: () => { hidePanel('docs'); S.contactKind = 'business'; openContact('gallery'); },
    chat: () => needAdult(() => { hidePanel('docs'); $('chatBtn').click(); }), groups: () => needAdult(() => { hidePanel('docs'); $('groupsBtn').click(); }),
    meet: () => needAdult(() => { hidePanel('docs'); $('meetBtn').click(); }), spaces: () => { hidePanel('docs'); openSpaces(); } };
  if (go[m]) go[m]();
};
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
  if (!visible().length) toast('Nothing in this category right now. Be the first: tap ＋ Drop.');
};

/* -------------------------------------------------------------- connection */
function liveText() {
  const n = S.stats.people || 0;
  $('liveDot').className = 'dot' + (S.live ? ' live' : ' off');
  $('liveText').textContent = S.live ? `${nf.format(S.items.size)} on the map · ${nf.format(n)} here` : S.banned ? 'Away' : S.retry > 4 ? 'No connection' : S.retry > 2 ? 'Reconnecting…' : 'Connecting…';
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
    case 'arc': break; // lines between people who just met are not drawn on this map
    case 'groups': case 'gupd': case 'gbye': case 'ghist': case 'gmsg': case 'gtype': case 'gnew_ok': case 'gjoin_ok':
    case 'gpeek': case 'gdisc': case 'gmatch': case 'pkeep': case 'kept': onGroupMsg(m); break;
    case 'ok':
      toast(m.x);
      if (m.id && S.pending) {
        mine.add(m.id); saveSet('dd.mine', mine);
        if (S.pending === 'drop') { $('dText').value = ''; $('dCount').textContent = '0/140'; closeSheet('dropSheet'); }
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
$('gnMove').onclick = () => { S.picking = 'group'; closeSheet('gNewSheet'); hidePanel('gchat'); hidePanel('groups'); toast('Tap the map where your group meets'); };
$('gnGo').onclick = () => {
  const name = $('gnName').value.trim();
  if (name.length < 2) return toast('Give your group a name.', true);
  const why = checkText(name);
  if (why) return toast(why, true);
  if (S.gnOpen && !S.gAt && !(S.me && S.me.at) && !(S.gEdit && S.groups.get(S.gEdit).place)) { S.picking = 'group'; closeSheet('gNewSheet'); hidePanel('gchat'); hidePanel('groups'); return toast('Tap the map where your group meets'); }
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
  setTimeout(() => showItem(it), 1200);
}
function afterGate() {
  const code = (params.get('g') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  if (code) { S.peekCode = code; send({ t: 'gpeek', code }, true); }
  const room = legacyRoom(params.get('room'));
  if (room) setTimeout(() => openRoom(room), 400);
  const raw = (params.get('at') || '').toLowerCase(), spot = SPOTS[raw], at = raw.split(',').map(Number);
  if (spot) setTimeout(() => openPlace(spot.lat, spot.lng, { exact: true, radius: spot.r, title: spot.name, zoom: 15.3, pitch: 45, spot: raw }), 1500);
  else if (at.length === 2 && at.every(isFinite)) setTimeout(() => openPlace(at[0], at[1], { exact: true, radius: 0.3, zoom: 15.5 }), 1500);
  deepLinkItem();
}

/* ------------------------------------------------------------------- start */
if (DEMO) $('demoNote').hidden = false;
/** The map library loads in the background so the page, the feed and chat never wait for it. */
function startGlobe() {
  if (globeStarted) return;
  globeStarted = true;
  initGlobe();
  if (!map) return;
  draw(true);
}
afterGate();
loadFeed();
connect();
if (window.maplibregl || window.__ddGlobeErr) startGlobe();
else { window.__ddGlobe = startGlobe; setTimeout(startGlobe, 20000); } // no library after 20 s: show the plain list
setInterval(() => { if (!DEMO && document.visibilityState === 'visible') fetch('/feed.json', { cache: 'no-store' }).then((r) => r.json()).then((j) => { setHeat(j.heat); addItems(j.items, false); }).catch(() => {}); }, 15 * M);
window.__ddBoot = 1; // tells the plain script in index.html that the app started
if ($('bootHelp')) $('bootHelp').hidden = true;
window.__dd = { S, onMsg, openPlace, openItem, openGroup, tapAt, draw, sunAt, layersData, kindOf, catOf, heatW, goCanyon, openGallery, happeningNow, guessKind, get map() { return map; } }; // handy for tests and debugging
