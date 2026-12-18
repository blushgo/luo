import { describe, expect, it } from 'vitest';
import { DIM } from '../../src/core';
import { loomOf } from './helpers/sim';

describe('由组织推导织机', () => {
  it('二经绞纱：绞综、地综、后综各一片，从前到后排列', () => {
    const m = loomOf('gauze');
    expect(m.shafts.map((s) => s.kind)).toEqual(['doupA', 'ground', 'back']);
    const zs = m.shafts.map((s) => s.z);
    expect([...zs].sort((a, b) => a - b)).toEqual(zs);
    expect(m.z.backBeam).toBeGreaterThan(zs[2] as number);
    expect(m.z.easerRest).toBeGreaterThan(m.z.backBeam);
    expect(m.z.beaterRest).toBeLessThan(zs[0] as number);
    expect(m.shafts.every((s) => !s.individual)).toBe(true);
    expect(m.loops).toHaveLength(m.weave.groups.length);
  });

  it('绞综立在地经的另一侧：绞经原位在右，绞综在左', () => {
    const m = loomOf('gauze');
    for (const e of m.ends) {
      if (e.kind !== 'doup') continue;
      const ground = m.ends.find((g) => g.kind === 'ground' && g.group === e.group);
      const wire = m.wires[e.wireA];
      if (!ground || !wire) throw new Error('缺少部件');
      expect(e.x).toBeGreaterThan(ground.x);
      expect(wire.x).toBeLessThan(ground.x);
      expect(wire.x).toBeCloseTo(ground.x - DIM.off, 9);
      // 后综综丝就在绞经原位。
      expect((m.wires[e.wireEye] as { x: number }).x).toBe(e.x);
    }
  });

  it('二经绞纱每梭都有绞转，纬距全是宽的', () => {
    const m = loomOf('gauze');
    expect(m.twistRow).toEqual([true, true]);
    expect(m.gapBefore).toEqual([DIM.gapTwist, DIM.gapTwist]);
  });

  it('横罗三梭：六梭里只有两梭需要绞转，绞口处纬距更宽', () => {
    const m = loomOf('hengluo3');
    expect(m.twistRow).toEqual([true, false, false, true, false, false]);
    expect(m.gapBefore).toEqual([
      DIM.gapTwist,
      DIM.gapPlain,
      DIM.gapPlain,
      DIM.gapTwist,
      DIM.gapPlain,
      DIM.gapPlain,
    ]);
    expect(m.periodLength).toBeCloseTo(2 * DIM.gapTwist + 4 * DIM.gapPlain, 9);
  });

  it('横罗五梭：十梭里两次绞转', () => {
    const m = loomOf('hengluo5');
    expect(m.twistRow.filter(Boolean)).toHaveLength(2);
    expect(m.period).toBe(10);
  });

  it('用筘时筘齿把各组隔开，每组的绞经换边都在同一筘齿内', () => {
    const m = loomOf('gauze');
    expect(m.dents).toHaveLength(m.weave.groups.length + 1);
    m.weave.groups.forEach((g, gi) => {
      const lo = m.dents[gi] as number;
      const hi = m.dents[gi + 1] as number;
      const doup = m.ends[g.doup];
      if (!doup) throw new Error('缺少绞经');
      for (const x of doup.slots) {
        expect(x).toBeGreaterThan(lo + DIM.rDoup);
        expect(x).toBeLessThan(hi - DIM.rDoup);
      }
    });
  });
});
