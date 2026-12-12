"""Direct a fresh WebGL scene per chapter. No user storage, API calls or screen recordings."""

import base64, os, time, threading, functools, http.server, argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

here = Path(__file__).resolve().parent
ap = argparse.ArgumentParser()
ap.add_argument("out", type=Path)
ap.add_argument("--root", type=Path, default=here.parents[1])
ap.add_argument("--width", type=int, default=576)
ap.add_argument("--fps", type=int, default=24)
ap.add_argument("--shots", default="0,1,2,3,4,5,6,7")
ap.add_argument("--sample", action="store_true")
ap.add_argument("--limit", type=int)
ap.add_argument("--plates", action="store_true", help="Only render stills and the product postcard")
ap.add_argument("--landscape", action="store_true", help="Single widescreen hero frame")
args = ap.parse_args()


class Local(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(Local, directory=args.root)
)
threading.Thread(target=srv.serve_forever, daemon=True).start()


def save(path, url):
    path.write_bytes(base64.b64decode(url.split(",")[1]))


args.out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=os.environ.get("CHROMIUM_PATH"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    )
    page = b.new_page(
        viewport={
            "width": args.width,
            "height": round(args.width * (9 / 16 if args.landscape else 16 / 9)),
        },
        device_scale_factor=1,
        is_mobile=True,
        has_touch=True,
    )
    page.on("pageerror", lambda e: print("ERR", e))
    page.on(
        "console", lambda m: print(m.type, m.text[:600]) if m.type in ["warning", "error"] else None
    )
    page.route(
        "**/planet/main.js",
        lambda route: route.fulfill(
            content_type="text/javascript", body=(here / "stage.js").read_text()
        ),
    )
    page.goto("http://127.0.0.1:%d/planet.html" % srv.server_port)
    page.wait_for_function("!!window.film", timeout=90000)
    ev = page.evaluate
    lengths = [4, 4, 4, 4, 4, 2, 2, 6]
    if args.landscape:
        ev("film.setup(0,24)")
        save(args.out / "wide.jpg", ev("film.draw(34)"))
    for sid in [] if args.plates or args.landscape else map(int, args.shots.split(",")):
        start = time.monotonic()
        fps = args.fps
        N = lengths[sid] * fps
        ev("([i,fps])=>film.setup(i,fps)", [sid, fps])
        frames = [0, N // 2, N - 1] if args.sample else range(min(N, args.limit or N))
        for i in frames:
            url = ev("i=>film.draw(i)", i)
            save(args.out / f"{sid}-{i:04}.jpg", url)
            if i % 24 == 0 or i == frames[-1]:
                print(sid, i, round(time.monotonic() - start, 2), flush=True)
    if args.plates:
        # Full-size art for the cover and carousel. Use the same time code as the cut.
        for sid, frame in [(0, 22), (1, 78), (2, 73), (3, 82), (4, 38), (5, 39), (6, 18), (7, 131)]:
            ev("i=>film.setup(i,24)", sid)
            save(args.out / f"plate-{sid}.jpg", ev("i=>film.draw(i)", frame))
        page.close()
        # Exercise the actual postcard exporter in a separate clean browser context.
        card = b.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        card.add_init_script("""
    localStorage.setItem('lifeDesignPlanetV1',JSON.stringify({code:'LD-0612',visited:[]}));
  """)
        card.goto("http://127.0.0.1:%d/planet.html?quality=1" % srv.server_port)
        card.wait_for_function(
            "window.__planet && document.querySelector('#loading').classList.contains('is-hidden')",
            timeout=90000,
        )
        save(
            args.out / "card.png",
            card.evaluate("""async () => {
    const p=window.__planet;
    Object.assign(p.life().answers.dashboard,{health:8,work:7,play:9,love:8});
    await document.fonts.load('600 64px "Planet Serif"');
    await new Promise(r=>setTimeout(r,1800));
    p.world.setTargets({health:.8,work:.7,play:.9,love:.8,problem:1,gravity:.37,designable:.63});
    p.world.snap(); p.world.setDiaryReady(true,true);
    for(let i=0;i<120;i++) p.world.update(1/30,i/30+20);
    return p.makePostcard(null);
  }"""),
        )
    b.close()
