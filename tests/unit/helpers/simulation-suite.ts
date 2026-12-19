import { describe, expect, it } from 'vitest';
import {
  DIM,
  STAGES,
  advance,
  computeFrame,
  createFrame,
  initialState,
  nextStage,
} from '../../../src/core';
import type { Frame, LoomModel, LoomState, Stage } from '../../../src/core';
import { maxPointShift, polylineDistance, polylineDistanceBrute } from './geometry';
import { VARIANTS, loomOf } from './sim';

const FPS = 60;
const SECONDS = 60;
/** 相邻两帧（1/60 秒）之间，经线和线环上任一点允许的最大位移。 */
const MAX_WARP_STEP = 0.1;
/** 纬线的阈值更大：投纬时纬线头跟着梭子飞。 */
const MAX_WEFT_STEP = 0.2;

function hasNaN(frame: Frame, model: LoomModel): boolean {
  const bad = (a: Float32Array) => a.some((v) => !Number.isFinite(v));
  if (frame.warps.some(bad) || frame.loops.some(bad) || bad(frame.wireY)) {
    return true;
  }
  for (let i = 0; i < frame.weftCount; i++) if (bad(frame.wefts[i] as Float32Array)) return true;
  const scalars = [frame.beaterZ, frame.beaterIn, frame.easerZ, frame.advance, frame.shuttle.x];
  return scalars.some((v) => !Number.isFinite(v)) || model.ends.length !== frame.warps.length;
}

/** 第 i 条纬线的有效部分（池里的缓冲区比一段纱长，后面是上次留下的旧数据）。 */
function weftOf(frame: Frame, i: number): Float32Array {
  return (frame.wefts[i] as Float32Array).subarray(0, (frame.weftPoints[i] as number) * 3);
}

/** 可能靠近的经线对：原位相距不超过一个组距多一点。 */
function nearPairs(model: LoomModel): [number, number][] {
  const pairs: [number, number][] = [];
  for (let a = 0; a < model.ends.length; a++) {
    for (let b = a + 1; b < model.ends.length; b++) {
      const ea = model.ends[a];
      const eb = model.ends[b];
      if (!ea || !eb) continue;
      const lo = Math.max(ea.slots[0], eb.slots[0]);
      const hi = Math.min(ea.slots[2], eb.slots[2]);
      if (lo - hi < 0.4) pairs.push([a, b]);
    }
  }
  return pairs;
}

/**
 * 60 秒模拟这一组检查很慢，按 VARIANTS 的下标分成 SHARDS 份，
 * 每份放在一个单独的测试文件里（simulation-1 … simulation-4），让 vitest 并行跑。
 */
export const SHARDS = 4;

export function simulationSuite(shard: number): void {
  const ids = VARIANTS.filter((_, i) => i % SHARDS === shard);
  describe.each(ids)('%s：60 秒模拟', (id) => {
    const model = loomOf(id);
    const pairs = nearPairs(model);

    it('坐标无 NaN；任意两根经线中心距不小于半径之和；相邻两帧不跳变', () => {
      let state = initialState(model);
      let prev = computeFrame(model, state, createFrame(model));
      let cur = createFrame(model);
      let worstRatio = Infinity;
      let worstAt = '';
      let maxWarp = 0;
      let maxWeft = 0;
      let maxLoop = 0;
      let maxPart = 0;
      const visited = new Set<Stage>();

      for (let f = 0; f <= FPS * SECONDS; f++) {
        if (f > 0) {
          state = advance(model, state, 1 / FPS);
          computeFrame(model, state, cur);
        } else {
          computeFrame(model, state, cur);
        }
        visited.add(state.stage);
        expect(hasNaN(cur, model), `第 ${f} 帧出现 NaN`).toBe(false);

        for (const [a, b] of pairs) {
          const need = (model.ends[a]?.radius ?? 0) + (model.ends[b]?.radius ?? 0);
          const d = polylineDistance(
            cur.warps[a] as Float32Array,
            cur.warps[b] as Float32Array,
            0.12,
          );
          if (d / need < worstRatio) {
            worstRatio = d / need;
            worstAt = `帧 ${f}（第 ${state.pick} 梭 ${state.stage} ${state.progress.toFixed(3)}）经线 ${a}/${b} 距离 ${d.toFixed(4)}`;
          }
        }

        if (f > 0) {
          cur.warps.forEach((w, i) => {
            maxWarp = Math.max(maxWarp, maxPointShift(w, prev.warps[i] as Float32Array));
          });
          cur.loops.forEach((w, i) => {
            maxLoop = Math.max(maxLoop, maxPointShift(w, prev.loops[i] as Float32Array));
          });
          // 纬线按身份（第几梭第几段）对应。
          for (let i = 0; i < cur.weftCount; i++) {
            const k = prev.weftKey.indexOf(cur.weftKey[i] as number);
            if (k < 0 || k >= prev.weftCount) continue;
            maxWeft = Math.max(maxWeft, maxPointShift(weftOf(cur, i), weftOf(prev, k)));
          }
          for (let i = 0; i < cur.wireY.length; i++) {
            maxPart = Math.max(
              maxPart,
              Math.abs((cur.wireY[i] as number) - (prev.wireY[i] as number)),
            );
          }
          maxPart = Math.max(
            maxPart,
            Math.abs(cur.beaterZ - prev.beaterZ),
            Math.abs(cur.easerZ - prev.easerZ),
            Math.abs(cur.advance - prev.advance),
          );
        }
        [prev, cur] = [cur, prev];
      }

      console.log(
        `[${id}] 最小中心距/半径和 = ${worstRatio.toFixed(3)}（${worstAt}）；` +
          `每帧最大位移：经线 ${maxWarp.toFixed(4)}，线环 ${maxLoop.toFixed(4)}，纬线 ${maxWeft.toFixed(4)}，机件 ${maxPart.toFixed(4)}；` +
          `走到第 ${state.pick} 梭`,
      );
      expect(worstRatio, worstAt).toBeGreaterThanOrEqual(1);
      expect(maxWarp).toBeLessThanOrEqual(MAX_WARP_STEP);
      expect(maxLoop).toBeLessThanOrEqual(MAX_WARP_STEP);
      expect(maxWeft).toBeLessThanOrEqual(MAX_WEFT_STEP);
      expect(maxPart).toBeLessThanOrEqual(MAX_WARP_STEP);
      expect(visited.size).toBe(STAGES.length);
      expect(state.pick).toBeGreaterThanOrEqual(Math.min(model.period, 8));
    });

    it('走完一个完整循环：每个阶段取若干时刻，同样无 NaN、不相撞', () => {
      const frame = createFrame(model);
      let worstRatio = Infinity;
      let worstAt = '';
      let s: LoomState = initialState(model);
      while (s.pick <= model.period) {
        for (const progress of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
          computeFrame(model, { ...s, progress }, frame);
          expect(hasNaN(frame, model)).toBe(false);
          for (const [a, b] of pairs) {
            const need = (model.ends[a]?.radius ?? 0) + (model.ends[b]?.radius ?? 0);
            const d = polylineDistance(
              frame.warps[a] as Float32Array,
              frame.warps[b] as Float32Array,
              0.12,
            );
            if (d / need < worstRatio) {
              worstRatio = d / need;
              worstAt = `第 ${s.pick} 梭 ${s.stage} ${progress} 经线 ${a}/${b} 距离 ${d.toFixed(4)}`;
            }
          }
        }
        s = nextStage(model, s);
      }
      console.log(
        `[${id}] 完整循环（${model.period} 梭）最小中心距/半径和 = ${worstRatio.toFixed(3)}`,
      );
      expect(worstRatio, worstAt).toBeGreaterThanOrEqual(1);
    });

    it('阶段切换处严格连续：阶段末尾与下一阶段开头的几何重合', () => {
      let s: LoomState = initialState(model);
      let worst = 0;
      for (let i = 0; i < model.period * 5 + 5; i++) {
        const end = computeFrame(model, { ...s, progress: 1 });
        const next = nextStage(model, s);
        const start = computeFrame(model, next);
        end.warps.forEach((w, k) => {
          worst = Math.max(worst, maxPointShift(w, start.warps[k] as Float32Array));
        });
        end.loops.forEach((w, k) => {
          worst = Math.max(worst, maxPointShift(w, start.loops[k] as Float32Array));
        });
        for (let a = 0; a < end.weftCount; a++) {
          const b = start.weftKey.indexOf(end.weftKey[a] as number);
          if (b < 0 || b >= start.weftCount) continue;
          worst = Math.max(worst, maxPointShift(weftOf(end, a), weftOf(start, b)));
        }
        for (let k = 0; k < end.wireY.length; k++) {
          worst = Math.max(worst, Math.abs((end.wireY[k] as number) - (start.wireY[k] as number)));
        }
        worst = Math.max(
          worst,
          Math.abs(end.beaterZ - start.beaterZ),
          Math.abs(end.easerZ - start.easerZ),
          Math.abs(end.advance - start.advance),
          Math.abs(end.shuttle.x - start.shuttle.x),
        );
        s = next;
      }
      expect(worst).toBeLessThan(1e-5);
    });

    it('经线不切进纬线：布面和织口处，经纬中心距不小于半径之和', () => {
      let state = initialState(model);
      const frame = createFrame(model);
      let worst = Infinity;
      let worstAt = '';
      // 每 4 帧查一次，覆盖两个循环。
      const frames = Math.ceil((model.period * 2 * 6.5 * FPS) / 4);
      for (let f = 0; f < frames; f++) {
        computeFrame(model, state, frame);
        // "待投"的纱（收在梭子处）不查；正在梭口里飞的新纬也不查
        //（它在上下两层经线之间，另有梭口高度保证），打纬时才查。
        // 平时只查织口附近最新的几梭，每 5 帧查一遍全部。
        const check: number[] = [];
        for (let i = 0; i < frame.weftCount; i++) {
          const st = frame.weftState[i];
          if (st === 1 && state.stage !== 'insert') check.unshift(i);
          else if (st === 0) check.push(i);
        }
        const depth = f % 5 === 0 ? check.length : 6 * model.maxSegs;
        for (const wi of check.slice(0, depth)) {
          const row = frame.weftRow[wi] as number;
          const pts = frame.weftPoints[wi] as number;
          const weft = (frame.wefts[wi] as Float32Array).subarray(3, pts * 3);
          const zw = weft[2] as number;
          model.ends.forEach((e, ei) => {
            const warp = frame.warps[ei] as Float32Array;
            // 只取纬线附近的一段经线。
            const i0 = Math.max(0, Math.floor((zw - model.zStart - 0.3) / DIM.dz));
            const i1 = Math.min(e.stationZ.length, i0 + 16);
            const seg = warp.subarray(i0 * 3, i1 * 3);
            // 纬线只取这根经线左右 0.5 以内的一段：更远的点不可能是最近点
            //（0.5 远大于两线半径之和），这样花罗的长循环也能很快查完。
            let x0 = Infinity;
            let x1 = -Infinity;
            for (let k = 0; k < seg.length; k += 3) {
              x0 = Math.min(x0, seg[k] as number);
              x1 = Math.max(x1, seg[k] as number);
            }
            let a = -1;
            let b = -1;
            for (let k = 0; k < weft.length; k += 3) {
              const x = weft[k] as number;
              if (x >= x0 - 0.5 && x <= x1 + 0.5) {
                if (a < 0) a = k;
                b = k;
              }
            }
            if (a < 0) return;
            const near = weft.subarray(Math.max(0, a - 3), Math.min(weft.length, b + 6));
            const d = polylineDistanceBrute(seg, near);
            const ratio = d / (e.radius + DIM.rWeft);
            if (ratio < worst) {
              worst = ratio;
              worstAt = `第 ${state.pick} 梭 ${state.stage} ${state.progress.toFixed(2)} 经线 ${ei} 纬 ${row} 距离 ${d.toFixed(4)}`;
            }
          });
        }
        state = advance(model, state, 4 / FPS);
      }
      console.log(`[${id}] 经纬最小中心距/半径和 = ${worst.toFixed(3)}（${worstAt}）`);
      expect(worst, worstAt).toBeGreaterThanOrEqual(0.98);
    });
  });
}
