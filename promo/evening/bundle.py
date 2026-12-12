"""Assemble a self-contained screening folder and a distributable ZIP."""

from pathlib import Path
import argparse
import shutil
import zipfile

here = Path(__file__).resolve().parent
ap = argparse.ArgumentParser()
ap.add_argument("video", type=Path)
ap.add_argument("art", type=Path)
ap.add_argument("audio", type=Path)
ap.add_argument("offline", type=Path, help="Self-contained copy of the game")
ap.add_argument("dest", type=Path)
ap.add_argument("--proof", action="store_true", help="Prepare the page before films are ready")
ap.add_argument("--dusk", type=Path, help="Optional 10s recording of the live bench scene")
ap.add_argument("--dusk-score", type=Path, help="Soundtrack for the live bench recording")
ap.add_argument("--wallpapers", type=Path, help="Directory with Honey.png, Rose.png, Night.png")
ap.add_argument("--prints", type=Path, help="Public demo exports from one session: paper.png, night.png, view.png")
args = ap.parse_args()
root = args.dest / "Planet-Press"
files = {
    "index.html": here / "kit.html",
    "copy.txt": here / "copy.txt",
    "Planet-Evening.html": args.offline,
    **{f"sound/{name}.wav": args.audio / (name + ".wav") for name in ("score", "score-short")},
    **{
        f"art/{name}.jpg": args.art / (name + ".jpg")
        for name in ("Bench-3x4", "Bench-9x16", "Planet-9x16", "Planet-16x9")
    },
    **{f"art/carousel/{i:02}.jpg": args.art / f"carousel/{i:02}.jpg" for i in range(1, 9)},
}
if not args.proof:
    files.update(
        {
            f"video/{name}.mp4": args.video / (name + ".mp4")
            for name in ("Planet-10s", "Planet-30s", "Planet-Quiet")
        }
    )
page = (here / "kit.html").read_text()
if args.dusk:
    files["video/Planet-Dusk.mp4"] = args.dusk
    page = page.replace(
        "<!-- dusk-choice -->",
        '<button aria-pressed="false" data-film="Dusk">看晚霞<span>10 秒</span></button>',
    )
if args.dusk_score:
    files["sound/dusk.wav"] = args.dusk_score
    page = page.replace(
        "<!-- dusk-track -->", '<p><a href="sound/dusk.wav" download>下载晚霞原声</a></p>'
    )
if args.prints:
    prints = []
    for stem, label in [("paper", "信纸"), ("night", "星夜"), ("view", "纯景")]:
        path = f"art/postcards/{stem}.png"
        files[path] = args.prints / f"{stem}.png"
        prints.append(f'<a href="{path}" download><img loading="lazy" src="{path}" '
                      f'width="1080" height="1440" alt="{label}明信片">{label}</a>')
    page = page.replace("<!-- prints -->",
        '<section><h2>同一颗星球，三种明信片</h2>'
        '<p>点击保存 3∶4 原图。「纯景」不带文字和分数，三种版式都不包含日记。</p>'
        '<div class="covers prints">' + "".join(prints) + "</div></section>")
if args.wallpapers:
    pictures = []
    for stem, label in [("Honey", "金色云海"), ("Rose", "粉色落日"), ("Night", "流星夜")]:
        path = f"art/{stem}.png"
        files[path] = args.wallpapers / f"{stem}.png"
        pictures.append(f'<a href="{path}" download><img loading="lazy" src="{path}" alt="{label}壁纸"></a>')
    page = page.replace(
        "<!-- wallpapers -->",
        '<section><h2>把晚霞带回去</h2><p>点选壁纸，保存到手机。</p><div class="covers prints">'
        + "".join(pictures) + "</div></section>",
    )
for name, source in files.items():
    dest = root / name
    dest.parent.mkdir(exist_ok=True, parents=True)
    if name == "index.html":
        dest.write_text(page)
    else:
        shutil.copyfile(source, dest)
if not args.proof:
    path = args.dest / "Planet-Press.zip"
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as z:
        for name in files:
            z.write(
                root / name,
                arcname=root.name + "/" + name,
                compress_type=(
                    zipfile.ZIP_DEFLATED
                    if name.endswith((".html", ".txt", ".wav"))
                    else zipfile.ZIP_STORED
                ),
            )
    with zipfile.ZipFile(path) as z:
        if z.testzip() is not None:
            raise IOError("ZIP integrity check failed")
        print(path, len(z.namelist()), "files")
