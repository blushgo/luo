import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOTIF,
  DIM,
  LOOP_SUBDIV,
  MOTIF_IDS,
  MOTIF_WIDTH,
  cellAt,
  computeFrame,
  hualuo,
  inFlower,
  motifCells,
  pickInfo,
  validateWeave,
} from '../../src/core';
import type { EndModel, HealdKind } from '../../src/core';
import { atZ } from './helpers/geometry';
import { loomOf } from './helpers/sim';

const kinds = (id: Parameters<typeof loomOf>[0]): HealdKind[] =>
  loomOf(id).shafts.map((s) => s.kind);

describe('直罗', () => {
  const m = loomOf('zhiluo');
  const w = m.weave;

  it('每三组里一组每梭都绞，另两组只织平纹', () => {
    w.groups.forEach((g, gi) => {
      const a = cellAt(w, 0, gi);
      const b = cellAt(w, 1, gi);
      if (gi % 3 === 0) {
        expect([a.pos, b.pos]).toEqual([-1, 0]);
        expect(a.dUp && b.dUp).toBe(true);
        expect(g.wrapLeft).toHaveLength(1);
      } else {
        expect([a.pos, b.pos]).toEqual([0, 0]);
        expect(a.dUp).toBe(!b.dUp);
        expect(g.wrapLeft).toHaveLength(0);
      }
    });
  });

  it('平纹组的两根线都按地经显示（颜色、粗细）', () => {
    w.groups.forEach((g, gi) => {
      const doup = m.ends[g.doup] as EndModel;
      expect(doup.plain).toBe(gi % 3 !== 0);
      expect(doup.radius).toBe(gi % 3 === 0 ? DIM.rDoup : DIM.rGround);
    });
  });

  it('织机：一片绞综、两片地综（绞组的不动、平纹组的提起）、一片共用的后综', () => {
    expect(kinds('zhiluo')).toEqual(['doupA', 'ground', 'ground', 'back']);
    expect(m.loops).toHaveLength(w.groups.length / 3);
    const info0 = pickInfo(m, 0);
    expect(info0.lift).toEqual({ doupA: true, doupB: false, back: false, ground: true });
    const info1 = pickInfo(m, 1);
    expect(info1.lift).toEqual({ doupA: false, doupB: false, back: true, ground: false });
  });
});

describe('三经绞罗', () => {
  const m = loomOf('sanjing');

  it('一根绞经同时绕过两根地经，两根地经同动', () => {
    for (const g of m.weave.groups) {
      expect(g.grounds).toHaveLength(2);
      expect(g.wrapLeft).toEqual(g.grounds);
      const doup = m.ends[g.doup] as EndModel;
      const xs = g.grounds.map((i) => (m.ends[i] as EndModel).x);
      expect(doup.slots[0]).toBeLessThan(Math.min(...xs));
      expect(doup.slots[1]).toBeGreaterThan(Math.max(...xs));
    }
    expect(kinds('sanjing')).toEqual(['doupA', 'ground', 'back']);
  });

  it('绞转梭口：绞经在两根地经的另一侧升起；线环从两根地经下方穿过', () => {
    const g = m.weave.groups[2];
    if (!g) throw new Error('缺少组');
    const doup = m.ends[g.doup] as EndModel;
    const crossed = computeFrame(m, { pick: 0, stage: 'insert', progress: 0.5 });
    expect(atZ(crossed.warps[g.doup] as Float32Array, doup.zA)[0]).toBeLessThan(
      (m.ends[g.grounds[0] as number] as EndModel).x,
    );
    const li = m.loops.findIndex((l) => l.end === g.doup);
    expect(m.loops[li]?.under).toEqual(g.grounds);
    // 普通梭口时线环放松：两个拐点分别在两根地经正下方。
    const open = computeFrame(m, { pick: 1, stage: 'insert', progress: 0.5 });
    const loop = open.loops[li] as Float32Array;
    g.grounds.forEach((gi, k) => {
      const ground = m.ends[gi] as EndModel;
      const o = (k + 1) * LOOP_SUBDIV * 3;
      expect(loop[o]).toBeCloseTo(ground.x, 5);
      const yg = atZ(open.warps[gi] as Float32Array, doup.zA)[1];
      expect(yg - (loop[o + 1] as number)).toBeGreaterThanOrEqual(DIM.rGround + DIM.rLoop);
    });
  });
});

describe('四经绞素罗', () => {
  const m = loomOf('sijing');
  const w = m.weave;

  it('地经、绞经 1:1 相间', () => {
    const seq = w.ends.map((e) => e.kind[0]).join('');
    expect(seq).toMatch(/^(gd)+g$/);
  });

  it('四梭一循环：绕左邻、回原位、绕右邻、回原位', () => {
    expect(m.period).toBe(4);
    w.groups.forEach((_, gi) => {
      expect([0, 1, 2, 3].map((r) => cellAt(w, r, gi).pos)).toEqual([-1, 0, 1, 0]);
      expect([0, 1, 2, 3].every((r) => cellAt(w, r, gi).dUp)).toBe(true);
    });
  });

  it('每根绞经在一个四梭循环内与左、右邻地经各绞一次（看布面几何）', () => {
    // 织满一个循环后看布面：第 0 梭处绞经在左邻地经左侧，第 2 梭处在右邻地经右侧，
    // 第 1、3 梭处回到两根地经之间。
    const frame = computeFrame(m, { pick: 4, stage: 'shed', progress: 0 });
    const zOf = (row: number) =>
      (frame.wefts[frame.weftRow.indexOf(row)] as Float32Array)[5] as number;
    w.groups.forEach((g) => {
      const left = m.ends[g.wrapLeft[0] as number] as EndModel;
      const right = m.ends[g.wrapRight[0] as number] as EndModel;
      const xs = [0, 1, 2, 3].map((r) => atZ(frame.warps[g.doup] as Float32Array, zOf(r))[0]);
      const side = xs.map((x) => (x < left.x ? 'L' : x > right.x ? 'R' : 'M')).join('');
      expect(side).toBe('LMRM');
      // 左、右各绕一次：一个循环里从左邻地经下方穿过两次（去、回），右邻同理。
      let leftCross = 0;
      let rightCross = 0;
      const warp = frame.warps[g.doup] as Float32Array;
      const z0 = zOf(-1);
      const z1 = zOf(3);
      let prev = atZ(warp, z0)[0];
      for (let i = 1; i <= 800; i++) {
        const z = z0 + ((z1 - z0) * i) / 800;
        const [x, y] = atZ(warp, z);
        if ((prev - left.x) * (x - left.x) < 0) {
          leftCross++;
          expect(atZ(frame.warps[g.wrapLeft[0] as number] as Float32Array, z)[1]).toBeGreaterThan(
            y,
          );
        }
        if ((prev - right.x) * (x - right.x) < 0) {
          rightCross++;
          expect(atZ(frame.warps[g.wrapRight[0] as number] as Float32Array, z)[1]).toBeGreaterThan(
            y,
          );
        }
        prev = x;
      }
      expect([leftCross, rightCross]).toEqual([2, 2]);
    });
  });

  it('需要甲、乙两组绞综；绞经跨过地经，不能穿筘，改用打纬刀', () => {
    expect(kinds('sijing')).toEqual(['doupA', 'doupB', 'ground', 'back']);
    expect(w.beater).toBe('sword');
    expect(m.dents).toEqual([]);
    expect(validateWeave({ ...w, beater: 'reed' }).some((p) => p.includes('无法穿筘'))).toBe(true);
    // 每根绞经有甲、乙两个线环；甲组立在左邻地经左侧，乙组立在右邻地经右侧。
    expect(m.loops).toHaveLength(2 * w.groups.length);
    w.groups.forEach((g) => {
      const doup = m.ends[g.doup] as EndModel;
      const left = m.ends[g.wrapLeft[0] as number] as EndModel;
      const right = m.ends[g.wrapRight[0] as number] as EndModel;
      expect(m.wires[doup.wireA]?.x).toBeCloseTo(left.x - DIM.off, 9);
      expect(m.wires[doup.wireB]?.x).toBeCloseTo(right.x + DIM.off, 9);
      expect(doup.zB).toBeGreaterThan(doup.zA);
    });
  });

  it('各梭提的综：甲、后、乙、后', () => {
    const lifted = [0, 1, 2, 3].map((r) => {
      const l = pickInfo(m, r).lift;
      return Object.entries(l)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join('+');
    });
    expect(lifted).toEqual(['doupA', 'back', 'doupB', 'back']);
    const t = [0, 1, 2, 3].map((r) => pickInfo(m, r).twist);
    expect(t[0]).toMatchObject({ pullA: true, pullB: false });
    expect(t[1]).toMatchObject({ releaseA: true });
    expect(t[2]).toMatchObject({ pullB: true });
    expect(t[3]).toMatchObject({ releaseB: true });
  });

  it('乙组提起时，甲组的线环从两根地经下方伸过去够到绞经', () => {
    const g = w.groups[3];
    if (!g) throw new Error('缺少组');
    const doup = m.ends[g.doup] as EndModel;
    const f = computeFrame(m, { pick: 2, stage: 'insert', progress: 0.5 });
    const li = m.loops.findIndex((l) => l.end === g.doup && l.side === -1);
    expect(m.loops[li]?.under).toEqual([g.wrapLeft[0], g.wrapRight[0]]);
    const loop = f.loops[li] as Float32Array;
    [g.wrapLeft[0] as number, g.wrapRight[0] as number].forEach((gi, k) => {
      const o = (k + 1) * LOOP_SUBDIV * 3;
      expect(loop[o]).toBeCloseTo((m.ends[gi] as EndModel).x, 5);
      const yg = atZ(f.warps[gi] as Float32Array, doup.zA)[1];
      expect(yg - (loop[o + 1] as number)).toBeGreaterThanOrEqual(DIM.rGround + DIM.rLoop);
    });
    // 线环末端在绞经上，绞经此时在右邻地经右侧。
    const n = loop.length / 3;
    expect(loop[(n - 1) * 3]).toBeGreaterThan((m.ends[g.wrapRight[0] as number] as EndModel).x);
  });

  it('打纬刀：投纬后插入梭口，打纬，卷取时先抽刀再综平', () => {
    expect(computeFrame(m, { pick: 0, stage: 'insert', progress: 0.5 }).beaterIn).toBe(0);
    const mid = computeFrame(m, { pick: 0, stage: 'beat', progress: 0.5 });
    expect(mid.beaterIn).toBe(1);
    const end = computeFrame(m, { pick: 0, stage: 'beat', progress: 1 });
    expect(end.beaterZ).toBeCloseTo(DIM.beaterContact, 5);
    // 抽刀完成时梭口还开着。
    const g = w.groups[0];
    const doup = m.ends[g?.doup ?? 0] as EndModel;
    const out = computeFrame(m, { pick: 0, stage: 'takeup', progress: 0.3 });
    expect(out.beaterIn).toBeCloseTo(0, 5);
    expect(out.wireY[doup.wireA]).toBeCloseTo(DIM.shedSlope * doup.zA, 5);
    const closed = computeFrame(m, { pick: 0, stage: 'takeup', progress: 1 });
    expect(closed.wireY[doup.wireA]).toBeCloseTo(-DIM.restDrop, 5);
  });
});

describe('花罗', () => {
  const m = loomOf('hualuo');
  const w = m.weave;
  const n = w.groups.length;

  it.each(MOTIF_IDS)('%s：四经绞作地；花纹区第 3 梭仍绕左邻（二经绞）', (motif) => {
    const mm = loomOf(motif === DEFAULT_MOTIF ? 'hualuo' : `hualuo.${motif}`);
    const ww = mm.weave;
    let flower = 0;
    let ground = 0;
    expect(mm.period).toBe(motifCells(motif, n).length * 4);
    for (let c = 0; c < mm.period / 4; c++) {
      for (let k = 0; k < n; k++) {
        const pos = [0, 1, 2, 3].map((i) => cellAt(ww, c * 4 + i, k).pos);
        const edgeOutside = !inFlower(c, k, n, motif) && inFlower(c, k + 1, n, motif);
        if (inFlower(c, k, n, motif)) {
          expect(pos).toEqual([-1, 0, -1, 0]);
          flower++;
        } else if (edgeOutside) {
          // 花纹左边缘外侧：第 3 梭留在原位。
          expect(pos).toEqual([-1, 0, 0, 0]);
        } else {
          expect(pos).toEqual([-1, 0, 1, 0]);
          ground++;
        }
      }
    }
    expect(flower).toBeGreaterThan(0);
    expect(ground).toBeGreaterThan(0);
    if (motif === DEFAULT_MOTIF) {
      // 菱形：1 + 5 + 9 + 5 + 1 格。
      expect(flower).toBe(21);
      expect(ground).toBeGreaterThan(flower);
    }
  });

  it('花样各不相同，在 11 根绞经的织机上都裁成 11 根宽；绞经数不同时居中裁切', () => {
    const seen = new Set<string>();
    for (const motif of MOTIF_IDS) {
      const grid = motifCells(motif, MOTIF_WIDTH);
      expect(grid.every((row) => row.length === MOTIF_WIDTH)).toBe(true);
      seen.add(JSON.stringify(grid));
    }
    expect(seen.size).toBe(MOTIF_IDS.length);
    expect(motifCells('ling', 9)[2]).toEqual(Array(9).fill(true));
    expect(motifCells('ling', 13)[2]).toEqual([false, false, ...Array(9).fill(true), false, false]);
  });

  it('花纹区 motif 与走向一致：花部的绞经第 3 梭绕左邻，花部之外不会', () => {
    const { motif, picks } = hualuo();
    expect(motif).toBeDefined();
    expect(motif).toHaveLength(picks.length);
    picks.forEach((row, r) => {
      row.forEach((cell, g) => {
        const flower = motif?.[r]?.[g] === true;
        if (r % 4 === 2) expect(cell.pos === -1).toBe(flower);
      });
    });
    // 形状不对会被校验拦下。
    const bad = { ...hualuo(), motif: [[true]] };
    expect(validateWeave(bad).join()).toContain('motif');
  });

  it('默认的菱形左右对称、上下对称', () => {
    const cycles = m.period / 4;
    for (let c = 0; c < cycles; c++) {
      for (let k = 0; k < n; k++) {
        expect(inFlower(c, k, n)).toBe(inFlower(c, n - 1 - k, n));
        expect(inFlower(c, k, n)).toBe(inFlower(4 - c, k, n));
      }
    }
  });

  it('边缘处没有两根绞经在同一梭绕同一根地经', () => {
    expect(validateWeave(w)).toEqual([]);
    for (const motif of MOTIF_IDS) expect(validateWeave(hualuo(11, motif)), motif).toEqual([]);
    for (let r = 0; r < m.period; r++) {
      const wrapped = new Set<number>();
      w.groups.forEach((g, gi) => {
        const { pos } = cellAt(w, r, gi);
        for (const id of pos === -1 ? g.wrapLeft : pos === 1 ? g.wrapRight : []) {
          expect(wrapped.has(id), `第 ${r} 梭地经 ${id}`).toBe(false);
          wrapped.add(id);
        }
      });
    }
    // 反例：去掉"留在原位"的规则，检查应当报错。
    const bad = hualuo();
    bad.picks.forEach((row, r) => {
      if (r % 4 !== 2) return;
      row.forEach((c, k) => {
        if (c.pos === 0) row[k] = { pos: 1, dUp: true };
      });
    });
    expect(validateWeave(bad).some((p) => p.includes('抢同一根地经'))).toBe(true);
  });

  it('综不再整片同动：绞综、后综改为每根独立提升', () => {
    const byKind = new Map(m.shafts.map((s) => [s.kind, s]));
    expect(byKind.get('doupA')?.individual).toBe(true);
    expect(byKind.get('doupB')?.individual).toBe(true);
    expect(byKind.get('back')?.individual).toBe(true);
    expect(byKind.get('ground')?.individual).toBe(false);
    // 花纹那一梭：有的绞经被甲组提起，有的被乙组提起，有的留在原位由后综提起。
    const flowerPick = 4 * 2 + 2 - m.period; // 菱形最宽处的第 3 梭
    expect(pickInfo(m, flowerPick).lift).toEqual({
      doupA: true,
      doupB: true,
      back: true,
      ground: false,
    });
    expect(pickInfo(m, flowerPick).stay).toBe(true);
    const f = computeFrame(m, { pick: flowerPick + m.period, stage: 'insert', progress: 0.5 });
    const tops = w.groups.map((g) => {
      const d = m.ends[g.doup] as EndModel;
      const a = (f.wireY[d.wireA] as number) > 0.5;
      const b = (f.wireY[d.wireB] as number) > 0.5;
      const back = (f.wireY[d.wireEye] as number) > 0.5;
      return a ? 'A' : b ? 'B' : back ? '0' : '?';
    });
    expect(tops.join('')).toBe('0AAAAAAAAAB');
    // 菱形较窄的那一圈：两边的地部向右绞，花部向左绞，左边缘外侧那根留在原位。
    const g = computeFrame(m, { pick: 4 * 1 + 2 + m.period, stage: 'insert', progress: 0.5 });
    const narrow = w.groups.map((grp) => {
      const d = m.ends[grp.doup] as EndModel;
      if ((g.wireY[d.wireA] as number) > 0.5) return 'A';
      if ((g.wireY[d.wireB] as number) > 0.5) return 'B';
      return (g.wireY[d.wireEye] as number) > 0.5 ? '0' : '?';
    });
    expect(narrow.join('')).toBe('BB0AAAAABBB');
  });

  it('布面留得更长：开场时能看到一个完整菱形', () => {
    expect(w.clothLength).toBeGreaterThan(loomOf('sijing').weave.clothLength);
    const f = computeFrame(m, { pick: 0, stage: 'shed', progress: 0 });
    const rows = new Map<number, number>();
    for (let i = 0; i < f.weftCount; i++)
      rows.set(f.weftRow[i] as number, (f.wefts[i] as Float32Array)[5] as number);
    // 菱形占循环内第 0–19 梭，即开场时的第 -24 … -5 梭；它们都在平直的布面上。
    for (let r = -m.period; r <= -5; r++) {
      const z = rows.get(r);
      expect(z, `第 ${r} 梭`).toBeDefined();
      expect(z as number).toBeGreaterThanOrEqual(m.z.roller - 1e-6);
      expect(z as number).toBeLessThan(0);
    }
  });
});
