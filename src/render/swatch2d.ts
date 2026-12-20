import { inFigure } from '../core';
import type { Swatch, SwatchYarn } from '../core';
import { dyeOf } from './dyes';
import type { Dye } from './dyes';
import { PALETTE } from './palette';
import { samplesPerAxis } from './sampling';

/**
 * 布样的画法：在 CPU 上逐像素画（不依赖 WebGL）。分两遍：
 *
 * 第一遍（{@link rasterizeGeometry}）只管几何。每根纱是一串短圆柱段；对每个取样点求它落在哪段纱上、
 * 纱面在那里有多高，只留最高的一层（深度缓冲），所以经纬交叠、绞经从地经下穿过都是按真实高度遮挡的。
 * 记下的是与光和颜色无关的量：哪一段纱、纱面的法线、在纱的横截面上偏哪一侧、纱轴有多高、底下压着哪根纱。
 *
 * 第二遍（{@link shadeSwatch}）拿这些量上色：打光、加高光、染色、画衬底和影子，再按取样数合并。
 * 换一个光的方向、换一种颜色只用重做第二遍。
 */

export type SwatchColors = 'natural' | 'dyed' | 'coded' | 'figure';

export interface SwatchStyle {
  /** 每个模型单位多少像素。 */
  scale: number;
  /** 纱线粗细相对模型的倍数（高度同比例放大，几何关系不变）。 */
  thickness: number;
  /**
   * 本色（经纬同为丝色，只有附加纬保留颜色）、标色（与三维画面一致），
   * 或标出花部（本色之上，把落在花部的纱换一种颜色；组织没有花地之分时与本色相同），
   * 或色织（经线、纬线按 dye 染色，附加纬保留颜色；没给 dye 时与本色相同）。
   */
  colors: SwatchColors;
  /** 色织的配色；只在 colors 为 'dyed' 时用。 */
  dye?: Dye;
  /** 衬底颜色（0xRRGGBB）：孔眼里露出来的就是它。 */
  backing: number;
  /** 每个像素在每个方向上取几个样（1 到 3）：纱线细时多取样，边缘才不起锯齿。 */
  samples?: number;
  /** 像真布的画法；省略即画结构示意。 */
  fabric?: FabricLook;
}

/** 光从哪里来。 */
export interface Light {
  /** 方位角（度）：光源在画面的哪一侧。0 为正右，90 为正下，180 为正左，270 为正上。 */
  azimuth: number;
  /** 仰角（度）：90 为正对着布面照，越小越贴着布面斜着照。 */
  elevation: number;
}

/**
 * 像真布的画法：纱线画细之外（见 {@link SwatchStyle.thickness}）再加几样处理。
 * 都只改“怎么画”，不改纱线的走法；数值是凭观感调的，不是量出来的。
 */
export interface FabricLook {
  /** 丝光：顺着纱的方向反光，纱的走向不同，亮的地方就不同（0 为不加）。 */
  sheen: number;
  /** 布在衬底上投的影子有多深（0 到 1）。 */
  shadow: number;
  /** 布离衬底多高（模型单位）：影子按这个高度顺着光偏出去。 */
  lift: number;
  /** 纱线的不匀：粗细、位置、深浅各有一点随机的出入（0 为完全整齐）。 */
  uneven: number;
  /** 光的方向；省略时从左上方斜着照下来（与结构示意相同）。 */
  light?: Light;
  /**
   * 把一根纱当成多少根并排的细丝来算高光：每根细丝的朝向差一点，亮带碎成一丝一丝的；
   * 高光也分成两层，一层白的（丝的表面直接反光），一层带纱的颜色（光进到丝里再出来）。
   * 省略或 0 即不分丝，整根纱一条白的亮带。金线是金属箔，不分丝。
   */
  filaments?: number;
  /** 透光（0 到 1）：纱的边缘薄，透出底下的颜色；光穿过纱落到衬底上，影子带上纱的颜色。 */
  translucency?: number;
  /** 布面的起伏（模型单位，0 为平摊）：布不是绷平的，有几道很缓的鼓起，各处朝向不同，亮的地方也不同。 */
  drape?: number;
}

/** 由整数得到 [0, 1) 的伪随机数：同样的输入总得到同样的结果，画出来的布可以复现。 */
function hash(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/**
 * 附加纬画成扁带，与三维画面一致：金线表示片金，彩纬也压扁一点。
 * 返回 [竖向倍数, 横向倍数]。
 */
function ribbon(y: SwatchYarn): [number, number] {
  if (y.stream === 'through') return [0.45, 2.1];
  if (y.stream === 'patch') return [0.6, 1.9];
  return [1, 1];
}

/** 本色：真实的罗经纬多是同一种丝，这里统一画成丝色。 */
export const SILK = 0xebe2c8;

/** 标出花部时，花部的纱用的颜色：与三维画面里花部衬底同一色调，深一些。 */
export const FIGURE = 0xe2875f;

/** 一根纱的本色。 */
export function yarnColor(y: SwatchYarn, colors: SwatchColors, dye?: Dye): number {
  if (colors === 'coded') {
    if (y.kind === 'ground') return PALETTE.ground;
    if (y.kind === 'doup') return PALETTE.doup;
    return PALETTE.wefts[y.color ?? 'plain'];
  }
  if (y.kind === 'weft' && y.stream !== 'ground') return PALETTE.wefts[y.color ?? 'plain'];
  return colors === 'dyed' && dye ? dyeOf(y, dye) : SILK;
}

/** 纱的截面高与宽之比。 */
const FLAT = 0.6;
/** 丝光亮带的集中程度：越大，只有走向正好的那一小段纱才亮。 */
const SHEEN_POWER = 10;
/** 金线的亮带是丝纱的几倍；算这个倍数时，丝的光泽最多按 GOLD_SHEEN 计。 */
const GOLD_GLOSS = 3.5;
const GOLD_SHEEN = 0.22;
/** 高光亮过头时，超出的部分有多少化成白光（其余的丢掉）。 */
const OVERFLOW = 0.3;
/** 纤维纹的密度（每个半径内的弧度）。 */
const FIBERS = 30;

/** 分丝的高光：白的一层窄而亮，带颜色的一层宽而柔，两层各往一头偏一点（丝的表面有鳞片状的倾斜）。 */
const LOBE_WHITE = { shift: -0.1, power: 40, gain: 1.0 };
const LOBE_TINT = { shift: 0.14, power: 9, gain: 0.85 };
/** 各根细丝的朝向差多少（加在偏移上的随机量的幅度）。 */
const FILAMENT_SPREAD = 0.26;
/** 细丝绕着纱轴转：每走一个模型单位，丝在截面上挪过这么多根。 */
const FILAMENT_TWIST = 1.6;
/** 起伏的波长大约是这么多个模型单位。 */
const DRAPE_WAVE = 13;

/** 结构示意用的灯（x 向右，y 向下即沿经向往后，h 朝外），已归一化；像真布没指定光时也用它。 */
const DEFAULT_L = norm([-0.45, -0.55, 0.7]);

function norm(v: [number, number, number]): [number, number, number] {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** 由方位角、仰角得到指向光源的单位向量。 */
export function lightVector(light: Light): [number, number, number] {
  const az = (light.azimuth * Math.PI) / 180;
  const el = (Math.min(90, Math.max(5, light.elevation)) * Math.PI) / 180;
  return [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
}

/** {@link SwatchBuffer.under} 里表示“底下没有纱”的值。 */
const NONE = 0xffff;

/** 第一遍的结果：每个取样点上与光、颜色无关的几何量。 */
export interface SwatchBuffer {
  /** 输出的宽、高（像素）与每个方向的取样数。 */
  width: number;
  height: number;
  samples: number;
  /** 取样点上每个模型单位多少格。 */
  scale: number;
  /** 最上面一层是哪一段纱（下标指向 seg* 各表；−1 为衬底）。 */
  seg: Int32Array;
  /** 它底下压着的是哪根纱（{@link NONE} 为没有，底下就是衬底）。 */
  under: Uint16Array;
  /** 纱面的单位法线的两个平面分量（× 32767；朝外的分量恒为正，可由它们算出）。 */
  nx: Int16Array;
  ny: Int16Array;
  /** 在纱的横截面上偏哪一侧：−1 到 1（× 32767）。 */
  across: Int16Array;
  /** 在这一段纱上走了多远：0 到 255。 */
  along: Uint8Array;
  /** 纱轴的高低带来的明暗（0 到 255）：越低越暗。 */
  ao: Uint8Array;
  /** 各段属于哪根纱、起点是第几个节点（终点是下一个）、起点在纱上的里程和这一段的长度（模型单位）。 */
  segYarn: Int32Array;
  segNode: Int32Array;
  segStart: Float32Array;
  segLength: Float32Array;
  /** 各节点上纱的单位方向（压扁后的；前后两段的平均，所以沿着纱是连续变的）。 */
  nodeDir: Float32Array;
  /** 各根纱画出来的半径（取样格）。 */
  yarnRadius: Float32Array;
}

/**
 * 第一遍：求每个取样点落在哪段纱上。width、height 是输出像素数；布样左上角对齐 (0, 0)。
 * 结果只与纱的走法、粗细、取样数和“不匀”有关，与光、颜色无关。
 */
export function rasterizeGeometry(
  swatch: Swatch,
  width: number,
  height: number,
  style: SwatchStyle,
): SwatchBuffer {
  const ss = samplesPerAxis(width, height, style.samples ?? 1);
  const uneven = style.fabric?.uneven ?? 0;
  const W = width * ss;
  const Hh = height * ss;
  const scale = style.scale * ss;
  const th = style.thickness;
  const depth = new Float32Array(W * Hh).fill(-Infinity);
  const depthUnder = new Float32Array(W * Hh).fill(-Infinity);
  const buf: SwatchBuffer = {
    width,
    height,
    samples: ss,
    scale,
    seg: new Int32Array(W * Hh).fill(-1),
    under: new Uint16Array(W * Hh).fill(NONE),
    nx: new Int16Array(W * Hh),
    ny: new Int16Array(W * Hh),
    across: new Int16Array(W * Hh),
    along: new Uint8Array(W * Hh),
    ao: new Uint8Array(W * Hh),
    segYarn: new Int32Array(0),
    segNode: new Int32Array(0),
    segStart: new Float32Array(0),
    segLength: new Float32Array(0),
    nodeDir: new Float32Array(0),
    yarnRadius: new Float32Array(swatch.yarns.length),
  };
  const nSegs = swatch.yarns.reduce((n, y) => n + Math.max(0, y.points.length / 3 - 1), 0);
  const nNodes = swatch.yarns.reduce((n, y) => n + y.points.length / 3, 0);
  buf.segYarn = new Int32Array(nSegs);
  buf.segNode = new Int32Array(nSegs);
  buf.segStart = new Float32Array(nSegs);
  buf.segLength = new Float32Array(nSegs);
  buf.nodeDir = new Float32Array(nNodes * 3);
  const nodeDir = buf.nodeDir;
  let si = -1;
  let node = 0;

  swatch.yarns.forEach((y, yi) => {
    // 截面是椭圆：横向半径 R，竖向 R / k。先把高度放大 k 倍按圆来求交，再缩回去。
    const [fv, fh] = ribbon(y);
    // 不匀：每根纱粗细差一点，经纱左右、纬纱前后偏一点。
    const R = y.radius * th * scale * fh * (1 + uneven * 0.3 * (hash(yi * 3) - 0.5));
    buf.yarnRadius[yi] = R;
    const shift = uneven * 0.06 * (hash(yi * 3 + 1) - 0.5) * scale;
    const sx = y.kind === 'weft' ? 0 : shift;
    const sy = y.kind === 'weft' ? shift : 0;
    const k = fh / fv;
    const R2 = R * R;
    const p = y.points;
    let mileage = 0;
    const node0 = node;
    node += p.length / 3;
    for (let i = 0; i + 5 < p.length; i += 3) {
      si++;
      const na = (node0 + i / 3) * 3;
      const ax = (p[i] as number) * scale + sx;
      const ah = (p[i + 1] as number) * th * scale * k;
      const ay = (p[i + 2] as number) * scale + sy;
      const bx = (p[i + 3] as number) * scale + sx;
      const bh = (p[i + 4] as number) * th * scale * k;
      const by = (p[i + 5] as number) * scale + sy;
      const dx = bx - ax;
      const dy = by - ay;
      const dh = bh - ah;
      // 这一段的方向（压扁后的），第二遍算丝光用。
      const th_ = (dh / k) * FLAT;
      const tl = Math.hypot(dx, dy, th_) || 1;
      buf.segYarn[si] = yi;
      buf.segNode[si] = na / 3;
      // 这一段的方向记到两头的节点上，画完这根纱再归一化。
      for (let c = 0; c < 2; c++) {
        nodeDir[na + c * 3] = (nodeDir[na + c * 3] as number) + dx / tl;
        nodeDir[na + c * 3 + 1] = (nodeDir[na + c * 3 + 1] as number) + dy / tl;
        nodeDir[na + c * 3 + 2] = (nodeDir[na + c * 3 + 2] as number) + th_ / tl;
      }
      const run = Math.hypot(dx, dy) / scale;
      buf.segStart[si] = mileage;
      buf.segLength[si] = run;
      mileage += run;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - R));
      const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + R));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - R));
      const y1 = Math.min(Hh - 1, Math.ceil(Math.max(ay, by) + R));
      if (x0 > x1 || y0 > y1) continue;
      // 竖直向下看的光线与这一段圆柱（两端为球）求最高的交点。
      const L2 = dx * dx + dy * dy + dh * dh;
      const flat = dx * dx + dy * dy;
      // 纱在平面上的横向单位向量，用来定“偏哪一侧”。
      const fl = Math.sqrt(flat) || 1;
      const px_ = -dy / fl;
      const py_ = dx / fl;
      const a = L2 > 1e-9 ? flat / L2 : 0;
      for (let py = y0; py <= y1; py++) {
        const cy = py + 0.5;
        for (let px = x0; px <= x1; px++) {
          const cx = px + 0.5;
          const ex = cx - ax;
          const ey = cy - ay;
          const e2 = ex * ex + ey * ey;
          let best = -Infinity;
          let nx = 0;
          let ny = 0;
          let nh = 0;
          let hc = 0;
          let tt = 0;
          // 两端的球。
          if (e2 < R2) {
            const up = Math.sqrt(R2 - e2);
            best = ah + up;
            nx = ex;
            ny = ey;
            nh = up;
            hc = ah;
          }
          const fx = cx - bx;
          const fy = cy - by;
          const f2 = fx * fx + fy * fy;
          if (f2 < R2) {
            const up = Math.sqrt(R2 - f2);
            if (bh + up > best) {
              best = bh + up;
              nx = fx;
              ny = fy;
              nh = up;
              hc = bh;
              tt = 1;
            }
          }
          // 圆柱身：|u|² − (u·D)²/|D|² = R²，u = (ex, ey, s)，s 为相对 A 的高度。
          if (a > 1e-6) {
            const ed = ex * dx + ey * dy;
            const qb = (ed * dh) / L2;
            const qc = e2 - (ed * ed) / L2 - R2;
            const disc = qb * qb - a * qc;
            if (disc >= 0) {
              const s = (qb + Math.sqrt(disc)) / a;
              const t = (ed + s * dh) / L2;
              if (t >= 0 && t <= 1 && ah + s > best) {
                best = ah + s;
                nx = ex - t * dx;
                ny = ey - t * dy;
                nh = s - t * dh;
                hc = ah + t * dh;
                tt = t;
              }
            }
          }
          if (best === -Infinity) continue;
          best /= k;
          const o = py * W + px;
          const top = depth[o] as number;
          const was = buf.seg[o] as number;
          const topYarn = was < 0 ? -1 : (buf.segYarn[was] as number);
          if (best <= top) {
            // 没能排到最上面：看看是不是紧挨着最上面那根的下一层（同一根纱的不算）。
            if (best > (depthUnder[o] as number) && topYarn !== yi && yi < NONE) {
              depthUnder[o] = best;
              buf.under[o] = yi;
            }
            continue;
          }
          // 原来最上面的那根（若是别的纱）退到第二层。
          if (topYarn !== yi && topYarn !== -1 && topYarn < NONE) {
            depthUnder[o] = top;
            buf.under[o] = topYarn;
          }
          depth[o] = best;
          buf.seg[o] = si;
          hc /= k;
          nh *= k;
          // 丝纱是扁的：整块布沿高度压扁 FLAT 倍，法线随之变化（深度比较不受影响）。
          const across = (nx * px_ + ny * py_) / R;
          nh /= FLAT;
          const nl = Math.hypot(nx, ny, nh);
          buf.nx[o] = Math.round((nx / nl) * 32767);
          buf.ny[o] = Math.round((ny / nl) * 32767);
          buf.across[o] = Math.round(Math.max(-1, Math.min(1, across)) * 32767);
          buf.along[o] = Math.round(tt * 255);
          // 纱轴越低越暗：模型高度大约在 ±0.11 之间。
          buf.ao[o] = Math.round(255 * Math.min(1, Math.max(0, (hc / (th * scale) + 0.11) / 0.22)));
        }
      }
    }
    for (let q = node0 * 3; q < node * 3; q += 3) {
      const l =
        Math.hypot(nodeDir[q] as number, nodeDir[q + 1] as number, nodeDir[q + 2] as number) || 1;
      nodeDir[q] = (nodeDir[q] as number) / l;
      nodeDir[q + 1] = (nodeDir[q + 1] as number) / l;
      nodeDir[q + 2] = (nodeDir[q + 2] as number) / l;
    }
  });
  return buf;
}

/** 第二遍可以另外指定的事。 */
export interface ShadeOptions {
  /**
   * 草稿：每隔 step 个像素算一个，只看一个取样点，算出的颜色铺满这一小块（省略或 1 即照常画）。
   * 拖着光源走的时候用：快，但是糊的。
   */
  step?: number;
}

/** 第二遍：上色。返回 RGBA 数据（宽 width × 高 height，未预乘）。 */
export function shadeSwatch(
  swatch: Swatch,
  buf: SwatchBuffer,
  style: SwatchStyle,
  options: ShadeOptions = {},
): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, samples: ss, scale } = buf;
  const W = width * ss;
  const fab = style.fabric;
  const uneven = fab?.uneven ?? 0;
  const L = fab?.light ? lightVector(fab.light) : DEFAULT_L;
  // 半程向量（视线朝 +h）。
  const H = norm([L[0], L[1], L[2] + 1]);
  const nFil = Math.max(0, Math.round(fab?.filaments ?? 0));
  const transl = Math.min(1, Math.max(0, fab?.translucency ?? 0));
  const drape = fab?.drape ?? 0;
  const sheen = fab?.sheen ?? 0;

  const yarns = swatch.yarns;
  const colors = yarns.map((y) => yarnColor(y, style.colors, style.dye));
  // 不匀：每根纱深浅差一点。
  const tone = yarns.map((_, yi) => 1 + uneven * 0.16 * (hash(yi * 3 + 2) - 0.5));
  const gold = yarns.map((y) => y.color === 'gold');
  // 纱在画面上太细时纹路只会变成摩尔纹，就不画了。
  // 真布里纹路重一些：一根丝纱是许多根茧丝并成的，不是一根光滑的棍。
  const fiberAmp = yarns.map(
    (_, yi) =>
      (fab ? 0.11 : 0.05) * Math.min(1, Math.max(0, ((buf.yarnRadius[yi] as number) - 3) / 6)),
  );

  // 标出花部：逐个取样点查它落在花部还是地部（孔眼里的衬底不变色）。
  const figure = style.colors === 'figure' ? swatch.figure : null;

  // 高光的两层各自的强弱随夹角怎么变：先算成表，逐点查。
  const lobeWhite = lobeTable(LOBE_WHITE.power);
  const lobeTint = lobeTable(LOBE_TINT.power);

  // 影子：光从哪边来，影子就落在另一边，偏移 = 布离衬底的高度 × 光的水平分量 / 竖直分量。
  const tinted = transl > 0;
  const cover = fab && fab.shadow > 0 ? shadowCover(buf, colors, fab.lift, tinted) : null;
  const channels = tinted ? 4 : 1;
  const kx = (-L[0] / L[2]) * style.scale;
  const ky = (-L[1] / L[2]) * style.scale;
  const br = (style.backing >> 16) & 0xff;
  const bg = (style.backing >> 8) & 0xff;
  const bb = style.backing & 0xff;
  const out = new Uint8ClampedArray(width * height * 4);
  const step = Math.max(1, Math.round(options.step ?? 1));
  const first = step > 1 ? Math.floor(ss / 2) : 0;
  const last = step > 1 ? first + 1 : ss;
  const n = (last - first) * (last - first);
  const half = Math.floor(step / 2);
  for (let by = 0; by < height; by += step) {
    const py = Math.min(height - 1, by + half);
    for (let bx = 0; bx < width; bx += step) {
      const px = Math.min(width - 1, bx + half);
      const mx = (px + 0.5) / style.scale;
      const my = (py + 0.5) / style.scale;
      const wave = fab ? unevenLight(mx, my, uneven) : 1;
      // 起伏：这一处布面朝哪边歪。
      let gx = 0;
      let gy = 0;
      if (drape > 0) [gx, gy] = drapeSlope(mx, my, drape);
      const tilt = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      // 衬底在这一处被遮掉多少、透下来的光带什么颜色。
      let litR = wave;
      let litG = wave;
      let litB = wave;
      if (cover && fab) {
        // 布鼓起来的地方离衬底远，影子偏得多。
        const lift = fab.lift + (drape > 0 ? 0.5 * (drapeHeight(mx, my, drape) + drape) : 0);
        const xx = Math.min(width - 1, Math.max(0, px - Math.round(kx * lift)));
        const yy = Math.min(height - 1, Math.max(0, py - Math.round(ky * lift)));
        const q = (yy * width + xx) * channels;
        const cov = cover[q] as number;
        const dark = cov * fab.shadow;
        if (tinted && cov > 1e-6) {
          // 透光：穿过纱的光带着纱的颜色落下来，那个颜色的分量就遮得少一些。
          const through = (transl * 0.7) / cov;
          litR *= 1 - dark * (1 - through * (cover[q + 1] as number));
          litG *= 1 - dark * (1 - through * (cover[q + 2] as number));
          litB *= 1 - dark * (1 - through * (cover[q + 3] as number));
        } else {
          litR *= 1 - dark;
          litG *= 1 - dark;
          litB *= 1 - dark;
        }
      }
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = first; sy < last; sy++) {
        for (let sx = first; sx < last; sx++) {
          const k = (py * ss + sy) * W + px * ss + sx;
          const s = buf.seg[k] as number;
          if (s < 0) {
            r += br * litR;
            g += bg * litG;
            b += bb * litB;
            continue;
          }
          const yi = buf.segYarn[s] as number;
          let nx = (buf.nx[k] as number) / 32767;
          let ny = (buf.ny[k] as number) / 32767;
          let nh = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          const across = (buf.across[k] as number) / 32767;
          const ao = 0.62 + (0.38 * (buf.ao[k] as number)) / 255;
          // 纱在这一点的方向：两头节点上的方向按位置插出来（不必再归一化，相邻两段差得很小）。
          const q = (buf.segNode[s] as number) * 3;
          const w1 = (buf.along[k] as number) / 255;
          const w0 = 1 - w1;
          let tx = w0 * (buf.nodeDir[q] as number) + w1 * (buf.nodeDir[q + 3] as number);
          let ty = w0 * (buf.nodeDir[q + 1] as number) + w1 * (buf.nodeDir[q + 4] as number);
          let tz = w0 * (buf.nodeDir[q + 2] as number) + w1 * (buf.nodeDir[q + 5] as number);
          if (drape > 0) {
            // 把法线和纱的方向一起转到歪着的布面上。
            const n0 = nx;
            const n1 = ny;
            nx = (n0 - gx * nh) * tilt;
            ny = (n1 - gy * nh) * tilt;
            nh = (nh + gx * n0 + gy * n1) * tilt;
            const t0 = tx;
            const t1 = ty;
            tx = (t0 - gx * tz) * tilt;
            ty = (t1 - gy * tz) * tilt;
            tz = (tz + gx * t0 + gy * t1) * tilt;
          }
          const lam = Math.max(0, nx * L[0] + ny * L[1] + nh * L[2]);
          const phase = yi * 2.399;
          // 一根丝纱由许多根茧丝并成，顺着纱的方向有细细的纹路。
          const fiber =
            1 +
            (fiberAmp[yi] as number) *
              (Math.sin(across * FIBERS + phase) +
                (fab ? 0.6 * Math.sin(across * 11 + phase * 1.7) : 0));
          let c = colors[yi] as number;
          if (
            figure &&
            inFigure(figure, (px * ss + sx + 0.5) / scale, (py * ss + sy + 0.5) / scale)
          )
            c = FIGURE;
          const cr = (c >> 16) & 0xff;
          const cg = (c >> 8) & 0xff;
          const cb = c & 0xff;
          if (!fab) {
            // 结构示意：一盏灯，一个圆的高光点。
            const d = (0.45 + 0.6 * lam) * ao * fiber;
            const sh = Math.max(0, nx * H[0] + ny * H[1] + nh * H[2]);
            const sp = 0.32 * sh ** 28 * ao * 255;
            r += cr * d + sp;
            g += cg * d + sp;
            b += cb * d + sp;
            continue;
          }
          // 真布：光更柔（环境光多、明暗差小），一束茧丝并成的纱不像圆棍那样黑白分明。
          // 分了丝的纱高光强，底色就压暗一些，亮带才显得出来。金线是金属箔，不分丝。
          const split = nFil > 0 && !(gold[yi] as boolean);
          let d =
            (split ? 0.5 + 0.34 * lam : 0.66 + 0.36 * lam) *
            ao *
            fiber *
            (tone[yi] as number) *
            wave;
          // 分丝：这一点落在第几根细丝上（细丝绕着纱轴慢慢转）。细丝之间有一点明暗差。
          let f = 0;
          if (split) {
            const mile = (buf.segStart[s] as number) + w1 * (buf.segLength[s] as number);
            f = Math.floor((across * 0.5 + 0.5) * nFil + mile * FILAMENT_TWIST);
            d *= 1 + 0.1 * (hash(yi * 7919 + f * 2) - 0.5);
          }
          // 高光顺着纱铺开成一条亮带（纱边上淡下去），不再是一个圆点。
          const tH = tx * H[0] + ty * H[1] + tz * H[2];
          const edge = nh * nh * ao;
          let white = 0;
          let tint = 0;
          if (sheen > 0) {
            if (split) {
              // 每根细丝的朝向差一点，亮带就碎成一丝一丝的。
              const j1 = hash(yi * 7919 + f * 2 + 1) - 0.5;
              const j2 = hash(yi * 7919 + f * 2 + 2) - 0.5;
              const nH = nx * H[0] + ny * H[1] + nh * H[2];
              const s1 = LOBE_WHITE.shift + FILAMENT_SPREAD * j1;
              const s2 = LOBE_TINT.shift + FILAMENT_SPREAD * j2;
              const c1 = (tH + s1 * nH) / Math.sqrt(1 + s1 * s1);
              const c2 = (tH + s2 * nH) / Math.sqrt(1 + s2 * s2);
              white = sheen * LOBE_WHITE.gain * lobe(lobeWhite, c1) * edge;
              tint = sheen * LOBE_TINT.gain * lobe(lobeTint, c2) * edge;
            } else {
              const band = (1 - tH * tH) ** SHEEN_POWER * edge;
              if (gold[yi] as boolean) {
                // 片金是金属的：亮带比丝纱强得多，而且大半带着金属自己的颜色。
                // 它不跟着丝的光泽一起加强：金属箔本来就亮，再强就成一片白了。
                const g = Math.min(sheen, GOLD_SHEEN) * GOLD_GLOSS * band;
                tint = 0.8 * g;
                white = 0.2 * g;
              } else white = sheen * band;
            }
          }
          let yr = cr * (d + tint * 1.25) + white * 255;
          let yg = cg * (d + tint * 1.25) + white * 255;
          let yb = cb * (d + tint * 1.25) + white * 255;
          // 亮过头时不让各个分量各自截断（那样金色会变成柠檬黄）：先按比例压回去，保住色相，
          // 超出的部分再匀一些给三个分量，往白里靠。
          const peak = Math.max(yr, yg, yb);
          if (peak > 255) {
            const k = 255 / peak;
            const over = (peak - 255) * OVERFLOW;
            yr = yr * k + over;
            yg = yg * k + over;
            yb = yb * k + over;
          }
          if (transl > 0 && !(gold[yi] as boolean)) {
            // 透光：纱的边缘薄，透出底下那一层（另一根纱，或衬底）的颜色，并染上这根纱自己的颜色。
            const thin = transl * across * across * across * across;
            const u = buf.under[k] as number;
            let ur = br * litR;
            let ug = bg * litG;
            let ub = bb * litB;
            if (u !== NONE) {
              const uc = colors[u] as number;
              const dim = 0.7 * (tone[u] as number) * wave;
              ur = ((uc >> 16) & 0xff) * dim;
              ug = ((uc >> 8) & 0xff) * dim;
              ub = (uc & 0xff) * dim;
            }
            yr += thin * ((ur * (128 + cr / 2)) / 255 - yr);
            yg += thin * ((ug * (128 + cg / 2)) / 255 - yg);
            yb += thin * ((ub * (128 + cb / 2)) / 255 - yb);
          }
          r += yr;
          g += yg;
          b += yb;
        }
      }
      r /= n;
      g /= n;
      b /= n;
      const y1 = Math.min(height, by + step);
      const x1 = Math.min(width, bx + step);
      for (let y = by; y < y1; y++) {
        for (let x = bx; x < x1; x++) {
          const o = (y * width + x) * 4;
          out[o] = r;
          out[o + 1] = g;
          out[o + 2] = b;
          out[o + 3] = 255;
        }
      }
    }
  }
  return out;
}

/**
 * 把布样画成像素（两遍连着做）。返回 RGBA 数据（宽 width × 高 height，未预乘）。
 * width、height 是输出像素数；布样左上角对齐 (0, 0)。
 */
export function rasterizeSwatch(
  swatch: Swatch,
  width: number,
  height: number,
  style: SwatchStyle,
): Uint8ClampedArray<ArrayBuffer> {
  return shadeSwatch(swatch, rasterizeGeometry(swatch, width, height, style), style);
}

const LOBE_STEPS = 1024;

/** (1 − c²) 的 power 次方，按 c² 从 0 到 1 列成表。 */
function lobeTable(power: number): Float32Array {
  const t = new Float32Array(LOBE_STEPS + 1);
  for (let i = 0; i <= LOBE_STEPS; i++) t[i] = (1 - i / LOBE_STEPS) ** power;
  return t;
}

function lobe(table: Float32Array, c: number): number {
  const c2 = c * c;
  return c2 >= 1 ? 0 : (table[Math.round(c2 * LOBE_STEPS)] as number);
}

/**
 * 布面不会绝对平整，光也不会绝对均匀：给整幅画面加一层很缓的明暗起伏（几个花样循环才变一次）。
 * x、y 是模型单位，所以换分辨率不会变样。
 */
function unevenLight(x: number, y: number, amount: number): number {
  const a = Math.sin(x * 0.19 + 1.3) * Math.sin(y * 0.23 + 0.4);
  const b = Math.sin(x * 0.071 - y * 0.053 + 2.1);
  return 1 + amount * (0.025 * a + 0.02 * b);
}

const DRAPE_K = (2 * Math.PI) / DRAPE_WAVE;
/** 褶的走向：大致顺着经向，略斜一点。u 横过褶，v 顺着褶。 */
const DRAPE_UX = Math.cos(0.3);
const DRAPE_UY = Math.sin(0.3);

/** 起伏的相位和它对 x、y 的导数：一道道平行的缓褶，顺着褶的方向慢慢摆动，另叠一道更缓的横向起伏。 */
function drapePhase(x: number, y: number): [number, number, number, number] {
  const u = DRAPE_UX * x + DRAPE_UY * y;
  const v = -DRAPE_UY * x + DRAPE_UX * y;
  const sway = 0.37 * DRAPE_K * v + 0.7;
  const a = DRAPE_K * u + 1.2 * Math.sin(sway) + 0.9;
  // a 对 u、v 的导数。
  const av = 1.2 * Math.cos(sway) * 0.37 * DRAPE_K;
  const b = 0.45 * DRAPE_K * v + 2.3;
  return [a, DRAPE_K, av, b];
}

/**
 * 布面的起伏（写定的形状，不是算出来的褶皱）。返回 (x, y) 处的高度（−amount 到 amount 之间）。
 */
export function drapeHeight(x: number, y: number, amount: number): number {
  const [a, , , b] = drapePhase(x, y);
  return amount * (0.8 * Math.sin(a) + 0.2 * Math.sin(b));
}

/** 起伏在 (x, y) 处的坡度（高度对 x、y 的导数）。 */
export function drapeSlope(x: number, y: number, amount: number): [number, number] {
  const [a, au, av, b] = drapePhase(x, y);
  const hu = 0.8 * Math.cos(a) * au;
  const hv = 0.8 * Math.cos(a) * av + 0.2 * Math.cos(b) * 0.45 * DRAPE_K;
  return [amount * (hu * DRAPE_UX - hv * DRAPE_UY), amount * (hu * DRAPE_UY + hv * DRAPE_UX)];
}

/** 影子用的底稿只和几何、颜色有关，换光的方向不用重算：按第一遍的结果记着最近的一份。 */
const covers = new WeakMap<SwatchBuffer, { key: string; cover: Float32Array }>();

/**
 * 影子的底稿：每个输出像素里“有纱”的取样点占多少，抹开之后的值（影子本来就是糊的）。
 * tinted 时每个像素另有三个数：这些纱的颜色（按占的多少加权，也抹开了），算透过纱的光带什么颜色用。
 */
function shadowCover(
  buf: SwatchBuffer,
  colors: number[],
  lift: number,
  tinted: boolean,
): Float32Array {
  const { width, height, samples: ss } = buf;
  const W = width * ss;
  const r = Math.max(1, Math.round(((lift * buf.scale) / ss) * 0.6));
  let sum = 0;
  if (tinted)
    for (let i = 0; i < colors.length; i++) sum = (Math.imul(sum, 31) + (colors[i] as number)) | 0;
  const key = `${tinted ? sum : 'plain'}:${r}`;
  const kept = covers.get(buf);
  if (kept?.key === key) return kept.cover;
  const channels = tinted ? 4 : 1;
  const cover = new Float32Array(width * height * channels);
  const per = 1 / (ss * ss);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const o = (py * width + px) * channels;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const s = buf.seg[(py * ss + sy) * W + px * ss + sx] as number;
          if (s < 0) continue;
          cover[o] = (cover[o] as number) + per;
          if (tinted) {
            const c = colors[buf.segYarn[s] as number] as number;
            cover[o + 1] = (cover[o + 1] as number) + (per * ((c >> 16) & 0xff)) / 255;
            cover[o + 2] = (cover[o + 2] as number) + (per * ((c >> 8) & 0xff)) / 255;
            cover[o + 3] = (cover[o + 3] as number) + (per * (c & 0xff)) / 255;
          }
        }
      }
    }
  }
  // 横竖各抹一遍（滑动窗口求平均），边缘取最近的值。
  const tmp = new Float32Array(width * height * channels);
  const n = 2 * r + 1;
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < height; y++) {
      let acc = 0;
      for (let d = -r; d <= r; d++)
        acc += cover[(y * width + Math.min(width - 1, Math.max(0, d))) * channels + c] as number;
      for (let x = 0; x < width; x++) {
        tmp[(y * width + x) * channels + c] = acc / n;
        acc +=
          (cover[(y * width + Math.min(width - 1, x + r + 1)) * channels + c] as number) -
          (cover[(y * width + Math.max(0, x - r)) * channels + c] as number);
      }
    }
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let d = -r; d <= r; d++)
        acc += tmp[(Math.min(height - 1, Math.max(0, d)) * width + x) * channels + c] as number;
      for (let y = 0; y < height; y++) {
        cover[(y * width + x) * channels + c] = acc / n;
        acc +=
          (tmp[(Math.min(height - 1, y + r + 1) * width + x) * channels + c] as number) -
          (tmp[(Math.max(0, y - r) * width + x) * channels + c] as number);
      }
    }
  }
  covers.set(buf, { key, cover });
  return cover;
}
