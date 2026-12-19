import { describe, expect, it } from 'vitest';
import {
  MOTIF_IDS,
  MOTIF_SCALES,
  MOTIF_WIDTH,
  WEAVES,
  buildLoom,
  cellAt,
  hualuo,
  inFlower,
  jiaohua,
  motifCells,
  motifGrid,
  pinghua,
  swatchTile,
  validateWeave,
} from '../../src/core';

/** 绞纹起花的三种组织：WEAVES 里的标识符。 */
const FIGURED = ['hualuo', 'pinghua', 'jiaohua'] as const;
const FACTORY = { hualuo, pinghua, jiaohua } as const;

const text = (g: boolean[][]): string[] => g.map((r) => r.map((b) => (b ? '#' : '.')).join(''));

describe('花样大小：网格', () => {
  it.each(MOTIF_IDS)('%s：原大不变；放大后宽、高都乘以倍数', (id) => {
    const base = motifGrid(id, 1);
    expect(motifCells(id)).toEqual(base);
    for (const s of MOTIF_SCALES) {
      const g = motifGrid(id, s);
      expect(g).toHaveLength(base.length * s);
      for (const row of g) expect(row).toHaveLength(MOTIF_WIDTH * s);
    }
  });

  it.each(MOTIF_IDS)('%s：放大 3 倍时每块 3×3 的正中一格就是原来那一格', (id) => {
    const base = motifGrid(id, 1);
    const g = motifGrid(id, 3);
    base.forEach((row, y) => row.forEach((v, x) => expect(g[3 * y + 1]?.[3 * x + 1]).toBe(v)));
  });

  it.each(MOTIF_IDS)('%s：放大后花部占的比例与原大相近（只顺了斜边，没有变形）', (id) => {
    const share = (g: boolean[][]) => g.flat().filter(Boolean).length / g.flat().length;
    const base = share(motifGrid(id, 1));
    for (const s of [2, 3] as const)
      expect(Math.abs(share(motifGrid(id, s)) - base)).toBeLessThan(0.08);
  });

  it.each(MOTIF_IDS)('%s：左右对称的花样放大后仍对称；整列是地的边放大后仍是地', (id) => {
    const base = text(motifGrid(id, 1));
    const mirrored = (rows: string[]) => rows.every((r) => r === [...r].reverse().join(''));
    const edgeGround = base.every((r) => r[0] === '.' && r[r.length - 1] === '.');
    for (const s of [2, 3] as const) {
      const g = text(motifGrid(id, s));
      if (mirrored(base)) expect(mirrored(g)).toBe(true);
      if (edgeGround) for (const r of g) expect(`${r.at(0)}${r.at(-1)}`).toBe('..');
    }
  });

  it('菱纹放大后斜边是细台阶：每行花部比上一行宽，宽度变化不超过两倍放大率', () => {
    for (const s of [2, 3] as const) {
      const widths = text(motifGrid('ling', s))
        .map((r) => r.split('').filter((c) => c === '#').length)
        .filter((w) => w > 0);
      const top = widths.slice(0, widths.indexOf(Math.max(...widths)) + 1);
      for (let i = 1; i < top.length; i++) {
        const step = (top[i] as number) - (top[i - 1] as number);
        expect(step).toBeGreaterThanOrEqual(0);
        expect(step).toBeLessThanOrEqual(4 * s);
      }
    }
  });

  it('三维画面里的织机（11 根绞经）取放大后网格的正中一段', () => {
    for (const s of MOTIF_SCALES) {
      const full = motifGrid('gui', s);
      const off = Math.floor((MOTIF_WIDTH * s - 11) / 2);
      expect(motifCells('gui', 11, s)).toEqual(full.map((r) => r.slice(off, off + 11)));
      expect(motifCells('gui', MOTIF_WIDTH * s, s)).toEqual(full);
    }
  });
});

describe('花样大小：组织', () => {
  for (const weave of FIGURED) {
    it.each(MOTIF_SCALES)(`${weave}：放大 %i 倍时每种花样都织得成`, (s) => {
      for (const motif of MOTIF_IDS) {
        for (const n of [11, MOTIF_WIDTH * s]) {
          const def = FACTORY[weave](n, motif, s);
          expect(validateWeave(def), `${motif} ${n}`).toEqual([]);
          const rows = motifGrid(motif, s).length;
          expect(def.picks).toHaveLength(rows * 4);
          expect(def.groups).toHaveLength(n);
          expect(() => buildLoom(def)).not.toThrow();
        }
      }
    });
  }

  it('WEAVES 的花样、倍数、绞经数参数传到组织里；不能换花样的组织忽略它们', () => {
    expect(WEAVES.hualuo('gui', 3, 33)).toEqual(hualuo(33, 'gui', 3));
    expect(WEAVES.jiaohua('sheng', 2)).toEqual(jiaohua(11, 'sheng', 2));
    expect(WEAVES.gauze('gui', 3, 33)).toEqual(WEAVES.gauze());
  });

  it('花罗放大 2 倍：花部的绞经第 3 梭绕左邻，与放大后的网格一致', () => {
    const def = hualuo(22, 'ling', 2);
    for (let c = 0; c < def.picks.length / 4; c++) {
      for (let k = 0; k < 22; k++) {
        if (inFlower(c, k, 22, 'ling', 2)) expect(cellAt(def, c * 4 + 2, k).pos).toBe(-1);
      }
    }
  });

  it('“织成的布”按花样整宽建模：横向循环宽度随倍数增长', () => {
    for (const weave of FIGURED) {
      const w1 = swatchTile(buildLoom(WEAVES[weave]('ling', 1, MOTIF_WIDTH))).width;
      for (const s of [2, 3] as const) {
        const ws = swatchTile(buildLoom(WEAVES[weave]('ling', s, MOTIF_WIDTH * s))).width;
        expect(ws).toBeCloseTo(w1 * s, 6);
      }
    }
  });
});
