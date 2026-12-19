import { describe, expect, it } from 'vitest';
import {
  MOTIF_IDS,
  MOTIF_MAX_WIDTH,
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
  motifScales,
  motifWidth,
  motifWraps,
  pinghua,
  swatchTile,
  validateWeave,
} from '../../src/core';

/** 绞纹起花的三种组织：WEAVES 里的标识符。 */
const FIGURED = ['hualuo', 'pinghua', 'jiaohua'] as const;
const FACTORY = { hualuo, pinghua, jiaohua } as const;

/** 按 11 根绞经设计、可以放大的几何纹样；其余三种本身就要 33 根绞经。 */
const NARROW = ['ling', 'bei', 'sheng', 'gui', 'hui', 'sanhua'] as const;
const WIDE = ['juancao', 'yun', 'lei'] as const;

const text = (g: boolean[][]): string[] => g.map((r) => r.map((b) => (b ? '#' : '.')).join(''));

describe('花样大小：网格', () => {
  it.each(NARROW)('%s：原大不变；放大后宽、高都乘以倍数', (id) => {
    const base = motifGrid(id, 1);
    expect(motifCells(id)).toEqual(base);
    for (const s of MOTIF_SCALES) {
      const g = motifGrid(id, s);
      expect(g).toHaveLength(base.length * s);
      for (const row of g) expect(row).toHaveLength(MOTIF_WIDTH * s);
      expect(motifWidth(id, s)).toBe(MOTIF_WIDTH * s);
    }
  });

  it.each(NARROW)('%s：放大 3 倍时每块 3×3 的正中一格就是原来那一格', (id) => {
    const base = motifGrid(id, 1);
    const g = motifGrid(id, 3);
    base.forEach((row, y) => row.forEach((v, x) => expect(g[3 * y + 1]?.[3 * x + 1]).toBe(v)));
  });

  it.each(NARROW)('%s：放大后花部占的比例与原大相近（只顺了斜边，没有变形）', (id) => {
    const share = (g: boolean[][]) => g.flat().filter(Boolean).length / g.flat().length;
    const base = share(motifGrid(id, 1));
    for (const s of [2, 3] as const)
      expect(Math.abs(share(motifGrid(id, s)) - base)).toBeLessThan(0.08);
  });

  it.each(NARROW)('%s：左右对称的花样放大后仍对称；整列是地的边放大后仍是地', (id) => {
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
        if (!motifScales(motif).includes(s)) continue;
        for (const n of [11, motifWidth(motif, s)]) {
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

describe('宽花样：卷草、祥云、雷纹', () => {
  it('内置花样就是这九种：六种 11 根宽、能放大，三种 33 根宽、只有原大', () => {
    expect([...MOTIF_IDS]).toEqual([...NARROW, ...WIDE]);
    for (const id of NARROW) {
      expect(motifWidth(id)).toBe(MOTIF_WIDTH);
      expect(motifScales(id)).toEqual([1, 2, 3]);
    }
    for (const id of WIDE) {
      expect(motifWidth(id)).toBe(MOTIF_MAX_WIDTH);
      expect(motifScales(id)).toEqual([1]);
      for (const row of motifGrid(id)) expect(row).toHaveLength(MOTIF_MAX_WIDTH);
    }
    // 任何花样、任何允许的倍数，都不超过最宽的限度。
    for (const id of MOTIF_IDS)
      for (const s of motifScales(id))
        expect(motifWidth(id, s)).toBeLessThanOrEqual(MOTIF_MAX_WIDTH);
  });

  it.each(WIDE)('%s：线条有粗细——花部占两到六成，没有孤零零的一格', (id) => {
    const g = motifGrid(id);
    const rows = g.length;
    const cols = MOTIF_MAX_WIDTH;
    const at = (y: number, x: number) =>
      g[((y % rows) + rows) % rows]?.[((x % cols) + cols) % cols] === true;
    const share = g.flat().filter(Boolean).length / (rows * cols);
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.6);
    // 花样上下左右循环相接：每个花部格在循环意义下至少有一个相邻的花部格。
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++)
        if (at(y, x))
          expect(at(y, x - 1) || at(y, x + 1) || at(y - 1, x) || at(y + 1, x), `${y},${x}`).toBe(
            true,
          );
  });

  it('祥云两朵错开：后半个循环是前半个横移 16 根绞经', () => {
    const g = text(motifGrid('yun'));
    expect(g).toHaveLength(22);
    for (let y = 0; y < 11; y++) {
      const row = g[y] as string;
      expect(g[y + 11]).toBe(row.slice(-16) + row.slice(0, -16));
    }
  });

  it('三维画面里的织机取正中 11 根；“织成的布”按 33 根整宽织，左右相接', () => {
    for (const id of WIDE) {
      const full = motifGrid(id);
      expect(motifCells(id, 11)).toEqual(full.map((r) => r.slice(11, 22)));
      expect(motifCells(id, 33)).toEqual(full);
      expect(motifWraps(id, 11)).toBe(false);
      expect(motifWraps(id, 33)).toBe(true);
    }
  });

  it.each(WIDE)('%s：整宽横向铺开时接缝两边不抢同一根地经', (id) => {
    const n = MOTIF_MAX_WIDTH;
    for (const weave of ['hualuo', 'pinghua'] as const) {
      const def = FACTORY[weave](n, id);
      expect(validateWeave(def)).toEqual([]);
      def.picks.forEach((cells, r) => {
        const last = cells[n - 1];
        const first = cells[0];
        const firstFlower = def.motif?.[r]?.[0] === true;
        const clash = last?.pos === 1 && (weave === 'hualuo' ? first?.pos === -1 : firstFlower);
        expect(clash, `${weave} 第 ${r} 梭`).toBe(false);
      });
    }
  });

  it('“织成的布”的横向循环宽度是 11 根绞经花样的 3 倍', () => {
    for (const weave of FIGURED) {
      const w1 = swatchTile(buildLoom(WEAVES[weave]('ling', 1, MOTIF_WIDTH))).width;
      const w3 = swatchTile(buildLoom(WEAVES[weave]('juancao', 1, MOTIF_MAX_WIDTH))).width;
      expect(w3).toBeCloseTo(w1 * 3, 6);
    }
  });
});
