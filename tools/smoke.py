"""Headless smoke test: serve the game, let the autopilot drive, collect errors, fps and screenshots.
usage: python smoke.py <game_dir> <out_dir> [seconds] [query]
"""
import sys, os, time, json, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright

game, out = sys.argv[1], sys.argv[2]
secs = float(sys.argv[3]) if len(sys.argv) > 3 else 20
query = sys.argv[4] if len(sys.argv) > 4 else 'autoplay=chaos'
os.makedirs(out, exist_ok=True)

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=game)
Handler.log_message = lambda *a, **k: None
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    pg.goto(f'http://127.0.0.1:{port}/index.html?{query}')
    t0 = time.time()
    shots = 0
    while time.time() - t0 < secs:
        time.sleep(min(5, secs / 4))
        pg.screenshot(path=os.path.join(out, f'shot_{shots}.jpg'), type='jpeg', quality=80)
        shots += 1
    info = pg.evaluate("() => ({ mode: window.__game.mode, fps: window.__game.fps, t: window.__game.sim && window.__game.sim.t, state: window.__game.sim && window.__game.sim.state, turns: window.__game.sim && window.__game.sim.turnLog.length, police: window.__game.sim && window.__game.sim.police.length, rb: window.__game.sim && window.__game.sim.roadblocks.length })")
    b.close()
srv.shutdown()
print(json.dumps({'info': info, 'errors': errors[:15]}, ensure_ascii=False, indent=1))
