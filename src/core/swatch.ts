import { DIM } from './dims';
import { clothCenterline, gapOf, rowOffset } from './frame';
import { mod } from './math';
import type { LoomModel, Transition, WeftColor } from './types';

/**
 * 布样：把织机模型布面那一段的走法横向铺开几个循环、纵向织几个循环，
 * 得到一块平摊的布上每根纱的中心线。只用模型已有的几何（与动画里的布面是同一套曲线），
 * 不涉及受力和变形（受力后的位置另见 relax.ts）。坐标：x 沿纬向向右，z 沿经向向下（越往下越晚织），y 为高度（布面朝上为正）。
 */
export interface Swatch {
  /** 布样的宽（x 范围 [0, width]）。 */
  width: number;
  /** 布样的长（z 范围 [0, length]）。 */
  length: number;
  /** 横向一个循环的宽度。 */
  tile: number;
  yarns: SwatchYarn[];
  /** 花部在布样上的位置；组织没有花地之分时为 null。 */
  figure: SwatchFigure | null;
}

/**
 * 花部在布样上占哪些地方：横向按绞组分格，纵向按梭分格，一格一格查花样。
 * 只用来在布样上把花部标出来，不影响纱线的走法。
 */
export interface SwatchFigure {
  /** 第 0 个绞组那一格的左缘（x）。 */
  left: number;
  /** 一个绞组占的宽度。 */
  pitch: number;
  /** 各梭那一格的下缘（z），依次递增：第 k 梭占 (rowEnds[k − 1], rowEnds[k]]。 */
  rowEnds: Float32Array;
  /** cells[r][g]：纵向一个循环里第 r 梭、横向一个循环里第 g 个绞组是否花部。 */
  cells: boolean[][];
}

/** 布样上的点 (x, z) 是否落在花部。 */
export function inFigure(f: SwatchFigure, x: number, z: number): boolean {
  const { rowEnds, cells } = f;
  // 二分找第一个下缘不小于 z 的梭。
  let lo = 0;
  let hi = rowEnds.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((rowEnds[mid] as number) < z) lo = mid + 1;
    else hi = mid;
  }
  const row = cells[mod(lo, cells.length)];
  if (!row) return false;
  return row[mod(Math.floor((x - f.left) / f.pitch), row.length)] === true;
}

/** 布样里的一根纱（或一段纬纱）。 */
export interface SwatchYarn {
  kind: 'ground' | 'doup' | 'weft';
  /** 纬纱的颜色；经纱为 null。 */
  color: WeftColor | null;
  /** 纬纱属于哪种纱：地纬、通梭附加纬、挖梭附加纬；经纱为 null。 */
  stream: 'ground' | 'through' | 'patch' | null;
  /**
   * 排在第几：经纱是横向第几个绞组（同一组的绞经、地经编号相同，跨循环接着往下编，可以为负），
   * 纬纱是第几梭。色织时按它决定这根纱染哪种颜色。
   */
  lane: number;
  /** 模型里的半径。 */
  radius: number;
  /** 依次为 x、y、z。 */
  points: Float32Array;
}

/** 横向循环：宽度，以及一个循环里保留哪些经线（去掉与下一个循环重合的那根）。 */
export function swatchTile(model: LoomModel): { width: number; ends: number[] } {
  const { groups } = model.weave;
  const xs = groups.map((g) => model.ends[g.doup]?.x ?? 0);
  const d = xs.slice(1).map((x, i) => x - (xs[i] as number));
  // 组距的最小周期 k（直罗是三组一循环，其余每组相同）。
  let k = 1;
  while (
    k < d.length &&
    d.some((v, i) => i + k < d.length && Math.abs(v - (d[i + k] as number)) > 1e-6)
  )
    k++;
  const missing = d.length >= k ? (d[d.length - k] as number) : 0;
  const width = (xs[xs.length - 1] as number) - (xs[0] as number) + missing;
  const x0 = Math.min(...model.ends.map((e) => e.x));
  const ends = model.ends.flatMap((e, i) => (e.x < x0 + width - 1e-6 ? [i] : []));
  return { width, ends };
}

const WARP_SAMPLES_PLAIN = 3;
const WARP_SAMPLES_TWIST = 10;

/**
 * 生成一块宽 width、长 length 的布样（模型单位）。
 * 布样左上角是一个横向循环的左缘、第 0 梭；纱线伸出边界一点，便于裁切。
 */
export function buildSwatch(model: LoomModel, width: number, length: number): Swatch {
  const tile = swatchTile(model);
  // 一个循环的左缘：经线占的范围两侧平分循环里剩下的空隙。
  const lo = Math.min(...tile.ends.map((i) => model.ends[i]?.slots[0] ?? 0));
  const x0 = lo - (tile.width - spanOf(model, tile.ends)) / 2;
  // 第 n 个循环平移到 n × 循环宽；左右各多铺一个，纱线伸出边界后由渲染裁切。
  const nTiles = Math.ceil(width / tile.width);
  const shifts = Array.from({ length: nTiles + 2 }, (_, n) => (n - 1) * tile.width - x0);

  // 纵向：第 0 梭在 z = 0；织到超出 length 一梭为止。
  const rows: number[] = [];
  for (let k = 0; ; k++) {
    const z = rowOffset(model, k);
    rows.push(z);
    if (z > length) break;
  }
  const nRows = rows.length;
  const yarns: SwatchYarn[] = [];
  const groupOf = groupIndex(model);
  const nGroups = model.weave.groups.length;

  // —— 经纱 ——
  for (const [n, shift] of shifts.entries()) {
    for (const i of tile.ends) {
      const e = model.ends[i];
      if (!e) continue;
      const x = e.x + shift;
      if (x < -1 || x > width + 1) continue;
      const pts: number[] = [];
      for (let k = 0; k < nRows - 1; k++) {
        const tr = (model.trans[mod(k, model.period)] as Transition[])[i] as Transition;
        const gap = gapOf(model, k + 1);
        const n = tr.mid === 0 ? WARP_SAMPLES_PLAIN : WARP_SAMPLES_TWIST;
        for (let t = 0; t < n; t++) {
          const dz = (gap * t) / n;
          const [cx, cy] = clothCenterline(tr, dz, gap);
          pts.push(cx + shift, cy, (rows[k] as number) + dz);
        }
      }
      const last = (model.trans[mod(nRows - 1, model.period)] as Transition[])[i] as Transition;
      pts.push(last.x0 + shift, last.y0, rows[nRows - 1] as number);
      yarns.push({
        kind: e.kind,
        color: null,
        stream: null,
        // shifts 的第 0 项是左边多铺的那个循环（第 −1 个）。
        lane: (n - 1) * nGroups + (groupOf[i] ?? 0),
        radius: e.radius,
        points: Float32Array.from(pts),
      });
    }
  }

  // —— 纬纱 ——
  for (let k = 0; k < nRows; k++) {
    const r = mod(k, model.period);
    const tr = model.trans[r] as Transition[];
    // 这一梭各经线的位置与上下：经线在上，纬线就往下让。
    const marks: [number, number][] = [];
    for (const shift of shifts) {
      for (const i of tile.ends) {
        const t = tr[i] as Transition;
        marks.push([t.x0 + shift, t.y0 > 0 ? -DIM.weftWave : DIM.weftWave]);
      }
    }
    marks.sort((a, b) => a[0] - b[0]);
    for (const seg of model.segs[r] ?? []) {
      const stream = model.streams[seg.stream];
      if (!stream) continue;
      const spans: [number, number][] =
        stream.kind === 'patch'
          ? shifts.map((s) => [
              (model.weftX[seg.i0] as number) + s,
              (model.weftX[seg.i1] as number) + s,
            ])
          : [[-0.5, width + 0.5]];
      for (const [a, b] of spans) {
        if (b < -0.5 || a > width + 0.5) continue;
        const pts = weftLine(marks, a, b, rows[k] as number);
        if (pts.length < 6) continue;
        yarns.push({
          kind: 'weft',
          color: stream.color,
          stream: stream.kind,
          lane: k,
          radius: DIM.rWeft,
          points: pts,
        });
      }
    }
  }
  return { width, length, tile: tile.width, yarns, figure: figureOf(model, tile.width, -x0, rows) };
}

/** 花部的分格：绞组等距时，一格的中心是这个绞组几根经线的正中；各梭的分界取相邻两梭的中点。 */
function figureOf(
  model: LoomModel,
  tileWidth: number,
  shift: number,
  rows: number[],
): SwatchFigure | null {
  const { motif, groups } = model.weave;
  const first = groups[0];
  if (!motif || !first) return null;
  const xs = [first.doup, ...first.grounds].map((i) => model.ends[i]?.x ?? 0);
  const center = xs.reduce((s, x) => s + x, 0) / xs.length;
  const pitch = tileWidth / groups.length;
  const rowEnds = Float32Array.from(rows, (z, k) => {
    const next = rows[k + 1];
    return next === undefined ? z + gapOf(model, k + 1) / 2 : (z + next) / 2;
  });
  return { left: center + shift - pitch / 2, pitch, rowEnds, cells: motif };
}

/** 每根经线属于第几个绞组；不属于任何一组的（收边的地经）归到离它最近的那一组。 */
export function groupIndex(model: LoomModel): number[] {
  const out: number[] = new Array<number>(model.ends.length).fill(-1);
  model.weave.groups.forEach((g, k) => {
    for (const i of [g.doup, ...g.grounds]) out[i] = k;
  });
  const xs = model.weave.groups.map((g) => model.ends[g.doup]?.x ?? 0);
  model.ends.forEach((e, i) => {
    if (out[i] !== -1) return;
    let best = 0;
    xs.forEach((x, k) => {
      if (Math.abs(x - e.x) < Math.abs((xs[best] as number) - e.x)) best = k;
    });
    out[i] = best;
  });
  return out;
}

/** 一个循环里经线占的宽度（最左到最右，含绞经的左右位）。 */
function spanOf(model: LoomModel, ends: number[]): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const i of ends) {
    const e = model.ends[i];
    if (!e) continue;
    lo = Math.min(lo, e.slots[0]);
    hi = Math.max(hi, e.slots[2]);
  }
  return hi - lo;
}

/** 一段纬纱：在 [a, b] 里经过各经线处取经线让出的高度，经线之间取中点。 */
function weftLine(marks: [number, number][], a: number, b: number, z: number): Float32Array {
  const inside = marks.filter(([x]) => x >= a && x <= b);
  const pts: number[] = [a, 0, z];
  inside.forEach(([x, y], i) => {
    const prev = inside[i - 1];
    if (prev) pts.push((prev[0] + x) / 2, (prev[1] + y) / 2, z);
    pts.push(x, y, z);
  });
  pts.push(b, 0, z);
  return Float32Array.from(pts);
}
