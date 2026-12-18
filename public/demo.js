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
  ['opening', 'Gallery opening tonight with free wine and a packed room'], ['opening', 'First Friday art walk is on, every door on the street is open'],
  ['exhibition', 'New exhibition at the museum is worth the line, on view until spring'], ['exhibition', 'Group show downtown: twelve painters, one room, go see it'],
  ['livepaint', 'Painter working live outside the gallery right now, plein air in the cold'], ['sculpture', 'New bronze sculpture just went up in the courtyard'],
  ['newart', 'Just finished a new painting, oil on canvas, hanging it tomorrow'], ['fair', 'Art fair this weekend, early tickets are gone'],
  ['talk', 'Artist talk at 6 tonight, she is walking through the whole show'], ['art', 'The mural on the corner is finally done and it is huge'],
  ['music', 'Live music tonight at the corner bar, the band goes on at 9'], ['music', 'Jazz trio playing the late set downtown, no cover'],
  ['festival', 'Street festival all weekend, three stages and food trucks'], ['performance', 'Opening night at the theatre, a few seats left'],
  ['film', 'Film screening in the park at dusk, bring a blanket'],
  ['food', 'Wine tasting at the bistro tonight, 5 to 7'], ['food', 'Pop-up taco kitchen in the alley until 9'],
  ['photo', 'Photography show opening at the co-op, prints from the desert'], ['fashion', 'Vintage market and pop-up runway show this afternoon'],
];
// Sample artwork for previews and tests. Made-up titles and names; the live site shows the gallery's real pieces.
const ART = [['Sample: Mesa at Dusk', 'A. Sample', '$1,800', '12 x 12, oil on canvas'], ['Sample: Blue Door, Adobe Wall', 'B. Example', '$2,400', '16 x 20, oil on panel'],
  ['Sample: Aspens in October', 'C. Placeholder', '$950', '9 x 12, watercolor'], ['Sample: Storm Over the Valley', 'A. Sample', '$5,200', '30 x 40, oil on canvas'],
  ['Sample: Red Truck, Old Road', 'D. Demo', '$1,250', '11 x 14, acrylic'], ['Sample: Evening Horses', 'B. Example', '$3,600', '24 x 36, oil on linen'],
  ['Sample: Bronze Raven', 'E. Tester', '$4,100', 'Bronze, edition of 12']];
const swatch = (i) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="hsl(${(i * 47) % 360} 45% 38%)"/><circle cx="${20 + (i * 13) % 40}" cy="30" r="14" fill="hsl(${(i * 47 + 40) % 360} 70% 70%)"/><rect y="52" width="80" height="28" fill="hsl(${(i * 47 + 200) % 360} 35% 24%)"/></svg>`);
export const DEMO_HOME = { lat: 35.68354, lng: -105.93388 };

// sample people who already said "I'm here" (the hub counts them, so a new confirmation adds one)
const goers = (n) => ({ going: n, goers: Array.from({ length: n }, (_, i) => 'sample-' + i) });
export function demoFeed() {
  seed = 7; // the same sample world every time, so the page and the in-page hub agree on every id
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
  ART.forEach(([title, who, price, text], i) => add({ id: 'acosta:demo' + i, src: 'acosta', kind: 'artwork', title, who, price, text, img: swatch(i), url: 'https://example.com/sample-artwork',
    lat: DEMO_HOME.lat, lng: DEMO_HOME.lng, place: 'Sample Gallery', cc: 'US', start: null, ts: now - i * 1000, exp: now + 26 * H }));
  // sample researched events (the live site lists real ones, each linked to its official page)
  [['new-york', 'music', 'Sample: Winter Jazz Week', 'Through Jan 12', 'Sample Hall'], ['paris', 'exhibition', 'Sample: The Grand Winter Exhibition', 'Through Feb 2', 'Sample Museum'],
    ['santa-fe', 'festival', 'Sample: Lantern Walk', 'Dec 24', 'Sample Road'], ['london', 'fair', 'Sample: January Art Fair', 'Jan 20 – 24', 'Sample Centre']].forEach(([id, kind, title, when, venue], i) => {
    const p = byId.get(id);
    add({ id: 'cur:demo' + i, src: 'curated', kind, title, when, text: 'A made-up event for previews and tests.', url: 'https://example.com/sample-event', lat: p.lat + 0.004, lng: p.lng + 0.004,
      place: venue + ', ' + p.n, cc: p.cc, start: null, ts: now - i * 1000, exp: now + 26 * H });
  });
  const drops = [['santa-fe', 'opening', 'Opening reception on Canyon Rd at 5, all welcome', [35.6822, -105.9268]], ['santa-fe', 'livepaint', 'Painting live outside until 3, come say hi', [35.6815, -105.9248]],
    ['albuquerque', 'exhibition', 'New print show at the co-op, up through January'], ['austin', 'opening', 'Studio opening on the east side tonight'],
    ['tokyo', 'opening', 'Pop-up gallery in Shimokitazawa tonight'], ['london', 'talk', 'Artist talk at the gallery, 7pm, free'], ['sao-paulo', 'sculpture', 'New sculpture in the square, unveiled today'],
    ['lagos', 'fair', 'Art fair preview night, doors at 6'], ['berlin', 'exhibition', 'Group show in the old warehouse, follow the lights'], ['new-york', 'ask', 'Anyone know a gallery open late near Union Sq?']];
  for (const [id, kind, title, at] of drops) {
    const p = byId.get(id);
    add({ id: 'drop:demo' + n++, src: 'drop', kind, title, lat: at ? at[0] : p.lat + 0.01, lng: at ? at[1] : p.lng - 0.01, place: p.n, cc: p.cc, who: 'Sample Otter 42', start: now + Math.floor(rnd() * 5) * H, exp: now + 24 * H, ...goers(Math.floor(rnd() * 30)) });
  }
  const spaces = [['santa-fe', 'studio', 'Canyon Road Studio', '$25/hr', 'Sunny painting studio with easels and a sink'], ['los-angeles', 'studio', 'Echo Park Print Room', '$30/hr', 'Etching press and two tables'],
    ['berlin', 'gallery', 'Kreuzberg Basement', 'Ask', 'Small show space for 80'], ['mexico-city', 'gallery', 'Roma Norte White Room', '$60/day', 'Clean gallery wall space']];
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
