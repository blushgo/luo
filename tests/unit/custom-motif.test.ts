import { describe, expect, it } from 'vitest';
import {
  CUSTOM_MAX_ROWS,
  MOTIF_IDS,
  MOTIF_SCALES,
  MOTIF_WIDTH,
  WEAVES,
  buildLoom,
  decodeMotif,
  encodeMotif,
  isCustomMotif,
  motifCells,
  motifGrid,
  validateWeave,
} from '../../src/core';
import type { Motif, MotifScale } from '../../src/core';
import { formatRoute, motifOf, parseRoute, scaleOf } from '../../src/ui/route';

const FIGURED = ['hualuo', 'pinghua', 'jiaohua'] as const;

/** 可重复的伪随机数（LCG），让“随便画”的测试每次都一样。 */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomGrid(rand: () => number, rows: number, density: number): boolean[][] {
  return Array.from({ length: rows }, () =>
    Array.from({ length: MOTIF_WIDTH }, () => rand() < density),
  );
}

const row = (s: string): boolean[] => Array.from(s, (ch) => ch === '#');

/** 几种容易出问题的画法：全花、全地、棋盘、竖条、只有边上两根、一行。 */
const EDGE_CASES: Record<string, boolean[][]> = {
  全花: [row('###########'), row('###########')],
  全地: [row('...........'), row('...........')],
  棋盘: [row('#.#.#.#.#.#'), row('.#.#.#.#.#.')],
  竖条: [row('##..##..##.'), row('##..##..##.'), row('##..##..##.')],
  两边: [row('#.........#'), row('...........')],
  一行: [row('.#..###..#.')],
  最长: Array.from({ length: CUSTOM_MAX_ROWS }, (_, c) =>
    row(c % 2 ? '.###.#.###.' : '#.#.###.#.#'),
  ),
};

describe('自己画的花样：编码', () => {
  it.each(MOTIF_IDS)('内置花样 %s 写成字串再读回来不变，网格也和内置的一样', (id) => {
    const grid = motifGrid(id);
    const code = encodeMotif(grid);
    expect(isCustomMotif(code)).toBe(true);
    expect(code).toHaveLength(1 + 3 * grid.length);
    expect(decodeMotif(code)).toEqual(grid);
    for (const s of MOTIF_SCALES) expect(motifGrid(code, s)).toEqual(motifGrid(id, s));
  });

  it('位序：第 0 根绞经是最高位', () => {
    expect(encodeMotif([row('#..........')])).toBe('x400');
    expect(encodeMotif([row('..........#')])).toBe('x001');
    expect(encodeMotif([row('.....#.....')])).toBe('x020');
    expect(encodeMotif([row('###########'), row('...........')])).toBe('x7ff000');
  });

  it('每行只取 11 根：多出的忽略，不足的算地部', () => {
    expect(encodeMotif([[...row('###########'), true, true]])).toBe('x7ff');
    expect(encodeMotif([row('##')])).toBe('x600');
  });

  it('认不出的字串都不算', () => {
    for (const bad of [
      '',
      'x',
      'x12',
      'x1234',
      'x800', // 超出 11 位
      'x7FF', // 只认小写
      'y7ff',
      'ling',
      'x7ff-',
      'x7ff.2',
      `x${'000'.repeat(CUSTOM_MAX_ROWS + 1)}`,
    ]) {
      expect(isCustomMotif(bad), bad).toBe(false);
      expect(decodeMotif(bad), bad).toBeNull();
    }
    expect(isCustomMotif(null)).toBe(false);
    expect(isCustomMotif(undefined)).toBe(false);
    expect(isCustomMotif(`x${'000'.repeat(CUSTOM_MAX_ROWS)}`)).toBe(true);
  });

  it('行数不在 1 到上限之间时拒绝编码', () => {
    expect(() => encodeMotif([])).toThrow();
    expect(() =>
      encodeMotif(Array.from({ length: CUSTOM_MAX_ROWS + 1 }, () => row('#'))),
    ).toThrow();
  });

  it('认不出的花样退回默认花样', () => {
    expect(motifGrid('nope' as Motif)).toEqual(motifGrid('ling'));
  });

  it('网格缓存有上限，画很多笔以后取回的仍然正确', () => {
    const rand = rng(7);
    const codes = Array.from({ length: 200 }, () => encodeMotif(randomGrid(rand, 4, 0.5)));
    for (const code of codes) expect(motifGrid(code)).toEqual(decodeMotif(code));
  });

  it('放大：宽高都乘以倍数，三维画面里取正中 11 根', () => {
    const code = encodeMotif(EDGE_CASES['两边'] as boolean[][]);
    for (const s of MOTIF_SCALES) {
      const g = motifGrid(code, s);
      expect(g).toHaveLength(2 * s);
      for (const r of g) expect(r).toHaveLength(MOTIF_WIDTH * s);
      const crop = motifCells(code, MOTIF_WIDTH, s);
      const off = Math.floor((MOTIF_WIDTH * s - MOTIF_WIDTH) / 2);
      expect(crop).toEqual(g.map((r) => r.slice(off, off + MOTIF_WIDTH)));
    }
  });
});

describe('自己画的花样：织机', () => {
  for (const [name, grid] of Object.entries(EDGE_CASES)) {
    const code = encodeMotif(grid);
    for (const id of FIGURED) {
      it.each(MOTIF_SCALES)(`${name} · ${id} · %i 倍：数据成立，织机搭得起来`, (s) => {
        const def = WEAVES[id](code, s);
        expect(validateWeave(def)).toEqual([]);
        expect(def.picks).toHaveLength(grid.length * s * 4);
        expect(() => buildLoom(def)).not.toThrow();
      });
    }
  }

  it('随便画 60 张（行数、疏密、倍数都随机），三种组织都成立', () => {
    const rand = rng(20261219);
    for (let n = 0; n < 60; n++) {
      const rows = 1 + Math.floor(rand() * CUSTOM_MAX_ROWS);
      const code = encodeMotif(randomGrid(rand, rows, rand()));
      const scale = MOTIF_SCALES[Math.floor(rand() * MOTIF_SCALES.length)] as MotifScale;
      for (const id of FIGURED) {
        const def = WEAVES[id](code, scale);
        expect(validateWeave(def), `${id}.${code}.${scale}`).toEqual([]);
        // “织成的布”按整个花样宽度建模，也要成立。
        expect(validateWeave(WEAVES[id](code, scale, MOTIF_WIDTH * scale))).toEqual([]);
      }
    }
  });

  it('织机上的花纹就是画的格子', () => {
    const grid = EDGE_CASES['竖条'] as boolean[][];
    const def = WEAVES.hualuo(encodeMotif(grid));
    expect(def.motif?.filter((_, r) => r % 4 === 0)).toEqual(grid);
  });
});

describe('自己画的花样：地址栏', () => {
  const code = encodeMotif([row('.....#.....'), row('...#####...'), row('.....#.....')]);

  it('写进地址栏、读回来不变；倍数一起保留', () => {
    for (const weave of FIGURED) {
      for (const scale of MOTIF_SCALES) {
        const hash = formatRoute({ weave, view: 'top', motif: code, scale });
        const back = parseRoute(hash);
        expect(motifOf(back)).toBe(code);
        expect(scaleOf(back)).toBe(scale);
        expect(formatRoute(back)).toBe(hash);
      }
    }
    expect(formatRoute({ weave: 'hualuo', view: 'top', motif: code })).toBe(`#hua.${code}-top`);
    expect(formatRoute({ weave: 'hualuo', view: 'top', motif: code, scale: 2 })).toBe(
      `#hua.${code}.2-top`,
    );
  });

  it('不能换花样的组织忽略它；坏掉的字串退回默认花样', () => {
    expect(parseRoute(`#sha.${code}-top`)).toEqual({ weave: 'gauze', view: 'top' });
    expect(parseRoute('#hua.x80-top')).toEqual({ weave: 'hualuo', view: 'top' });
    expect(parseRoute('#hua.x800.2-top')).toEqual({ weave: 'hualuo', view: 'top' });
    expect(motifOf({ weave: 'hualuo', view: 'top', motif: 'x80' as Motif })).toBe('ling');
  });
});
