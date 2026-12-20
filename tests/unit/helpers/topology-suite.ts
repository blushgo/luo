import { describe, expect, it } from 'vitest';
import { DIM, cellAt, computeFrame, gapOf } from '../../../src/core';
import { mod } from '../../../src/core/math';
import type { Frame, LoomModel, LoomState } from '../../../src/core';
import { atZ, segmentEnd, weftYAtX } from './geometry';
import { VARIANTS, loomOf, stageStarts } from './sim';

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
  // 合并两条折线的节点。相邻节点间 x 差是线性的，可以直接解出第一个交点。
  let i = segmentEnd(doup, zLo);
  let j = segmentEnd(ground, zLo);
  let prevZ = zLo;
  let prevD = atZ(doup, zLo)[0] - atZ(ground, zLo)[0];
  while (prevZ < zHi) {
    while ((doup[i] as number) <= prevZ) i += 3;
    while ((ground[j] as number) <= prevZ) j += 3;
    const z = Math.min(doup[i] ?? zHi, ground[j] ?? zHi, zHi);
    const d = atZ(doup, z)[0] - atZ(ground, z)[0];
    if (prevD === 0 || d === 0 || d * prevD < 0) {
      const zc = prevD === 0 ? prevZ : prevZ + ((z - prevZ) * prevD) / (prevD - d);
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
    if (frame.weftState[wi] !== 0) continue;
    const weft = (frame.wefts[wi] as Float32Array).subarray(
      0,
      (frame.weftPoints[wi] as number) * 3,
    );
    const zw = weft[5] as number;
    if (zw < model.zStart + 0.01) continue;
    rows++;
    const xs = [weft[3] as number, weft[weft.length - 3] as number];
    const xLo = Math.min(...xs);
    const xHi = Math.max(...xs);

    // 每根纬线上、下的经线集合与组织定义一致（挖梭的一段只查它范围里的经线）。
    model.ends.forEach((e, ei) => {
      const cell = cellAt(weave, row, e.group);
      const [x, y] = atZ(frame.warps[ei] as Float32Array, zw);
      if (x < xLo || x > xHi) return;
      const yWeft = weftYAtX(weft, x);
      const shouldBeAbove = (model.lift[mod(row, model.period)] as boolean[])[ei] === true;
      const clearance = (y - yWeft) * (shouldBeAbove ? 1 : -1);
      // 每帧检查全部交织点，只有不满足条件时才创建断言和诊断信息。
      const min = e.radius + DIM.rWeft - 1e-3;
      if (!(clearance >= min)) {
        expect(clearance, `第 ${row} 梭经线 ${ei}`).toBeGreaterThanOrEqual(min);
      }
      // 横向位置也与定义一致。
      const want = e.kind === 'doup' ? e.slots[cell.pos + 1] : e.x;
      if (!(Math.abs(x - (want as number)) < 0.0005)) {
        expect(x, `第 ${row} 梭经线 ${ei}`).toBeCloseTo(want as number, 3);
      }
    });

    // 这一梭与下一梭之间若有绞口：绞经在两侧纬线之上、在地经之下。
    if (frame.weftStream[wi] !== 0 && (model.segs[mod(row, model.period)]?.length ?? 0) > 1)
      continue;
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
        if (!hit) throw new Error(`第 ${row}→${row + 1} 梭第 ${gi} 组应有绞口`);
        crossings++;
        const need = (model.ends[g.doup]?.radius ?? 0) + (model.ends[groundIdx]?.radius ?? 0);
        // 绞经在地经之下，且隔开至少两线半径之和。
        const gap = hit.yGround - hit.yDoup;
        // 横向换位集中在两梭之间的中段。
        const t = (hit.z - zw) / (zNext - zw);
        // 绞口两侧，绞经都压在纬线上。
        const lift = (r: number) => (model.lift[mod(r, model.period)] as boolean[])[g.doup];
        if (!(gap >= need && t > 0.3 && t < 0.7 && lift(row) && lift(row + 1))) {
          const where = `第 ${row}→${row + 1} 梭第 ${gi} 组地经 ${groundIdx}`;
          expect(gap, where).toBeGreaterThanOrEqual(need);
          expect(t, where).toBeGreaterThan(0.3);
          expect(t, where).toBeLessThan(0.7);
          expect(lift(row) && lift(row + 1), where).toBe(true);
        }
      }
    });
  }
  return { rows, crossings };
}

/**
 * 布面拓扑要把每种组织（含放大的花样，最长 96 梭）整整走一个循环，
 * 按 VARIANTS 的下标分成 SHARDS 份，每份一个测试文件（topology-1 … topology-3），让 vitest 并行跑。
 */
export const SHARDS = 3;

export function topologySuite(shard: number): void {
  describe.each(VARIANTS.filter((_, i) => i % SHARDS === shard))('%s：布面拓扑', (id) => {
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
      // 布里的纬线按梭号从新到旧排；每把梭子还连着一根"待投"的纱。
      const rows: number[] = [];
      const zs: number[] = [];
      let pending = 0;
      for (let i = 0; i < frame.weftCount; i++) {
        if (frame.weftState[i] === 2) {
          pending++;
          continue;
        }
        expect(frame.weftState[i]).toBe(0);
        const row = frame.weftRow[i] as number;
        if (rows[rows.length - 1] === row) continue;
        rows.push(row);
        zs.push((frame.wefts[i] as Float32Array)[5] as number);
      }
      expect(pending).toBe(model.shuttles.length);
      expect(frame.weftRow[frame.weftKey.indexOf(0)]).toBe(0);
      expect(rows.length).toBeGreaterThanOrEqual(
        Math.floor(model.weave.clothLength / DIM.gapTwist),
      );
      expect(rows[0]).toBe(-1);
      for (let i = 0; i + 1 < rows.length; i++) {
        const row = rows[i] as number;
        expect(rows[i + 1]).toBe(row - 1);
        expect((zs[i] as number) - (zs[i + 1] as number)).toBeCloseTo(gapOf(model, row), 5);
      }
      // 最新一梭离织口正好一个纬距，给下一根纬线留位置。
      expect(zs[0]).toBeCloseTo(-gapOf(model, 0), 5);
    });
  });
}
