import { describe, expect, it } from 'vitest';
import { DIM, computeFrame } from '../../src/core';
import type { EndModel, Frame, LoomModel, LoomState } from '../../src/core';
import { atZ } from './helpers/geometry';
import { loomOf } from './helpers/sim';

const SIGMA = DIM.shedSlope;

function parts(model: LoomModel) {
  const doup = model.ends.find((e) => e.kind === 'doup') as EndModel;
  const doupIdx = model.ends.indexOf(doup);
  const groundIdx = model.ends.findIndex((e) => e.kind === 'ground' && e.group === doup.group);
  const ground = model.ends[groundIdx] as EndModel;
  return { doup, doupIdx, ground, groundIdx };
}

function at(model: LoomModel, s: LoomState): Frame {
  return computeFrame(model, s);
}

describe('机构：二经绞纱', () => {
  const m = loomOf('gauze');
  const { doup, doupIdx, ground, groundIdx } = parts(m);

  it('提绞综（绞转梭口）：绞经在地经另一侧升起，后综不动', () => {
    const f = at(m, { pick: 0, stage: 'insert', progress: 0.5 });
    const warp = f.warps[doupIdx] as Float32Array;
    expect(f.wireY[doup.wireA]).toBeCloseTo(SIGMA * doup.zA, 5);
    expect(f.wireY[doup.wireEye]).toBeCloseTo(-DIM.restDrop, 5);
    expect(f.wireY[ground.wireEye]).toBeCloseTo(0, 5);
    const [x, y] = atZ(warp, doup.zA);
    expect(x).toBeCloseTo(doup.slots[0], 5);
    expect(x).toBeLessThan(ground.x);
    expect(y).toBeCloseTo(SIGMA * doup.zA, 5);
    // 梭口上层是绞经，下层是地经。
    const zs = m.z.shuttle;
    expect(atZ(warp, zs)[1]).toBeGreaterThan(f.shuttle.y + 0.15);
    expect(atZ(f.warps[groundIdx] as Float32Array, zs)[1]).toBeLessThan(f.shuttle.y - 0.15);
  });

  it('绞综后面：绞经先下探，从地经下方穿回后综（V 形）', () => {
    const f = at(m, { pick: 0, stage: 'insert', progress: 0.5 });
    const warp = f.warps[doupIdx] as Float32Array;
    const gw = f.warps[groundIdx] as Float32Array;
    // 下探到底时还在绞转一侧，且已低于地经。
    const [x1, y1] = atZ(warp, doup.zA + DIM.vDrop);
    expect(x1).toBeCloseTo(doup.slots[0], 5);
    expect(atZ(gw, doup.zA + DIM.vDrop)[1] - y1).toBeGreaterThanOrEqual(
      doup.radius + ground.radius,
    );
    // 横向穿回途中始终在地经下方。
    for (let t = 0; t <= 1; t += 0.05) {
      const z = doup.zA + DIM.vDrop + (DIM.vBack - DIM.vDrop) * t;
      expect(atZ(gw, z)[1] - atZ(warp, z)[1]).toBeGreaterThanOrEqual(doup.radius + ground.radius);
    }
    // 穿回之后回到原位，进后综综眼。
    expect(atZ(warp, doup.zA + DIM.vBack)[0]).toBeCloseTo(doup.x, 5);
    const [xe, ye] = atZ(warp, doup.zEye);
    expect(xe).toBeCloseTo(doup.x, 5);
    expect(ye).toBeCloseTo(-DIM.restDrop, 5);
  });

  it('提后综（普通梭口）：绞经在原位升起，绞综放松', () => {
    const f = at(m, { pick: 1, stage: 'insert', progress: 0.5 });
    const warp = f.warps[doupIdx] as Float32Array;
    expect(f.wireY[doup.wireEye]).toBeCloseTo(SIGMA * doup.zEye, 5);
    expect(f.wireY[doup.wireA]).toBeCloseTo(-DIM.restDrop - DIM.slack, 5);
    for (const z of [0.5, 1.5, doup.zA, doup.zEye]) {
      expect(atZ(warp, z)[0]).toBeCloseTo(doup.x, 5);
    }
    expect(atZ(warp, doup.zA)[1]).toBeGreaterThan(0.5);
  });

  it('绞转阶段：绞综只升降，绞经在综区从地经下方横移到另一侧', () => {
    const wire = m.wires[doup.wireA];
    if (!wire) throw new Error('缺少绞综');
    let lastX = Infinity;
    let lastTop = -Infinity;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const f = at(m, { pick: 2, stage: 'twist', progress: Math.min(1, p) });
      const [x, y] = atZ(f.warps[doupIdx] as Float32Array, doup.zA);
      const yg = atZ(f.warps[groundIdx] as Float32Array, doup.zA)[1];
      // 始终在地经下方。
      expect(yg - y).toBeGreaterThanOrEqual(doup.radius + ground.radius);
      // 单调地向绞综一侧移动。
      expect(x).toBeLessThanOrEqual(lastX + 1e-9);
      lastX = x;
      // 绞综顶端单调上升（综丝的 x、z 是模型里的常量，只有高度在变）。
      const top = f.wireY[doup.wireA] as number;
      expect(top).toBeGreaterThanOrEqual(lastTop - 1e-9);
      lastTop = top;
    }
    expect(lastX).toBeCloseTo(wire.x, 5);
    expect(lastTop).toBeCloseTo(-DIM.restDrop, 5);
  });

  it('回原位的绞转：绞综下降放松线环，绞经从地经下方滑回', () => {
    const start = at(m, { pick: 1, stage: 'twist', progress: 0 });
    const end = at(m, { pick: 1, stage: 'twist', progress: 1 });
    expect(atZ(start.warps[doupIdx] as Float32Array, doup.zA)[0]).toBeCloseTo(doup.slots[0], 5);
    expect(atZ(end.warps[doupIdx] as Float32Array, doup.zA)[0]).toBeGreaterThan(ground.x);
    expect(end.wireY[doup.wireA]).toBeLessThan(start.wireY[doup.wireA] as number);
  });

  it('绞口形成后滑到织口：开口结束时换边发生在最后一梭与织口之间', () => {
    const before = at(m, { pick: 2, stage: 'shed', progress: 0 });
    const after = at(m, { pick: 2, stage: 'shed', progress: 1 });
    const side = (f: Frame, z: number) =>
      atZ(f.warps[doupIdx] as Float32Array, z)[0] < ground.x ? 'left' : 'right';
    // 开口前：织口处绞经还在原位一侧，换边点在织口与综之间。
    expect(side(before, 0)).toBe('right');
    expect(side(before, doup.zA)).toBe('left');
    // 开口后：织口处已经换到另一侧。
    expect(side(after, 0)).toBe('left');
    expect(side(after, -DIM.gapTwist + 0.05)).toBe('right');
  });

  it('线环放松时：从绞综顶端出发，经地经下方，到绞经所在位置', () => {
    const f = at(m, { pick: 1, stage: 'insert', progress: 0.5 });
    const li = m.loops.findIndex((l) => l.end === doupIdx);
    const loop = f.loops[li] as Float32Array;
    const wire = m.wires[doup.wireA];
    if (!wire) throw new Error('缺少绞综');
    const n = loop.length / 3;
    expect(loop[0]).toBeCloseTo(wire.x, 5);
    expect(loop[1]).toBeCloseTo(f.wireY[doup.wireA] as number, 5);
    const [dx, dy] = atZ(f.warps[doupIdx] as Float32Array, doup.zA);
    expect(loop[(n - 1) * 3]).toBeCloseTo(dx, 4);
    expect(loop[(n - 1) * 3 + 1]).toBeCloseTo(dy, 4);
    // 经过地经所在的 x 时，在地经下方。
    const yg = atZ(f.warps[groundIdx] as Float32Array, doup.zA)[1];
    let checked = false;
    for (let i = 0; i + 1 < n; i++) {
      const x0 = loop[i * 3] as number;
      const x1 = loop[i * 3 + 3] as number;
      if (x0 <= ground.x && x1 >= ground.x) {
        const t = (ground.x - x0) / (x1 - x0);
        const y =
          (loop[i * 3 + 1] as number) +
          ((loop[i * 3 + 4] as number) - (loop[i * 3 + 1] as number)) * t;
        expect(yg - y).toBeGreaterThanOrEqual(ground.radius + DIM.rLoop);
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  it('线环拉紧时收成一点，绞经就坐在绞综顶端', () => {
    const f = at(m, { pick: 0, stage: 'insert', progress: 0.5 });
    const li = m.loops.findIndex((l) => l.end === doupIdx);
    const loop = f.loops[li] as Float32Array;
    expect(
      Math.hypot(
        (loop[0] as number) - (loop[loop.length - 3] as number),
        (loop[1] as number) - (loop[loop.length - 2] as number),
      ),
    ).toBeLessThan(1e-4);
  });

  it('绞转梭口时绞经路径最长，松经杆前移得最多', () => {
    const level = at(m, { pick: 1, stage: 'twist', progress: 1 });
    const open = at(m, { pick: 1, stage: 'insert', progress: 0.5 });
    const crossed = at(m, { pick: 0, stage: 'insert', progress: 0.5 });
    expect(level.easerZ).toBeGreaterThan(m.z.easerRest - 0.08);
    expect(open.easerZ).toBeLessThan(level.easerZ);
    expect(crossed.easerZ).toBeLessThan(open.easerZ - 0.1);
    expect(crossed.easerZ).toBeGreaterThanOrEqual(m.z.easerRest - DIM.easerMax);
    expect(crossed.easerZ).toBeGreaterThan(m.z.backBeam);
    // 绞经末端跟着松经杆。
    const warp = crossed.warps[doupIdx] as Float32Array;
    expect(warp[warp.length - 1]).toBeCloseTo(crossed.easerZ, 5);
  });

  it('投纬：梭子逐梭换向，纬线跟在梭子后面铺开', () => {
    const a = at(m, { pick: 0, stage: 'insert', progress: 0.5 });
    const b = at(m, { pick: 1, stage: 'insert', progress: 0.5 });
    expect(a.shuttle.dir).toBe(1);
    expect(b.shuttle.dir).toBe(-1);
    const wi = a.weftRow.indexOf(0);
    const weft = a.wefts[wi] as Float32Array;
    expect(wi).toBeLessThan(a.weftCount);
    for (let i = 3; i < weft.length; i += 3) {
      expect(weft[i]).toBeLessThanOrEqual(a.shuttle.x + 1e-6);
      expect(weft[i + 2]).toBeCloseTo(m.z.shuttle, 5);
    }
  });

  it('打纬：筘把新纬推到织口，然后退回', () => {
    const start = at(m, { pick: 0, stage: 'beat', progress: 0 });
    const end = at(m, { pick: 0, stage: 'beat', progress: 1 });
    expect(start.beaterZ).toBeCloseTo(m.z.beaterRest, 5);
    expect(end.beaterZ).toBeCloseTo(DIM.beaterContact, 5);
    expect((end.wefts[end.weftRow.indexOf(0)] as Float32Array)[5]).toBeCloseTo(0, 5);
    const back = at(m, { pick: 0, stage: 'takeup', progress: 1 });
    expect(back.beaterZ).toBeCloseTo(m.z.beaterRest, 5);
    // 卷取：布面前进一个纬距。
    expect(back.advance - end.advance).toBeCloseTo(DIM.gapTwist, 5);
  });
});

describe('机构：横罗', () => {
  const m = loomOf('hengluo3');
  const { doup, doupIdx, ground, groundIdx } = parts(m);

  it('平纹梭由地综和绞经轮流在上', () => {
    // 第 1 梭（下标 1）：地综提起，绞经留在下层、仍在绞转一侧。
    const g = at(m, { pick: 1, stage: 'insert', progress: 0.5 });
    expect(g.wireY[ground.wireEye]).toBeCloseTo(SIGMA * ground.zEye, 5);
    expect(g.wireY[doup.wireA]).toBeCloseTo(-DIM.restDrop, 5);
    expect(g.wireY[doup.wireEye]).toBeCloseTo(-DIM.restDrop, 5);
    const zs = m.z.shuttle;
    expect(atZ(g.warps[groundIdx] as Float32Array, zs)[1]).toBeGreaterThan(g.shuttle.y + 0.15);
    expect(atZ(g.warps[doupIdx] as Float32Array, zs)[1]).toBeLessThan(g.shuttle.y - 0.15);
    expect(atZ(g.warps[doupIdx] as Float32Array, doup.zA)[0]).toBeCloseTo(doup.slots[0], 5);
    // 第 2 梭：绞综再次提起，绞经在绞转一侧升起。
    const d = at(m, { pick: 2, stage: 'insert', progress: 0.5 });
    expect(d.wireY[doup.wireA]).toBeCloseTo(SIGMA * doup.zA, 5);
    expect(d.wireY[ground.wireEye]).toBeCloseTo(0, 5);
    // 第 4 梭：回到原位后的平纹段，轮到后综与地综交替。
    const b = at(m, { pick: 3, stage: 'insert', progress: 0.5 });
    expect(b.wireY[doup.wireEye]).toBeCloseTo(SIGMA * doup.zEye, 5);
    const g2 = at(m, { pick: 4, stage: 'insert', progress: 0.5 });
    expect(g2.wireY[ground.wireEye]).toBeCloseTo(SIGMA * ground.zEye, 5);
    expect(atZ(g2.warps[doupIdx] as Float32Array, doup.zA)[0]).toBeCloseTo(doup.x, 2);
  });
});
