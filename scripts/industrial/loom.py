"""Generate the Bob source. Metres, +X across the reed, +Y towards beams, +Z up."""

from collections import defaultdict
from math import cos, sin, pi, dist
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / 'out/bob'
OUT.mkdir(parents=True, exist_ok=True)
# sRGB, metalness, roughness
PAINT = dict(
    jade=('166561', 0.38, 0.28),
    teal=('26857c', 0.35, 0.28),
    dark=('103d40', 0.38, 0.32),
    chalk=('e4e6dc', 0.18, 0.34),
    rim=('a5b6b6', 0.56, 0.29),
    alloy=('bdcacc', 0.83, 0.23),
    nickel=('88999d', 0.72, 0.32),
    gun=('33454b', 0.60, 0.34),
    coal=('19282c', 0.23, 0.4),
    rubber=('0c171e', 0.04, 0.57),
    brass=('dba75b', 0.68, 0.33),
    amber=('f3aa32', 0.25, 0.32),
    red=('cf3926', 0.14, 0.32),
    mint=('4fe7ac', 0.07, 0.24),
    white=('f3f2e5', 0.08, 0.4),
    silk=('ecd3a5', 0.08, 0.53),
    flax=('cd9758', 0.18, 0.49),
    gold=('ffcd6d', 0.26, 0.38),
    warp=('f5e6c4', 0.08, 0.54),
    oxblood=('91332d', 0.04, 0.54),
    rust=('bf5735', 0.12, 0.5),
    cloth=('ffffff', 0.01, 0.53),
    display=('ffffff', 0.06, 0.33),
    badge=('ffffff', 0.22, 0.35),
    decal=('ffffff', 0.15, 0.43),
)
parts, counter = [], defaultdict(int)


def val(x):
    if isinstance(x, (tuple, list)):
        a, b = '()' if isinstance(x, tuple) else '[]'
        return a + ','.join(map(val, x)) + b
    return str(round(x, 6)) if not isinstance(x, str) else x


def emit(label, paint, expr):
    key = f'{module}__{label}__{paint}'
    counter[key] += 1
    color, m, r = PAINT[paint]
    rgb = [int(color[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in rgb)
    parts.append(f'{key}_{counter[key]} = {expr} | mat(color={val(linear)},metallic={m},roughness={r})')


def transform(expr, p, rot=None):
    if rot:
        expr += f' | rot{val(rot)}'
    return expr + f' | move{val(p)}'


def box(tag, mat, p, d, b=0, rot=None):
    op = f'box{val(d)}'
    if b:
        op += f' | bevel(all,{val(b)},segs=2)'
    emit(tag, mat, transform(op, p, rot))


def bank(tag, mat, pts, d):
    emit(tag, mat, f'box({val(d)[1:-1]},at={val(pts)})')


def shaft(tag, mat, p, r, h, axis='x', n=32):
    emit(tag, mat, f'cyl({val(r)},{val(h)},axis={axis},segs={n},at={val(p)}) | smooth()')


def rod(tag, mat, a, b, r=0.006, n=8):
    emit(tag, mat, f'tube({val([a, b])},{val(r)},segs={n}) | smooth()')


def hose(tag, mat, pts, r=0.012, n=10):
    emit(tag, mat, f'tube(spline({val(pts)},5),{val(r)},segs={n}) | smooth()')


def ring(tag, mat, p, r, t, axis='x'):
    emit(
        tag,
        mat,
        transform(
            f'torus({val(r)},{val(t)},segs=40,rings=8) | smooth()',
            p,
            {'x': (0, 90, 0), 'y': (90, 0, 0), 'z': None}[axis],
        ),
    )


def screw(pts, axis='y', r=0.009):
    shaft('bolt', 'alloy', pts, r, 0.009, axis, 6)


def plate(tag, mat, x, y, z, w, h, depth=0.02, b=0.006):
    box(tag, mat, (x, y, z), (w, depth, h), b)


sides = (-1, 1)
# Bed, levelling feet and die-cast side frames
module = 'Chassis'
for s in sides:
    x = s * 1.255
    for y in [-0.73, 0.04, 0.87]:
        shaft('shoe', 'rubber', (x, y, 0.027), 0.091, 0.054, 'z')
        shaft('adjuster', 'nickel', (x, y, 0.074), 0.052, 0.072, 'z', 8)
        box('toe', 'dark', (x, y, 0.123), (0.38, 0.221, 0.087), 0.013)
        screw([(x + a, y, 0.167) for a in (-0.16, 0.16)], 'z', 0.017)
    box('skid', 'dark', (x, 0.043, 0.202), (0.32, 1.94, 0.14), 0.023)
    box('upright', 'jade', (x, -0.598, 0.574), (0.312, 0.49, 0.75), 0.033)
    box('flank', 'jade', (x, 0.177, 0.66), (0.252, 1.32, 0.43), 0.025)
    box('backStand', 'dark', (x, 0.773, 0.584), (0.225, 0.375, 0.739), 0.02)
    box('bed', 'teal', (x, -0.005, 0.931), (0.342, 1.69, 0.139), 0.017)
    box('lip', 'alloy', (x, -0.005, 0.999), (0.36, 1.69, 0.018), 0.003)
    # service cover on the front face
    plate('seal', 'coal', x, -0.85, 0.529, 0.284, 0.56, 0.036, 0.012)
    plate('apron', 'chalk', x, -0.876, 0.539, 0.269, 0.539, 0.045, 0.014)
    plate('handle', 'coal', x, -0.90, 0.740, 0.13, 0.026, 0.009, 0.003)
    plate('handleLip', 'nickel', x, -0.905, 0.738, 0.106, 0.008, 0.004, 0.001)
    bank('intakes', 'gun', [(x, -0.899, 0.342 + i * 0.018) for i in range(7)], (0.171, 0.004, 0.008))
    screw([(x + a, -0.9, z) for a in (-0.106, 0.106) for z in (0.297, 0.785)])
    box('controlPod', 'dark', (x, -0.814, 0.891), (0.307, 0.249, 0.159), 0.025)
    for i, paint in enumerate(['mint', 'amber', 'red']):
        u = x + (i - 1) * 0.075
        shaft('switchRim', 'coal', (u, -0.94, 0.895), 0.024, 0.012, 'y')
        shaft('switch', paint, (u, -0.955, 0.895), 0.016, 0.026, 'y')
    # end covers
    box('sideSeal', 'coal', (s * 1.405, -0.582, 0.548), (0.041, 0.434, 0.536), 0.008)
    box('sideDoor', 'chalk', (s * 1.444, -0.582, 0.548), (0.082, 0.412, 0.511), 0.019)
    bank('vents', 'gun', [(s * 1.485, -0.575, 0.37 + i * 0.021) for i in range(9)], (0.004, 0.245, 0.009))
    box('catch', 'nickel', (s * 1.485, -0.57, 0.703), (0.028, 0.116, 0.027), 0.005)
    screw([(s * 1.486, y, z) for y in (-0.74, -0.425) for z in (0.325, 0.769)], 'x')
    box('rearSill', 'teal', (x, 0.98, 0.264), (0.32, 0.345, 0.15), 0.02)
    # servo housing with a perforated end and bearings
    shaft('driveSeat', 'dark', (s * 1.421, 0.04, 0.674), 0.222, 0.134)
    shaft('servo', 'jade', (s * 1.527, 0.04, 0.674), 0.192, 0.149, 'x', 48)
    shaft('servoCap', 'dark', (s * 1.613, 0.04, 0.674), 0.171, 0.036, 'x', 48)
    shaft('airIntake', 'coal', (s * 1.638, 0.04, 0.674), 0.143, 0.017, 'x', 48)
    for i in range(1, 6):
        ring('guard', 'nickel', (s * 1.65, 0.04, 0.674), i * 0.025, 0.0035)
    for i in range(4):
        a = i * pi / 4
        rod(
            'guard',
            'nickel',
            (s * 1.651, 0.04 - 0.143 * cos(a), 0.674 - 0.143 * sin(a)),
            (s * 1.651, 0.04 + 0.143 * cos(a), 0.674 + 0.143 * sin(a)),
            0.0035,
        )
    shaft('badge', 'brass', (s * 1.661, 0.04, 0.674), 0.035, 0.021)
    screw(
        [(s * 1.603, 0.04 + 0.18 * cos(i * pi / 4), 0.674 + 0.18 * sin(i * pi / 4)) for i in range(8)], 'x'
    )
    hose(
        'power',
        'rubber',
        [
            (s * 1.495, 0.18, 0.71),
            (s * 1.484, 0.31, 0.555),
            (s * 1.45, 0.28, 0.366),
            (s * 1.378, 0.17, 0.242),
        ],
        0.018,
    )
for y, z in ((0.51, 0.292), (-0.27, 0.431)):
    box('tie', 'dark', (0, y, z), (2.36, 0.12, 0.122), 0.009)
box('lower', 'gun', (0, -0.59, 0.23), (2.35, 0.08, 0.073), 0.008)
shaft('drive', 'nickel', (0, 0.19, 0.5), 0.042, 2.52)
for x in [-0.96, -0.52, 0, 0.52, 0.96]:
    shaft('cams', 'gun', (x, 0.19, 0.495), 0.083, 0.052)
    rod('pitman', 'nickel', (x, 0.16, 0.451), (x, -0.27, 0.85), 0.017, 10)

# Transformer-like overhead gantry with paired iron cheeks, sockets and cable guides.
module = 'Gantry'
for s in sides:
    x = 1.283 * s
    box('flange', 'dark', (x, 0.054, 1.05), (0.32, 0.347, 0.101), 0.009)
    screw([(x + a, 0.054 + b, 1.105) for a in (-0.113, 0.113) for b in (-0.12, 0.12)], 'z', 0.017)
    box('post', 'jade', (x, 0.054, 1.86), (0.146, 0.185, 1.556), 0.012)
    box('foot', 'teal', (x, 0.054, 1.21), (0.184, 0.223, 0.243), 0.016)
    box('cap', 'dark', (x, 0.054, 2.543), (0.205, 0.232, 0.216), 0.013)
    plate('track', 'dark', x, -0.04, 1.885, 0.08, 1.095, 0.01, 0.003)
    plate('insert', 'nickel', x, -0.047, 1.88, 0.033, 1.08, 0.009, 0.002)
    screw([(x, -0.061, z) for z in [1.15, 1.26, 2.48, 2.58]], 'y', 0.014)
    for y in [-0.044, 0.156]:
        a = (s * 1.242, y, 2.308)
        b = (s * 0.928, y, 2.626)
        box(
            'knee',
            'jade',
            ((a[0] + b[0]) / 2, y, 2.467),
            (0.082, 0.064, dist(a, b)),
            0.006,
            (0, -s * 44.6, 0),
        )
        screw([(a[0], y - 0.032, a[2]), (b[0], y - 0.032, b[2])], 'y', 0.014)
    for y in [0.02, 0.066]:
        shaft('supply', 'coal', (s * 1.373, y, 1.86), 0.015, 1.46, 'z', 12)
    for z in [1.39, 1.81, 2.24]:
        box('cableClamp', 'nickel', (s * 1.371, 0.051, z), (0.055, 0.123, 0.023), 0.004)
    hose(
        'supply',
        'rubber',
        [
            (s * 1.37, 0.044, 2.41),
            (s * 1.37, 0.017, 2.72),
            (s * 1.213, 0.03, 2.87),
            (s * 1.058, 0.06, 2.89),
        ],
        0.026,
    )
for y in [-0.116, 0.25]:
    box('bridge', 'dark', (0, y, 2.66), (2.836, 0.107, 0.111), 0.009)
    box('flashing', 'teal', (0, y, 2.703), (2.866, 0.141, 0.032), 0.004)
    screw([(i * 0.173, y - 0.053, 2.652) for i in range(-8, 9)], 'y', 0.011)

module = 'Jacquard'
box('sill', 'gun', (0, 0.056, 2.757), (2.195, 0.594, 0.093), 0.014)
box('case', 'chalk', (0, 0.056, 2.945), (2.176, 0.565, 0.365), 0.046)
box('roof', 'dark', (0, 0.056, 3.124), (2.12, 0.533, 0.049), 0.013)
box('lid', 'jade', (0, 0.052, 3.162), (2.067, 0.487, 0.049), 0.016)
for y in [-0.232, 0.344]:
    plate('inlay', 'jade', 0, y, 2.947, 1.522, 0.275, 0.029, 0.011)
    plate('reveal', 'brass', 0, y + (-0.016 if y < 0 else 0.016), 2.834, 1.46, 0.009, 0.006, 0.001)
    for s in sides:
        bank(
            'louvers', 'gun', [(s * (0.807 + i * 0.023), y, 2.954) for i in range(9)], (0.011, 0.015, 0.143)
        )
        screw(
            [(s * x, y + (-0.004 if y < 0 else 0.004), z) for x in [0.793, 1.014] for z in [2.847, 3.038]]
        )
plate('panel', 'badge', 0, -0.248, 2.962, 1.42, 0.223, 0.004, 0)
for x in [-0.88, 0.88]:
    for h in [3.195, 3.224]:
        shaft('liftSocket', 'nickel', (x, 0.065, h), 0.036, 0.032, 'z')
    ring('liftEye', 'alloy', (x, 0.065, 3.266), 0.041, 0.011, 'y')
for s in sides:
    shaft('shaftCap', 'gun', (s * 1.087, 0.056, 2.946), 0.129, 0.028)
    shaft('shaftCap', 'alloy', (s * 1.108, 0.056, 2.946), 0.079, 0.023)
    screw(
        [(s * 1.105, 0.056 + 0.105 * cos(i * pi / 4), 2.946 + 0.105 * sin(i * pi / 4)) for i in range(8)],
        'x',
    )
for i in range(12):
    x = (i - 5.5) * 0.113
    box('module', 'dark', (x, 0.051, 2.646), (0.109, 0.213, 0.185), 0.005)
    box('hookBank', 'brass', (x, 0.051, 2.545), (0.098, 0.201, 0.034), 0.004)
    bank(
        'selector', 'coal', [(x + 0.015 * (j - 3), -0.057, 2.595) for j in range(7)], (0.007, 0.012, 0.062)
    )

# Tower beacon
x, y = 1.28, 0.12
shaft('mount', 'gun', (x, y, 2.753), 0.059, 0.09, 'z')
shaft('pole', 'nickel', (x, y, 2.866), 0.016, 0.17, 'z')
for i, mat in enumerate(['mint', 'amber', 'red']):
    z = 2.972 + i * 0.082
    shaft('rim', 'coal', (x, y, z - 0.038), 0.047, 0.014, 'z')
    shaft('beacon', mat, (x, y, z), 0.042, 0.069, 'z')
    for j in range(4):
        shaft('rib', mat, (x, y, z + 0.013 * (j - 1.5)), 0.044, 0.005, 'z')
shaft('cap', 'coal', (x, y, 3.182), 0.047, 0.024, 'z')
# Open, separated harness bands give the crossing shed room to read.
module = 'Harness'
for z, depth in [(1.756, 0.308), (1.704, 0.286)]:
    box('comber', 'gun', (0, 0.053, z), (2.49, depth, 0.021), 0.003)
    plate('edging', 'brass', 0, 0.05 - depth / 2, z, 2.425, 0.012, 0.006, 0.001)
for s in sides:
    box('comberSeat', 'teal', (s * 1.193, 0.055, 1.728), (0.11, 0.359, 0.101), 0.009)
    screw([(s * 1.185, -0.127, 1.737)], 'y', 0.014)
for i in range(12):
    x = (i - 5.5) * 0.17
    box('keeper', 'brass', (x, 0.052, 1.667), (0.14, 0.206, 0.023), 0.003)
    for side in sides:
        shaft('pin', 'nickel', (x + side * 0.063, 0.052, 1.686), 0.005, 0.031, 'z', 8)
    for j in range(10):
        u = x + (j - 4.5) * 0.0154
        top = (i - 5.5) * 0.113 + (j - 4.5) * 0.0095
        for k in range(2):
            y = -0.04 + k * 0.185
            color = ('silk' if (i + j) % 3 else 'gold') if not k else ('flax' if i % 2 else 'warp')
            rod('cord', color, (top, y * 0.8, 2.537), (u, y, 1.761), 0.0035, 5)
            rod('tail', color, (u, y, 1.757), (u, y, 1.515 - (j % 2) * 0.051), 0.0028, 5)
for k, y in enumerate([-0.04, 0.145]):
    for j in range(2):
        pts = [
            ((i - 5.5) * 0.17 + (w - 4.5) * 0.0154, y, 1.52 - j * 0.05)
            for i in range(12)
            for w in range(j, 10, 2)
        ]
        shaft('ferrule', 'brass' if j else 'teal', pts, 0.005, 0.056, 'z', 6)
        bank(
            'heddles',
            'alloy' if k else 'nickel',
            [(x, y, 1.228 - 0.025 * j) for x, y, _ in pts],
            (0.004, 0.012, 0.543 - 0.05 * j),
        )
        bank('sleeve', 'gun', [(x, y, 1.126 + 0.045 * (j - 1)) for x, y, _ in pts], (0.008, 0.015, 0.045))
for y, z in ((-0.09, 1.294), (0.22, 1.332), (0.065, 1.412)):
    box('guide', 'nickel', (0, y, z), (2.264, 0.024, 0.02), 0.003)
    for s in sides:
        box('guideEnd', 'gun', (s * 1.106, y, (z + 0.912) / 2), (0.046, 0.051, z - 0.87), 0.006)
for y in [-0.085, 0.008]:
    xs = [(i - 59.5) * 0.0169 for i in range(120)]
    # Stagger the half-healds, leaving the metal eye open above each pair of legs.
    for idx in range(2):
        group = xs[idx::2]
        h = 1.061 + idx * 0.064
        for side in sides:
            bank(
                'doupLeg',
                'brass' if side > 0 else 'alloy',
                [(x + side * 0.0046, y, (h + 0.932) / 2) for x in group],
                (0.0026, 0.005, h - 0.93),
            )
        for v in [h - 0.021, h]:
            bank('doupEye', 'brass', [(x, y, v) for x in group], (0.0118, 0.006, 0.003))
        bank('doupFoot', 'gun', [(x, y, 0.937) for x in group], (0.012, 0.009, 0.017))
    bank('returnSprings', 'nickel', [(x, y, 0.842) for x in xs], (0.007, 0.01, 0.18))
    box('springBar', 'dark', (0, y, 0.727), (2.284, 0.047, 0.066), 0.006)

module = 'Warp'
# Ground and crossing warp supplies at different heights.
for i, (y, z, guide, mat) in enumerate([(0.872, 0.471, 1.087, 'flax'), (1.018, 1.009, 1.222, 'silk')]):
    shaft('axle', 'alloy', (0, y, z), 0.05, 2.75)
    shaft('warpBeam', 'warp' if i else mat, (0, y, z), 0.204, 2.079, 'x', 64)
    shaft('wraps', mat, [(k * 0.034, y, z) for k in range(-30, 31)], 0.205, 0.0025, 'x', 32)
    for s in sides:
        shaft('flange', 'nickel', (s * 1.061, y, z), 0.269, 0.04, 'x', 48)
        shaft('hub', 'dark', (s * 1.097, y, z), 0.139, 0.067)
        shaft('boss', 'jade', (s * 1.272, y, z), 0.105, 0.17)
        shaft('collar', 'brass', (s * 1.369, y, z), 0.078, 0.041)
        shaft('stub', 'gun', (s * 1.404, y, z), 0.047, 0.03, 'x', 8)
        screw(
            [(s * 1.362, y + 0.087 * cos(a * pi / 3), z + 0.087 * sin(a * pi / 3)) for a in range(6)],
            'x',
            0.009,
        )
        box('bracket', 'jade', (s * 1.205, y - 0.058, (z + 0.304) / 2), (0.101, 0.154, z - 0.211), 0.01)
    shaft('tension', 'alloy', (0, 0.494 + 0.168 * i, guide), 0.036, 2.43)
for s in sides:
    x = 1.157 * s
    for i in range(2):
        y, z = 0.494 + 0.168 * i, 1.087 + 0.135 * i
        box('guideStand', 'dark', (x, y, (z + 0.94) / 2), (0.06, 0.098, z - 0.816), 0.008)
        shaft('guideCap', 'brass', (s * 1.218, y, z), 0.041, 0.036)
    box('bearing', 'teal', (s * 1.212, 0.893, 0.88), (0.145, 0.206, 0.292), 0.018)
    box('endBeam', 'gun', (s * 1.208, 0.548, 0.361), (0.095, 0.76, 0.097), 0.008, (15, 0, 0))
# Spread individual ends between rear beams, guides, heddles and fell.
for j in range(120):
    x = (j - 59.5) * 0.0169
    for k in range(2):
        u = x + (k - 0.5) * 0.007
        z = 1.12 + 0.135 * k
        y = 0.494 + 0.168 * k
        color = 'silk' if k else 'flax'
        rod('feed', color, (u, 1.018 if k else 0.669, 1.211 if k else 0.471), (u, y, z), 0.0024, 5)
        h = 1.054 + 0.087 * ((j + k) % 2)
        rod('open', color, (u, y, z), (u, 0.077, h), 0.0024, 5)
        rod(
            'shed',
            color,
            (u, 0.077, h),
            (u + (0.007 if k == 0 else -0.007) * int(j % 3 == 0), -0.342, 1.056),
            0.0024,
            5,
        )

module = 'Sley'
box('sley', 'gun', (0, -0.274, 0.898), (2.61, 0.108, 0.156), 0.018)
box('reedCap', 'alloy', (0, -0.238, 1.197), (2.217, 0.021, 0.022), 0.004)
box('reedShoe', 'alloy', (0, -0.238, 0.986), (2.216, 0.048, 0.038), 0.005)
bank('dents', 'nickel', [(0.0085 * (i - 119), -0.238, 1.09) for i in range(239)], (0.0021, 0.008, 0.197))
for s in sides:
    box('reedEnd', 'dark', (s * 1.098, -0.238, 1.082), (0.036, 0.05, 0.264), 0.006)
    box('guide', 'gun', (s * 1.294, -0.304, 1.053), (0.508, 0.088, 0.079), 0.013)
    box('rapier', 'alloy', (s * 0.889, -0.306, 1.083), (0.832, 0.036, 0.023), 0.003)
    box('hook', 'brass', (s * 0.445, -0.306, 1.084), (0.145, 0.046, 0.034), 0.007)
    box('gripper', 'gun', (s * 0.37, -0.305, 1.084), (0.017, 0.041, 0.026), 0.003)
    box('track', 'nickel', (s * 1.454, -0.523, 1.024), (0.055, 0.534, 0.051), 0.006)
    for y in [-0.51, -0.662]:
        shaft('pulley', 'dark', (s * 1.26, y, 1.041), 0.067, 0.072, 'z')
        shaft('spindle', 'alloy', (s * 1.26, y, 1.086), 0.038, 0.023, 'z')
        screw([(s * 1.26, y, 1.102)], 'z', 0.013)
    box('belt', 'rubber', (s * 1.326, -0.583, 1.051), (0.01, 0.155, 0.043))
    box('belt', 'rubber', (s * 1.194, -0.583, 1.051), (0.01, 0.155, 0.043))
rod('pick', 'gold', (-1.29, -0.306, 1.074), (0.41, -0.306, 1.074), 0.0028)

module = 'Takeup'
for y, z, r in [
    (-0.77, 0.984, 0.073),
    (-0.885, 0.843, 0.057),
    (-0.849, 0.70, 0.056),
    (-0.763, 0.527, 0.151),
]:
    shaft('roller', 'alloy', (0, y, z), r, 2.33, 'x', 48)
    for s in sides:
        shaft('bearing', 'gun', (1.08 * s, y, z), r + 0.016, 0.066)
        shaft('collar', 'brass', (1.043 * s, y, z), r + 0.003, 0.012)
        box('support', 'dark', (1.12 * s, y + 0.024, z), (0.069, r * 1.98, r * 1.76), 0.012)
for s in sides:
    box('temple', 'gun', (1.045 * s, -0.515, 1.061), (0.093, 0.239, 0.074), 0.011)
    box('clamp', 'alloy', (1.045 * s, -0.515, 1.103), (0.081, 0.178, 0.024), 0.006)
    screw([(1.045 * s, y, 1.12) for y in [-0.573, -0.454]], 'z', 0.011)
    box('sideBridge', 'teal', (1.095 * s, -0.51, 1.039), (0.111, 0.074, 0.073), 0.007)
# Continuous selvedge-to-selvedge path around front rollers.
path = [(-0.341, 1.058), (-0.566, 1.058)]


def wrap(y, z, r, start, stop, steps):
    for i in range(steps + 1):
        a = (start + (stop - start) * i / steps) * pi / 180
        path.append((y - r * sin(a), z + r * cos(a)))


wrap(-0.77, 0.984, 0.076, 0, 53, 9)
wrap(-0.885, 0.843, 0.06, 52, 100, 9)
wrap(-0.763, 0.527, 0.174, 86, 305, 39)
rows = [[(-1.01, y, z), (1.01, y, z)] for y, z in path]
emit('brocade', 'cloth', f'sheet(rows={val(rows)},t=0.002) | smooth()')
shaft('fabricCore', 'oxblood', (0, -0.763, 0.527), 0.172, 2.016, 'x', 64)
for s in sides:
    shaft('selvage', 'flax', (1.007 * s, -0.763, 0.527), 0.173, 0.008, 'x', 64)
    for r in [0.153, 0.157, 0.161, 0.165, 0.169]:
        ring('layers', 'silk', (s * 1.011, -0.763, 0.527), r, 0.0015)

# Cantilever creel and three individually led cone feeds.
module = 'Creel'
shaft('support', 'alloy', (-1.65, -0.105, 0.945), 0.028, 0.61)
box('rail', 'dark', (-1.843, -0.07, 0.951), (0.172, 0.95, 0.078), 0.011)
box('tray', 'chalk', (-1.838, -0.07, 1.01), (0.324, 1.012, 0.052), 0.014)
shaft('mast', 'gun', (-1.964, -0.06, 1.448), 0.027, 0.858, 'z')
shaft('guide', 'alloy', (-1.861, -0.077, 1.84), 0.015, 0.932, 'y')
shaft('brace', 'nickel', (-1.912, -0.06, 1.841), 0.017, 0.15)
for i, mat in enumerate(['rust', 'silk', 'teal']):
    y = -0.405 + i * 0.327
    x = -1.823
    shaft('pad', 'gun', (x, y, 1.051), 0.125, 0.031, 'z')
    shaft('coneCore', 'brass', (x, y, 1.219), 0.034, 0.351, 'z')
    emit('reel', mat, f'cone(0.109,0.065,0.29,segs=40) | smooth() | move{val((x, y, 1.214))}')
    for j in range(12):
        shaft('ridges', mat, (x, y, 1.079 + 0.024 * j), 0.109 - 0.00362 * j, 0.004, 'z', 32)
    ring('eye', 'brass', (-1.831, y, 1.822), 0.025, 0.005, 'x')
    rod('weft', mat, (x + 0.021, y, 1.34), (-1.826, y, 1.831), 0.003)
    rod('weft', mat, (-1.826, y, 1.831), (-1.479, y, 1.276), 0.0028)
    shaft('feeder', 'coal', (-1.5, y, 1.241), 0.058, 0.115)
    shaft('feederEnd', 'alloy', (-1.432, y, 1.241), 0.048, 0.077)
    shaft('guide', 'gun', (-1.491, y, 1.126), 0.017, 0.177, 'z')
    rod('weft', mat, (-1.402, y, 1.241), (-1.227, -0.298, 1.11), 0.0025)
box('feederRail', 'jade', (-1.488, -0.082, 1.021), (0.109, 0.876, 0.053), 0.008)
box('guideBracket', 'teal', (-1.418, 0.193, 1.018), (0.259, 0.081, 0.046), 0.007)
box('selector', 'gun', (-1.242, -0.301, 1.112), (0.121, 0.085, 0.082), 0.008)
screw([(-1.24, -0.31, 1.156)], 'z')

module = 'Console'
shaft('post', 'gun', (1.327, -0.499, 1.158), 0.026, 0.309, 'z')
shaft('postCap', 'brass', (1.327, -0.499, 1.312), 0.043, 0.082, 'z')
shaft('arm', 'gun', (1.461, -0.499, 1.312), 0.031, 0.276)
shaft('upright', 'nickel', (1.593, -0.499, 1.486), 0.024, 0.394, 'z')
for z in [1.31, 1.604]:
    shaft('elbow', 'gun', (1.593, -0.499, z), 0.054, 0.095, 'z')
shaft('joint', 'dark', (1.593, -0.57, 1.57), 0.079, 0.151, 'y')
x = 1.593
plate('enclosure', 'chalk', x, -0.656, 1.553, 0.518, 0.448, 0.123, 0.028)
plate('bezel', 'coal', x, -0.717, 1.594, 0.479, 0.318, 0.039, 0.012)
plate('lcd', 'display', x, -0.738, 1.594, 0.435, 0.265, 0.005, 0)
for i, mat in enumerate(['mint', 'white', 'amber', 'red']):
    xx = x - 0.174 + i * 0.11
    shaft(
        'keyBase', 'amber' if i == 3 else 'gun', (xx, -0.721, 1.386), 0.041 if i == 3 else 0.028, 0.02, 'y'
    )
    shaft('key', mat, (xx, -0.746, 1.386), 0.027 if i == 3 else 0.019, 0.045, 'y')
    if i == 3:
        shaft('stop', 'red', (xx, -0.779, 1.386), 0.036, 0.026, 'y')
hose(
    'lead',
    'rubber',
    [
        (1.719, -0.65, 1.348),
        (1.741, -0.581, 1.227),
        (1.701, -0.47, 1.164),
        (1.493, -0.417, 1.15),
        (1.361, -0.431, 1.002),
    ],
    0.011,
)
for s in sides:
    plate('label', 'decal', s * 1.254, -0.901, 0.586, 0.185, 0.081, 0.003, 0.0005)

module = 'Transmission'
for s in sides:
    # Right and left drive pulleys, hub, concentric rings and drive shafts.
    shaft('hub', 'alloy', (s * 1.433, 0.597, 0.655), 0.07, 0.225)
    shaft('head', 'gun', (s * 1.492, 0.597, 0.655), 0.182, 0.064, 'x', 48)
    ring('rim', 'brass', (s * 1.53, 0.597, 0.655), 0.154, 0.012)
    shaft('wheel', 'jade', (s * 1.537, 0.597, 0.655), 0.13, 0.022)
    shaft('stub', 'alloy', (s * 1.567, 0.597, 0.655), 0.065, 0.046)
    shaft('axle', 'gun', (s * 1.594, 0.597, 0.655), 0.039, 0.034, 'x', 8)
    screw(
        [(s * 1.552, 0.597 + 0.098 * cos(a * pi / 4), 0.655 + 0.098 * sin(a * pi / 4)) for a in range(8)],
        'x',
        0.009,
    )
    # Cable from the gantry to the encoder.
    hose(
        'duct',
        'rubber',
        [
            (s * 1.38, 0.092, 1.015),
            (s * 1.449, 0.22, 0.924),
            (s * 1.446, 0.508, 0.88),
            (s * 1.436, 0.622, 0.685),
        ],
        0.014,
    )
    box('panel', 'chalk', (s * 1.415, 0.37, 0.906), (0.036, 0.808, 0.136), 0.009)
    bank('gills', 'gun', [(s * 1.434, 0.19 + 0.024 * j, 0.905) for j in range(19)], (0.004, 0.013, 0.077))
    # Locking rail between the two side covers
    shaft('tread', 'gun', (s * 1.28, -0.553, 0.178), 0.03, 0.405)
    box('step', 'nickel', (s * 1.249, -0.971, 0.163), (0.387, 0.253, 0.05), 0.009)
    box('bracket', 'gun', (s * 1.249, -0.843, 0.17), (0.215, 0.216, 0.071), 0.008)
    bank('grip', 'rubber', [(s * 1.249, -1.075 + 0.025 * j, 0.192) for j in range(7)], (0.335, 0.012, 0.01))
    shaft('hinge', 'brass', (s * 1.358, 0.34, 0.529), 0.049, 0.098)
    for y in [0.015, 0.957478]:
        rod('brace', 'dark', (s * 1.338, 0.355, 0.24), (s * 1.338, y, 0.521), 0.025, 12)

if __name__ == '__main__':
    print(len(parts), 'Bob solids')
    (OUT / 'loom.pipe').write_text(
        '# LUO industrial jacquard study | metric, Z up\n' + '\n'.join(parts) + '\n'
    )
