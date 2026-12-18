import { DIM } from '../dims';
import type { EndDef, GroupDef, WeaveDef } from '../types';
import { cell, uniformPicks } from './layout';

/**
 * 三经绞罗：一组三根，一根绞经同时从两根地经下方绕过。
 * 两根地经按同动处理（穿同一片地综，绞口处一起上抬）。每梭一绞。
 */
export function sanjing(groupCount = 6): WeaveDef {
  const ends: EndDef[] = [];
  const groups: GroupDef[] = [];
  /** 同组两根地经的间距。 */
  const groundPitch = 0.2;
  const pitch = 1.05;
  const x0 = -((groupCount - 1) * pitch) / 2 - (groundPitch + DIM.off) / 2;
  for (let g = 0; g < groupCount; g++) {
    const x = x0 + g * pitch;
    const first = ends.length;
    ends.push({ kind: 'ground', group: g, x });
    ends.push({ kind: 'ground', group: g, x: x + groundPitch });
    ends.push({ kind: 'doup', group: g, x: x + groundPitch + DIM.off });
    groups.push({
      doup: first + 2,
      grounds: [first, first + 1],
      wrapLeft: [first, first + 1],
      wrapRight: [],
    });
  }
  return {
    id: 'sanjing',
    ends,
    groups,
    picks: uniformPicks([cell(-1, true), cell(0, true)], groupCount),
    beater: 'reed',
    clothLength: 6,
  };
}
