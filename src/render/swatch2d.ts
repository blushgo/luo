import { inFigure } from '../core';
import type { Swatch, SwatchYarn } from '../core';
import { PALETTE } from './palette';

/**
 * 布样的画法：在 CPU 上逐像素画（不依赖 WebGL）。
 *
 * 每根纱是一串短圆柱段。对每个像素求它落在哪段纱上、纱面在那里有多高，
 * 只留最高的那一层（深度缓冲），所以经纬交叠、绞经从地经下穿过都是按真实高度遮挡的。
 * 纱面的法线由像素到纱轴的距离算出，用一盏斜上方的灯打光，再加一点丝的高光；
 * 纱越低越暗一些，孔眼里露出衬底。
 */

export type SwatchColors = 'natural' | 'coded' | 'figure';

export interface SwatchStyle {
  /** 每个模型单位多少像素。 */
  scale: number;
  /** 纱线粗细相对模型的倍数（高度同比例放大，几何关系不变）。 */
  thickness: number;
  /**
   * 本色（经纬同为丝色，只有附加纬保留颜色）、标色（与三维画面一致），
   * 或标出花部（本色之上，把落在花部的纱换一种颜色；组织没有花地之分时与本色相同）。
   */
  colors: SwatchColors;
  /** 衬底颜色（0xRRGGBB）：孔眼里露出来的就是它。 */
  backing: number;
  /** 每个像素在每个方向上取几个样（1 或 2）：远看时纱线细，取 2 样边缘不起锯齿。 */
  samples?: number;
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
export function yarnColor(y: SwatchYarn, colors: SwatchColors): number {
  if (colors === 'coded') {
    if (y.kind === 'ground') return PALETTE.ground;
    if (y.kind === 'doup') return PALETTE.doup;
    return PALETTE.wefts[y.color ?? 'plain'];
  }
  if (y.kind === 'weft' && y.stream !== 'ground') return PALETTE.wefts[y.color ?? 'plain'];
  return SILK;
}

/** 纱的截面高与宽之比。 */
const FLAT = 0.6;
/** 纤维纹的密度（每个半径内的弧度）。 */
const FIBERS = 30;

// 灯的方向（x 向右，y 向下即沿经向往后，h 朝外），已归一化。
const L = norm([-0.45, -0.55, 0.7]);
// 半程向量（视线朝 +h）。
const H = norm([L[0], L[1], L[2] + 1]);

function norm(v: [number, number, number]): [number, number, number] {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/**
 * 把布样画成像素。返回 RGBA 数据（宽 width × 高 height，未预乘）。
 * width、height 是输出像素数；布样左上角对齐 (0, 0)。
 */
export function rasterizeSwatch(
  swatch: Swatch,
  width: number,
  height: number,
  style: SwatchStyle,
): Uint8ClampedArray<ArrayBuffer> {
  const ss = Math.max(1, Math.min(2, Math.round(style.samples ?? 1)));
  const W = width * ss;
  const Hh = height * ss;
  const scale = style.scale * ss;
  const th = style.thickness;
  const depth = new Float32Array(W * Hh).fill(-Infinity);
  // 每个像素：哪根纱（-1 为衬底）与光照系数，最后统一上色。
  const yarnOf = new Int32Array(W * Hh).fill(-1);
  const diffuse = new Float32Array(W * Hh);
  const spec = new Float32Array(W * Hh);

  swatch.yarns.forEach((y, yi) => {
    // 截面是椭圆：横向半径 R，竖向 R / k。先把高度放大 k 倍按圆来求交，再缩回去。
    const [fv, fh] = ribbon(y);
    const R = y.radius * th * scale * fh;
    const k = fh / fv;
    const R2 = R * R;
    const p = y.points;
    const phase = yi * 2.399;
    // 纱在画面上太细时纹路只会变成摩尔纹，就不画了。
    const fiberAmp = 0.05 * Math.min(1, Math.max(0, (R - 3) / 6));
    for (let i = 0; i + 5 < p.length; i += 3) {
      const ax = (p[i] as number) * scale;
      const ah = (p[i + 1] as number) * th * scale * k;
      const ay = (p[i + 2] as number) * scale;
      const bx = (p[i + 3] as number) * scale;
      const bh = (p[i + 4] as number) * th * scale * k;
      const by = (p[i + 5] as number) * scale;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - R));
      const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + R));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - R));
      const y1 = Math.min(Hh - 1, Math.ceil(Math.max(ay, by) + R));
      if (x0 > x1 || y0 > y1) continue;
      // 竖直向下看的光线与这一段圆柱（两端为球）求最高的交点。
      const dx = bx - ax;
      const dy = by - ay;
      const dh = bh - ah;
      const L2 = dx * dx + dy * dy + dh * dh;
      const flat = dx * dx + dy * dy;
      // 纱在平面上的横向单位向量，用来画纤维纹。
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
              }
            }
          }
          if (best === -Infinity) continue;
          best /= k;
          hc /= k;
          nh *= k;
          const o = py * W + px;
          if (best <= (depth[o] as number)) continue;
          depth[o] = best;
          yarnOf[o] = yi;
          // 丝纱是扁的：整块布沿高度压扁 FLAT 倍，法线随之变化（深度比较不受影响）。
          const across = (nx * px_ + ny * py_) / R;
          nh /= FLAT;
          const nl = Math.hypot(nx, ny, nh);
          nx /= nl;
          ny /= nl;
          nh /= nl;
          const lam = Math.max(0, nx * L[0] + ny * L[1] + nh * L[2]);
          // 纱轴越低越暗：模型高度大约在 ±0.11 之间。
          const ao = 0.62 + 0.38 * Math.min(1, Math.max(0, (hc / (th * scale) + 0.11) / 0.22));
          // 一根丝纱由许多根茧丝并成，顺着纱的方向有细细的纹路。
          const fiber = 1 + fiberAmp * Math.sin(across * FIBERS + phase);
          diffuse[o] = (0.45 + 0.6 * lam) * ao * fiber;
          const sh = Math.max(0, nx * H[0] + ny * H[1] + nh * H[2]);
          spec[o] = 0.32 * sh ** 28 * ao;
        }
      }
    }
  });

  // 上色，再按取样数合并。
  const colors = swatch.yarns.map((y) => yarnColor(y, style.colors));
  // 标出花部：逐个取样点查它落在花部还是地部（孔眼里的衬底不变色）。
  let mark: Uint8Array | null = null;
  if (style.colors === 'figure' && swatch.figure) {
    mark = new Uint8Array(W * Hh);
    for (let py = 0; py < Hh; py++) {
      for (let px = 0; px < W; px++) {
        if (inFigure(swatch.figure, (px + 0.5) / scale, (py + 0.5) / scale)) mark[py * W + px] = 1;
      }
    }
  }
  const br = (style.backing >> 16) & 0xff;
  const bg = (style.backing >> 8) & 0xff;
  const bb = style.backing & 0xff;
  const out = new Uint8ClampedArray(width * height * 4);
  const n = ss * ss;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const k = (py * ss + sy) * W + px * ss + sx;
          const yi = yarnOf[k] as number;
          if (yi < 0) {
            r += br;
            g += bg;
            b += bb;
            continue;
          }
          const c = mark?.[k] === 1 ? FIGURE : (colors[yi] as number);
          const d = diffuse[k] as number;
          const s = (spec[k] as number) * 255;
          r += ((c >> 16) & 0xff) * d + s;
          g += ((c >> 8) & 0xff) * d + s;
          b += (c & 0xff) * d + s;
        }
      }
      const o = (py * width + px) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return out;
}
