import { describe, expect, it } from 'vitest';
import {
  STAGES,
  STAGE_SECONDS,
  advance,
  computeFrame,
  initialState,
  nextStage,
  prevStage,
  stageSkipped,
  stateAtTime,
} from '../../src/core';
import { WEAVE_IDS, loomOf, stageStarts } from './helpers/sim';

describe('时间线', () => {
  it('二经绞纱每梭都走完五个阶段', () => {
    const m = loomOf('gauze');
    const seq = stageStarts(m, 2).map((s) => `${s.pick}:${s.stage}`);
    expect(seq).toEqual([...STAGES.map((s) => `0:${s}`), ...STAGES.map((s) => `1:${s}`)]);
  });

  it('横罗：本梭不换边就跳过绞转', () => {
    const m = loomOf('hengluo3');
    expect(stageSkipped(m, 0, 'twist')).toBe(false);
    expect(stageSkipped(m, 1, 'twist')).toBe(true);
    expect(stageSkipped(m, 2, 'twist')).toBe(true);
    expect(stageSkipped(m, 3, 'twist')).toBe(false);
    expect(stageSkipped(m, 1, 'shed')).toBe(false);
    const seq = stageStarts(m, 2).map((s) => `${s.pick}:${s.stage}`);
    expect(seq).toEqual([
      '0:twist',
      '0:shed',
      '0:insert',
      '0:beat',
      '0:takeup',
      '1:shed',
      '1:insert',
      '1:beat',
      '1:takeup',
    ]);
  });

  it('advance 能跨阶段、跨梭，并与逐步推进一致', () => {
    const m = loomOf('hengluo3');
    const total = 38.0;
    const whole = stateAtTime(m, total);
    let s = initialState(m);
    const dt = 1 / 60;
    for (let t = 0; t < total - 1e-9; t += dt) s = advance(m, s, Math.min(dt, total - t));
    expect(s.pick).toBe(whole.pick);
    expect(s.stage).toBe(whole.stage);
    expect(s.progress).toBeCloseTo(whole.progress, 6);
  });

  it('下一步停在下一个阶段开头；上一步先回到本阶段开头', () => {
    const m = loomOf('gauze');
    const s0 = initialState(m);
    expect(s0).toEqual({ pick: 0, stage: 'twist', progress: 0 });
    const mid = advance(m, s0, STAGE_SECONDS.twist * 0.5);
    expect(nextStage(m, mid)).toEqual({ pick: 0, stage: 'shed', progress: 0 });
    expect(prevStage(m, mid)).toEqual(s0);
    expect(prevStage(m, s0)).toEqual(s0);
    const shed = nextStage(m, s0);
    expect(prevStage(m, shed)).toEqual(s0);
    // 上一步会跳过被跳过的阶段，回到上一梭的卷取。
    const h = loomOf('hengluo3');
    expect(prevStage(h, { pick: 1, stage: 'shed', progress: 0 })).toEqual({
      pick: 0,
      stage: 'takeup',
      progress: 0,
    });
  });

  it.each(WEAVE_IDS)('%s：同样的输入得到完全相同的坐标', (id) => {
    const m = loomOf(id);
    const s = { pick: 3, stage: 'shed', progress: 0.42 } as const;
    const a = computeFrame(m, s);
    // 中间算点别的，再算一次；再换一台新搭的织机算一次。
    computeFrame(m, { pick: 7, stage: 'beat', progress: 0.9 });
    const b = computeFrame(m, s);
    const c = computeFrame(loomOf(id), { ...s });
    for (const other of [b, c]) {
      a.warps.forEach((w, i) =>
        expect(Array.from(other.warps[i] as Float32Array)).toEqual(Array.from(w)),
      );
      a.loops.forEach((w, i) =>
        expect(Array.from(other.loops[i] as Float32Array)).toEqual(Array.from(w)),
      );
      expect(Array.from(other.wireY)).toEqual(Array.from(a.wireY));
      expect(other.weftCount).toBe(a.weftCount);
      expect(other.easerZ).toBe(a.easerZ);
      expect(other.shuttle).toEqual(a.shuttle);
    }
  });
});
