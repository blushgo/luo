import { describe, expect, it } from 'vitest';
import { WEAVES, buildCell, buildLoom } from '../../src/core';
import type { ClothCell, WeaveId } from '../../src/core';
import {
  NODE_TEXELS,
  TABLE_WIDTH,
  TINT,
  WRAP,
  YARN_TEXELS,
  buildMesh,
  cellPositions,
  packNodes,
  segmentTable,
  tableRows,
  tiling,
} from '../../src/render/clothmesh';
import { PALETTE } from '../../src/render/palette';

const cells = new Map<WeaveId, ClothCell>();
function cell(id: WeaveId): ClothCell {
  let c = cells.get(id);
  if (!c) {
    c = buildCell(buildLoom(WEAVES[id]()));
    cells.set(id, c);
  }
  return c;
}

/** 纱线表里第 yi 根纱的第 k 个纹素。 */
function yarnTexel(yarns: Float32Array, yi: number, k: number): number[] {
  const o = (yi * YARN_TEXELS + k) * 4;
  return Array.from(yarns.subarray(o, o + 4));
}

describe('显卡用的表：纱线', () => {
  it('节点依次编号，各根纱的起点、个数与循环单元一致', () => {
    const c = cell('sijing');
    const mesh = buildMesh(c);
    expect(mesh.yarnCount).toBe(c.yarns.length);
    let at = 0;
    c.yarns.forEach((y, yi) => {
      expect(mesh.yarnBase[yi]).toBe(at);
      expect(mesh.yarnNodes[yi]).toBe(y.points.length / 3);
      at += y.points.length / 3;
    });
    expect(mesh.nodeCount).toBe(at);
    expect(mesh.width).toBe(c.width);
    expect(mesh.length).toBe(c.length);
    expect(mesh.groups).toBe(c.groups);
    expect(mesh.picks).toBe(c.picks);
  });

  it('经线沿经向首尾相接、可以染色；地纬沿纬向相接、可以染色；半径、编号照抄', () => {
    const c = cell('hengluo3');
    const mesh = buildMesh(c);
    c.yarns.forEach((y, yi) => {
      const [radius, fv, fh, wrap] = yarnTexel(mesh.yarns, yi, 0);
      const [index, tint, , gold] = yarnTexel(mesh.yarns, yi, 1);
      expect(radius).toBeCloseTo(y.radius, 6);
      expect(index).toBe(y.index);
      expect(gold).toBe(0);
      expect([fv, fh]).toEqual([1, 1]);
      if (y.kind === 'weft') {
        expect(wrap).toBe(WRAP.x);
        expect(tint).toBe(TINT.weft);
      } else {
        expect(wrap).toBe(WRAP.z);
        expect(tint).toBe(TINT.warp);
      }
    });
  });

  it('织金罗：金线保留自己的颜色、标成金线、画成扁带', () => {
    const c = cell('zhijin');
    const mesh = buildMesh(c);
    const golds = c.yarns.flatMap((y, yi) => (y.color === 'gold' ? [yi] : []));
    expect(golds.length).toBeGreaterThan(0);
    for (const yi of golds) {
      const [, fv, fh] = yarnTexel(mesh.yarns, yi, 0);
      const [, tint, , gold] = yarnTexel(mesh.yarns, yi, 1);
      expect(tint).toBe(TINT.fixed);
      expect(gold).toBe(1);
      expect(fv).toBeLessThan(1);
      expect(fh).toBeGreaterThan(1);
      const [r, g, b] = yarnTexel(mesh.yarns, yi, 2);
      expect(((r as number) << 16) | ((g as number) << 8) | (b as number)).toBe(PALETTE.wefts.gold);
    }
  });

  it('妆花罗：挖梭的彩纬两头不相接', () => {
    const c = cell('zhuanghua');
    const mesh = buildMesh(c);
    const patches = c.yarns.flatMap((y, yi) => (y.stream === 'patch' ? [yi] : []));
    expect(patches.length).toBeGreaterThan(0);
    for (const yi of patches) {
      expect(mesh.yarnWrap[yi]).toBe(WRAP.none);
      expect(yarnTexel(mesh.yarns, yi, 1)[1]).toBe(TINT.fixed);
    }
  });

  it('表按固定的宽度折行，补到整行', () => {
    expect(tableRows(0)).toBe(1);
    expect(tableRows(TABLE_WIDTH)).toBe(1);
    expect(tableRows(TABLE_WIDTH + 1)).toBe(2);
    const mesh = buildMesh(cell('sijing'));
    expect(mesh.yarns.length % (TABLE_WIDTH * 4)).toBe(0);
    expect(mesh.yarns.length).toBe(tableRows(mesh.yarnCount * YARN_TEXELS) * TABLE_WIDTH * 4);
  });

  it('位置接成一个数组，顺序与节点编号一致', () => {
    const c = cell('gauze');
    const mesh = buildMesh(c);
    const pos = cellPositions(c);
    expect(pos.length).toBe(mesh.nodeCount * 3);
    c.yarns.forEach((y, yi) => {
      const o = (mesh.yarnBase[yi] as number) * 3;
      expect(Array.from(pos.subarray(o, o + y.points.length))).toEqual(Array.from(y.points));
    });
  });
});

describe('显卡用的表：线段', () => {
  it('每个节点连到下一个；首尾相接的纱多一段跨过边界回到起点', () => {
    for (const id of ['sijing', 'zhuanghua'] as const) {
      const mesh = buildMesh(cell(id));
      const { count, data } = segmentTable(mesh, 1);
      let expected = 0;
      for (let yi = 0; yi < mesh.yarnCount; yi++)
        expected += (mesh.yarnNodes[yi] as number) - (mesh.yarnWrap[yi] === WRAP.none ? 1 : 0);
      expect(count).toBe(expected);
      expect(data.length % (TABLE_WIDTH * 4)).toBe(0);
      let s = 0;
      for (let yi = 0; yi < mesh.yarnCount; yi++) {
        const base = mesh.yarnBase[yi] as number;
        const n = mesh.yarnNodes[yi] as number;
        const wrap = mesh.yarnWrap[yi] as number;
        const segs = n - (wrap === WRAP.none ? 1 : 0);
        for (let j = 0; j < segs; j++, s++) {
          const [a, b, ox, oz] = Array.from(data.subarray(s * 4, s * 4 + 4));
          const last = wrap !== WRAP.none && j === n - 1;
          expect(a).toBe(base + j);
          expect(b).toBe(last ? base : base + j + 1);
          expect(ox).toBe(last && wrap === WRAP.x ? 1 : 0);
          expect(oz).toBe(last && wrap === WRAP.z ? 1 : 0);
        }
      }
    }
  });

  it('隔几个节点连一段：段数少了，每根纱仍然首尾连得上，不串到别的纱上', () => {
    for (const id of ['hengluo5', 'zhuanghua'] as const) {
      const mesh = buildMesh(cell(id));
      const fine = segmentTable(mesh, 1);
      const coarse = segmentTable(mesh, 3);
      expect(coarse.count).toBeLessThan(fine.count * 0.45);
      expect(coarse.count).toBeGreaterThan(fine.count * 0.25);
      const yarnOf = (node: number): number => {
        for (let yi = mesh.yarnCount - 1; yi >= 0; yi--)
          if (node >= (mesh.yarnBase[yi] as number)) return yi;
        return -1;
      };
      let s = 0;
      for (let yi = 0; yi < mesh.yarnCount; yi++) {
        const base = mesh.yarnBase[yi] as number;
        const n = mesh.yarnNodes[yi] as number;
        const wrap = mesh.yarnWrap[yi] as number;
        // 这根纱的各段：从起点出发，一段接一段。
        let at = base;
        let wrapped = false;
        while (s < coarse.count && yarnOf(coarse.data[s * 4] as number) === yi) {
          const [a, b, ox, oz] = Array.from(coarse.data.subarray(s * 4, s * 4 + 4));
          expect(a).toBe(at);
          expect(yarnOf(b as number)).toBe(yi);
          if ((ox as number) + (oz as number) > 0) {
            expect(b).toBe(base);
            wrapped = true;
          } else {
            expect(b as number).toBeGreaterThan(a as number);
            expect((b as number) - (a as number)).toBeLessThanOrEqual(5);
          }
          at = b as number;
          s++;
        }
        if (wrap === WRAP.none) {
          expect(wrapped).toBe(false);
          expect(at).toBe(base + n - 1);
        } else {
          expect(wrapped).toBe(true);
          expect(at).toBe(base);
        }
      }
      expect(s).toBe(coarse.count);
    }
  });
});

describe('显卡用的表：节点', () => {
  it('位置照抄；里程沿着纱递增；方向是单位向量；记着属于哪根纱', () => {
    const c = cell('sijing');
    const mesh = buildMesh(c);
    const pos = cellPositions(c);
    const nodes = packNodes(mesh, pos, 1.7);
    expect(nodes.length).toBe(tableRows(mesh.nodeCount * NODE_TEXELS) * TABLE_WIDTH * 4);
    for (let yi = 0; yi < mesh.yarnCount; yi++) {
      const base = mesh.yarnBase[yi] as number;
      const n = mesh.yarnNodes[yi] as number;
      let mile = -1;
      for (let j = 0; j < n; j++) {
        const o = (base + j) * NODE_TEXELS * 4;
        expect(nodes[o]).toBe(pos[(base + j) * 3]);
        expect(nodes[o + 1]).toBe(pos[(base + j) * 3 + 1]);
        expect(nodes[o + 2]).toBe(pos[(base + j) * 3 + 2]);
        expect(nodes[o + 3] as number).toBeGreaterThan(mile);
        mile = nodes[o + 3] as number;
        expect(
          Math.hypot(nodes[o + 4] as number, nodes[o + 5] as number, nodes[o + 6] as number),
        ).toBeCloseTo(1, 5);
        expect(nodes[o + 7]).toBe(yi);
      }
      expect(nodes[base * NODE_TEXELS * 4 + 3]).toBe(0);
    }
  });

  it('每根纱在一个循环里的长度写进纱线表：经线不短于循环的长，通幅的纬线不短于循环的宽', () => {
    const c = cell('hengluo3');
    const mesh = buildMesh(c);
    expect(yarnTexel(mesh.yarns, 0, 1)[2]).toBe(0);
    packNodes(mesh, cellPositions(c), 1.7);
    c.yarns.forEach((y, yi) => {
      const total = yarnTexel(mesh.yarns, yi, 1)[2] as number;
      const across = y.kind === 'weft' ? c.width : c.length;
      expect(total).toBeGreaterThanOrEqual(across - 1e-4);
      expect(total).toBeLessThan(across * 1.6);
    });
  });

  it('经线大致顺着经向，纬线大致顺着纬向', () => {
    const c = cell('gauze');
    const mesh = buildMesh(c);
    const nodes = packNodes(mesh, cellPositions(c), 1.7);
    c.yarns.forEach((y, yi) => {
      const base = mesh.yarnBase[yi] as number;
      const n = mesh.yarnNodes[yi] as number;
      let sx = 0;
      let sy = 0;
      for (let j = 0; j < n; j++) {
        sx += nodes[(base + j) * NODE_TEXELS * 4 + 4] as number;
        sy += nodes[(base + j) * NODE_TEXELS * 4 + 5] as number;
      }
      if (y.kind === 'weft') expect(sx / n).toBeGreaterThan(0.8);
      else expect(sy / n).toBeGreaterThan(0.5);
    });
  });

  it('一根平直的纱：方向正好沿着轴，里程等于走过的距离；高度的起伏按粗细和压扁的比例算进方向', () => {
    const flat: ClothCell = {
      width: 4,
      length: 2,
      groups: 1,
      picks: 1,
      spacing: 1,
      yarns: [
        {
          kind: 'weft',
          color: 'plain',
          stream: 'ground',
          index: 0,
          radius: 0.05,
          wrap: 'x',
          points: Float32Array.from([0, 0, 1, 1, 0, 1, 2, 0, 1, 3, 0, 1]),
        },
        {
          kind: 'ground',
          color: null,
          stream: null,
          index: 0,
          radius: 0.05,
          wrap: null,
          points: Float32Array.from([1, 0, 0, 1, 1, 1]),
        },
      ],
    };
    const mesh = buildMesh(flat);
    const nodes = packNodes(mesh, cellPositions(flat), 2);
    for (let j = 0; j < 4; j++) {
      const o = j * NODE_TEXELS * 4;
      expect(Array.from(nodes.subarray(o + 4, o + 7))).toEqual([1, 0, 0]);
      expect(nodes[o + 3]).toBe(j);
    }
    // 跨过边界回到起点的那一段也算在内。
    expect(yarnTexel(mesh.yarns, 0, 1)[2]).toBe(4);
    // 第二根：平面上走 1，高度升 1 × 粗细 2 × 压扁 0.6 = 1.2。
    const o = 4 * NODE_TEXELS * 4;
    const l = Math.hypot(1, 1.2);
    expect(nodes[o + 4]).toBeCloseTo(0, 6);
    expect(nodes[o + 5]).toBeCloseTo(1 / l, 6);
    expect(nodes[o + 6]).toBeCloseTo(1.2 / l, 6);
    expect(yarnTexel(mesh.yarns, 1, 1)[2]).toBe(1);
  });

  it('可以写进已有的数组（每一帧重复用同一块内存）', () => {
    const c = cell('gauze');
    const mesh = buildMesh(c);
    const pos = cellPositions(c);
    const first = packNodes(mesh, pos, 1.7);
    const moved = Float32Array.from(pos, (v, i) => (i % 3 === 0 ? v + 0.25 : v));
    const again = packNodes(mesh, moved, 1.7, first);
    expect(again).toBe(first);
    expect(again[0]).toBeCloseTo((pos[0] as number) + 0.25, 6);
  });
});

describe('显卡用的表：平铺', () => {
  it('铺的块数盖得住整块布，四周各多一块', () => {
    const mesh = buildMesh(cell('sijing'));
    for (const [w, l] of [
      [10, 7.5],
      [36, 27],
      [72, 54],
    ] as const) {
      const { first, count } = tiling(mesh, w, l);
      expect(first).toEqual([-1, -1]);
      expect((first[0] + count[0] - 1) * mesh.width).toBeGreaterThanOrEqual(w);
      expect((first[1] + count[1] - 1) * mesh.length).toBeGreaterThanOrEqual(l);
      // 一块里是哪根纱用 8 位记：块数不能超过 255。
      expect(count[0]).toBeLessThan(256);
      expect(count[1]).toBeLessThan(256);
    }
  });

  it('所有组织：远看最宽的时候块数也在 255 以内', () => {
    for (const id of Object.keys(WEAVES) as WeaveId[]) {
      const mesh = buildMesh(cell(id));
      const { count } = tiling(mesh, 72, 54);
      expect(count[0], id).toBeLessThan(256);
      expect(count[1], id).toBeLessThan(256);
    }
  });
});
