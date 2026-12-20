"""Procedural GLB surface maps. No external textures or network access."""

from math import sin, cos, pi
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw, ImageFont


def face(img, xy, text, size, color, bold=True):
    font = None
    for f in (
        (
            '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
            if bold
            else '/System/Library/Fonts/Supplemental/Arial.ttf'
        ),
        ('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf'),
    ):
        try:
            font = ImageFont.truetype(f, size)
            break
        except OSError:
            pass
    ImageDraw.Draw(img).text(
        xy, text, fill=color, font=font or ImageFont.load_default(size=size), anchor='lm'
    )


def badge():
    img = Image.new('RGB', (1536, 240), '#166561')
    pen = ImageDraw.Draw(img)
    for i in range(3):
        for x in [40, 1496]:
            pen.line([(x - 12, 65 + i * 50), (x + 13, 65 + i * 50)], '#dbad6c', 5)
    for dx in [0, 35, 70]:
        pen.line([(230 + dx, 54), (292 + dx, 119), (230 + dx, 184)], '#f3dfb1', 13)
        pen.line([(362 - dx, 54), (300 - dx, 119), (362 - dx, 184)], '#eabb70', 9)
    face(img, (421, 127), 'L U O', 145, '#fff9e5')
    pen.line([(934, 61), (934, 181)], '#95b9ab', 4)
    face(img, (983, 94), 'J - 1 2 0 0', 65, '#f7e9c3')
    face(img, (987, 166), 'J A C Q U A R D', 34, '#ecedda')
    return img


def display():
    img = Image.new('RGB', (768, 468), '#102934')
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, 767, 62), '#20515b')
    d.ellipse((24, 20, 46, 42), '#61eacc')
    face(img, (70, 32), 'LUO    /    J-1200', 30, '#f2faf0')
    face(img, (562, 32), 'PATTERN  04', 24, '#dbeddf')
    for i in range(26):
        for j in range(19):
            x = 27 + i * 16
            y = 90 + j * 16
            s = abs((i + 4) % 10 - 5) + abs((j + 1) % 10 - 5)
            d.rectangle(
                (x, y, x + 13, y + 13),
                fill=('#ffe0a0' if s in (0, 2, 5) else '#da7352' if s in (3, 4) else '#336269'),
            )
    for i, (a, b) in enumerate([('ENDS', '1 200'), ('REPEAT', '24'), ('PICKS', '04')]):
        face(img, (488, 116 + 103 * i), a, 23, '#83b8bd')
        face(img, (488, 163 + 103 * i), b, 56, '#ffefd1')
    for j in range(6):
        x = 26 + 120 * j
        d.rounded_rectangle((x, 410, x + 104, 446), 6, fill='#39c9af' if j == 0 else '#2e5863')
    return img


def decal():
    img = Image.new('RGB', (360, 160), '#25383a')
    d = ImageDraw.Draw(img)
    d.rectangle((4, 4, 355, 155), outline='#dee5d8', width=4)
    d.rectangle((12, 14, 348, 54), fill='#efbd56')
    face(img, (26, 32), 'LUO    /    J-1200', 30, '#173539')
    face(img, (26, 84), 'JACQUARD LOOM', 25, '#edefdf')
    for i in range(68):
        x = 26 + 4.5 * i
        d.line([(x, 109), (x, 137)], '#f7f0d5', 2 if i % 5 else 4)
    return img


def silk():
    # Diamond lattice, eight-petal rosettes, fine weft ribs, narrow woven borders.
    W, H = 2048, 1728
    img = Image.new('RGB', (W, H), '#9c3727')
    d = ImageDraw.Draw(img)

    def ring(x, y, r, n, a=0):
        return [(x + r * cos(a + 2 * pi * i / n), y + r * sin(a + 2 * pi * i / n)) for i in range(n)]

    def diamond(x, y, r, col, w):
        p = ring(x, y, r, 4)
        d.line(p + [p[0]], fill=col, width=w, joint='curve')

    for j in range(-1, 14):
        for i in range(-1, 9):
            x = 184 + i * 280 + (j % 2) * 140
            y = j * 140 + 38
            diamond(x, y, 140, '#db8750', 6)
            diamond(x, y, 125, '#752d21', 6)
            diamond(x, y, 116, '#edaa60', 3)
            for dx, dy in ((0, 95), (0, -95), (95, 0), (-95, 0)):
                diamond(x + dx, y + dy, 13, '#f7c580', 5)
            for a in range(8):
                t = pi * a / 4
                r = 83 if a % 2 == 0 else 67
                points = [
                    (x + u * cos(t) - v * sin(t), y + u * sin(t) + v * cos(t))
                    for u, v in [(14, 0), (34, -12), (53, -14), (r, 0), (53, 14), (34, 12)]
                ]
                d.polygon(points, fill='#efa861' if a % 2 else '#f4c27b')
                d.line(
                    [(x + 28 * cos(t), y + 28 * sin(t)), (x + (r - 13) * cos(t), y + (r - 13) * sin(t))],
                    fill='#a63a22',
                    width=5,
                )
            d.ellipse((x - 21, y - 21, x + 21, y + 21), fill='#742d26', outline='#efaf65', width=5)
            diamond(x, y, 11, '#ffdfa1', 7)
            for dx, dy in ((140, 0), (0, 140)):
                for r, c in ((36, '#873225'), (23, '#dd8749'), (12, '#ffcf84')):
                    d.polygon(ring(x + dx, y + dy, r, 4), fill=c)
    for flip in [0, 1]:

        def u(x):
            return W - 1 - x if flip else x

        for start, end, color in [
            (0, 117, '#6f2722'),
            (4, 9, '#ffc677'),
            (18, 24, '#d89451'),
            (34, 87, '#ad402e'),
            (94, 101, '#f7bb61'),
            (109, 113, '#eea352'),
        ]:
            d.rectangle((min(u(start), u(end)), 0, max(u(start), u(end)), H), color)
        for y in range(0, H, 64):
            diamond(u(60), y, 25, '#f5c17e', 7)
            diamond(u(60), y, 10, '#f7db94', 5)
    a = np.asarray(img, dtype=np.float32)
    ys, xs = np.ogrid[:H, :W]
    weave = (
        1
        + 0.07 * np.sin(xs * 2.04)
        + 0.044 * np.cos(ys * 2.7)
        + 0.04 * np.sin(xs * 0.043)
        + 0.023 * np.sin(xs * 0.115)
    )
    a *= weave[:, :, None]
    return Image.fromarray(np.clip(a, 0, 255).astype('uint8'))


def texture(name):
    img = {'cloth': silk, 'display': display, 'badge': badge, 'decal': decal}[name]()
    buf = BytesIO()
    if name == 'cloth':
        img.save(buf, 'JPEG', quality=88, subsampling=0)
        return 'image/jpeg', buf.getvalue()
    img.save(buf, 'PNG')
    return 'image/png', buf.getvalue()


if __name__ == '__main__':
    import json
    from loom import OUT, path

    for label in ['cloth', 'badge', 'display', 'decal']:
        (OUT / label).write_bytes(texture(label)[1])
    (OUT / 'profile.json').write_text(json.dumps(path))
