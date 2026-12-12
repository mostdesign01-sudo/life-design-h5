"""Run python tests/planet-cards.py with Playwright and Chromium installed."""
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


# Keep native controls, the compositor and the actual card aspect ratio. Only the
# expensive WebGL background is replaced. No selectors depend on fonts or colours.
SETUP = """
world.snapshot = (camera, w, h) => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
};
window.arrive = id => {
  for (let i=0; !sheetState && i<300; ++i) frame();
  if (sheetState?.focusId !== id) throw Error("did not arrive at " + id);
  frame();
};
"""

# A control below the fold is fine as long as it can be reached. Scroll each
# control into view and test its centre against the browser's real hit map.
LAYOUT = """
async sheet => {
  await document.fonts.ready;
  for (const image of sheet.querySelectorAll("img")) await image.decode();
  for (const a of sheet.getAnimations({subtree:true})) {
    if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
  }
  const errors = [];
  const describe = el => el.dataset.action || el.id || el.getAttribute("aria-label") || el.textContent.trim();
  for (const el of [document.documentElement, sheet, ...sheet.querySelectorAll("article")]) {
    if (el.scrollWidth > el.clientWidth + 1) errors.push(el.tagName + " horizontal overflow");
  }
  const box = sheet.getBoundingClientRect();
  if (box.left < -1 || box.right > innerWidth+1 || box.top < -1 || box.bottom > innerHeight+1)
    errors.push("dialog outside viewport");
  const top = sheet.scrollTop;
  const controls = [...sheet.querySelectorAll("button, input, textarea, a[href], summary")].filter(el =>
    el.getClientRects().length && getComputedStyle(el).visibility === "visible" && !el.disabled);
  for (const el of controls) {
    el.scrollIntoView({block:"center", behavior:"instant"});
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
    if (!el.contains(hit)) errors.push(describe(el) + " obscured by " + (hit && describe(hit)));
    if (Math.min(r.width, r.height) < 24) errors.push(describe(el) + " small tap target");
    for (const other of controls) {
      if (el === other || el.contains(other) || other.contains(el)) continue;
      const s = other.getBoundingClientRect();
      if (Math.min(r.right,s.right)-Math.max(r.left,s.left) > 1 &&
          Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top) > 1)
        errors.push(describe(el) + " overlaps " + describe(other));
    }
  }
  sheet.scrollTop = top;
  return errors;
}
"""


def check(browser, url, source, width, height):
    touch = width < 1000
    page = browser.new_page(viewport={"width": width, "height": height}, has_touch=touch,
                            is_mobile=touch, locale="zh-CN", reduced_motion="reduce")
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/planet/main.js", lambda r: r.fulfill(body=source, content_type="text/javascript"))
    page.goto(url)
    page.wait_for_function("!!window.arrive")
    sheet = page.locator("#sheet")

    def layout(label):
        errors.extend(f"{label}: {e}" for e in sheet.evaluate(LAYOUT))

    def press(el):
        if touch:
            el.tap()
        else:
            el.click()

    def action(name):
        press(sheet.locator(f'[data-action="{name}"]'))

    def write(selector, text):
        field = sheet.locator(selector)
        layout(selector)
        field.fill("试")
        action("submit")
        assert sheet.get_by_role("alert").inner_text().strip()
        layout(selector + " warning")
        field.fill(text)
        action("submit")

    press(page.locator("#startBtn"))
    for station, key, score in [("spring", "health", 0), ("workshop", "work", 10),
                                ("bench", "play", 10), ("lanterns", "love", 0)]:
        page.evaluate("arrive", station)
        slider = sheet.get_by_role("slider")
        if touch:
            box = slider.bounding_box()
            slider.tap(position={"x": box["width"] - 3 if score else 3, "y": box["height"] / 2})
        else:
            slider.press("End" if score else "Home")
        assert int(slider.input_value()) == score
        layout(station)
        action("confirm")
        assert page.evaluate("key => __planet.life().answers.dashboard[key]", key) == score
        layout(station + " confirmed")
        action("next")

    page.evaluate("arrive", "vine")
    concern = "今天又加班到晚上，没来得及散步。" * 15
    write("#problemInput", concern)
    assert page.evaluate("__planet.life().answers.coreProblem") == concern
    layout("vine result")
    coach = sheet.locator("details.coach-invite summary")
    press(coach)
    layout("coach expanded")
    press(coach)
    action("rewrite")
    assert sheet.locator("#problemInput").input_value() == concern
    action("submit")
    action("next")
    page.evaluate("arrive", "sign")
    note = "晚饭后去河边散步。\n" * 16 + "<em>" + "ABC" * 28 + "</em>"
    write("#noteInput", note)
    layout("postcard front")
    image = sheet.locator('img[src^="data:image/png"]')
    front = image.get_attribute("src")
    assert front.startswith("data:image/png;base64,")
    answers = page.evaluate("JSON.stringify({...localStorage})")
    exports = {}
    for edition in ("night", "view", "paper"):
        press(sheet.locator(f'[data-paper="{edition}"]'))
        assert sheet.locator('[aria-pressed="true"][data-paper]').get_attribute("data-paper") == edition
        exports[edition] = image.get_attribute("src")
        assert sheet.locator("a[download]").get_attribute("href") == exports[edition]
        assert note not in sheet.text_content()
        assert page.evaluate("JSON.stringify({...localStorage})") == answers
    assert len(set(exports.values())) == 3 and exports["paper"] == front
    action("read")
    layout("postcard back")
    back = sheet.locator("#noteBack")
    assert back.is_visible() and note in back.text_content()
    # Successful scrollTop changes alone do not prove the last line is readable.
    # Check its centre against sticky controls, then try scrolling the outer card.
    assert back.evaluate("""el => {
        const line = document.createRange();
        line.selectNodeContents(el.querySelector('p'));
        const readable = () => {
            const rect = [...line.getClientRects()].at(-1);
            const hit = document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2);
            return el.querySelector('p').contains(hit);
        };
        el.scrollTop = el.scrollHeight;
        if (readable()) return true;
        const sheet = document.getElementById("sheet");
        sheet.scrollTop = sheet.scrollHeight;
        return readable();
    }"""), "end of letter is covered"
    page.keyboard.press("Escape")
    assert sheet.is_visible() and not back.is_visible() and note not in sheet.text_content()
    assert image.get_attribute("src") == front
    action("edit")
    assert sheet.locator("#noteInput").input_value() == note
    page.keyboard.press("Escape")
    sheet.wait_for(state="hidden")
    page.close()
    print(f"{width}x{height}", errors or "OK", flush=True)
    return errors


def check_report(browser, url):
    page = browser.new_page(locale="zh-CN", reduced_motion="reduce")
    page.route("https://**", lambda route: route.abort())
    page.goto(url)
    assert page.evaluate("""() => {
        const empty = generateReport();
        return !empty.includes("重力成分") && !empty.includes("路线一") && !empty.includes("四项都是");
    }""")
    for scores, phrase in [
        ([0, 0, 0, 0], "四项都是 0 分"),
        ([5, 5, 5, 5], "四项都是 5 分"),
        ([10, 10, 10, 10], "四项都是 10 分"),
        ([5, 5, 5, 7], "健康、工作、娱乐并列最低，爱得分最高"),
        ([4, 9, 9, 4], "健康、爱并列最低，工作、娱乐并列最高"),
    ]:
        summary = page.evaluate("""scores => {
            const d = state.answers.dashboard;
            dashboardItems.forEach((item, i) => d[item.key] = scores[i]);
            d.note = "这句话留给自己";
            const doc = document.createElement("div");
            doc.innerHTML = generateReport();
            return [doc.textContent, generateReport({includeNote:false})];
        }""", scores)
        assert phrase in summary[0] and "这句话留给自己" in summary[0]
        assert "这句话留给自己" not in summary[1] and "先测试的一条路" not in summary[0]
    page.evaluate("showReport()")
    for width in [320, 390, 844, 1280]:
        page.set_viewport_size({"width": width, "height": 800})
        assert page.evaluate("""() => {
            const buttons = document.querySelectorAll('.report-toolbar .right-actions button');
            return buttons.length && new Set([...buttons].map(b => b.offsetTop)).size === 1 &&
                document.documentElement.scrollWidth <= innerWidth;
        }"""), width
    page.close()
    print("Report previews, ties and toolbar OK", flush=True)


def main():
    source = fixed_clock((ROOT / "planet/main.js").read_text(encoding="utf-8"))
    source = source.replace("let drawing = true", "let drawing = false") + SETUP
    with http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Local, directory=ROOT)
    ) as srv, sync_playwright() as p:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        browser = p.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
        )
        url = f"http://127.0.0.1:{srv.server_port}/planet.html?quality=1"
        results = [check(browser, url, source, w, h) for w, h in (
            (320, 568), (390, 844), (844, 390), (1280, 800)
        )]
        check_report(browser, f"http://127.0.0.1:{srv.server_port}/index.html")
        browser.close()
        srv.shutdown()
    assert not any(results), results


if __name__ == "__main__":
    main()
