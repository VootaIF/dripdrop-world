// Preview mode (?demo, or any copy opened outside the live site): sample data and the real hub
// running inside the page, so the app can be tried with no server. The live site never loads this.
import { HubCore, memoryStore } from '../src/hub.js';
import { byId } from './places.js';

const H = 36e5, M = 6e4;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const CITIES = ['new-york', 'los-angeles', 'chicago', 'london', 'paris', 'berlin', 'tokyo', 'seoul', 'sao-paulo', 'mexico-city', 'santa-fe', 'albuquerque',
  'austin', 'denver', 'seattle', 'toronto', 'miami', 'lagos', 'nairobi', 'cape-town', 'mumbai', 'delhi', 'bangkok', 'jakarta', 'manila', 'sydney',
  'melbourne', 'auckland', 'buenos-aires', 'bogota', 'lima', 'madrid', 'barcelona', 'lisbon', 'rome', 'istanbul', 'dubai', 'cairo', 'stockholm',
  'amsterdam', 'dublin', 'vancouver', 'montreal', 'nashville', 'new-orleans', 'atlanta', 'san-francisco', 'portland', 'las-vegas', 'honolulu'];
const POSTS = [
  ['music', 'Live music tonight downtown, the line is already around the block'], ['music', 'DJ set on the rooftop until 2am, no cover before 10'],
  ['arts', 'Gallery opening tonight with free wine and a packed room'], ['market', 'Night market is back: food trucks, vinyl, vintage'],
  ['party', 'Block party happening right now, whole street is out'], ['sports', 'Game tonight, the whole bar is wearing jerseys'],
  ['news', 'Big rally downtown today, streets closed near the square'], ['weather', 'Snow storm today, everything looks unreal'],
  ['post', 'Sunset over the river right now is ridiculous'], ['arts', 'Open mic tonight, signups at 7'], ['market', 'Farmers market today, first strawberries'],
  ['music', 'Free concert in the park this evening'], ['party', 'Holiday lights festival tonight, so many people'], ['post', 'Power outage on the east side right now'],
];
const QUAKES = [[35.7, 139.7], [37.6, -122.2], [61.2, -149.9], [-33.4, -70.6], [19.4, -155.3], [38.3, 142.4], [-6.2, 106.8], [14.6, 121], [40.8, 29.9], [36.2, -117.9], [52.3, 160.7], [-15.5, -173.6], [31.6, -104.4]];
const FIRES = [[-32, 116], [-20.4, 135.9], [-33.8, 150.6], [36.8, -119.4], [-10.2, -55.4], [9.3, 8.7], [-17.9, 31], [39.5, -121.6]];

export function demoFeed() {
  const now = Date.now(), items = [];
  const add = (o) => items.push({ ts: now, text: '', url: '', who: '', end: null, ...o });
  let n = 0;
  for (const id of CITIES) {
    const p = byId.get(id);
    if (!p) continue;
    const count = 2 + Math.floor(rnd() * 7);
    for (let i = 0; i < count; i++) {
      const [kind, text] = pick(POSTS);
      const at = now - Math.floor(rnd() * 170) * M;
      add({ id: 'demo:post:' + n++, src: rnd() < 0.8 ? 'bluesky' : 'mastodon', kind, title: text, text: text + ' #sample', lat: p.lat + (rnd() - 0.5) * 0.08,
        lng: p.lng + (rnd() - 0.5) * 0.08, place: p.n, cc: p.cc, who: '@sample.example', start: at, exp: at + 3 * H });
    }
  }
  for (const [lat, lng] of QUAKES) for (let i = 0; i < 3; i++) {
    const mag = +(1.5 + rnd() * 4).toFixed(1), at = now - Math.floor(rnd() * 1400) * M;
    add({ id: 'demo:q:' + n++, src: 'usgs', kind: 'quake', title: `M${mag} earthquake`, text: 'Sample quake', mag, lat: lat + (rnd() - 0.5) * 2, lng: lng + (rnd() - 0.5) * 2, place: 'Sample region', start: at, exp: at + 24 * H });
  }
  for (const [lat, lng] of FIRES) add({ id: 'demo:f:' + n++, src: 'eonet', kind: 'fire', title: 'Wildfire (sample)', text: 'Wildfires', lat, lng, start: now - 20 * H, exp: now + 3 * H });
  add({ id: 'demo:s1', src: 'gdacs', kind: 'storm', title: 'Orange alert: Tropical cyclone (sample)', lat: -14, lng: 160, start: now - 10 * H, exp: now + 3 * H });
  add({ id: 'demo:l1', src: 'launch', kind: 'launch', title: 'Rocket launch: Falcon 9 (sample)', text: 'SpaceX · SLC-40', lat: 28.56, lng: -80.57, place: 'Cape Canaveral', start: now + 5 * H, exp: now + 8 * H });
  const drops = [['santa-fe', 'music', 'Rooftop show on Canyon Rd at 9, free'], ['albuquerque', 'food', 'Green chile cookout at the park, bring a chair'], ['austin', 'party', 'House party on the east side, all welcome'],
    ['tokyo', 'art', 'Pop-up gallery in Shimokitazawa tonight'], ['london', 'hang', 'Board games at the pub, need 2 more'], ['sao-paulo', 'music', 'Samba in the square tonight'],
    ['lagos', 'party', 'Afrobeats night, doors at 10'], ['berlin', 'music', 'Techno warehouse party, follow the lights'], ['new-york', 'ask', 'Anyone know a late-night taco spot near Union Sq?']];
  for (const [id, kind, title] of drops) {
    const p = byId.get(id);
    add({ id: 'drop:demo' + n++, src: 'drop', kind, title, lat: p.lat + 0.01, lng: p.lng - 0.01, place: p.n, cc: p.cc, who: 'Sample Otter 42', start: now + Math.floor(rnd() * 5) * H, exp: now + 24 * H, going: Math.floor(rnd() * 30) });
  }
  const spaces = [['santa-fe', 'studio', 'Canyon Road Studio', '$25/hr', 'Sunny painting studio with easels and a sink'], ['los-angeles', 'rehearsal', 'Echo Park Rehearsal Room', '$30/hr', 'Drum kit, PA, amps'],
    ['berlin', 'venue', 'Kreuzberg Basement', 'Ask', 'Small venue for 80, sound system included'], ['mexico-city', 'gallery', 'Roma Norte White Room', '$60/day', 'Clean gallery wall space']];
  for (const [id, kind, title, price, text] of spaces) {
    const p = byId.get(id);
    add({ id: 'space:demo' + n++, src: 'space', kind, title, text, price, cap: 20, lat: p.lat - 0.01, lng: p.lng + 0.01, place: p.n, cc: p.cc, who: 'Sample host', start: now, exp: now + 7 * 24 * H });
  }
  // sample all-time popularity: every sample thing counts, and a few cities have a long history
  const cells = new Map();
  for (const it of items) { const k = Math.round(it.lat) + ',' + Math.round(it.lng); cells.set(k, (cells.get(k) || 0) + 3 + Math.floor(rnd() * 40)); }
  const heat = { since: now - 30 * 24 * H, cells: [...cells].map(([k, v]) => [...k.split(',').map(Number), v]).sort((a, b) => b[2] - a[2]) };
  return { ts: now, items, iss: null, heat };
}

/** A WebSocket-like object backed by the real hub, with a few sample people around. */
export function demoSocket() {
  const store = memoryStore(), hub = new HubCore({ store });
  hub.load();
  hub.ingest(demoFeed().items);
  const ws = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null };
  const deliver = (raw) => setTimeout(() => ws.onmessage && ws.onmessage({ data: raw }), 0);
  const id = hub.connect({ send: (o) => deliver(JSON.stringify(o)), sendRaw: deliver, close: () => {} }, { ip: 'demo', at: [35.69, -105.94], city: 'Santa Fe', cc: 'US' });
  const bots = [];
  const bot = (n, at, city) => {
    const b = { inbox: [] };
    b.id = hub.connect({ send: (o) => b.inbox.push(o), close: () => {} }, { ip: 'bot-' + n, at, city, cc: 'US' });
    hub.message(b.id, { t: 'hi', dev: 'bot-' + n, n });
    bots.push(b);
    return b;
  };
  const lena = bot('Breezy Koi 23', [35.08, -106.65], 'Albuquerque');
  const heron = bot('Neon Heron 71', [51.5, -0.1], 'London');
  const seal = bot('Lunar Seal 18', [35.68, 139.69], 'Tokyo');
  hub.message(lena.id, { t: 'join', key: 'w' });
  hub.message(lena.id, { t: 'say', x: 'hello from Albuquerque 👋' });
  // sample groups: one open group to find, one private group with a fixed invite link (?demo&g=sample1234)
  hub.message(seal.id, { t: 'gnew', name: 'Santa Fe Sketchers', emoji: '🎨', open: true, at: [35.68, -105.95] });
  hub.message(heron.id, { t: 'gnew', name: 'Canyon Crew', emoji: '🌵' });
  const canyon = [...hub.groups.values()].find((g) => g.name === 'Canyon Crew');
  hub.byCode.delete(canyon.code); canyon.code = 'sample1234'; hub.byCode.set(canyon.code, canyon.id);
  hub.message(heron.id, { t: 'gsay', id: canyon.id, x: 'who’s up for tacos later?' });
  const later = (ms, fn) => setTimeout(fn, ms);
  ws.send = (raw) => {
    const d = JSON.parse(raw);
    hub.message(id, d);
    const me = hub.clients.get(id);
    if (d.t === 'seek') later(1500, () => { hub.message(lena.id, { t: 'seek', mode: 'any' }); later(1200, () => hub.message(lena.id, { t: 'psay', x: 'hey! I’m a sample stranger in preview mode 🙂' })); });
    if (d.t === 'keep') later(900, () => hub.message(lena.id, { t: 'keep' }));
    if (d.t === 'gnew') later(1500, () => {
      // a sample friend opens your invite link
      const mine = [...(hub.devGroups.get(me.dev) || [])].map((g) => hub.groups.get(g)).filter((g) => g && g.kind === 'crew').sort((a, b) => b.created - a.created)[0];
      if (!mine) return;
      hub.message(lena.id, { t: 'gjoin', code: mine.code });
      later(900, () => hub.message(lena.id, { t: 'gsay', id: mine.id, x: 'yo! I’m in 🙌' }));
    });
    if (d.t === 'gmeet') later(1200, () => {
      // a sample crew is looking too
      let owls = [...hub.groups.values()].find((g) => g.name === 'Night Owls' && g.kind === 'crew');
      if (!owls) { hub.message(heron.id, { t: 'gnew', name: 'Night Owls', emoji: '🌙' }); owls = [...hub.groups.values()].find((g) => g.name === 'Night Owls'); }
      hub.message(heron.id, { t: 'gmeet', id: owls.id, mode: 'any' });
      const mix = [...hub.groups.values()].find((g) => g.kind === 'mix');
      if (mix) later(1000, () => hub.message(heron.id, { t: 'gsay', id: mix.id, x: 'hey crew! we’re in London, where are you all?' }));
    });
  };
  ws.close = () => {};
  setTimeout(() => { ws.readyState = 1; ws.onopen && ws.onopen(); }, 50);
  setInterval(() => hub.tick(), 5000);
  return ws;
}
