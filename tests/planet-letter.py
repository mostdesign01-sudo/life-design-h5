"""Run python tests/planet-letter.py with Playwright and Chromium installed."""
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


# Arrive at the last stop without a live coaching request. All letter actions
# below go through the real diary, localStorage and replay handlers.
SEED = """
localStorage.setItem("lifeDesignH5StateV1", JSON.stringify({
  completed: ["coreProblem"], answers:{dashboard:{health:8, work:6, play:9, love:4}}
}));
localStorage.setItem("lifeDesignPlanetV1", JSON.stringify({
  code:"LD-1122", visited:["spring","workshop","bench","lanterns"]
}));
"""

CHECK = """
import { BOX_YAW } from "./letter.js";

window.checkLetter = () => {
  const step = n => { while (n-- > 0) frame(); };
  const find = selector => els.sheetBody.querySelector(selector);
  const click = action => find('[data-action="'+action+'"]').click();
  function check(ok, why) {
    if (!ok) throw Error(why + " at frame " + Math.round(clockNow*24));
  }

  // Keep the real postcard compositor, substituting only the GL background.
  // Record text calls even if the text would be clipped on our tiny canvas.
  const marker = "PRIVATE-451";
  const printed = [];
  let snapshots = 0;
  world.snapshot = () => {
    snapshots++;
    check(!letter.card.visible && !letter.fly.visible, "live props on postcard");
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    for (const method of ["fillText","strokeText"]) {
      const draw = ctx[method].bind(ctx);
      ctx[method] = (value, ...args) => {
        printed.push(String(value));
        draw(value, ...args);
      };
    }
    return canvas;
  };

  let note;
  function saved() {
    const state = loadLifeState();
    check(state.completed.includes("dashboard") && state.answers.dashboard.note === note,
          "letter did not persist");
  }
  function send(text) {
    note = marker + " <" + text + "> & 明天去河边";
    find("#noteInput").value = note;
    click("submit");
    saved(); // before even one animation frame
  }
  function front() {
    saved();
    check(!sheetState.sending && !letter.card.visible, "still delivering");
    check(printed.includes("9") && !printed.join("").includes(marker), "unsafe or empty print");
    const img = find(".postcard-wrap img");
    check(img.src.startsWith("data:image/png;base64,"),
          "missing postcard image");
    check(find("[download]").href === img.src, "download differs from front");
    check(find("#noteBack").hidden && !find("#noteBack p").textContent, "private side mounted");
    click("read");
    check(!find("#noteBack").hidden && find("#noteBack p").textContent === note,
          "cannot read private note");
    return img.src;
  }

  // Approaching from behind should walk around the post. Otherwise collision
  // with its foot blocks the traveler and a later hand-off starts too far away.
  setFollow();
  step(55);
  const pole = objects.sign;
  const spot = standSpot(pole);
  for (let i=0;i<8;i++) {
    const angle = Math.PI * i / 4;
    player.dir.copy(spot).applyAxisAngle(pole.dir,angle);
    tangentToward(player.dir,pole.dir,player.facing);
    openObject("sign");
    step(97);
    check(!player.standTarget && player.dir.angleTo(spot)*R<.003, "missed post from angle "+angle);
    closeSheet();
  }
  player.dir.copy(POLE);
  tangentToward(player.dir,pole.dir,player.facing);
  goTo("sign");
  step(130);
  check(sheetState?.composing && letter.card.visible, "missing letter at postbox");
  if (reduceMotion.matches) {
    send("still");
    check(!sheetState.sending && find(".postcard-wrap"), "motion was not skipped");
    step(1);
    const rest = letter.fly.position.clone();
    step(12);
    check(letter.fly.position.distanceTo(rest)<1e-5, "moving guide under reduced motion");
    front();
    return {snapshots};
  }

  send("skip");
  step(4);
  click("finish");
  step(1);
  front();
  click("edit");
  step(24);
  check(find("#noteInput").value === note, "skipped note missing on edit");

  // Measure the actual skin vertices against the envelope in its local frame.
  const {card} = letter;
  const hand = traveler.arms[0].children.find(m =>
    m.material?.name === "Skin" || m.geometry?.type === "SphereGeometry");
  const p = new THREE.Vector3();
  function vertices(mesh, inverse, visit) {
    const mat = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    for(let i=0; i<pos.count; i++) visit(p.fromBufferAttribute(pos,i).applyMatrix4(mat));
  }
  card.geometry.computeBoundingBox();
  let gap = 0;
  function held() {
    let nearest = Infinity;
    vertices(hand,card.matrixWorld.clone().invert(),v => {
      nearest = Math.min(nearest,card.geometry.boundingBox.distanceToPoint(v));
    });
    gap = Math.max(gap,nearest);
    check(card.visible && gap < .003, "letter floats away from hand: " + gap);
  }
  held();

  // The post's two iron slots are merged with its foot. Measure the near
  // opening from those vertices, independent of the animation's target height.
  const sign = objects.sign.parts[0];
  const iron = sign.children.find(m => m.material?.color?.getHex() === 0x304451);
  const inv = new THREE.Matrix4().makeRotationY(-BOX_YAW).multiply(sign.matrixWorld.clone().invert());
  const side = Math.sign(card.position.clone().applyMatrix4(inv).x);
  const slot = new THREE.Box3();
  vertices(iron,inv,v => {
    v.x *= side;
    if (v.y > .2 && v.x > 0) slot.expandByPoint(v);
  });
  check(!slot.isEmpty(), "post slot missing");
  send("deliver");
  let crossings = 0, previous = Infinity, gone = false;
  for (let i=0; i<32; i++) {
    frame();
    if (!card.visible) { gone = true; continue; }
    check(!gone, "posted envelope reappeared");
    if (!crossings) held(); // including the first frame through the slot
    const paper = new THREE.Box3();
    vertices(card,inv,v => { v.x *= side; paper.expandByPoint(v); });
    if (paper.min.x > slot.max.x) continue;
    check(paper.min.y >= slot.min.y && paper.max.y <= slot.max.y &&
          paper.min.z >= slot.min.z && paper.max.z <= slot.max.z,
          "envelope missed slot " + JSON.stringify({paper,slot}));
    check(paper.max.x < previous, "letter backed out");
    previous = paper.max.x;
    crossings++;
  }
  check(crossings >= 3 && previous < slot.max.x, "letter vanished outside box");
  const image = front();

  // Start straight from the open private side. Even hidden text must be cleared.
  click("replay");
  const shots = new Set();
  for (let n=0; replay && n<Math.ceil(SHOT_COUNT*SHOT_SECONDS*24)+2; n++) {
    shots.add(replay.wide ? "wide" : cam.focusId);
    check(find("#noteBack").hidden && !document.body.textContent.includes(marker),
          "note exposed in replay");
    frame();
  }
  check(!replay && shots.size===SHOT_COUNT, "incomplete replay");
  check(find(".postcard-wrap img").src === image && snapshots===2, "replay replaced postcard");
  saved();
  return {gap, crossings, snapshots, shots:shots.size};
};
"""


def run(browser, url, src, fallback=False, reduced=False):
    page = browser.new_page(viewport={"width": 360, "height": 600},
                            reduced_motion="reduce" if reduced else "no-preference")
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script(SEED)
    page.route("**/planet/main.js", lambda r: r.fulfill(body=src, content_type="text/javascript"))
    if fallback:
        page.route("**/traveler.glb", lambda r: r.abort())
    page.goto(url, wait_until="networkidle")
    if not fallback:
        page.wait_for_function("window.__planet?.traveler.body.name === 'body'")
    assert page.evaluate("__planet.traveler.body.name === 'body'") != fallback
    result = page.evaluate("checkLetter()")
    print("fallback" if fallback else "GLB", "reduced" if reduced else "animated", result, flush=True)
    assert result["snapshots"] == (1 if reduced else 2)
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
        url = f"http://127.0.0.1:{srv.server_port}/planet.html?quality=1"
        run(browser, url, src, reduced=True)
        run(browser, url, src)
        run(browser, url, src, fallback=True)
        browser.close()
        srv.shutdown()


if __name__ == "__main__":
    main()
