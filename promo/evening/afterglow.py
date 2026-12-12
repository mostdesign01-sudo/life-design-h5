"""Capture ten seconds of the live bench scene at 24 fps, including a shooting star."""
import argparse
import base64
import functools
import http.server
import os
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright


class Local(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fixed_clock(src):
    # Inject a deterministic clock in the capture page only. Use the actual
    # input handlers, character rig and post processing from the mobile game.
    def change(old, new):
        nonlocal src
        assert old in src, old
        src = src.replace(old, new)

    change("const rawDt = clock.getDelta();", "const rawDt=1/24; clock.elapsedTime+=rawDt;")
    change("requestAnimationFrame(frame);", "")
    change("world.render(camera, time);", """if (drawing) world.render(camera,time);
      else {camera.updateMatrixWorld(); scene.updateMatrixWorld();}""")
    return src + """
    let drawing = true;
    const skyDial = document.getElementById('skyTime');
    function dialTo(value) {
      skyDial.step='any';
      skyDial.value=String(value);
      skyDial.dispatchEvent(new Event('input'));
    }
    window.warmScene=()=>{
      drawing=false;
      for(let n=0;n<60;n++) frame();
      document.querySelector('#sunsetBtn').click();
      dialTo(8);
      for(let n=0;n<46;n++) frame();
      drawing=true;
    };
    window.liveFrame = n => {
      dialTo(8+92*THREE.MathUtils.smootherstep(n/24,1.2,7.3));
      if(n===173) document.getElementById('touchSky').click();
      frame();
      return els.canvas.toDataURL('image/jpeg',.985);
    };
    frame();
    """


def capture(out, width):
    root = Path(__file__).resolve().parents[2]
    src = fixed_clock((root / "planet/main.js").read_text())
    out.mkdir(parents=True, exist_ok=True)
    with http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Local, directory=root)
    ) as srv, sync_playwright() as p:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        browser = p.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
        )
        page = browser.new_page(
            viewport={"width": width, "height": round(width * 16/9)},
            device_scale_factor=1, is_mobile=True, has_touch=True
        )
        page.on("pageerror", lambda e: print("ERR", e))
        page.route("**/planet/main.js", lambda r: r.fulfill(content_type="text/javascript", body=src))
        page.goto(f"http://127.0.0.1:{srv.server_port}/planet.html?quality=1", wait_until="networkidle")
        page.wait_for_function("window.__planet?.traveler.head.name==='head'")
        page.evaluate("warmScene()")
        for i in range(240):
            url = page.evaluate("n=>liveFrame(n)", i)
            (out / f"{i:04}.jpg").write_bytes(base64.b64decode(url.split(",")[1]))
            if not i % 24:
                print(f"{i // 24}s", flush=True)
        browser.close()
        srv.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--width", type=int, default=576)
    args = parser.parse_args()
    capture(args.out, args.width)
