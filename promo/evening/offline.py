from pathlib import Path as P
import subprocess, base64, json, argparse

ap = argparse.ArgumentParser(
    description="Build a self-contained copy of the planet with local questionnaire navigation."
)
ap.add_argument("output", type=P)
ap.add_argument("deps", type=P, help="Directory containing node_modules")
args = ap.parse_args()
modules = args.deps.resolve() / "node_modules"


def base(p):
    return base64.b64encode(P(p).read_bytes()).decode()


js = subprocess.check_output(
    [
        str(modules / ".bin" / "esbuild"),
        "planet/main.js",
        "--bundle",
        "--format=esm",
        "--alias:three=./vendor/three.module.min.js",
        "--minify",
    ],
    text=True,
)
assert "../assets/sky/afterglow.webp" in js
js = js.replace("../assets/sky/afterglow.webp", "data:image/webp;base64," + base("assets/sky/afterglow.webp"))
assert "../assets/character/traveler.glb" in js
js = js.replace(
    "../assets/character/traveler.glb",
    "data:model/gltf-binary;base64," + base("assets/character/traveler.glb"),
)
html = P("planet.html").read_text()
html = (
    html[: html.index('  <script type="importmap">')]
    + '<script type="module">'
    + js.replace("</script>", r"<\/script>")
    + "</script></body></html>"
)
html = html.replace(
    '<link rel="stylesheet" href="./planet/journey.css">',
    "<style>"
    + P("planet/journey.css").read_text()
    + ".coach-invite {display:none!important;}</style>",
).replace(
    "./vendor/fonts/planet-serif-600.woff2",
    "data:font/woff2;base64," + base("vendor/fonts/planet-serif-600.woff2"),
)
quiz = (
    P("index.html")
    .read_text()
    .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-offline>', 1)
    .replace(
        "<head>",
        "<head><style>#aiButton,#aiConfigButton,#reportSettings,#aiReportBox{display:none!important;}</style>",
    )
)
assert "data-offline>" in quiz
font = (modules / "@fontsource/noto-serif-sc/LICENSE").read_text()
three = """Copyright 2010-2023 Three.js Authors
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."""


def wrap(doc):
    return json.dumps(doc, ensure_ascii=False).replace("<", r"\u003c")


code = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="connect-src data: blob:"><title>你的小星球 · 离线体验</title><style>*{margin:0;border:0}body{background:#17243c}iframe{position:fixed;inset:0;width:100%;height:100%}</style></head><body><iframe title="设计人生"></iframe><script>
const pages = [PLANET,QUIZ], app=document.querySelector('iframe');
function render(){app.srcdoc=pages[location.hash==='#quiz'?1:0]}
app.onload=()=>app.contentDocument.addEventListener('click', event=>{
 const a=event.target.closest('a'); if(!a)return;
 const href=a.getAttribute('href'); if(!['./index.html','./planet.html'].includes(href))return;
 event.preventDefault(); location.hash=href==='./planet.html'?'planet':'quiz';
});
window.onhashchange=render;render();
</script></body></html>""".replace(
    "PLANET,QUIZ", wrap(html) + "," + wrap(quiz)
)
args.output.parent.mkdir(exist_ok=True, parents=True)
args.output.write_text(code + "\n<!--" + (font + "\n" + three).replace("--", "- -") + "-->")
