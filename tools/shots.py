"""Stills for the README and the presentation, taken in capture mode with the normal HUD.
usage: python shots.py <game_dir> <out_dir>
"""
import sys, os, json, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright

game, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=game)
Handler.log_message = lambda *a, **k: None
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1600, 'height': 900})
    pg.goto(f'http://127.0.0.1:{port}/index.html?capture=1')
    pg.wait_for_function('() => window.__game && window.__game.mode === "title"')
    adv = lambda n, keys=[]: pg.evaluate('([n,k]) => window.__game.advance(n, 1/30, k)', [n, keys])
    snap = lambda name: pg.screenshot(path=os.path.join(out, name), type='jpeg', quality=90)
    sim = lambda expr: pg.evaluate('() => { const s = window.__game.sim; return ' + expr + '; }')

    pg.evaluate('() => window.__game.burn()')
    adv(90); snap('title.jpg')
    pg.evaluate("() => window.__game.train(8, 'habit')")
    pg.evaluate("() => { window.__game.setStyle('habit'); window.__game.start(); }")
    got = {}
    for i in range(400):  # up to ~200 s of game time in 0.5 s chunks
        adv(15)
        if sim('s.state') != 'run':
            break
        rb = sim('s.roadblocks.filter(r => r.active && r.rise >= 1).length')
        if rb and 'roadblock' not in got:
            snap('roadblock.jpg'); got['roadblock'] = sim('s.t')
        t = sim('s.t')
        if t > 22 and 'gameplay' not in got and sim('s.police.length') >= 1:
            snap('gameplay.jpg'); got['gameplay'] = t
        if t > 14 and 'xray' not in got:
            adv(1, ['KeyX']); adv(20); snap('xray.jpg'); adv(1, ['KeyX']); got['xray'] = t
        if t > 32 and 'heat' not in got:
            adv(1, ['KeyH']); adv(2); snap('heat.jpg'); adv(1, ['KeyH']); got['heat'] = t
    for i in range(200):
        if pg.evaluate('() => window.__game.mode') == 'debrief':
            break
        adv(15)
    adv(10); snap('debrief.jpg')
    got['summary'] = pg.evaluate('() => { const s = window.__game.lastSummary; return s && {state: s.state, turns: s.turns, hits: s.hits, bits: s.bits, t: s.time}; }')
    b.close()
srv.shutdown()
print(json.dumps(got))
