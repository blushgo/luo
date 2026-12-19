import { DIM } from './dims';
import { clothCenterline, gapOf, rowOffset } from './frame';
import { mod } from './math';
import { groupIndex, swatchTile } from './swatch';
import type { SwatchYarn } from './swatch';
import type { LoomModel, Transition } from './types';

/**
 * 纱线受力后的松弛：一个简化的准静态模拟。
 *
 * 取布的一个循环单元（横向一个循环 × 纵向一个循环，四边首尾相接），把每根纱的中心线离散成一串节点，
 * 从动画里那套理想的走法出发，反复做三件事直到大致不动：
 *   1. 张力：每个节点往前后两个邻点的中点靠（纱想变短、变直）；
 *   2. 抗弯：再按四阶差分把折角抹圆（纱有一点硬）；
 *   3. 不穿透：任何两根纱的中心线距离小于半径之和，就沿最近点的连线把它们等量推开。
 * 另有一根很弱的“记忆”弹簧把节点拉向原位，代表摩擦和筘的定位，免得整根纱顺着别的纱滑走。
 *
 * 这不是织物力学的精确解：没有摩擦、没有纱的压扁和伸长，张力的比例、抗弯的大小都是设定值，
 * 只为得到“经纬互相让位、绞经缠紧地经、孔被撑圆”这类定性的变形。算法是定死的，同样的输入结果相同。
 */

/** 循环单元里的一根纱。 */
export interface CellYarn {
  kind: SwatchYarn['kind'];
  color: SwatchYarn['color'];
  stream: SwatchYarn['stream'];
  /** 经纱：循环内第几个绞组；纬纱：循环内第几梭。 */
  index: number;
  radius: number;
  /**
   * 沿哪个方向首尾相接：经纱沿 z（走完一个纵向循环回到起点），通幅的纬纱沿 x；
   * 挖梭的一段纬纱两头不相接，为 null（两端的横向位置固定）。
   */
  wrap: 'x' | 'z' | null;
  /** 节点坐标，依次为 x、y、z；首尾相接的纱不重复存起点。 */
  points: Float32Array;
}

/** 布的一个循环单元：x 范围 [0, width)，z 范围 [0, length)，与布样（buildSwatch）同一套坐标。 */
export interface ClothCell {
  width: number;
  length: number;
  /** 横向一个循环里有几个绞组，纵向一个循环里有几梭（给纱编号用）。 */
  groups: number;
  picks: number;
  /** 节点间距的标称值。 */
  spacing: number;
  yarns: CellYarn[];
}

/** 张力：地经、绞经、纬纱各自每一步往邻点中点靠的比例。 */
export interface Tension {
  ground: number;
  doup: number;
  weft: number;
}

/** 松弛的设定。都是无量纲的“每一步走多少”，不是量出来的物理量。 */
export interface RelaxOptions {
  /** 纱线粗细相对模型的倍数：与画的时候一致，接触才对得上。 */
  thickness: number;
  /** 迭代多少步。 */
  iterations?: number;
  /** 张力：地经、绞经、纬纱各自往邻点中点靠的比例。绞经另有经轴和松经，设得松一些。 */
  tension?: Tension;
  /** 抗弯的比例。 */
  bending?: number;
  /** 拉回原位的比例。 */
  memory?: number;
  /** 惯性：每一步带上上一步位移的多大比例。只影响多快走到平衡，不影响平衡在哪。 */
  momentum?: number;
}

export const RELAX_DEFAULTS = {
  iterations: 60,
  tension: { ground: 0.3, doup: 0.18, weft: 0.22 },
  bending: 0.02,
  memory: 0.004,
  momentum: 0.8,
} as const;

/** 松紧可以调几档：往松、往紧各这么多档，0 是设定值。 */
export const TENSION_STEPS = 4;
/** 最松是设定值的几成；最紧时经线、纬线各是设定值的几倍（再紧，每一步走得太猛，停不稳）。 */
const SLACK = 0.5;
const TAUT = { warp: 1.3, weft: 1.6 };

/** 松紧的档位（−TENSION_STEPS … TENSION_STEPS 的整数，超出的按两头算）换成张力。经线的两种纱一起调。 */
export function tensionAt(warp: number, weft: number): Tension {
  const k = (level: number, taut: number): number => {
    const v = Math.max(-1, Math.min(1, level / TENSION_STEPS));
    return v < 0 ? 1 + v * (1 - SLACK) : 1 + v * (taut - 1);
  };
  const d = RELAX_DEFAULTS.tension;
  return {
    ground: d.ground * k(warp, TAUT.warp),
    doup: d.doup * k(warp, TAUT.warp),
    weft: d.weft * k(weft, TAUT.weft),
  };
}

/** 节点间距（模型单位）：一般取细的；循环单元很大时放粗，节点总数不超过 NODE_BUDGET 太多。 */
const DS_FINE = 0.06;
const DS_COARSE = 0.09;
const NODE_BUDGET = 30000;
/** 找近邻时多留的余量：两次重建近邻表之间，纱不会走出这么远。 */
const MARGIN = 0.05;
/** 最后几步不带惯性，让它停稳。 */
const SETTLE = 12;

/** 这块循环单元用多大的节点间距：纱的总长 ÷ 间距 ≈ 节点数。 */
function spacingOf(model: LoomModel, tile: { width: number; ends: number[] }): number {
  const wefts = model.segs.reduce((n, row) => n + row.length, 0);
  const total = tile.ends.length * model.periodLength + wefts * tile.width;
  return Math.min(DS_COARSE, Math.max(DS_FINE, total / NODE_BUDGET));
}

/** 从织机模型取出一个循环单元的理想走法（与布样用同一套曲线，只是取样更密、更匀）。 */
export function buildCell(model: LoomModel): ClothCell {
  const tile = swatchTile(model);
  const DS = spacingOf(model, tile);
  const lo = Math.min(...tile.ends.map((i) => model.ends[i]?.slots[0] ?? 0));
  let hi = -Infinity;
  for (const i of tile.ends) hi = Math.max(hi, model.ends[i]?.slots[2] ?? -Infinity);
  // 与 buildSwatch 相同的横向原点：经线占的范围两侧平分循环里剩下的空隙。
  const x0 = lo - (tile.width - (hi - lo)) / 2;
  const groupOf = groupIndex(model);
  const yarns: CellYarn[] = [];

  for (const i of tile.ends) {
    const e = model.ends[i];
    if (!e) continue;
    const pts: number[] = [];
    for (let k = 0; k < model.period; k++) {
      const tr = (model.trans[k] as Transition[])[i] as Transition;
      const gap = gapOf(model, k + 1);
      const n = Math.max(2, Math.round(gap / DS));
      for (let t = 0; t < n; t++) {
        const dz = (gap * t) / n;
        const [cx, cy] = clothCenterline(tr, dz, gap);
        pts.push(cx - x0, cy, rowOffset(model, k) + dz);
      }
    }
    yarns.push({
      kind: e.kind,
      color: null,
      stream: null,
      index: groupOf[i] ?? 0,
      radius: e.radius,
      wrap: 'z',
      points: Float32Array.from(pts),
    });
  }

  for (let r = 0; r < model.period; r++) {
    const tr = model.trans[r] as Transition[];
    // 这一梭各经线的位置与上下：经线在上，纬线就往下让（与 buildSwatch 相同）。
    const marks: [number, number][] = tile.ends.map((i) => {
      const t = tr[i] as Transition;
      return [t.x0 - x0, t.y0 > 0 ? -DIM.weftWave : DIM.weftWave];
    });
    marks.sort((a, b) => a[0] - b[0]);
    const z = rowOffset(model, r);
    for (const seg of model.segs[r] ?? []) {
      const stream = model.streams[seg.stream];
      if (!stream) continue;
      const pts: number[] = [];
      if (stream.kind === 'patch') {
        const a = Math.min(model.weftX[seg.i0] as number, model.weftX[seg.i1] as number) - x0;
        const b = Math.max(model.weftX[seg.i0] as number, model.weftX[seg.i1] as number) - x0;
        const inside = marks.filter(([x]) => x >= a && x <= b);
        const knots: [number, number][] = [[a, 0], ...inside, [b, 0]];
        const n = Math.max(2, Math.round((b - a) / DS));
        for (let j = 0; j <= n; j++) {
          const x = a + ((b - a) * j) / n;
          pts.push(x, lerpKnots(knots, x), z);
        }
      } else {
        const n = Math.max(4, Math.round(tile.width / DS));
        for (let j = 0; j < n; j++) {
          const x = (tile.width * j) / n;
          pts.push(x, lerpPeriodic(marks, x, tile.width), z);
        }
      }
      yarns.push({
        kind: 'weft',
        color: stream.color,
        stream: stream.kind,
        index: r,
        radius: DIM.rWeft,
        wrap: stream.kind === 'patch' ? null : 'x',
        points: Float32Array.from(pts),
      });
    }
  }
  return {
    width: tile.width,
    length: model.periodLength,
    groups: model.weave.groups.length,
    picks: model.period,
    spacing: DS,
    yarns,
  };
}

/** 折线 knots（按 x 递增）在 x 处的高度。 */
function lerpKnots(knots: [number, number][], x: number): number {
  for (let i = 1; i < knots.length; i++) {
    const [x1, y1] = knots[i] as [number, number];
    if (x <= x1) {
      const [x0, y0] = knots[i - 1] as [number, number];
      return x1 - x0 < 1e-9 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return knots[knots.length - 1]?.[1] ?? 0;
}

/** 同上，但折线首尾相接（周期为 width）。 */
function lerpPeriodic(marks: [number, number][], x: number, width: number): number {
  const first = marks[0];
  const last = marks[marks.length - 1];
  if (!first || !last) return 0;
  const knots: [number, number][] = [
    [last[0] - width, last[1]],
    ...marks,
    [first[0] + width, first[1]],
  ];
  return lerpKnots(knots, x);
}

/** 松弛的结果，以及几项用来检查的量。 */
export interface RelaxResult {
  cell: ClothCell;
  /** 最后一步里节点在单个坐标上走得最远的距离（模型单位）：越小越接近平衡。 */
  residual: number;
  /** 节点离原位最远的距离。 */
  maxShift: number;
}

/** 一步一步走的松弛：每走一步都可以取出当时的位置（看着纱慢慢收紧时用）。 */
export interface Relaxer {
  /** 节点总数（各根纱的节点依次排下来）。 */
  readonly nodes: number;
  /** 这一轮一共要走几步。 */
  readonly iterations: number;
  /** 这一轮已经走了几步。 */
  readonly step: number;
  /** 这一轮走完了没有（走完时已经做过收尾）。 */
  readonly done: boolean;
  /** 走一步；走完最后一步时顺带收尾（只推开、不再拉）。返回这一轮走完了没有。 */
  advance(): boolean;
  /** 换一组张力，从现在的位置起重新走一轮（开头不带上一轮的惯性）。 */
  retune(tension: Tension): void;
  /**
   * 现在各节点的位置：依次为 x、y、z，高度已换回模型的高度，顺序与循环单元里的纱、节点一致。
   * 给了 out 就写进去（长度不少于 nodes × 3）。
   */
  positions(out?: Float32Array): Float32Array;
  /** 现在的循环单元，以及几项用来检查的量。 */
  result(): RelaxResult;
}

/**
 * 让一个循环单元里的纱松弛到大致平衡。不改传入的单元。
 * 内部把高度和半径都乘上 thickness 来算（画的时候就是这样放大的），结果再换回模型的高度。
 */
export function relaxCell(cell: ClothCell, options: RelaxOptions): RelaxResult {
  const relaxer = createRelaxer(cell, options);
  while (!relaxer.advance());
  return relaxer.result();
}

/**
 * 同 relaxCell，但一步一步走：走完 iterations 步后的结果与 relaxCell 完全相同。不改传入的单元。
 * 给了 start（同一个循环单元先前停下来的位置）就从那里出发；原位（记忆弹簧拉向的地方）仍是 cell。
 */
export function createRelaxer(cell: ClothCell, options: RelaxOptions, start?: ClothCell): Relaxer {
  const th = options.thickness;
  const iterations = options.iterations ?? RELAX_DEFAULTS.iterations;
  const tension = options.tension ?? RELAX_DEFAULTS.tension;
  // 设定值是按细的节点间距定的；间距放粗时换算一下，平衡的形状才不随间距变。
  const coarse = cell.spacing / DS_FINE;
  const bending = (options.bending ?? RELAX_DEFAULTS.bending) / (coarse * coarse);
  const memory = (options.memory ?? RELAX_DEFAULTS.memory) * coarse * coarse;
  const momentum = options.momentum ?? RELAX_DEFAULTS.momentum;
  const { width: W, length: Lz } = cell;

  // —— 把所有节点摊平 ——
  const total = cell.yarns.reduce((s, y) => s + y.points.length / 3, 0);
  const pos = new Float64Array(total * 3);
  const yarnOf = new Int32Array(total);
  const base: number[] = [];
  const count: number[] = [];
  let at = 0;
  cell.yarns.forEach((y, yi) => {
    base.push(at);
    const n = y.points.length / 3;
    count.push(n);
    for (let j = 0; j < n; j++) {
      pos[at * 3] = y.points[j * 3] as number;
      pos[at * 3 + 1] = (y.points[j * 3 + 1] as number) * th;
      pos[at * 3 + 2] = y.points[j * 3 + 2] as number;
      yarnOf[at] = yi;
      at++;
    }
  });
  const home = Float64Array.from(pos);
  if (start) {
    let i = 0;
    for (const y of start.yarns)
      for (let j = 0; j < y.points.length && i < pos.length; j++, i++)
        pos[i] = (y.points[j] as number) * (j % 3 === 1 ? th : 1);
  }
  const radius = cell.yarns.map((y) => y.radius * th);

  // —— 线段：相邻两个节点，首尾相接的纱多一段跨过边界的 ——
  const nSeg = cell.yarns.reduce((s, y) => s + y.points.length / 3 - (y.wrap ? 0 : 1), 0);
  const segA = new Int32Array(nSeg);
  const segB = new Int32Array(nSeg);
  /** 第二个端点要加上的位移（跨过边界时是一个循环的宽或长）。 */
  const segOx = new Float64Array(nSeg);
  const segOz = new Float64Array(nSeg);
  // 每个节点前后各两个邻点的下标（没有则为 −1），以及取邻点时沿首尾相接的方向要加的位移。
  const nb = new Int32Array(total * 4).fill(-1);
  const nbOff = new Float64Array(total * 4);
  /** 首尾相接的方向：0 为 x，2 为 z。 */
  const wrapAxis = new Uint8Array(total);
  let sAt = 0;
  cell.yarns.forEach((y, yi) => {
    const b = base[yi] as number;
    const n = count[yi] as number;
    const period = y.wrap === 'x' ? W : y.wrap === 'z' ? Lz : 0;
    for (let j = 0; j + 1 < n; j++) {
      segA[sAt] = b + j;
      segB[sAt] = b + j + 1;
      sAt++;
    }
    if (y.wrap) {
      segA[sAt] = b + n - 1;
      segB[sAt] = b;
      segOx[sAt] = y.wrap === 'x' ? W : 0;
      segOz[sAt] = y.wrap === 'z' ? Lz : 0;
      sAt++;
    }
    for (let j = 0; j < n; j++) {
      wrapAxis[b + j] = y.wrap === 'x' ? 0 : 2;
      [-2, -1, 1, 2].forEach((d, k) => {
        const q = Math.floor((j + d) / n);
        if (q !== 0 && !y.wrap) return;
        nb[(b + j) * 4 + k] = b + j + d - q * n;
        nbOff[(b + j) * 4 + k] = q * period;
      });
    }
  });

  // —— 近邻表 ——
  let rMax = 0;
  for (const r of radius) rMax = Math.max(rMax, r);
  const reach = 2 * rMax + MARGIN;
  // 格子不小于作用范围加一段线段长，查 3 × 3 个格子就不会漏；每个方向至少 3 格，周期才不会把自己算两遍。
  const want = reach + 2 * cell.spacing;
  const gx = Math.max(3, Math.floor(W / want));
  const gz = Math.max(3, Math.floor(Lz / want));
  const cellW = W / gx;
  const cellL = Lz / gz;
  const halfW = W / 2;
  const halfL = Lz / 2;
  const cellCount = new Int32Array(gx * gz);
  const cellStart = new Int32Array(gx * gz + 1);
  const where = new Int32Array(nSeg);
  const items = new Int32Array(nSeg);
  const midX = new Float64Array(nSeg);
  const midZ = new Float64Array(nSeg);
  const len = new Float64Array(nSeg);
  let pairs = new Int32Array(Math.max(64, nSeg * 8));
  let pairShift = new Float32Array(pairs.length);
  let nPairs = 0;

  const rebuild = (): void => {
    // 按线段中点落在哪一格分桶（计数排序）。
    cellCount.fill(0);
    for (let s = 0; s < nSeg; s++) {
      const a = (segA[s] as number) * 3;
      const b = (segB[s] as number) * 3;
      const ex = (pos[b] as number) + (segOx[s] as number) - (pos[a] as number);
      const ez = (pos[b + 2] as number) + (segOz[s] as number) - (pos[a + 2] as number);
      const mx = (pos[a] as number) + ex / 2;
      const mz = (pos[a + 2] as number) + ez / 2;
      midX[s] = mx;
      midZ[s] = mz;
      len[s] = Math.hypot(ex, (pos[b + 1] as number) - (pos[a + 1] as number), ez);
      const c = mod(Math.floor(mz / cellL), gz) * gx + mod(Math.floor(mx / cellW), gx);
      where[s] = c;
      cellCount[c] = (cellCount[c] as number) + 1;
    }
    let sum = 0;
    for (let c = 0; c < gx * gz; c++) {
      cellStart[c] = sum;
      sum += cellCount[c] as number;
      cellCount[c] = 0;
    }
    cellStart[gx * gz] = sum;
    for (let s = 0; s < nSeg; s++) {
      const c = where[s] as number;
      items[(cellStart[c] as number) + (cellCount[c] as number)] = s;
      cellCount[c] = (cellCount[c] as number) + 1;
    }
    nPairs = 0;
    // 每一格只和自己、以及“前面”的四个邻格配对，一对线段就只会碰到一次。
    for (let cz = 0; cz < gz; cz++) {
      for (let cx = 0; cx < gx; cx++) {
        const c = cz * gx + cx;
        const c0 = cellStart[c] as number;
        const c1 = cellStart[c + 1] as number;
        for (let k = 0; k < 5; k++) {
          const ox = k === 0 || k === 3 ? 0 : k === 2 ? -1 : 1;
          const oz = k < 2 ? 0 : 1;
          const o = ((cz + oz) % gz) * gx + ((cx + ox + gx) % gx);
          const o0 = cellStart[o] as number;
          const o1 = cellStart[o + 1] as number;
          for (let i = c0; i < c1; i++) {
            const s = items[i] as number;
            const ya = yarnOf[segA[s] as number] as number;
            const ra = radius[ya] as number;
            const sx0 = midX[s] as number;
            const sz0 = midZ[s] as number;
            const half = (len[s] as number) / 2 + MARGIN + ra;
            for (let j = k === 0 ? i + 1 : o0; j < o1; j++) {
              const t = items[j] as number;
              const yb = yarnOf[segA[t] as number] as number;
              // 同一根纱的线段之间不算接触。
              if (ya === yb) continue;
              let ex = (midX[t] as number) - sx0;
              let ez = (midZ[t] as number) - sz0;
              let sx = 0;
              let sz = 0;
              if (ex > halfW) sx = -W;
              else if (ex < -halfW) sx = W;
              if (ez > halfL) sz = -Lz;
              else if (ez < -halfL) sz = Lz;
              ex += sx;
              ez += sz;
              // 先粗筛：两段的中点隔得远就不用细算。
              const rb = radius[yb] as number;
              const far = half + rb + (len[t] as number) / 2;
              if (ex * ex + ez * ez > far * far) continue;
              if (closest(s, t, sx, sz) >= ra + rb + MARGIN) continue;
              if (nPairs * 2 + 2 > pairs.length) {
                const grown = new Int32Array(pairs.length * 2);
                grown.set(pairs);
                pairs = grown;
                const shifted = new Float32Array(pairShift.length * 2);
                shifted.set(pairShift);
                pairShift = shifted;
              }
              pairs[nPairs * 2] = s;
              pairs[nPairs * 2 + 1] = t;
              pairShift[nPairs * 2] = sx;
              pairShift[nPairs * 2 + 1] = sz;
              nPairs++;
            }
          }
        }
      }
    }
  };

  // closest 的结果：两条线段上最近点的参数，和连线（从 s 指向 t）。
  let cs = 0;
  let ct = 0;
  let cnx = 0;
  let cny = 0;
  let cnz = 0;
  /** 两条线段的最近距离（线段 t 平移 (sx, 0, sz)）。 */
  const closest = (s: number, t: number, sx: number, sz: number): number => {
    const a0 = (segA[s] as number) * 3;
    const a1 = (segB[s] as number) * 3;
    const b0 = (segA[t] as number) * 3;
    const b1 = (segB[t] as number) * 3;
    const p1x = pos[a0] as number;
    const p1y = pos[a0 + 1] as number;
    const p1z = pos[a0 + 2] as number;
    const d1x = (pos[a1] as number) + (segOx[s] as number) - p1x;
    const d1y = (pos[a1 + 1] as number) - p1y;
    const d1z = (pos[a1 + 2] as number) + (segOz[s] as number) - p1z;
    const p2x = (pos[b0] as number) + sx;
    const p2y = pos[b0 + 1] as number;
    const p2z = (pos[b0 + 2] as number) + sz;
    const d2x = (pos[b1] as number) + (segOx[t] as number) + sx - p2x;
    const d2y = (pos[b1 + 1] as number) - p2y;
    const d2z = (pos[b1 + 2] as number) + (segOz[t] as number) + sz - p2z;
    const rx = p1x - p2x;
    const ry = p1y - p2y;
    const rz = p1z - p2z;
    const a = d1x * d1x + d1y * d1y + d1z * d1z;
    const e = d2x * d2x + d2y * d2y + d2z * d2z;
    const f = d2x * rx + d2y * ry + d2z * rz;
    let u = 0;
    let v = 0;
    if (a > 1e-12 && e > 1e-12) {
      const c = d1x * rx + d1y * ry + d1z * rz;
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const den = a * e - b * b;
      u = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      v = (b * u + f) / e;
      if (v < 0) {
        v = 0;
        u = Math.min(1, Math.max(0, -c / a));
      } else if (v > 1) {
        v = 1;
        u = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
    cs = u;
    ct = v;
    cnx = p2x + d2x * v - (p1x + d1x * u);
    cny = p2y + d2y * v - (p1y + d1y * u);
    cnz = p2z + d2z * v - (p1z + d1z * u);
    return Math.sqrt(cnx * cnx + cny * cny + cnz * cnz);
  };

  /** 把所有挨得太近的线段对推开一遍。 */
  const separate = (): void => {
    for (let k = 0; k < nPairs; k++) {
      const s = pairs[k * 2] as number;
      const t = pairs[k * 2 + 1] as number;
      const a0 = segA[s] as number;
      const a1 = segB[s] as number;
      const b0 = segA[t] as number;
      const b1 = segB[t] as number;
      const R = (radius[yarnOf[a0] as number] as number) + (radius[yarnOf[b0] as number] as number);
      const d = closest(s, t, pairShift[k * 2] as number, pairShift[k * 2 + 1] as number);
      if (d >= R) continue;
      let nx = cnx;
      let ny = cny;
      let nz = cnz;
      if (d > 1e-9) {
        nx /= d;
        ny /= d;
        nz /= d;
      } else {
        // 中心线正好相交：按原来谁在上谁在下，竖着推开。
        const up = (home[b0 * 3 + 1] as number) >= (home[a0 * 3 + 1] as number) ? 1 : -1;
        nx = 0;
        ny = up;
        nz = 0;
      }
      const u = cs;
      const v = ct;
      const w = (1 - u) * (1 - u) + u * u + (1 - v) * (1 - v) + v * v;
      const push = (R - d) / w;
      pos[a0 * 3] = (pos[a0 * 3] as number) - push * (1 - u) * nx;
      pos[a0 * 3 + 1] = (pos[a0 * 3 + 1] as number) - push * (1 - u) * ny;
      pos[a0 * 3 + 2] = (pos[a0 * 3 + 2] as number) - push * (1 - u) * nz;
      pos[a1 * 3] = (pos[a1 * 3] as number) - push * u * nx;
      pos[a1 * 3 + 1] = (pos[a1 * 3 + 1] as number) - push * u * ny;
      pos[a1 * 3 + 2] = (pos[a1 * 3 + 2] as number) - push * u * nz;
      pos[b0 * 3] = (pos[b0 * 3] as number) + push * (1 - v) * nx;
      pos[b0 * 3 + 1] = (pos[b0 * 3 + 1] as number) + push * (1 - v) * ny;
      pos[b0 * 3 + 2] = (pos[b0 * 3 + 2] as number) + push * (1 - v) * nz;
      pos[b1 * 3] = (pos[b1 * 3] as number) + push * v * nx;
      pos[b1 * 3 + 1] = (pos[b1 * 3 + 1] as number) + push * v * ny;
      pos[b1 * 3 + 2] = (pos[b1 * 3 + 2] as number) + push * v * nz;
    }
  };

  /** 挖梭的纬纱两端横向不动（真实的布里它在这里折回，被经线夹住）。 */
  const pin = (): void => {
    cell.yarns.forEach((y, yi) => {
      if (y.wrap) return;
      const b = base[yi] as number;
      const n = count[yi] as number;
      pos[b * 3] = home[b * 3] as number;
      pos[(b + n - 1) * 3] = home[(b + n - 1) * 3] as number;
    });
  };

  // —— 迭代 ——
  const delta = new Float64Array(total * 3);
  const before = Float64Array.from(pos);
  // 每一步最多走这么远，纱不会一步穿过另一根。
  let rMin = Infinity;
  for (const r of radius) rMin = Math.min(rMin, r);
  const cap = 0.3 * rMin;
  let residual = 0;
  let moved = 0;
  const pullOf = new Float64Array(total);
  const setTension = (t: Tension): void => {
    for (let i = 0; i < total; i++) {
      const kind = (cell.yarns[yarnOf[i] as number] as CellYarn).kind;
      pullOf[i] = kind === 'weft' ? t.weft : kind === 'doup' ? t.doup : t.ground;
    }
  };
  setTension(tension);
  let it = 0;
  let done = false;

  const iterate = (): void => {
    // 近邻表留了 MARGIN 的余量：两根纱各走不到一半余量，就不会漏掉新挨上的。
    if (moved > MARGIN / 2 || it === 0) {
      rebuild();
      moved = 0;
    }
    for (let i = 0; i < total; i++) {
      const T = pullOf[i] as number;
      const i1 = nb[i * 4 + 1] as number;
      const i2 = nb[i * 4 + 2] as number;
      const i0 = nb[i * 4] as number;
      const i3 = nb[i * 4 + 3] as number;
      const along = wrapAxis[i] as number;
      for (let axis = 0; axis < 3; axis++) {
        const o = i * 3 + axis;
        const p = pos[o] as number;
        const w = axis === along ? 1 : 0;
        let d = memory * ((home[o] as number) - p);
        if (i1 >= 0 && i2 >= 0) {
          const pm = (pos[i1 * 3 + axis] as number) + w * (nbOff[i * 4 + 1] as number);
          const pp = (pos[i2 * 3 + axis] as number) + w * (nbOff[i * 4 + 2] as number);
          d += T * (pm + pp - 2 * p);
          if (i0 >= 0 && i3 >= 0) {
            const pmm = (pos[i0 * 3 + axis] as number) + w * (nbOff[i * 4] as number);
            const ppp = (pos[i3 * 3 + axis] as number) + w * (nbOff[i * 4 + 3] as number);
            d -= bending * (pmm - 4 * pm + 6 * p - 4 * pp + ppp);
          }
        } else if (i1 >= 0 || i2 >= 0) {
          // 自由端：跟着唯一的邻点走（横向由 pin 固定）。
          d += T * ((pos[(i1 >= 0 ? i1 : i2) * 3 + axis] as number) - p);
        }
        if (it < iterations - SETTLE) d += momentum * (p - (before[o] as number));
        delta[o] = d > cap ? cap : d < -cap ? -cap : d;
      }
    }
    // before 此刻还是上一步开始时的位置：上面用它算了惯性，现在换成这一步开始时的。
    before.set(pos);
    for (let i = 0; i < pos.length; i++) pos[i] = (pos[i] as number) + (delta[i] as number);
    pin();
    separate();
    pin();
    let step = 0;
    for (let i = 0; i < pos.length; i++) {
      const d = Math.abs((pos[i] as number) - (before[i] as number));
      if (d > step) step = d;
    }
    // 三个坐标各自的最大值合起来，不小于任何一个节点实际走的距离。
    moved += step * Math.SQRT2 * 1.3;
    residual = step;
  };

  /** 收尾：只推开、不再拉，留下的穿插最少。 */
  const finish = (): void => {
    rebuild();
    for (let k = 0; k < 4; k++) separate();
    pin();
  };

  const positions = (out = new Float32Array(total * 3)): Float32Array => {
    for (let i = 0; i < total; i++) {
      out[i * 3] = pos[i * 3] as number;
      out[i * 3 + 1] = (pos[i * 3 + 1] as number) / th;
      out[i * 3 + 2] = pos[i * 3 + 2] as number;
    }
    return out;
  };

  return {
    nodes: total,
    iterations,
    get step() {
      return it;
    },
    get done() {
      return done;
    },
    advance() {
      if (done) return true;
      if (it < iterations) {
        iterate();
        it++;
      }
      if (it >= iterations) {
        finish();
        done = true;
      }
      return done;
    },
    retune(t) {
      setTension(t);
      it = 0;
      done = false;
      // 上一轮的位移不带进来；近邻表在第一步重建。
      before.set(pos);
    },
    positions,
    result() {
      let maxShift = 0;
      for (let i = 0; i < total; i++) {
        const dx = (pos[i * 3] as number) - (home[i * 3] as number);
        const dy = ((pos[i * 3 + 1] as number) - (home[i * 3 + 1] as number)) / th;
        const dz = (pos[i * 3 + 2] as number) - (home[i * 3 + 2] as number);
        maxShift = Math.max(maxShift, Math.hypot(dx, dy, dz));
      }
      const all = positions();
      const yarns = cell.yarns.map((y, yi) => {
        const b = (base[yi] as number) * 3;
        return { ...y, points: all.slice(b, b + (count[yi] as number) * 3) };
      });
      return { cell: { ...cell, yarns }, residual, maxShift };
    },
  };
}

/** 纱伸出布样边界多少（便于裁切，也让边上的纱画得完整）。 */
const OVERHANG = 0.6;
/** 抽稀：节点离前后两点连线不到这么远就不要了（直的地方用不着那么多点）。 */
const STRAIGHT = 0.002;
/** 抽稀时一段最多跨过几个点。 */
const RUN = 10;

/** 把一个循环单元横向、纵向铺开，得到布样里的纱（与 buildSwatch 的纱同一种格式、同一套编号）。 */
export function tileCell(cell: ClothCell, width: number, length: number): SwatchYarn[] {
  const { width: W, length: Lz } = cell;
  const out: SwatchYarn[] = [];
  const nx = Math.ceil((width + OVERHANG) / W);
  const nz = Math.ceil((length + OVERHANG) / Lz);
  for (const y of cell.yarns) {
    const p = y.points;
    const n = p.length / 3;
    if (y.wrap === 'z') {
      // 经纱：纵向接上若干个循环，横向每个循环一根。
      for (let tx = -1; tx <= nx; tx++) {
        const pts: number[] = [];
        for (let tz = -1; tz <= nz; tz++) {
          for (let j = 0; j < n; j++) {
            const z = (p[j * 3 + 2] as number) + tz * Lz;
            if (z < -OVERHANG || z > length + OVERHANG) continue;
            pts.push((p[j * 3] as number) + tx * W, p[j * 3 + 1] as number, z);
          }
        }
        if (!inRange(pts, 0, width)) continue;
        out.push(yarn(y, tx * cell.groups + y.index, pts));
      }
    } else if (y.wrap === 'x') {
      for (let tz = -1; tz <= nz; tz++) {
        const pts: number[] = [];
        for (let tx = -1; tx <= nx; tx++) {
          for (let j = 0; j < n; j++) {
            const x = (p[j * 3] as number) + tx * W;
            if (x < -OVERHANG || x > width + OVERHANG) continue;
            pts.push(x, p[j * 3 + 1] as number, (p[j * 3 + 2] as number) + tz * Lz);
          }
        }
        if (!inRange(pts, 2, length)) continue;
        out.push(yarn(y, tz * cell.picks + y.index, pts));
      }
    } else {
      for (let tz = -1; tz <= nz; tz++) {
        for (let tx = -1; tx <= nx; tx++) {
          const pts: number[] = [];
          for (let j = 0; j < n; j++)
            pts.push(
              (p[j * 3] as number) + tx * W,
              p[j * 3 + 1] as number,
              (p[j * 3 + 2] as number) + tz * Lz,
            );
          if (!inRange(pts, 0, width) || !inRange(pts, 2, length)) continue;
          out.push(yarn(y, tz * cell.picks + y.index, pts));
        }
      }
    }
  }
  return out;
}

/** 这串点在某个坐标轴上有没有落进 [−OVERHANG, limit + OVERHANG]。 */
function inRange(pts: number[], axis: number, limit: number): boolean {
  if (pts.length < 6) return false;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = axis; i < pts.length; i += 3) {
    lo = Math.min(lo, pts[i] as number);
    hi = Math.max(hi, pts[i] as number);
  }
  return hi >= -OVERHANG && lo <= limit + OVERHANG;
}

function yarn(y: CellYarn, lane: number, pts: number[]): SwatchYarn {
  return {
    kind: y.kind,
    color: y.color,
    stream: y.stream,
    lane,
    radius: y.radius,
    points: thin(pts),
  };
}

/** 去掉直线段中间用不着的点。 */
function thin(pts: number[]): Float32Array {
  const n = pts.length / 3;
  if (n <= 2) return Float32Array.from(pts);
  const keep: number[] = [0];
  let last = 0;
  for (let i = 1; i < n - 1; i++) {
    // 从上一个留下的点到下一个点连线，中间跳过的点（含这一个）有没有偏出去的。
    let off = i - last >= RUN;
    for (let j = last + 1; j <= i && !off; j++) off = deviation(pts, last, i + 1, j) > STRAIGHT;
    if (off) {
      keep.push(i);
      last = i;
    }
  }
  keep.push(n - 1);
  const out = new Float32Array(keep.length * 3);
  keep.forEach((i, k) => {
    out[k * 3] = pts[i * 3] as number;
    out[k * 3 + 1] = pts[i * 3 + 1] as number;
    out[k * 3 + 2] = pts[i * 3 + 2] as number;
  });
  return out;
}

/** 点 j 到线段 a–b 所在直线的距离。 */
function deviation(pts: number[], a: number, b: number, j: number): number {
  const ax = pts[a * 3] as number;
  const ay = pts[a * 3 + 1] as number;
  const az = pts[a * 3 + 2] as number;
  const dx = (pts[b * 3] as number) - ax;
  const dy = (pts[b * 3 + 1] as number) - ay;
  const dz = (pts[b * 3 + 2] as number) - az;
  const ex = (pts[j * 3] as number) - ax;
  const ey = (pts[j * 3 + 1] as number) - ay;
  const ez = (pts[j * 3 + 2] as number) - az;
  const len2 = dx * dx + dy * dy + dz * dz;
  const t = len2 > 1e-12 ? (ex * dx + ey * dy + ez * dz) / len2 : 0;
  return Math.hypot(ex - t * dx, ey - t * dy, ez - t * dz);
}
