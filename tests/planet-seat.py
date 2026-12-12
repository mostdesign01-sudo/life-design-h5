"""Run python tests/planet-seat.py with Playwright and Chromium installed."""
import functools
import http.server
import os
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from promo.evening.afterglow import Local, fixed_clock


# Run inside the game's module so only the test can step frames and inspect geometry.
CHECK = """
import { SEAT } from "./seat.js";

window.checkSeat = () => {
  const {body, legs, pack, contact} = traveler;
  const bench = objects.bench.parts[0];
  const step = n => { while (n-- > 0) frame(); };
  step(60); // let the scenery finish its entrance
  const base = bench.matrixWorld.clone();
  const standing = new Map();
  body.traverse(m => { if (m.isMesh) standing.set(m, [m.geometry, m.visible]); });
  const original = pack.position.clone();
  const scarfStart = traveler.scarf.position.clone();
  const gaps = {};
  let samples = 0;
  function check(ok, message) {
    if (!ok) throw Error(message + " at frame " + Math.round(clockNow*24));
  }
  function standingAgain() {
    check(!player.sitting && contact.visible && !traveler.seatedBody, "still seated");
    check(pack.position.distanceTo(original)<.001 && pack.scale.distanceTo(new THREE.Vector3(1,1,1))<1e-5,
          "pack did not return to back");
    check(traveler.scarf.position.distanceTo(scarfStart)<1e-5,"scarf displaced");
    for (const [mesh, [geometry, visible]] of standing) {
      check(mesh.geometry===geometry && mesh.visible===visible, "standing mesh not restored");
    }
  }

  // Bounds come from transformed vertices, never world-axis bounding boxes.
  const v = new THREE.Vector3(), mat = new THREE.Matrix4();
  const inv = base.clone().invert();
  function visit(mesh, fn) {
    mat.multiplyMatrices(inv, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    for (let i=0; i<pos.count; ++i) fn(v.fromBufferAttribute(pos,i).applyMatrix4(mat),i);
  }
  const seat = new THREE.Box3(), back = new THREE.Box3();
  bench.traverse(m => {
    if (m.isMesh && m.material.map) visit(m, p => {
      if (p.y > SEAT.top+.03) back.expandByPoint(p);
      else if (p.y > .1) seat.expandByPoint(p);
    });
  });
  check(!seat.isEmpty() && !back.isEmpty(), "missing bench slats");
  const bagMeshes = new Set();
  pack.traverse(n => bagMeshes.add(n));

  // Clip triangles at the seat plane. A long shin can cross the front edge
  // even when the vertices at the knee and boot both clear the wood.
  const cut = seat.max.y - .003; // allow cloth to rest on the seat
  function legGap(leg) {
    let z = Infinity;
    leg.traverse(m => {
      if (!m.isMesh) return;
      const verts = [];
      visit(m,p => {
        verts.push(p.clone());
        if (p.y < cut) z = Math.min(z,p.z);
      });
      const index = m.geometry.index?.array;
      const at = i => verts[index ? index[i] : i];
      for (let i=0; i<(index?.length ?? verts.length); i+=3) {
        for (let j=0; j<3; j++) {
          const a=at(i+j), b=at(i+(j+1)%3);
          if ((a.y<cut)!==(b.y<cut)) z = Math.min(z,a.z+(b.z-a.z)*(cut-a.y)/(b.y-a.y));
        }
      }
    });
    return z - seat.max.z;
  }
  function sample() {
    check(player.sitting && traveler.seatedBody===body, "wrong pose");
    check(bench.matrixWorld.equals(base), "bench moved");
    const bag = new THREE.Box3(), person = new THREE.Box3();
    body.traverseVisible(m => {
      if (!m.isMesh) return;
      const box = bagMeshes.has(m) ? bag : person;
      visit(m,p => box.expandByPoint(p));
    });
    const scarf = new THREE.Box3();
    traveler.scarf.traverseVisible(m => { if(m.isMesh) visit(m,p => scarf.expandByPoint(p)); });
    const metrics = {
      scarf: scarf.min.z - back.max.z,
      bottom: bag.min.y - seat.max.y, back: bag.min.z - back.max.z,
      side: bag.min.x - seat.min.x, front: seat.max.z - bag.max.z,
      person: person.min.x - bag.max.x,
      leftLeg: legGap(legs[0]), rightLeg: legGap(legs[1])
    };
    for (const [key,value] of Object.entries(metrics)) {
      check(Number.isFinite(value), "missing geometry for " + key);
      gaps[key] = Math.min(gaps[key] ?? Infinity, value);
    }
    check(Math.abs(metrics.bottom)<.001, "bag floating or sinking");
    samples++;
  }
  document.querySelector("#sunsetBtn").click();
  for (const n of [1,11,12,12,12,24,24,24]) { step(n); sample(); }
  document.querySelector("#leaveSky").click();
  step(1);
  standingAgain();
  openObject("bench");
  step(1);
  sample();
  els.sheet.querySelector('[data-action="confirm"]').click();
  check(els.sheet.querySelector('[data-action="next"]'), "score not confirmed");
  for (let i=0; i<16; i++) { step(1); sample(); }
  closeSheet();
  step(1);
  standingAgain();
  openObject("spring");
  startReplay();
  step(Math.ceil(2*SHOT_SECONDS*24));
  sample();
  step(24);
  sample();
  step(Math.ceil(SHOT_SECONDS*24));
  standingAgain();
  stopReplay();
  return {gaps, samples};
};
"""


def run(browser, url, src, fallback):
    page = browser.new_page(viewport={"width": 360, "height": 600})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/planet/main.js", lambda r: r.fulfill(body=src, content_type="text/javascript"))
    if fallback:
        page.route("**/traveler.glb", lambda r: r.abort())
    page.goto(url, wait_until="networkidle")
    if not fallback:
        page.wait_for_function("window.__planet?.traveler.body.name === 'body'")
    assert page.evaluate("__planet.traveler.body.name === 'body'") != fallback
    result = page.evaluate("checkSeat()")
    print("fallback" if fallback else "GLB", result["samples"], "samples",
          {key: round(value, 6) for key, value in result["gaps"].items()}, flush=True)
    collisions = {k: v for k, v in result["gaps"].items() if k != "bottom" and v <= 0}
    assert not collisions, collisions
    assert not errors, errors
    page.close()


def main():
    src = fixed_clock((ROOT / "planet/main.js").read_text(encoding="utf-8"))
    src = src.replace("let drawing = true", "let drawing = false") + CHECK
    with http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Local, directory=ROOT)
    ) as srv, sync_playwright() as p:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        browser = p.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
        )
        for fallback in (False, True):
            run(browser, f"http://127.0.0.1:{srv.server_port}/planet.html?quality=1", src, fallback)
        browser.close()
        srv.shutdown()


if __name__ == "__main__":
    main()
