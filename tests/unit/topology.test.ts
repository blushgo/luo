import { describe, expect, it } from 'vitest';
import { DIM, cellAt, computeFrame, gapOf } from '../../src/core';
import type { Frame, LoomModel, LoomState } from '../../src/core';
import { atZ, weftYAtX } from './helpers/geometry';
import { WEAVE_IDS, loomOf, stageStarts } from './helpers/sim';

/** 布面上第 row 梭纬线的 z。 */
function rowZ(frame: Frame, row: number): number | undefined {
  const i = frame.weftRow.indexOf(row);
  if (i < 0 || i >= frame.weftCount) return undefined;
  return (frame.wefts[i] as Float32Array)[5];
}

/** 在 [zLo, zHi] 内找绞经与地经 x 相等的位置（绞口），返回该处两者的 y。 */
function crossingAt(
  doup: Float32Array,
  ground: Float32Array,
  zLo: number,
  zHi: number,
): { z: number; yDoup: number; yGround: number } | undefined {
  const steps = 400;
  let prevZ = zLo;
  let prevD = atZ(doup, zLo)[0] - atZ(ground, zLo)[0];
  for (let i = 1; i <= steps; i++) {
    const z = zLo + ((zHi - zLo) * i) / steps;
    const d = atZ(doup, z)[0] - atZ(ground, z)[0];
    if (d === 0 || d * prevD < 0) {
      const zc = prevZ + ((z - prevZ) * Math.abs(prevD)) / (Math.abs(prevD) + Math.abs(d));
      return { z: zc, yDoup: atZ(doup, zc)[1], yGround: atZ(ground, zc)[1] };
    }
    prevZ = z;
    prevD = d;
  }
  return undefined;
}

function checkCloth(model: LoomModel, state: LoomState): { rows: number; crossings: number } {
  const frame = computeFrame(model, state);
  const { weave } = model;
  let rows = 0;
  let crossings = 0;
  // 已经在布里的纬线（不含正在投入的新纬）。
  const lastWoven = state.stage === 'takeup' ? state.pick : state.pick - 1;
  for (let wi = 0; wi < frame.weftCount; wi++) {
    const row = frame.weftRow[wi] as number;
    if (row > lastWoven) continue;
    const weft = frame.wefts[wi] as Float32Array;
    const zw = weft[5] as number;
    if (zw < -weave.clothLength + 0.01) continue;
    rows++;

    // 每根纬线上、下的经线集合与组织定义一致。
    model.ends.forEach((e, ei) => {
      const cell = cellAt(weave, row, e.group);
      const [x, y] = atZ(frame.warps[ei] as Float32Array, zw);
      const yWeft = weftYAtX(weft, x);
      const shouldBeAbove = e.kind === 'doup' ? cell.dUp : !cell.dUp;
      const clearance = (y - yWeft) * (shouldBeAbove ? 1 : -1);
      expect(clearance, `第 ${row} 梭经线 ${ei}`).toBeGreaterThanOrEqual(
        e.radius + DIM.rWeft - 1e-3,
      );
      // 横向位置也与定义一致。
      const want = e.kind === 'doup' ? e.slots[cell.pos + 1] : e.x;
      expect(x).toBeCloseTo(want as number, 3);
    });

    // 这一梭与下一梭之间若有绞口：绞经在两侧纬线之上、在地经之下。
    const zNext = rowZ(frame, row + 1);
    if (zNext === undefined || row + 1 > lastWoven) continue;
    weave.groups.forEach((g, gi) => {
      const a = cellAt(weave, row, gi);
      const b = cellAt(weave, row + 1, gi);
      if (a.pos === b.pos) return;
      const wrap = a.pos === -1 || b.pos === -1 ? g.wrapLeft : g.wrapRight;
      for (const groundIdx of wrap) {
        const hit = crossingAt(
          frame.warps[g.doup] as Float32Array,
          frame.warps[groundIdx] as Float32Array,
          zw,
          zNext,
        );
        expect(hit, `第 ${row}→${row + 1} 梭第 ${gi} 组应有绞口`).toBeDefined();
        if (!hit) continue;
        crossings++;
        const need = (model.ends[g.doup]?.radius ?? 0) + (model.ends[groundIdx]?.radius ?? 0);
        // 绞经在地经之下，且隔开至少两线半径之和。
        expect(hit.yGround - hit.yDoup).toBeGreaterThanOrEqual(need);
        // 横向换位集中在两梭之间的中段。
        const t = (hit.z - zw) / (zNext - zw);
        expect(t).toBeGreaterThan(0.3);
        expect(t).toBeLessThan(0.7);
        // 绞口两侧，绞经都压在纬线上。
        expect(a.dUp && b.dUp).toBe(true);
      }
    });
  }
  return { rows, crossings };
}

describe.each(WEAVE_IDS)('%s：布面拓扑', (id) => {
  const model = loomOf(id);

  it('每根纬线上下的经线与定义一致；每个绞口处绞经在纬线之上、地经之下', () => {
    let rows = 0;
    let crossings = 0;
    for (const s of stageStarts(model, model.period + 1)) {
      for (const progress of [0, 0.5]) {
        const r = checkCloth(model, { ...s, progress });
        rows += r.rows;
        crossings += r.crossings;
      }
    }
    expect(rows).toBeGreaterThan(100);
    expect(crossings).toBeGreaterThan(50);
  });

  it('开场就有一段已织好的布，纬距与组织一致', () => {
    const frame = computeFrame(model, { pick: 0, stage: 'shed', progress: 0 });
    // 最后一条是连着梭子的"待投"纬线，其余都是布里的。
    const woven = frame.weftCount - 1;
    expect(frame.weftRow[woven]).toBe(0);
    expect(woven).toBeGreaterThanOrEqual(Math.floor(model.weave.clothLength / DIM.gapTwist));
    expect(frame.weftRow[0]).toBe(-1);
    for (let i = 0; i + 1 < woven; i++) {
      const row = frame.weftRow[i] as number;
      expect(frame.weftRow[i + 1]).toBe(row - 1);
      const dz =
        ((frame.wefts[i] as Float32Array)[5] as number) -
        ((frame.wefts[i + 1] as Float32Array)[5] as number);
      expect(dz).toBeCloseTo(gapOf(model, row), 5);
    }
    // 最新一梭离织口正好一个纬距，给下一根纬线留位置。
    expect((frame.wefts[0] as Float32Array)[5]).toBeCloseTo(-gapOf(model, 0), 5);
  });
});
