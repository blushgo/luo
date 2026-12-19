import { describe, expect, it } from 'vitest';
import {
  WEAVES,
  WEAVE_IDS,
  buildCell,
  buildLoom,
  buildSwatch,
  motifWidth,
  relaxCell,
  swatchTile,
  tileCell,
} from '../../src/core';
import type { CellYarn, ClothCell, LoomModel, RelaxResult, WeaveId } from '../../src/core';
import { renderSwatchRequest } from '../../src/render/swatchjob';

/** 像真布画法用的粗细倍数：松弛按它来算接触。 */
const TH = 1.7;

const models = new Map<WeaveId, LoomModel>();
function model(id: WeaveId): LoomModel {
  let m = models.get(id);
  if (!m) {
    m = buildLoom(WEAVES[id]());
    models.set(id, m);
  }
  return m;
}
const cells = new Map<WeaveId, ClothCell>();
function ideal(id: WeaveId): ClothCell {
  let c = cells.get(id);
  if (!c) {
    c = buildCell(model(id));
    cells.set(id, c);
  }
  return c;
}
const results = new Map<WeaveId, RelaxResult>();
function relaxed(id: WeaveId): RelaxResult {
  let r = results.get(id);
  if (!r) {
    r = relaxCell(ideal(id), { thickness: TH });
    results.set(id, r);
  }
  return r;
}

/** 一根纱上相邻节点的连线（首尾相接的纱包括跨过边界的那一段），依次给出两个端点。 */
function* segments(
  y: CellYarn,
  cell: ClothCell,
): Generator<[number, number, number, number, number, number]> {
  const p = y.points;
  const n = p.length / 3;
  for (let j = 0; j < (y.wrap ? n : n - 1); j++) {
    const k = (j + 1) % n;
    const over = j + 1 === n;
    yield [
      p[j * 3] as number,
      p[j * 3 + 1] as number,
      p[j * 3 + 2] as number,
      (p[k * 3] as number) + (over && y.wrap === 'x' ? cell.width : 0),
      p[k * 3 + 1] as number,
      (p[k * 3 + 2] as number) + (over && y.wrap === 'z' ? cell.length : 0),
    ];
  }
}

/** 纱有多“折”：相邻三个节点的二阶差分的平方和（高度按画的时候的倍数放大）。 */
function kink(y: CellYarn, cell: ClothCell): number {
  const segs = [...segments(y, cell)];
  let sum = 0;
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i] as number[];
    const b = segs[(i + 1) % segs.length] as number[];
    if (!y.wrap && i + 1 === segs.length) break;
    const dx = (b[3] as number) - (b[0] as number) - ((a[3] as number) - (a[0] as number));
    const dy = ((b[4] as number) - (b[1] as number) - ((a[4] as number) - (a[1] as number))) * TH;
    const dz = (b[5] as number) - (b[2] as number) - ((a[5] as number) - (a[2] as number));
    sum += dx * dx + dy * dy + dz * dz;
  }
  return sum;
}

/**
 * 不同的纱之间，节点与节点最近隔多远（除以两根纱的半径之和；高度、半径都按 TH 放大，算上周期的像）。
 * 节点间距比半径小，所以两根纱要是穿进去一截，总有一对节点挨得很近。
 */
function clearance(cell: ClothCell): number {
  let min = Infinity;
  const ys = cell.yarns;
  for (let a = 0; a < ys.length; a++) {
    for (let b = a + 1; b < ys.length; b++) {
      const pa = (ys[a] as CellYarn).points;
      const pb = (ys[b] as CellYarn).points;
      const R = ((ys[a] as CellYarn).radius + (ys[b] as CellYarn).radius) * TH;
      for (let i = 0; i < pa.length; i += 3) {
        for (let j = 0; j < pb.length; j += 3) {
          let dx = (pb[j] as number) - (pa[i] as number);
          let dz = (pb[j + 2] as number) - (pa[i + 2] as number);
          dx -= cell.width * Math.round(dx / cell.width);
          dz -= cell.length * Math.round(dz / cell.length);
          if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
          const dy = ((pb[j + 1] as number) - (pa[i + 1] as number)) * TH;
          min = Math.min(min, Math.hypot(dx, dy, dz) / R);
        }
      }
    }
  }
  return min;
}

/**
 * 每一对在平面上交叉的纱：交叉处谁在上。返回 +1（b 在上）、−1，没有交叉为 0。
 * 取平面上最近的一对节点来判断。
 */
function order(cell: ClothCell, a: CellYarn, b: CellYarn): number {
  let best = Infinity;
  let sign = 0;
  for (let i = 0; i < a.points.length; i += 3) {
    for (let j = 0; j < b.points.length; j += 3) {
      let dx = (b.points[j] as number) - (a.points[i] as number);
      let dz = (b.points[j + 2] as number) - (a.points[i + 2] as number);
      dx -= cell.width * Math.round(dx / cell.width);
      dz -= cell.length * Math.round(dz / cell.length);
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        sign = Math.sign((b.points[j + 1] as number) - (a.points[i + 1] as number));
      }
    }
  }
  return best < 0.04 * 0.04 ? sign : 0;
}

const SMALL = ['gauze', 'hengluo3', 'zhiluo', 'sanjing', 'sijing'] as const;

describe('循环单元：理想走法', () => {
  it.each(WEAVE_IDS)('%s：经纱、纬纱一根不少，首尾接得上，坐标有限', (id) => {
    const m = model(id);
    const cell = ideal(id);
    const tile = swatchTile(m);
    expect(cell.width).toBeCloseTo(tile.width, 9);
    expect(cell.length).toBeCloseTo(m.periodLength, 9);
    expect(cell.groups).toBe(m.weave.groups.length);
    expect(cell.picks).toBe(m.period);
    const warps = cell.yarns.filter((y) => y.kind !== 'weft');
    const wefts = cell.yarns.filter((y) => y.kind === 'weft');
    expect(warps.length).toBe(tile.ends.length);
    expect(wefts.length).toBe(m.segs.reduce((n, row) => n + row.length, 0));
    for (const y of cell.yarns) {
      expect(y.points.length % 3).toBe(0);
      expect(y.points.length).toBeGreaterThanOrEqual(6);
      for (const v of y.points) expect(Number.isFinite(v)).toBe(true);
      expect(y.wrap).toBe(y.kind !== 'weft' ? 'z' : y.stream === 'patch' ? null : 'x');
      // 相邻节点（含跨过边界的那一段）都隔得不远：没有断开的地方。
      for (const [x0, y0, z0, x1, y1, z1] of segments(y, cell))
        expect(Math.hypot(x1 - x0, y1 - y0, z1 - z0)).toBeLessThan(0.2);
    }
  });

  it.each(WEAVE_IDS)('%s：铺开后与布样（buildSwatch）对得上：同样的编号，位置相同', (id) => {
    const m = model(id);
    const yarns = tileCell(ideal(id), 12, 5);
    const swatch = buildSwatch(m, 12, 5);
    const mean = (ys: typeof yarns, axis: number): Map<string, number> => {
      const sum = new Map<string, [number, number]>();
      for (const y of ys) {
        if ((axis === 0) === (y.kind === 'weft')) continue;
        // 挖梭的一段只在一处，按经纬各自的编号比不了；它的位置由首尾固定，另有检查。
        if (y.stream === 'patch') continue;
        const key = `${y.kind === 'weft' ? 'w' : 'e'}${y.lane}`;
        const s = sum.get(key) ?? [0, 0];
        for (let i = axis; i < y.points.length; i += 3) {
          s[0] += y.points[i] as number;
          s[1]++;
        }
        sum.set(key, s);
      }
      return new Map([...sum].map(([k, [s, n]]) => [k, s / n]));
    };
    for (const axis of [0, 2]) {
      const want = mean(swatch.yarns, axis);
      const got = mean(yarns, axis);
      let both = 0;
      for (const [key, v] of want) {
        const g = got.get(key);
        // 贴着边界的纱两边取的长度不一样，只比完全在布样里的；两边取样疏密不同，平均位置差一点。
        if (g === undefined || v < 0.5 || v > (axis === 0 ? 11.5 : 4.5)) continue;
        both++;
        expect(Math.abs(g - v), `${key} 轴 ${axis}`).toBeLessThan(0.06);
      }
      expect(both).toBeGreaterThan(5);
    }
  });

  it('循环单元很大时节点间距放粗，节点数压得住', () => {
    const small = ideal('sijing');
    expect(small.spacing).toBeCloseTo(0.06, 9);
    const big = buildCell(buildLoom(WEAVES.hualuo('yun', 1, motifWidth('yun', 1))));
    expect(big.spacing).toBeGreaterThan(0.06);
    expect(big.spacing).toBeLessThanOrEqual(0.09);
    const nodes = big.yarns.reduce((n, y) => n + y.points.length / 3, 0);
    expect(nodes).toBeLessThan(70000);
  });
});

describe('纱线受力后的松弛', () => {
  it.each(WEAVE_IDS)('%s：结果有限、大致停稳，纱没有跑远；不改传入的单元', (id) => {
    const before = ideal(id).yarns.map((y) => Array.from(y.points.subarray(0, 30)));
    const r = relaxed(id);
    expect(ideal(id).yarns.map((y) => Array.from(y.points.subarray(0, 30)))).toEqual(before);
    expect(r.cell.yarns.length).toBe(ideal(id).yarns.length);
    r.cell.yarns.forEach((y, i) => {
      expect(y.points.length).toBe((ideal(id).yarns[i] as CellYarn).points.length);
      for (const v of y.points) expect(Number.isFinite(v)).toBe(true);
    });
    // 最后一步走的距离不到纱半径的二十分之一；离原位最远不超过半个平纹纬距多一点。
    expect(r.residual).toBeLessThan(0.003);
    expect(r.maxShift).toBeGreaterThan(0.02);
    expect(r.maxShift).toBeLessThan(0.3);
  });

  it('同样的输入得到同样的结果', () => {
    const a = relaxCell(ideal('sijing'), { thickness: TH });
    const b = relaxed('sijing');
    a.cell.yarns.forEach((y, i) =>
      expect(Array.from(y.points)).toEqual(Array.from((b.cell.yarns[i] as CellYarn).points)),
    );
    expect(a.residual).toBe(b.residual);
  });

  it.each(SMALL)('%s：纱与纱不再穿插（中心线的距离不小于半径之和的九成）', (id) => {
    expect(clearance(relaxed(id).cell)).toBeGreaterThan(0.9);
  });

  it.each(SMALL)('%s：谁压谁没有变（纱没有互相穿过去）', (id) => {
    const a = ideal(id);
    const b = relaxed(id).cell;
    let crossings = 0;
    for (let i = 0; i < a.yarns.length; i++) {
      for (let j = i + 1; j < a.yarns.length; j++) {
        const was = order(a, a.yarns[i] as CellYarn, a.yarns[j] as CellYarn);
        if (was === 0) continue;
        crossings++;
        const now = order(b, b.yarns[i] as CellYarn, b.yarns[j] as CellYarn);
        // 松弛后这一对可能不再在平面上相交（被推到一旁），那就不比；相交的话上下不能反。
        if (now !== 0) expect(now, `${i} × ${j}`).toBe(was);
      }
    }
    expect(crossings).toBeGreaterThan(10);
  });

  it.each(WEAVE_IDS)('%s：纱变顺了（折角的总量比理想走法小）', (id) => {
    const a = ideal(id);
    const b = relaxed(id).cell;
    const total = (c: ClothCell): number => c.yarns.reduce((s, y) => s + kink(y, c), 0);
    expect(total(b)).toBeLessThan(total(a) * 0.8);
  });

  it('挖梭的纬纱两端横向不动', () => {
    const a = ideal('zhuanghua');
    const b = relaxed('zhuanghua').cell;
    let patches = 0;
    a.yarns.forEach((y, i) => {
      if (y.wrap !== null) return;
      patches++;
      const q = (b.yarns[i] as CellYarn).points;
      expect(q[0]).toBeCloseTo(y.points[0] as number, 5);
      expect(q[q.length - 3]).toBeCloseTo(y.points[y.points.length - 3] as number, 5);
    });
    expect(patches).toBeGreaterThan(3);
  });

  it('张力设得越大，纱越直；不设抗弯和记忆也能算', () => {
    const c = ideal('gauze');
    const doups = (cell: ClothCell): number =>
      cell.yarns.filter((y) => y.kind === 'doup').reduce((s, y) => s + kink(y, cell), 0);
    const loose = relaxCell(c, {
      thickness: TH,
      tension: { ground: 0.3, doup: 0.05, weft: 0.22 },
    });
    const tight = relaxCell(c, {
      thickness: TH,
      tension: { ground: 0.3, doup: 0.4, weft: 0.22 },
    });
    expect(doups(tight.cell)).toBeLessThan(doups(loose.cell));
    const bare = relaxCell(c, { thickness: TH, bending: 0, memory: 0, iterations: 30 });
    for (const y of bare.cell.yarns)
      for (const v of y.points) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('松弛后的布样', () => {
  it.each(['gauze', 'sijing', 'zhuanghua'] as const)(
    '%s：铺满布样，编号连续，相隔一个循环的纱形状相同',
    (id) => {
      const cell = relaxed(id).cell;
      const [width, length] = [14, 9];
      const yarns = tileCell(cell, width, length);
      const warps = yarns.filter((y) => y.kind !== 'weft');
      const lanes = [...new Set(warps.map((y) => y.lane))].sort((a, b) => a - b);
      expect(lanes).toEqual(lanes.map((_, i) => (lanes[0] as number) + i));
      expect(lanes.length).toBeGreaterThan(cell.groups);
      for (const y of yarns) {
        expect(y.points.length).toBeGreaterThanOrEqual(6);
        for (const v of y.points) expect(Number.isFinite(v)).toBe(true);
      }
      // 经纱从上到下贯穿，通幅的纬纱从左到右贯穿。
      for (const y of warps) {
        expect(y.points[2]).toBeLessThan(0);
        expect(y.points[y.points.length - 1]).toBeGreaterThan(length);
      }
      for (const y of yarns.filter((v) => v.kind === 'weft' && v.stream !== 'patch')) {
        expect(y.points[0]).toBeLessThan(0);
        expect(y.points[y.points.length - 3]).toBeGreaterThan(width);
      }
      // 同一个绞组里的同一根纱，隔一个循环再出现时只是平移了一个循环宽。
      const mid = lanes[Math.floor(lanes.length / 2)] as number;
      const here = warps.filter((y) => y.lane === mid);
      const there = warps.filter((y) => y.lane === mid - cell.groups);
      expect(there.length).toBe(here.length);
      here.forEach((y, i) => {
        const o = there[i] as (typeof warps)[number];
        expect(o.points.length).toBe(y.points.length);
        for (let k = 0; k < y.points.length; k += 3) {
          expect((y.points[k] as number) - (o.points[k] as number)).toBeCloseTo(cell.width, 4);
          expect(y.points[k + 1]).toBeCloseTo(o.points[k + 1] as number, 5);
          expect(y.points[k + 2]).toBeCloseTo(o.points[k + 2] as number, 5);
        }
      });
    },
  );

  it('直的地方抽掉了用不着的点，弯的地方留着', () => {
    const cell = ideal('gauze');
    const yarns = tileCell(cell, 6, 4);
    const count = (kind: string): number =>
      yarns.filter((y) => y.kind === kind).reduce((n, y) => n + y.points.length / 3, 0);
    // 纬纱近乎直线，点数远少于每 0.06 一个；绞经一路在弯，留下的点多得多。
    const wefts = yarns.filter((y) => y.kind === 'weft');
    expect(count('weft') / wefts.length).toBeLessThan(60);
    expect(count('doup') / yarns.filter((y) => y.kind === 'doup').length).toBeGreaterThan(40);
  });

  it('画布样时选了受力：与理想走法画出来不同，重画结果相同', () => {
    const req = {
      id: 1,
      weave: 'sijing' as const,
      motif: null,
      scale: 1 as const,
      width: 8,
      length: 6,
      pxWidth: 160,
      pxHeight: 120,
      style: { scale: 20, thickness: TH, colors: 'natural' as const, backing: 0x56657a },
    };
    const plain = renderSwatchRequest(req);
    const a = renderSwatchRequest({ ...req, relax: true });
    const b = renderSwatchRequest({ ...req, id: 2, relax: true });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    let diff = 0;
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== plain.data[i]) diff++;
    expect(diff / (160 * 120)).toBeGreaterThan(0.1);
  });
});
