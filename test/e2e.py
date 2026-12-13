"""Clicks through the whole app in Chrome (phone size) on preview data with the real hub running in the page.
The 3D globe is a stand-in here (test/fake/globe-stub.js); the real one is checked in a real browser.
Run: python3 test/e2e.py   (screenshots land in test/shots/)"""
import asyncio, functools, http.server, os, pathlib, sys, threading
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
SHOTS = ROOT / 'test' / 'shots'
STUB = (ROOT / 'test' / 'fake' / 'globe-stub.js').read_text()
fails, passes = [], []

def check(name, ok, info=''):
    (passes if ok else fails).append(name)
    print(('PASS ' if ok else 'FAIL ') + name + (('  ' + str(info)) if info and not ok else ''))

def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    handler.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

async def route_cdn(route):
    url = route.request.url
    if 'globe.gl' in url:
        await route.fulfill(status=200, content_type='application/javascript', body=STUB)
    else:
        await route.fulfill(status=404, body='')

async def main():
    SHOTS.mkdir(exist_ok=True)
    srv = serve()
    base = f'http://127.0.0.1:{srv.server_port}/public/index.html?demo'
    async with async_playwright() as p:
        exe = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if pathlib.Path('/usr/bin/google-chrome').exists() else None)
        kw = dict(args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        b = await (p.chromium.launch(executable_path=exe, **kw) if exe else p.chromium.launch(**kw))
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        await ctx.route('https://cdn.jsdelivr.net/**', route_cdn)
        page = await ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        await page.goto(base)
        await page.wait_for_timeout(800)

        # first visit: the 18+ gate
        check('gate shows on first visit', await page.is_visible('#gate'))
        check('dive in is disabled until 18+ box is ticked', await page.is_disabled('#enterBtn'))
        await page.screenshot(path=str(SHOTS / '01_gate.png'))
        await page.check('#ageOk')
        await page.click('#enterBtn')
        check('gate closes', not await page.is_visible('#gate'))
        await page.wait_for_timeout(1500)

        # the live globe
        st = await page.evaluate('(() => { const s = window.__dd.S; return { items: s.items.size, live: s.live } })()')
        check('feed loaded', st['items'] > 150, st)
        check('connected to the hub', st['live'], st)
        layers = await page.evaluate('(() => { const g = document.querySelector("#globe"); return null })()')
        counts = await page.evaluate('(() => ({ all: document.querySelector("#cAll").textContent, drops: document.querySelector("#cDrops").textContent, spaces: document.querySelector("#cSpaces").textContent }))()')
        check('filter chips show counts', counts['all'] != '' and counts['drops'] != '' and counts['spaces'] != '', counts)
        t1 = await page.text_content('#tickText')
        await page.wait_for_timeout(5000)
        t2 = await page.text_content('#tickText')
        check('ticker shows the latest and keeps moving', bool(t1) and t1 != t2 and 'Tuning in' not in t2, (t1, t2))
        await page.screenshot(path=str(SHOTS / '02_globe.png'))
        ls = await page.evaluate('''(() => { const gl = window.__ddGlobe; return null })()''')
        live = await page.text_content('#liveText')
        check('live pill shows people and items', 'here' in live and 'live' in live, live)

        # tap the globe -> place card
        await page.evaluate('window.__stubTap = { lat: 35.7, lng: -105.9 }')
        await page.mouse.click(195, 500)
        await page.wait_for_timeout(700)
        check('tapping the globe opens a place card', await page.is_visible('#placeSheet.show'))
        name = await page.text_content('#pName')
        check('place card names the nearest city', name.endswith('Santa Fe'), name)
        tiers = await page.eval_on_selector_all('#pTiers .chip', 'els => els.map(e => e.textContent)')
        check('room tiers from spot to world', len(tiers) == 5 and tiers[0].startswith('Spot') and tiers[-1].startswith('World'), tiers)
        n_items = await page.eval_on_selector_all('#pList .card', 'els => els.length')
        check('place card lists what is happening there', n_items >= 3, n_items)
        first = await page.text_content('#pList .card .t')
        check('drops and spaces come first', 'Rooftop' in first or 'Canyon Road' in first, first)
        await page.screenshot(path=str(SHOTS / '03_place.png'))

        # open an item
        await page.click('#pList .card')
        await page.wait_for_timeout(500)
        check('item sheet opens', await page.is_visible('#itemSheet.show'))
        acts = await page.text_content('#iActions')
        check('item has going / chat / share / report', all(w in acts for w in ['going', 'Chat about it', 'Share']) and ('Report' in acts or 'Delete' in acts), acts)
        await page.click('#iActions [data-a="going"]')
        await page.wait_for_timeout(400)
        check('RSVP counts', 'Going' in await page.text_content('#iActions'))
        await page.screenshot(path=str(SHOTS / '04_item.png'))
        await page.click('#itemSheet [data-close="itemSheet"]')

        # place chat
        await page.click('#pJoin')
        await page.wait_for_timeout(600)
        check('chat room opens', await page.is_visible('#chat.show'))
        check('chat title is the city', 'Santa Fe' in await page.text_content('#chName'))
        await page.fill('#chInput', 'hello from the test')
        await page.press('#chInput', 'Enter')
        await page.wait_for_timeout(400)
        mine = await page.eval_on_selector_all('#chList .msg.mine .bubble', 'els => els.map(e => e.textContent)')
        check('my message shows up', 'hello from the test' in mine, mine)
        await page.fill('#chInput', 'follow me on insta: me123')
        await page.press('#chInput', 'Enter')
        await page.wait_for_timeout(300)
        check('socials are blocked with a friendly note', 'socials' in (await page.text_content('#toast')).lower())
        await page.screenshot(path=str(SHOTS / '05_chat.png'))
        await page.click('#chBack')
        await page.wait_for_timeout(400)

        # whole-world chat from the live pill: a sample person said hello there
        await page.click('#livePill')
        await page.wait_for_timeout(600)
        texts = await page.eval_on_selector_all('#chList .bubble', 'els => els.map(e => e.textContent)')
        check('world chat shows recent messages from others', any('Albuquerque' in t for t in texts), texts)
        await page.click('.msg:not(.mine) .dots')
        check('message menu offers hide and report', await page.is_visible('#actions'))
        await page.click('#aCancel')
        await page.click('#chBack')

        # meet someone
        await page.click('#meetBtn')
        await page.wait_for_timeout(300)
        check('meet panel opens', await page.is_visible('#meet.show'))
        await page.click('#mAny')
        await page.wait_for_timeout(300)
        check('searching state', 'Looking' in await page.text_content('#mHeadline'))
        await page.screenshot(path=str(SHOTS / '06_meet_search.png'))
        await page.wait_for_timeout(3200)
        check('paired with a stranger', await page.is_visible('#mForm'), await page.text_content('#mName'))
        check('stranger messages arrive', 'sample stranger' in (await page.text_content('#mList')))
        await page.fill('#mInput', 'hi stranger!')
        await page.press('#mInput', 'Enter')
        await page.wait_for_timeout(300)
        check('my 1-on-1 message shows', 'hi stranger!' in await page.text_content('#mList'))
        await page.screenshot(path=str(SHOTS / '07_meet_chat.png'))
        await page.click('#mLeave')
        await page.click('#mBack')

        # drop something
        before = await page.evaluate('[...window.__dd.S.items.values()].filter(i => i.src === "drop").length')
        await page.click('#dropBtn')
        await page.wait_for_timeout(400)
        check('drop composer opens', await page.is_visible('#dropSheet.show'))
        await page.fill('#dText', 'Test drop: free show at the plaza')
        await page.click('#dKinds .chip:has-text("Music")')
        await page.click('#dWhen .chip:has-text("Tonight")')
        await page.fill('#dLink', 'tickets.example.com/show')
        await page.screenshot(path=str(SHOTS / '08_drop.png'))
        await page.click('#dGo')
        await page.wait_for_timeout(800)
        after = await page.evaluate('[...window.__dd.S.items.values()].filter(i => i.src === "drop").length')
        check('drop posted and on the globe', after == before + 1, (before, after))
        check('drop composer closes', not await page.is_visible('#dropSheet.show'))
        mine_drop = await page.evaluate('[...window.__dd.S.items.values()].find(i => i.title.startsWith("Test drop"))')
        check('drop carries the safe link and kind', mine_drop and mine_drop['url'] == 'https://tickets.example.com/show' and mine_drop['kind'] == 'music', mine_drop)

        # pick a spot on the globe for a drop
        await page.click('#dropBtn')
        await page.click('#dMove')
        await page.wait_for_timeout(600)  # let the composer slide away first
        await page.evaluate('window.__stubTap = { lat: 48.86, lng: 2.35 }')
        await page.mouse.click(195, 420)
        await page.wait_for_timeout(500)
        check('picking a spot reopens the composer with that place', 'Paris' in await page.text_content('#dWhere'))
        await page.click('#dropSheet [data-close="dropSheet"]')

        # spaces
        await page.click('#spacesBtn')
        await page.wait_for_timeout(400)
        n_sp = await page.eval_on_selector_all('#spList .card', 'els => els.length')
        check('spaces list shows listings', n_sp >= 4, n_sp)
        await page.screenshot(path=str(SHOTS / '09_spaces.png'))
        await page.click('#spNew')
        await page.fill('#sName', 'Test Studio')
        await page.click('#sKinds .chip:has-text("Studio")')
        await page.fill('#sPrice', '$20/hr')
        await page.fill('#sCap', '8')
        await page.fill('#sText', 'Bright room with easels')
        await page.click('#sGo')
        await page.wait_for_timeout(700)
        check('space listed', await page.evaluate('[...window.__dd.S.items.values()].some(i => i.title === "Test Studio" && i.price === "$20/hr")'))

        # filters
        await page.click('#filters [data-f="nature"]')
        await page.wait_for_timeout(2800)
        only_nature = await page.evaluate('(() => { const v = [...window.__dd.S.items.values()]; return v.filter(i => ["quake","fire","storm","flood","volcano","ice","nature"].includes(i.kind)).length })()')
        check('nature filter has items', only_nature > 10, only_nature)
        await page.click('#filters [data-f="all"]')

        # near me
        await page.click('#nearBtn')
        await page.wait_for_timeout(600)
        check('near me opens your area', 'Within 100 miles' in await page.text_content('#pName'))
        await page.click('#placeSheet [data-close="placeSheet"]')

        # menu, name, docs, contact
        await page.click('#menuBtn')
        await page.wait_for_timeout(300)
        await page.fill('#nameInput', 'Test Narwhal')
        await page.click('#nameSave')
        await page.wait_for_timeout(300)
        check('name change confirmed', 'Test Narwhal' in await page.text_content('#toast'))
        await page.click('[data-m="sources"]')
        check('sources page lists the feeds', 'Bluesky' in await page.text_content('#docBody'))
        await page.screenshot(path=str(SHOTS / '10_sources.png'))
        await page.click('#docBack')
        await page.click('#menuBtn')
        await page.click('[data-m="contact"]')
        await page.fill('#cText', 'Love it, add more cities!')
        await page.click('#cGo')
        await page.wait_for_timeout(400)
        check('contact message sent', 'Sent' in await page.text_content('#toast'))

        # deep link to a room, as shared on X; the gate is remembered
        p2 = await ctx.new_page()
        await p2.goto(base + '&room=tokyo')
        await p2.wait_for_timeout(1800)
        check('old room links (?room=tokyo) open the Tokyo chat', await p2.is_visible('#chat.show') and 'Tokyo' in await p2.text_content('#chName'))
        await p2.close()

        # desktop layout
        await page.set_viewport_size({'width': 1366, 'height': 820})
        await page.wait_for_timeout(500)
        await page.evaluate('window.__stubTap = { lat: 51.5, lng: -0.12 }')
        await page.mouse.click(683, 420)
        await page.wait_for_timeout(700)
        await page.screenshot(path=str(SHOTS / '11_desktop.png'))
        check('desktop place card works', (await page.text_content('#pName')).endswith('London'))

        real_errors = [e for e in errors if 'satellite' not in e]
        check('no page errors', not real_errors, real_errors[:5])
        await b.close()
    srv.shutdown()
    print(f'\n{len(passes)}/{len(passes) + len(fails)} checks passed')
    sys.exit(1 if fails else 0)

asyncio.run(main())
