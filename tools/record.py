"""Frame-exact trailer recorder: drives the game in ?capture=1 mode, saves every frame,
renders the soundtrack offline in the page, and muxes an mp4.
usage: python record.py <game_dir> <out_dir> [plan]
plan 'full' (default) or 'quick' (short test)
"""
import sys, os, time, json, base64, threading, functools, http.server, socketserver, subprocess
from playwright.sync_api import sync_playwright

game, out = sys.argv[1], sys.argv[2]
plan = sys.argv[3] if len(sys.argv) > 3 else 'full'
frames_dir = os.path.join(out, 'frames')
os.makedirs(frames_dir, exist_ok=True)
FPS = 30

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=game)
Handler.log_message = lambda *a, **k: None
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

log = open(os.path.join(out, 'record_log.txt'), 'w', encoding='utf-8')
def say(*a):
    print(*a, file=log, flush=True)

n = 0
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(f'http://127.0.0.1:{port}/index.html?capture=1&cinematic=1')
    pg.wait_for_function('() => window.__game && window.__game.mode === "title"')

    def shoot(count, keys=None):
        global n
        for i in range(count):
            pg.evaluate('([k]) => window.__game.advance(1, 1/30, k)', [keys if (keys and i == 0) else []])
            pg.screenshot(path=os.path.join(frames_dir, f'f{n:05d}.jpg'), type='jpeg', quality=88)
            n += 1

    def run_segment(style, max_s, debrief_s, heat_toggle_at=None, xray_at=None):
        pg.evaluate('(s) => { window.__game.view.xray = false; window.__game.view.heatOverlay = false; window.__game.setStyle(s); window.__game.start(); }', style)
        t = 0
        while t < max_s * FPS:
            keys = None
            if heat_toggle_at and t in (heat_toggle_at[0] * FPS, heat_toggle_at[1] * FPS):
                keys = ['KeyH']
            if xray_at and t in (int(xray_at[0] * FPS), int(xray_at[1] * FPS)):
                keys = ['KeyX']
            shoot(1, keys)
            t += 1
            if t % 30 == 0:
                mode = pg.evaluate('() => window.__game.mode')
                if mode == 'debrief':
                    break
        # Let the end toast play out then hold the debrief.
        for _ in range(int(3 * FPS)):
            if pg.evaluate('() => window.__game.mode') == 'debrief':
                break
            shoot(1)
        shoot(int(debrief_s * FPS))
        say(style, 'frames', n, json.dumps(pg.evaluate('() => window.__game.lastSummary && {state: window.__game.lastSummary.state, turns: window.__game.lastSummary.turns, hits: window.__game.lastSummary.hits, t: window.__game.lastSummary.time}')))

    pg.evaluate('() => window.__game.burn()')
    if plan == 'full3':
        pg.evaluate("() => window.__game.train(8, 'habit')")   # the city has seen this driver before
        run_segment('habit', 55, 4, xray_at=(0.5, 28))  # cold open in x-ray: look-ahead pillars + cruiser plans
        run_segment('habit', 55, 4)                     # the predictable driver gets read
        run_segment('chaos', 55, 6, heat_toggle_at=(14, 22))  # unpredictable driver, case-file heat on the road
        shoot(5 * FPS, ['Escape'])                      # outro over the city
    elif plan == 'full2':
        pg.evaluate("() => window.__game.train(8, 'habit')")   # the city has seen this driver before
        run_segment('habit', 60, 4)                     # cold open: a predictable driver gets read
        run_segment('habit', 60, 4, xray_at=(6, 34))    # x-ray: look-ahead pillars + cruiser plans
        run_segment('chaos', 60, 6, heat_toggle_at=(14, 22))  # unpredictable driver, case-file heat on the road
        shoot(5 * FPS, ['Escape'])                      # outro over the city
    elif plan == 'quick':
        shoot(3 * FPS)
        run_segment('habit', 12, 2)
    else:
        shoot(7 * FPS)                                  # attract mode over the city
        pg.evaluate("() => window.__game.train(8, 'habit')")  # the city has seen this driver before
        run_segment('habit', 70, 5)                     # predictable driver gets read
        run_segment('chaos', 70, 6, heat_toggle_at=(20, 27))  # unpredictable driver, heat view on/off
    say('total frames', n, 'errors', errors[:5])
    wav = base64.b64decode(pg.evaluate('() => window.__game.soundtrack()'))
    open(os.path.join(out, 'soundtrack.wav'), 'wb').write(wav)
    b.close()
srv.shutdown()

mp4 = os.path.join(out, 'trailer.mp4')
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', str(FPS), '-i', os.path.join(frames_dir, 'f%05d.jpg'), '-i', os.path.join(out, 'soundtrack.wav'),
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-shortest', mp4], check=True)
say('done', mp4)
