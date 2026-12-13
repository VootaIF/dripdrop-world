# End-to-end: public/index.html against the real HubCore (src/hub.js) running in the page behind a fake WebSocket.
import asyncio, os, pathlib, re, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = (ROOT / 'public/index.html').read_text()
HUB = re.sub(r'^export ', '', (ROOT / 'src/hub.js').read_text(), flags=re.M)
D3 = next((p for p in [pathlib.Path('/opt/npm-tools/node_modules/d3/dist/d3.min.js'), ROOT / 'node_modules/d3/dist/d3.min.js'] if p.exists()), None)
FAKE = ROOT / 'test/fake'  # stand-in world/US map files (synthetic shapes)
INIT = '(()=>{' + HUB + r"""
window.__hub = new HubCore({ store: memoryStore() }); window.__hub.load();
class FakeWS { constructor(u) { this.readyState = 0; window.__wsURL = u; setTimeout(() => { this.readyState = 1;
  this.id = window.__hub.connect({ send: (o) => setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(o) }), 0), close: () => { this.readyState = 3; this.onclose && this.onclose(); } });
  this.onopen && this.onopen(); }, 10); }
  send(s) { window.__hub.message(this.id, JSON.parse(s)); } close() { window.__hub.close(this.id); } }
window.WebSocket = FakeWS;
window.__mk = (n, at, dev) => { const box = []; const id = window.__hub.connect({ send: (o) => box.push(o), close: () => {} }); window.__hub.message(id, { t: 'hi', n, at, c: 'X', dev }); return { id, box, say: (d) => window.__hub.message(id, d) }; };
const now = Date.now();
window.__hub.ingest([
  { id: 'tm:1', src: 'ticketmaster', kind: 'music', title: 'Jazz at the Lensic', text: 'Lensic, Santa Fe', url: 'https://www.ticketmaster.com/event/1', lat: 35.6887, lng: -105.9406, place: 'Lensic, Santa Fe', start: now + 2 * H, exp: now + 7 * H, ts: now },
  { id: 'bsky:1', src: 'bluesky', kind: 'music', title: 'Live music tonight in Austin on Red River', text: 'Live music tonight in Austin on Red River', url: 'https://bsky.app/profile/a.bsky.social/post/1', lat: 30.27, lng: -97.74, place: 'Austin', who: '@a.bsky.social', start: now - 6e5, exp: now + 6 * H, ts: now },
  { id: 'usgs:1', src: 'usgs', kind: 'quake', title: 'M5.1 earthquake', text: '80 km S of Kodiak, Alaska', url: 'https://earthquake.usgs.gov/x', lat: 57, lng: -152.4, start: now - 9e5, exp: now + 24 * H, ts: now },
  { id: 'eonet:1', src: 'eonet', kind: 'fire', title: 'Bushfire near Perth', text: 'Wildfires', url: 'https://eonet.gsfc.nasa.gov/x', lat: -31.9, lng: 116.1, start: now - 36e5, exp: now + 26 * H, ts: now },
  { id: 'web:1', src: 'web', kind: 'arts', title: 'Night gallery walk', text: 'Roppongi · late-night openings', url: 'https://example.org/tokyo', lat: 35.66, lng: 139.73, place: 'Roppongi', start: now + 3 * H, exp: now + 9 * H, ts: now },
]);
})();"""
async def main():
    async with async_playwright() as p:
        exe = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if pathlib.Path('/usr/bin/google-chrome').exists() else None)
        b = await p.chromium.launch(executable_path=exe, args=['--no-sandbox']) if exe else await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        errs, ok = [], []
        def check(name, cond, detail=''):
            ok.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  — ' + str(detail)[:200]))
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        async def route(r):
            u = r.request.url
            if u.startswith('http://dd.test/'): return await r.fulfill(body=PAGE, content_type='text/html')
            if 'd3.min.js' in u and D3: return await r.fulfill(body=D3.read_text(), content_type='application/javascript')
            if 'datamaps.world' in u: return await r.fulfill(body=(FAKE / 'world.js').read_text(), content_type='application/javascript')
            if 'datamaps.usa' in u: return await r.fulfill(body=(FAKE / 'usa.js').read_text(), content_type='application/javascript')
            if 'fonts.g' in u: return await r.fulfill(body='', content_type='text/css')
            return await r.abort()
        await pg.route('**/*', route)
        await pg.add_init_script(INIT)
        await pg.goto('http://dd.test/'); await pg.wait_for_timeout(1500)
        check('connects to /live', (await pg.evaluate('window.__wsURL')) == 'ws://dd.test/live')
        live = await pg.text_content('#liveN'); check('counts live items and people', live.startswith('5 live'), live)
        chips = await pg.evaluate("[...document.querySelectorAll('#hot .chip')].map(c=>c.textContent)")
        check('hot places from the feed', any('Santa Fe' in c for c in chips) and any('Austin' in c for c in chips), chips)
        await pg.evaluate("window.__hub.ingest([{id:'bsky:2',src:'bluesky',kind:'post',title:'Huge parade happening now in New York City',text:'Huge parade happening now in New York City',url:'https://bsky.app/profile/b/post/2',lat:40.71,lng:-74.01,place:'New York City',who:'@b',start:Date.now(),exp:Date.now()+6*36e5,ts:Date.now()}])")
        await pg.wait_for_timeout(400)
        tick = await pg.text_content('#tick'); check('a new post lands in the live ticker', 'parade' in tick, tick)
        check('count goes up live', (await pg.text_content('#liveN')).startswith('6 live'))
        await pg.screenshot(path=str(ROOT / 'test/shot_1_globe.png'))
        await pg.click('#tick'); await pg.wait_for_timeout(1300)
        check('ticker opens the place', (await pg.text_content('#plName')) == 'New York', await pg.text_content('#plName'))
        await pg.click('#place [data-close]')
        sf = [c for c in chips if 'Santa Fe' in c]
        await pg.click(f"#hot .chip:has-text('Santa Fe')"); await pg.wait_for_timeout(1300)
        links = await pg.evaluate("[...document.querySelectorAll('#plDrops a')].map(a=>a.textContent+' '+a.href)")
        check('place card lists items with source links', any('Ticketmaster' in l for l in links), links)
        await pg.screenshot(path=str(ROOT / 'test/shot_2_place.png'))
        await pg.click('#place [data-close]')
        await pg.click("#filt [data-f=nature]"); await pg.wait_for_timeout(300)
        chips2 = await pg.evaluate("[...document.querySelectorAll('#hot .chip')].map(c=>c.textContent)")
        check('nature filter shows quakes and fires only', not any('Austin' in c for c in chips2) and any('Perth' in c or '°' in c for c in chips2), chips2)
        await pg.click("#filt [data-f=all]")
        # place room chat with a stranger already in Tokyo
        await pg.evaluate("window.__tk = __mk('Teal Otter', [35.7, 139.7], 'dt'); __tk.say({t:'join', key:'c.tokyo'}); __tk.say({t:'say', x:'anyone up late?'})")
        await pg.click(f"#hot .chip:has-text('Tokyo')"); await pg.wait_for_timeout(1200); await pg.click('#plJoin'); await pg.wait_for_timeout(300)
        check('rules screen first', await pg.is_visible('#gtOk')); await pg.click('#gtOk'); await pg.wait_for_timeout(500)
        await pg.fill('#msg', 'hi from Santa Fe'); await pg.click('#send'); await pg.wait_for_timeout(400)
        log = await pg.evaluate("[...document.querySelectorAll('#log > *')].map(e=>e.className.replace('msg ','')+': '+e.textContent)")
        check('late joiner sees recent history and own message', any('anyone up late?' in l for l in log) and any(l.startswith('mine: hi from Santa Fe') for l in log), log)
        check('stranger receives it', await pg.evaluate("__tk.box.some(m=>m.t==='msg'&&m.x==='hi from Santa Fe')"))
        await pg.screenshot(path=str(ROOT / 'test/shot_3_room.png'))
        await pg.click('#chLeave'); await pg.wait_for_timeout(300)
        # one-on-one
        await pg.evaluate("window.__sk = __mk('Salty Seal', [40.7, -74], 'ds'); __sk.say({t:'seek', mode:'any'})")
        await pg.click('#bAny'); await pg.wait_for_timeout(600)
        check('paired one-on-one', (await pg.text_content('#chName')) == 'Salty Seal', await pg.text_content('#chName'))
        await pg.fill('#msg', 'hey'); await pg.click('#send'); await pg.evaluate("__sk.say({t:'psay', x:'hello from NYC'})"); await pg.wait_for_timeout(300)
        log = await pg.evaluate("[...document.querySelectorAll('#log .msg')].map(e=>e.textContent)")
        check('one-on-one messages both ways', 'hey' in log and 'hello from NYC' in log and await pg.evaluate("__sk.box.some(m=>m.t==='pmsg'&&m.x==='hey')"), log)
        await pg.evaluate("__sk.say({t:'next'})"); await pg.wait_for_timeout(300)
        check('partner leaving is shown', 'left the chat' in (await pg.text_content('#log')))
        await pg.click('#chLeave'); await pg.wait_for_timeout(200)
        # drop
        await pg.click('#bDrop'); await pg.fill('#city', 'santa'); await pg.click('#res button'); await pg.wait_for_timeout(300)
        await pg.fill('#dpText', 'Farolito walk on Canyon Road'); await pg.click('#dpGo'); await pg.wait_for_timeout(500)
        check('drop is stored and broadcast to others', await pg.evaluate("__tk.box.some(m=>m.t==='items'&&m.items.some(i=>i.src==='drop'&&i.title==='Farolito walk on Canyon Road'))"))
        check('drop shows on my globe', await pg.evaluate("[...document.querySelectorAll('#hot .chip')].some(c=>c.textContent.includes('Santa Fe'))"))
        await pg.screenshot(path=str(ROOT / 'test/shot_4_drop.png'))
        check('no page errors', not errs, errs)
        print(f'{sum(ok)}/{len(ok)} checks passed')
        await b.close()
        sys.exit(0 if all(ok) else 1)
asyncio.run(main())
