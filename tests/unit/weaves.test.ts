import { describe, expect, it } from 'vitest';
import { DIM, WEAVES, buildLoom, cellAt, gauze, hengluo, validateWeave } from '../../src/core';
import type { WeaveDef } from '../../src/core';
import { WEAVE_IDS } from './helpers/sim';

describe('组织数据', () => {
  it.each(WEAVE_IDS)('%s 通过织造合理性检查', (id) => {
    const weave = (WEAVES[id] as () => WeaveDef)();
    expect(validateWeave(weave)).toEqual([]);
    expect(weave.id).toBe(id);
  });

  it('二经绞纱：两梭一循环，每梭换边，绞经始终在上', () => {
    const w = gauze();
    expect(w.picks).toHaveLength(2);
    for (let g = 0; g < w.groups.length; g++) {
      expect(cellAt(w, 0, g)).toEqual({ pos: -1, dUp: true });
      expect(cellAt(w, 1, g)).toEqual({ pos: 0, dUp: true });
      expect(cellAt(w, -1, g)).toEqual(cellAt(w, 1, g));
    }
  });

  it.each([3, 5, 7])('横罗 %i 梭：平纹段内绞经与地经轮流在上，段间绞一次', (n) => {
    const w = hengluo(n);
    expect(w.picks).toHaveLength(2 * n);
    let twists = 0;
    for (let r = 0; r < 2 * n; r++) {
      const cur = cellAt(w, r, 0);
      const next = cellAt(w, r + 1, 0);
      if (cur.pos !== next.pos) {
        twists++;
        // 绞口两侧的两梭，绞经都压在纬线上。
        expect(cur.dUp && next.dUp).toBe(true);
      } else {
        // 平纹：上下轮换。
        expect(next.dUp).toBe(!cur.dUp);
      }
    }
    expect(twists).toBe(2);
  });

  it('横罗的梭数必须是奇数', () => {
    expect(() => hengluo(4)).toThrow();
  });

  it('检查能发现：两根绞经抢同一根地经', () => {
    // 地 绞 地 绞 相间；第 0 组向右绕、第 1 组向左绕，抢中间那根地经。
    const s = 0.32;
    const weave: WeaveDef = {
      id: 'bad',
      ends: [
        { kind: 'ground', group: 0, x: 0 },
        { kind: 'doup', group: 0, x: s },
        { kind: 'ground', group: 1, x: 2 * s },
        { kind: 'doup', group: 1, x: 3 * s },
      ],
      groups: [
        { doup: 1, grounds: [0], wrapLeft: [0], wrapRight: [2] },
        { doup: 3, grounds: [2], wrapLeft: [2], wrapRight: [] },
      ],
      picks: [
        [
          { pos: 1, dUp: true },
          { pos: -1, dUp: true },
        ],
        [
          { pos: 0, dUp: true },
          { pos: 0, dUp: true },
        ],
      ],
      beater: 'sword',
      clothLength: 4,
    };
    const problems = validateWeave(weave);
    expect(problems.some((p) => p.includes('抢同一根地经'))).toBe(true);
    expect(() => buildLoom(weave)).toThrow();
  });

  it('检查能发现：绞经要绕别组的地经却还用筘', () => {
    const s = 0.32;
    const weave: WeaveDef = {
      id: 'bad-reed',
      ends: [
        { kind: 'ground', group: 0, x: 0 },
        { kind: 'doup', group: 0, x: s },
        { kind: 'ground', group: 1, x: 2 * s },
        { kind: 'doup', group: 1, x: 3 * s },
      ],
      groups: [
        { doup: 1, grounds: [0], wrapLeft: [0], wrapRight: [2] },
        { doup: 3, grounds: [2], wrapLeft: [2], wrapRight: [] },
      ],
      picks: [
        [
          { pos: 0, dUp: true },
          { pos: 0, dUp: true },
        ],
      ],
      beater: 'reed',
      clothLength: 4,
    };
    expect(validateWeave(weave).some((p) => p.includes('无法穿筘'))).toBe(true);
  });

  it('检查能发现：用到的横向位置没有对应的绞综', () => {
    const w = gauze(2);
    (w.picks[0] as { pos: number }[])[0] = { pos: 1 } as never;
    (w.picks[0] as unknown[])[0] = { pos: 1, dUp: true };
    expect(validateWeave(w).some((p) => p.includes('没有右绞综'))).toBe(true);
  });

  it('尺寸留有余量：各处间隙都不小于两线半径之和', () => {
    const rr = DIM.rDoup + DIM.rGround;
    expect(DIM.off).toBeGreaterThan(rr);
    expect(DIM.dDoup + DIM.dGround).toBeGreaterThan(rr);
    expect(DIM.restDrop).toBeGreaterThan(rr);
    expect(DIM.hDoup + DIM.weftWave).toBeGreaterThanOrEqual(DIM.rDoup + DIM.rWeft);
    expect(DIM.hGround + DIM.weftWave).toBeGreaterThanOrEqual(DIM.rGround + DIM.rWeft);
  });
});
