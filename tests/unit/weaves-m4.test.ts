import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOTIF,
  MOTIF_IDS,
  STAGES,
  buildLoom,
  cellAt,
  computeFrame,
  stageSkipped,
  suppAt,
  validateWeave,
  zhijin,
} from '../../src/core';
import type { LoomModel, MotifId, SuppPick } from '../../src/core';
import { loomOf } from './helpers/sim';

const keyOf = (id: string, motif: MotifId): string =>
  motif === DEFAULT_MOTIF ? id : `${id}.${motif}`;

/** 第 r 梭第 g 组是否在花部。 */
const flowerAt = (m: LoomModel, r: number, g: number): boolean =>
  m.weave.motif?.[((r % m.period) + m.period) % m.period]?.[g] === true;

describe.each(MOTIF_IDS)('罗地平纹花 · %s', (motif) => {
  const m = loomOf(keyOf('pinghua', motif));
  const w = m.weave;
  const n = w.groups.length;

  it('通过合理性检查，有花部也有地部', () => {
    expect(validateWeave(w)).toEqual([]);
    const cells = w.motif?.flat() ?? [];
    expect(cells.some(Boolean)).toBe(true);
    expect(cells.some((c) => !c)).toBe(true);
  });

  it('花部不绞：四梭平纹从“绞经在下”开始、以“绞经在上”结束；地部照四经绞走', () => {
    for (let c = 0; c < m.period / 4; c++) {
      for (let k = 0; k < n; k++) {
        const cells = [0, 1, 2, 3].map((i) => cellAt(w, c * 4 + i, k));
        if (flowerAt(m, c * 4, k)) {
          expect(cells.map((x) => x.pos)).toEqual([0, 0, 0, 0]);
          expect(cells.map((x) => x.dUp)).toEqual([false, true, false, true]);
        } else {
          const third = flowerAt(m, c * 4, k + 1) ? 0 : 1;
          expect(cells.map((x) => x.pos)).toEqual([-1, 0, third, 0]);
          expect(cells.every((x) => x.dUp)).toBe(true);
        }
      }
    }
  });

  it('花部的绞经和地经一上一下交织：逐梭轮流提起', () => {
    for (let r = 0; r < m.period; r++) {
      w.groups.forEach((g, k) => {
        if (!flowerAt(m, r, k)) return;
        const doupUp = m.lift[r]?.[g.doup];
        expect(doupUp).toBe(r % 2 === 1);
        for (const ge of g.grounds) expect(m.lift[r]?.[ge]).toBe(!doupUp);
      });
    }
  });

  it('地部的绞经不去绕花部的地经', () => {
    for (let r = 0; r < m.period; r++) {
      w.groups.forEach((g, k) => {
        const { pos } = cellAt(w, r, k);
        if (pos === 1) expect(flowerAt(m, r, k + 1), `第 ${r} 梭第 ${k} 组`).toBe(false);
        if (pos === -1) expect(flowerAt(m, r, k)).toBe(false);
        void g;
      });
    }
  });
});

describe.each(MOTIF_IDS)('平纹地绞花 · %s', (motif) => {
  const m = loomOf(keyOf('jiaohua', motif));
  const w = m.weave;
  const n = w.groups.length;

  it('能穿筘：每根绞经只绕自己左边的地经，没有乙组绞综', () => {
    expect(validateWeave(w)).toEqual([]);
    expect(w.beater).toBe('reed');
    expect(w.groups.every((g) => g.wrapRight.length === 0)).toBe(true);
    expect(m.shafts.some((s) => s.kind === 'doupB')).toBe(false);
  });

  it('地部是真正的平纹：绞经不换边，和地经逐梭轮流提起', () => {
    let checked = 0;
    for (let r = 0; r < m.period; r++) {
      w.groups.forEach((g, k) => {
        if (flowerAt(m, r, k)) return;
        expect(cellAt(w, r, k).pos).toBe(0);
        const doupUp = m.lift[r]?.[g.doup];
        expect(doupUp).toBe(r % 2 === 0);
        for (const ge of g.grounds) expect(m.lift[r]?.[ge]).toBe(!doupUp);
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('花部每两梭绞一次，从奇数梭开始；绞经始终压在纬线上', () => {
    let twists = 0;
    for (let r = 0; r < m.period; r++) {
      for (let k = 0; k < n; k++) {
        if (!flowerAt(m, r, k)) continue;
        const c = cellAt(w, r, k);
        expect(c.dUp).toBe(true);
        const starts = !flowerAt(m, r - 1, k);
        if (starts) expect(r % 2, `第 ${r} 梭第 ${k} 组`).toBe(1);
        // 花部内部 -1、0 交替：奇数梭绕左邻，偶数梭回原位。
        expect(c.pos).toBe(r % 2 === 1 ? -1 : 0);
        if (c.pos === -1) twists++;
      }
    }
    expect(twists).toBeGreaterThan(0);
  });
});

/** 第 r 梭的附加纬（没有则为 null）。 */
const suppOf = (m: LoomModel, r: number): SuppPick | null => suppAt(m.weave, r) ?? null;

describe.each(['zhijin', 'zhuanghua'])('加纬显花 · %s', (id) => {
  const m = loomOf(id);
  const w = m.weave;
  const suppRows = [...Array(m.period).keys()].filter((r) => suppOf(m, r));

  it('附加纬梭前后绞经不换边，“绞转”被跳过', () => {
    expect(suppRows.length).toBeGreaterThan(0);
    for (const r of suppRows) {
      for (let g = 0; g < w.groups.length; g++) {
        expect(cellAt(w, r, g).pos).toBe(cellAt(w, r - 1, g).pos);
        expect(cellAt(w, r + 1, g).pos).toBe(cellAt(w, r, g).pos);
      }
      expect(stageSkipped(m, r, 'twist')).toBe(true);
    }
  });

  it('附加纬梭的提升完全由 over 决定（不在挖梭范围里的经线除外）', () => {
    for (const r of suppRows) {
      const sp = suppOf(m, r) as SuppPick;
      w.ends.forEach((e, i) => {
        const inside = sp.mode === 'through' || sp.spans.some((s) => s.x0 <= e.x && e.x <= s.x1);
        if (inside) expect(m.lift[r]?.[i], `第 ${r} 梭第 ${i} 根`).toBe(sp.over[i]);
      });
    }
  });

  it('花纹处附加纬浮在布面：绞经都在下面，地经每隔两组钉一次', () => {
    let faceGroups = 0;
    for (const r of suppRows) {
      const sp = suppOf(m, r) as SuppPick;
      // 显花的组：通梭看绞经是否在金线下面；挖梭看是否在某一段的范围里（范围外 over 无意义）。
      const face = w.groups.map((g) => {
        const x = w.ends[g.doup]?.x ?? NaN;
        const inSpan = sp.mode === 'through' || sp.spans.some((s) => s.x0 <= x && x <= s.x1);
        return inSpan && sp.over[g.doup] === false;
      });
      let run = 0;
      w.groups.forEach((g, k) => {
        // 显花的组里绞经一定在下面；钉结的地经在上面。
        const bound = g.grounds.some((ge) => sp.over[ge] === true);
        if (!face[k]) {
          run = 0;
          return;
        }
        faceGroups++;
        run = bound ? 0 : run + 1;
        expect(run, `第 ${r} 梭第 ${k} 组`).toBeLessThanOrEqual(2);
      });
    }
    expect(faceGroups).toBeGreaterThan(0);
  });
});

describe('织金罗', () => {
  const m = loomOf('zhijin');

  it('金线是通梭，有自己的一把梭子；地纬改成本色，好和金线区分', () => {
    const through = m.streams.findIndex((s) => s.kind === 'through');
    expect(through).toBeGreaterThan(0);
    expect(m.streams[through]?.color).toBe('gold');
    expect(m.streams[0]?.color).toBe('linen');
    expect(m.shuttles).toEqual([0, through]);
  });

  it('花纹以外经线全部提起，金线沉到布背', () => {
    let back = 0;
    for (let r = 0; r < m.period; r++) {
      const sp = suppOf(m, r);
      if (!sp) continue;
      if (sp.over.every(Boolean)) back++;
    }
    expect(back).toBeGreaterThan(0);
  });

  it('金线往返在一个循环里闭合；少投一梭金线就闭合不了，搭机时报错', () => {
    const w = zhijin();
    const r = (w.supp ?? []).findIndex((s) => s !== null);
    w.picks.splice(r, 1);
    w.supp?.splice(r, 1);
    expect(() => buildLoom(w)).toThrow(/闭合不了/);
  });

  it('两把梭子不相撞：金线梭飞过地纬梭停的地方时，地纬梭已经放低；高度变化连续', () => {
    // 梭身半长 0.52、连纬管高约 0.19（见 scene.ts）。
    const LEN = 1.04;
    const HEIGHT = 0.19;
    let crossings = 0;
    let prevY: number[] | null = null;
    for (let pick = 0; pick < m.period * 2; pick++) {
      for (const stage of STAGES) {
        if (stageSkipped(m, pick, stage)) continue;
        for (let i = 0; i <= 20; i++) {
          const f = computeFrame(m, { pick, stage, progress: i / 20 });
          const [a, b] = f.shuttles;
          if (!a || !b) throw new Error('织金罗应有两把梭子');
          const apart = Math.abs(a.x - b.x) >= LEN || Math.abs(a.y - b.y) >= HEIGHT;
          expect(apart, `第 ${pick} 梭 ${stage} ${i / 20}`).toBe(true);
          if (Math.abs(a.x - b.x) < LEN) crossings++;
          // 投纬时在飞的那把一定在投梭的高度。
          if (stage === 'insert' && i > 0 && i < 20)
            expect(Math.max(a.y, b.y)).toBeCloseTo(m.shuttleY, 6);
          const ys = [a.y, b.y];
          if (prevY)
            ys.forEach((y, q) => expect(Math.abs(y - (prevY?.[q] ?? y))).toBeLessThan(0.08));
          prevY = ys;
        }
      }
    }
    // 确实有“从上面飞过”的时刻，否则这条检查是空的。
    expect(crossings).toBeGreaterThan(0);
  });

  it('只有一把梭子的组织不受影响：梭子始终在投梭的高度', () => {
    const one = loomOf('sijing');
    for (const stage of STAGES) {
      if (stageSkipped(one, 1, stage)) continue;
      for (const progress of [0, 0.5, 1])
        expect(computeFrame(one, { pick: 1, stage, progress }).shuttle.y).toBe(one.shuttleY);
    }
  });
});

describe('妆花罗', () => {
  const m = loomOf('zhuanghua');
  const w = m.weave;

  it('挖梭：每行各段互不重叠，颜色只有彩纬几种', () => {
    let rows = 0;
    for (let r = 0; r < m.period; r++) {
      const sp = suppOf(m, r);
      if (!sp) continue;
      expect(sp.mode).toBe('patch');
      if (sp.mode !== 'patch') continue;
      rows++;
      const spans = [...sp.spans].sort((a, b) => a.x0 - b.x0);
      spans.forEach((s, i) => {
        expect(['rose', 'jade']).toContain(s.color);
        if (i > 0) expect(s.x0).toBeGreaterThan((spans[i - 1] as typeof s).x1);
      });
    }
    expect(rows).toBeGreaterThan(0);
  });

  it('不在任何一段里的经线保持上一梭的位置', () => {
    for (let r = 0; r < m.period; r++) {
      const sp = suppOf(m, r);
      if (!sp || sp.mode !== 'patch') continue;
      w.ends.forEach((e, i) => {
        if (sp.spans.some((s) => s.x0 <= e.x && e.x <= s.x1)) return;
        expect(m.lift[r]?.[i]).toBe(m.lift[(r - 1 + m.period) % m.period]?.[i]);
      });
    }
  });

  it('彩纬各段只在自己的范围里', () => {
    for (let r = 0; r < m.period; r++) {
      const sp = suppOf(m, r);
      if (!sp || sp.mode !== 'patch') continue;
      for (const seg of m.segs[r] ?? []) {
        if (m.streams[seg.stream]?.kind !== 'patch') continue;
        const lo = m.weftX[seg.i0] as number;
        const hi = m.weftX[seg.i1] as number;
        const span = sp.spans.find((s) => s.x0 - 1e-6 <= lo && hi <= s.x1 + 1e-6);
        expect(span, `第 ${r} 梭 [${lo}, ${hi}]`).toBeDefined();
        expect(m.streams[seg.stream]?.color).toBe(span?.color);
      }
    }
  });

  it('小纬管只在投彩纬那一梭的投纬阶段出现', () => {
    const sizes = (pick: number, stage: (typeof STAGES)[number], progress: number): number[] => {
      const f = computeFrame(m, { pick, stage, progress });
      return [...Array(f.bobbins.length / 4).keys()].map((k) => f.bobbins[k * 4 + 3] as number);
    };
    let shown = 0;
    for (let r = 0; r < m.period; r++) {
      const patch = suppOf(m, r)?.mode === 'patch';
      for (const stage of STAGES) {
        if (stageSkipped(m, r, stage)) continue;
        const s = sizes(r, stage, 0.5);
        if (stage === 'insert' && patch) {
          expect(
            s.some((v) => v > 0),
            `第 ${r} 梭`,
          ).toBe(true);
          shown++;
        } else {
          expect(
            s.every((v) => v === 0),
            `第 ${r} 梭 ${stage}`,
          ).toBe(true);
        }
      }
    }
    expect(shown).toBeGreaterThan(0);
  });
});
