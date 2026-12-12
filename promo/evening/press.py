"""Typeset full-resolution 3:4 social posts, two 9:16 covers and a widescreen title."""

import math
from compose import (
    Image,
    ImageDraw,
    ImageFilter,
    Path,
    argparse,
    np,
    put,
    grad,
    glint,
    dust,
    starline,
    typeon,
    line,
    CREAM,
    GOLD,
    lantern_dusk,
)


def save(im, path):
    im.convert("RGB").save(path, quality=95, subsampling=0, optimize=True)


def left(im, s, x, y, sz, tr, style="title", color=CREAM):
    a = line(s, sz, tr, style, color, False)
    put(im, a, x + a.width / 2, y)


def trails(im, cx, cy, r):
    # Short arcs echo the two calligraphic paths on the planet's front page.
    art = Image.new("RGBA", (im.width * 2, im.height * 2))
    d = ImageDraw.Draw(art)
    for a, b in [(2.66, 3.28), (-0.47, 0.1)]:
        for row in [0, 1]:
            xy = []
            for t in np.linspace(a, b, 88):
                xx = (1.12 + row * 0.041) * r * math.cos(t)
                yy = (0.39 + row * 0.014) * r * math.sin(t)
                x = cx + xx * 0.935 + yy * 0.355
                y = cy - xx * 0.355 + yy * 0.935
                xy.append((2 * x, 2 * y))
            if not row:
                d.line(xy, (255, 231, 173, 212), width=4)
            else:
                for x, y in xy[::4]:
                    d.ellipse((x - 3, y - 3, x + 3, y + 3), (255, 231, 173, 195))
        x, y = xy[0] if a < 0 else xy[-1]
        put(im, glint(26), x / 2, y / 2)
    im.paste(
        art.resize(im.size, Image.Resampling.LANCZOS),
        (0, 0),
        art.getchannel("A").resize(im.size, Image.Resampling.LANCZOS),
    )


def tall(plates, idx):
    im = Image.open(plates / f"plate-{idx}.jpg").convert("RGB")
    if idx == 4:
        im = Image.fromarray(lantern_dusk(np.asarray(im)))
    dust(im, idx + 1.4)
    return im


def hero(plates, wide=False):
    im = tall(plates, 0)
    if not wide:
        im = im.crop((0, 235, 1080, 1675))
    cy = 1028 if wide else 793
    trails(im, 540, cy, 381)
    grad(im, 440, "#151f3a", 0.49)
    grad(im, 380, "#121a34", 0.78, True)
    y = 285 if wide else 87
    starline(im, "星 球 手 记", y, tracking=5, size=34)
    typeon(im, "你的小星球", y + 139, 126, tracking=16)
    y = 1548 if wide else 1274
    typeon(im, "最近的你，过得怎么样？", y, 57, tracking=3)
    typeon(im, "约 3 分钟   ·   6 个小站", y + 91, 36, tracking=6, style="body", color=GOLD)
    return im


def poster(plates, tallformat):
    im = tall(plates, 3)
    if not tallformat:
        im = im.crop((0, 225, 1080, 1665))
    grad(im, 631, "#272442", 0.63)
    grad(im, 359, "#171d35", 0.86, True)
    y = 172 if tallformat else 84
    starline(im, "你的小星球", y, tracking=9, size=35)
    typeon(im, "这张长椅", y + 117, 100, tracking=14, x=655 if tallformat else 640)
    typeon(
        im,
        "只用来发呆",
        y + 289 if tallformat else y + 273,
        108 if tallformat else 115,
        tracking=12,
        x=704 if tallformat else 540,
    )
    typeon(im, "给自己留三分钟，看看天。", im.height - (312 if tallformat else 100), 46, tracking=4)
    return im


# Each panel can be shared independently, with a single prompt and a visible action.
PAGES = [
    (
        1,
        231,
        "泉水   ·   健康",
        "最近，睡得好吗？",
        "拖动滑杆，给身体的状态打个分。",
        "看看脚边这汪泉水的颜色。",
    ),
    (
        2,
        252,
        "工坊   ·   工作",
        "今天，忙得值吗？",
        "想想最近一次有成就感的瞬间。",
        "工作越顺心，风叶转得越从容。",
    ),
    (
        3,
        310,
        "晚霞长椅   ·   娱乐",
        "多久没好好玩了？",
        "上一次做一件事，纯粹因为喜欢，",
        "是什么时候？坐下来，想一想。",
    ),
    (
        4,
        272,
        "双生灯   ·   爱",
        "你想起了谁？",
        "想想那些彼此牵挂的时刻。",
        "感受到几分爱，就亮起几盏灯。",
    ),
    (
        5,
        264,
        "缠绕藤   ·   困扰",
        "什么事卡住了你？",
        "把它写在藤蔓旁。看看这件事里，",
        "哪些像老藤，哪些还能发出新芽。",
    ),
    (
        6,
        259,
        "星球日记   ·   留言",
        "留一句话给自己",
        "比如，明天下班的时候，",
        "我想绕去河边走一段。",
    ),
]


def station(plates, page):
    i, dy, kicker, title, a, b = page
    im = tall(plates, i).crop((0, dy, 1080, dy + 1440))
    grad(im, 483, "#171f40", 0.69)
    grad(im, 448, "#151b31", 0.97, True)
    starline(im, f"0{i}    /    {kicker}", 94, tracking=4, size=37)
    typeon(im, title, 226, 90, tracking=6)
    typeon(im, a, 1258, 45, tracking=2, style="body")
    typeon(im, b, 1336, 45, tracking=2, style="body")
    return im


def last(plates):
    back = tall(plates, 7).crop((0, 268, 1080, 1708))
    im = Image.blend(
        back.filter(ImageFilter.GaussianBlur(108)), Image.new("RGB", back.size, "#1a213c"), 0.65
    )
    dust(im, 1.4)
    typeon(im, "收好这张明信片", 116, 77, tracking=8)
    card = (
        Image.open(plates / "card.png").convert("RGBA").resize((714, 952), Image.Resampling.LANCZOS)
    )
    edge = Image.new("RGBA", (728, 966), CREAM)
    edge.paste(card, (7, 7))
    put(im, edge, 540, 709)
    typeon(im, "四项分数会印在卡上，日记留给自己。", 1274, 41, tracking=1, style="body")
    typeon(im, "点「重看旅程」，再走一遍这颗星球。", 1344, 40, tracking=1, style="body", color=GOLD)
    return im


def wide(plates):
    im = Image.open(plates / "wide.jpg").convert("RGB")
    fade = Image.new("RGB", im.size, "#131d39")
    a = np.clip(1.08 - np.linspace(0, 1, 1920) * 1.77, 0, 0.28)
    im.paste(fade, (0, 0), Image.fromarray(np.tile(255 * a, (1080, 1)).astype(np.uint8)))
    left(im, "星球手记", 166, 292, 42, 13, "body", GOLD)
    left(im, "你的小星球", 151, 481, 134, 12)
    left(im, "沿着小路走一圈，", 166, 677, 52, 3, "body")
    left(im, "给今天的自己寄张明信片。", 166, 762, 52, 3, "body")
    put(im, glint(21), 445, 292)
    return im


def build(plates, out):
    posts = out / "carousel"
    posts.mkdir(exist_ok=True, parents=True)
    save(hero(plates), posts / "01.jpg")
    for page in PAGES:
        save(station(plates, page), posts / f"0{page[0]+1}.jpg")
    save(last(plates), posts / "08.jpg")
    save(poster(plates, False), out / "Bench-3x4.jpg")
    save(poster(plates, True), out / "Bench-9x16.jpg")
    save(hero(plates, True), out / "Planet-9x16.jpg")
    save(wide(plates), out / "Planet-16x9.jpg")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("plates", type=Path)
    ap.add_argument("out", type=Path)
    args = ap.parse_args()
    build(args.plates, args.out)
