"""Finish the original WebGL plates as a 24 fps short, tutorial or clean picture master."""

import argparse, functools, math, os, subprocess
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

cv.setNumThreads(2)
W, H, FPS = 1080, 1920, 24
CREAM = "#fff6e1"
GOLD = "#ffe3a2"
INK = "#253150"
FONTDIR = Path(os.environ.get("NOTO_DIR", "/usr/share/fonts/opentype/noto"))
LENS = [4, 4, 4, 4, 4, 2, 2, 6]
STARTS = np.cumsum([0] + LENS)
CUT = [(0, 0.46, 2.46), (1, 0.60, 2.60), (2, 0.92, 2.92), (3, 1.21, 3.21), (7, 3.50, 5.50)]
QUESTIONS = [
    "",
    "最近，睡得好吗？",
    "工作还顺心吗？",
    "多久没好好玩了？",
    "最近，感觉被爱着吗？",
    "写下一个烦恼",
    "给自己留句话",
]
STATIONS = ["", "泉水", "工坊", "晚霞长椅", "双生灯", "缠绕藤", "星球日记"]
CATEGORIES = ["", "健康", "工作", "娱乐", "爱"]


@functools.lru_cache(None)
def face(sz, style):
    file = {
        "book": "SerifCJK-Regular",
        "title": "SerifCJK-Bold",
        "body": "SansCJK-Regular",
        "bold": "SansCJK-Bold",
    }[style]
    return ImageFont.truetype(str(FONTDIR / ("Noto" + file + ".ttc")), sz, index=2)


def ease(x):
    t = min(1, max(0, x))
    return t * t * (3 - 2 * t)


def curve(x):
    t = min(1, max(0, x))
    return t**3 * (10 + t * (-15 + 6 * t))


def envelope(t, d, l=0.42, r=0.36):
    return ease(t / l) * ease((d - t) / r)


def layer(w, h):
    return Image.new("RGBA", (w, h))


@functools.lru_cache(192)
def line(s, sz, tracking, style, fill, shadow):
    font = face(sz, style)
    widths = [font.getlength(c) for c in s]
    a = layer(round(sum(widths) + tracking * (len(s) - 1) + sz * 1.2), sz * 2 + 12)
    p = ImageDraw.Draw(a)
    pos = sz * 0.6
    for c, advance in zip(s, widths):
        p.text((pos, sz * 1.33), c, fill=fill, font=font, anchor="ls")
        pos += advance + tracking
    a = a.crop(a.getbbox())
    if not shadow:
        return a
    sh = Image.new("RGBA", (a.width + 52, a.height + 52), (15, 19, 38, 0))
    mask = Image.new("L", sh.size)
    mask.paste(a.getchannel("A"), (26, 30))
    sh.putalpha(mask.filter(ImageFilter.GaussianBlur(8)).point(lambda v: v * 0.52))
    sh.alpha_composite(a, (26, 26))
    return sh


def put(pic, elem, x, y, opacity=1):
    if opacity <= 0.001:
        return
    a = elem.getchannel("A")
    if opacity < 0.999:
        a = a.point(lambda v: round(v * opacity))
    pic.paste(elem, (round(x - elem.width * 0.5), round(y - elem.height * 0.5)), a)


def typeon(im, label, y, sz, alpha=1, tracking=4, style="title", color=CREAM, x=540, shadow=True):
    if alpha > 0:
        put(im, line(label, sz, tracking, style, color, shadow), x, y, alpha)


@functools.lru_cache(12)
def shade(h, dark, inverse=False):
    # Linear-light reference tint. The shadow is confined to the edge carrying the type.
    a = Image.new("RGBA", (W, h), dark)
    v = np.linspace(0, 1, h, dtype=np.float32)
    if not inverse:
        v = 1 - v
    m = (245 * v * v * (3 - 2 * v)).astype(np.uint8).reshape(h, 1)
    a.putalpha(Image.fromarray(m).resize((W, h)))
    return a


def grad(im, h, color, opacity, bottom=False):
    put(im, shade(h, color, bottom), W / 2, im.height - h / 2 if bottom else h / 2, opacity)


def spark(draw, x, y, r, fill):
    a = []
    for j in range(32):
        t = j * math.pi / 16
        a.append((x + r * 0.71 * math.cos(t) ** 3, y + r * math.sin(t) ** 3))
    draw.polygon(a, fill=fill)


@functools.lru_cache(100)
def glint(r):
    g = layer(r * 6, r * 6)
    d = ImageDraw.Draw(g)
    d.ellipse((r * 2, r * 2, r * 4, r * 4), fill=(255, 205, 116, 140))
    g = g.filter(ImageFilter.GaussianBlur(r * 0.8))
    spark(ImageDraw.Draw(g), 3 * r, 3 * r, r, "#fff3cd")
    return g


def dust(im, t, k=1):
    for i in range(18):
        phase = i * 2.39 + t * (1.38 + i % 5 * 0.23)
        x = (83 + i * 437) % 1000 + 17 * math.cos(t * 0.61 + i)
        y = (1125 + i * 971) % 1580 - 29 * math.sin(0.77 * t + i)
        a = k * max(0, math.cos(phase)) ** 3
        if a > 0.012:
            put(im, glint([6, 8, 11, 15][i % 4]), x, y, a * 0.87)


def starline(
    im, txt, y, alpha=1, tracking=8, size=34, style="body", color=GOLD, x=W // 2, shadow=True
):
    title = line(txt, size, tracking, style, color, shadow)
    put(im, title, x, y, alpha)
    for side in [-1, 1]:
        put(im, glint(13), x + side * (title.width / 2 + (15 if shadow else 36)), y, alpha)


def score(s, t):
    return [
        0,
        2.2 + 5.8 * curve((t - 0.32) / 2.31),
        2 + 5 * curve((t - 0.36) / 2.44),
        3.8 + 5.4 * curve((t - 0.38) / 2.54),
        8 * max(0, min(1, (t - 0.04) / 3)),
    ][s]


def slider(im, s, t, a):
    if a <= 0:
        return
    val = score(s, t)
    idx = round(val)
    x0, x1 = 319, 746
    px = x0 + val * (x1 - x0) / 10
    y = 1517 + 20 * (1 - a)
    label = CATEGORIES[s]
    typeon(im, label, y - 1, 48, a, 5, "body", CREAM, 202)
    typeon(im, str(idx), y - 6, 74, a, 0, "title", GOLD, 829)
    typeon(im, "/ 10", y + 6, 34, a * 0.98, 1, "body", CREAM, 904)
    # A restrained, animated proxy of the in-game range input.
    art = layer(W * 2, 240)
    d = ImageDraw.Draw(art)
    d.rounded_rectangle((2 * x0, 116, 2 * x1, 124), 4, (255, 250, 235, 135))
    d.rounded_rectangle((2 * x0, 114, max(2 * x0 + 1, 2 * px), 126), 6, GOLD)
    for i in range(11):
        x = 2 * (x0 + i * (x1 - x0) / 10)
        d.ellipse((x - 8, 112, x + 8, 128), GOLD if i <= val else CREAM)
    for r, c in [(71, (255, 224, 174, 50)), (43, CREAM), (23, "#c95a26")]:
        d.ellipse((px * 2 - r, 120 - r, px * 2 + r, 120 + r), fill=c)
    put(im, art.resize((W, 120), Image.Resampling.LANCZOS), W / 2, y, a)
    if s == 1:
        typeon(im, "拖动滑杆，看看泉水的变化", y + 94, 40, a, 3, "body")


def finish(im, card, t):
    enter = curve((t - 2.08) / 0.85)
    if enter > 0:
        # The camera is still running behind the print. Only the background loses focus.
        back = (
            im.resize((36, 64), Image.Resampling.BILINEAR)
            .filter(ImageFilter.GaussianBlur(2.2))
            .resize(im.size, Image.Resampling.BILINEAR)
        )
        back = Image.blend(back, Image.new("RGB", im.size, "#151c37"), 0.55)
        im.paste(Image.blend(im, back, enter))
        dust(im, t, enter)
        w = round(791 + 20 * ease((t - 2.6) / 3.6))
        h = round(w * 4 / 3)
        frame = Image.new("RGBA", (w + 13, h + 13), CREAM)
        frame.paste(card.resize((w, h), Image.Resampling.LANCZOS), (6, 6))
        put(
            im,
            frame.rotate(4 * (1 - enter), resample=Image.Resampling.BICUBIC, expand=True),
            540,
            886 + 465 * (1 - enter),
            enter,
        )
        a = ease((t - 2.74) / 0.53)
        typeon(im, "约 3 分钟  ·  6 个小站", 1564 + 14 * (1 - a), 42, a, 5, "body", GOLD)
    a = ease((t - 0.03) / 0.46)
    typeon(im, "你的小星球", 259 + 21 * (1 - a), 95, a, 13)
    b = envelope(t - 0.27, 2.1, 0.42, 0.39)
    typeon(im, "留一张明信片给自己", 1543 + 14 * (1 - b), 55, b, 6)


def graphics(im, s, t, now, card, version):
    dust(im, now, 1 if s in (0, 7) else 0.66)
    if version == "clean":
        return
    if version == "short":
        if now < 2.1:
            a = envelope(now + 0.32, 2.32, 0.42, 0.36)
            typeon(im, "有空的话", 274 + 18 * (1 - a), 92, a, 12)
            typeon(im, "来坐一会儿", 407 + 18 * (1 - a), 92, a, 12)
        if now > 7.96:
            a = ease((now - 7.98) / 0.33)
            typeon(im, "你的小星球", 318 + 19 * (1 - a), 105, a, 12)
            starline(im, "给自己三分钟", 1536 + 16 * (1 - a), a, 9, 42)
        return
    if s == 0:
        a = envelope(t + 0.3, 3.72, 0.32, 0.47)
        starline(im, "你的小星球", 135, a, 11, 36)
        typeon(im, "把你的近况，", 267 - 17 * ease(t / 0.52), 87, a, 6)
        b = envelope(t + 0.15, 3.56, 0.46, 0.45)
        typeon(im, "变成一颗星球", 378 + 18 * (1 - b), 97, b, 7)
        c = envelope(t - 1.09, 2.1, 0.45, 0.38)
        typeon(im, "沿着小路，走过六个小站", 1555 + 17 * (1 - c), 40, c, 5, "body")
    elif s <= 6:
        dur = LENS[s]
        a = envelope(t - 0.03, dur - 0.07, 0.36, 0.3)
        grad(im, 703, "#17213e", a * (0.42 if s == 1 else 0.62))
        y = 197 + 16 * (1 - a)
        starline(im, "0%d   /   %s" % (s, STATIONS[s]), y, a, 5, 37)
        typeon(im, QUESTIONS[s], y + 126, 79 if s != 4 else 72, a, 5)
        if s <= 4:
            b = envelope(t - 0.1, dur - 0.15, 0.38, 0.4)
            grad(im, 816, "#121a35", b * 0.99, True)
            slider(im, s, t, b)
    elif s == 7:
        finish(im, card, t)


def lantern_dusk(base):
    # Isolate the yellow glass within the range of the lantern rig, before grading
    # the surrounding sky and grass. The halo follows the actual moving bulbs.
    h, w = base.shape[:2]
    tiny = cv.resize(base, (270, 480), interpolation=cv.INTER_AREA)
    mask = cv.inRange(tiny, (214, 205, 52), (255, 255, 157))
    mask[:187, :] = mask[255:, :] = mask[:, 158:] = 0
    aperture = cv.GaussianBlur(mask, (5, 5), 0.72)
    glow = cv.GaussianBlur(mask, (0, 0), 5)
    spill = cv.GaussianBlur(mask, (0, 0), 23)
    y = np.arange(480)[:, None].astype(np.float32)
    tint = (0.32 + 0.23 * (1 - y / 250).clip(0, 1))[:, :, None]
    navy = np.array([19, 29, 70], np.float32)
    cover = tint * (1 - aperture[:, :, None] / 255.0)
    light = glow[:, :, None] * np.array([1.36, 0.82, 0.36], np.float32) + spill[
        :, :, None
    ] * np.array([4.25, 2.06, 0.16], np.float32)
    mul = cv.resize(1 - cover, (w, h), interpolation=cv.INTER_LINEAR)
    add = cv.resize(cover * navy + light, (w, h), interpolation=cv.INTER_LINEAR)
    return np.clip(base * mul[:, :, None] + add, 0, 255).astype(np.uint8)


def camera(raw, s, frame):
    path = raw / f"{s}-{frame:04}.jpg"
    im = cv.imread(str(path))
    if im is None:
        raise FileNotFoundError(path)
    return cv.cvtColor(im, cv.COLOR_BGR2RGB)


def scene(raw, version, now, still=False):
    short = version == "short"
    bounds = np.arange(6) * 2 if short else STARTS
    index = int(np.searchsorted(bounds, now, side="right")) - 1
    sid = CUT[index][0] if short else index
    local = now - bounds[index]
    half = 0.185 if short else (0.32 if version == "clean" else 0.23)

    def get(j):
        s = CUT[j][0] if short else j
        if still:
            img = cv.cvtColor(cv.imread(str(raw / f"plate-{s}.jpg")), cv.COLOR_BGR2RGB)
            return lantern_dusk(img) if s == 4 else img
        dt = now - bounds[j]
        if short:
            _, lo, hi = CUT[j]
            dt = lo + dt * (hi - lo) / 2
        img = camera(raw, s, min(LENS[s] * FPS - 1, max(0, int(round(dt * FPS)))))
        return lantern_dusk(img) if s == 4 else img

    base = get(index)
    left = local
    right = bounds[index + 1] - now
    if (index > 0 and left < half) or (index < len(bounds) - 2 and right < half):
        before = left < half
        other = get(index + (-1 if before else 1))
        k = curve((1 - min(left, right) / half) * 0.5)
        base = cv.addWeighted(base, 1 - k, other, k, 0)
        pulse = 4 * k * (1 - k)
        # Brief defocus at the cut and a light wash, always below full white.
        blur = cv.resize(
            cv.resize(base, (37, 66), interpolation=cv.INTER_LINEAR),
            base.shape[1::-1],
            interpolation=cv.INTER_LINEAR,
        )
        base = cv.addWeighted(base, 1 - 0.91 * pulse, blur, 0.74 * pulse, 0)
        base = cv.add(base, (43 * pulse, 38 * pulse, 32 * pulse))
    if base.shape[:2] != (H, W):
        base = cv.resize(base, (W, H), interpolation=cv.INTER_CUBIC)
    return Image.fromarray(base), sid, local


def frame(raw, version, now, card, still=False):
    im, s, t = scene(raw, version, now, still)
    graphics(im, s, t, now, card, version)
    return im


def render(args):
    dest = args.out
    dest.mkdir(exist_ok=True, parents=True)
    card = Image.open(args.plates / "card.png").convert("RGB")
    if args.preview:
        for idx, t in enumerate(
            [0.06, 1.95, 6.83, 10.91, 14.86, 18.53, 20.85, 22.92, 25.36, 28.4, 0.8, 9.5]
        ):
            im = frame(args.plates, "main" if idx < 10 else "short", t, card, True)
            im.save(dest / f"test-{idx:02}.jpg", quality=95)
        return
    for v in args.version.split(","):
        n = 10 if v == "short" else 30
        audio = args.scores / ("score-short.wav" if v == "short" else "score.wav")
        name = {"short": "Planet-10s", "main": "Planet-30s", "clean": "Planet-Quiet"}[v]
        tmp = dest / (name + ".part.mp4")
        cmd = [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            "1080x1920",
            "-r",
            str(FPS),
            "-i",
            "-",
            "-i",
            str(audio),
            "-vf",
            "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
            "-colorspace",
            "bt709",
            "-color_trc",
            "bt709",
            "-color_primaries",
            "bt709",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "16",
            "-threads",
            "4",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-movflags",
            "+faststart",
            str(tmp),
        ]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as p:
            for i in range(n * FPS):
                im = frame(args.frames, v, i / FPS, card)
                p.stdin.write(im.tobytes())
                if i % 96 == 0:
                    print(v, i / FPS, flush=True)
        if p.returncode != 0:
            raise RuntimeError("Encoding failed")
        tmp.replace(dest / (name + ".mp4"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("frames", type=Path)
    ap.add_argument("plates", type=Path)
    ap.add_argument("scores", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--version", default="main,short,clean")
    ap.add_argument("--preview", action="store_true")
    render(ap.parse_args())
