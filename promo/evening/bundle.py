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
for name, source in files.items():
    dest = root / name
    dest.parent.mkdir(exist_ok=True, parents=True)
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
