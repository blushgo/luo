import type { EndDef, GroupDef, PickCell, WeaveDef } from '../types';
import { cell, uniformPicks } from './layout';

/** 四经绞里相邻地经与绞经的间距。 */
export const NET_PITCH = 0.32;

/**
 * 地经、绞经 1:1 相间的布局：地 绞 地 绞 …… 地。
 * 每根绞经左右各有一根邻居地经，两边都能绕：左绞综（甲）管左邻，右绞综（乙）管右邻。
 * 相邻两根绞经共用中间那根地经，所以经线无法穿筘。
 *
 * @param pitch 相邻两根经线的间距
 * @param right 是否配右绞综（乙）；不配时每根绞经只绕自己左边那根地经，可以穿筘
 */
export function netLayout(
  doupCount: number,
  pitch: number = NET_PITCH,
  right = true,
): { ends: EndDef[]; groups: GroupDef[] } {
  const ends: EndDef[] = [];
  const groups: GroupDef[] = [];
  const x0 = -doupCount * pitch;
  for (let k = 0; k < doupCount; k++) {
    ends.push({ kind: 'ground', group: k, x: x0 + 2 * k * pitch });
    ends.push({ kind: 'doup', group: k, x: x0 + (2 * k + 1) * pitch });
    groups.push({
      doup: 2 * k + 1,
      grounds: [2 * k],
      wrapLeft: [2 * k],
      wrapRight: right ? [2 * k + 2] : [],
    });
  }
  // 最右边多一根地经，给最后一根绞经当右邻；它归最后一组。
  ends.push({ kind: 'ground', group: doupCount - 1, x: x0 + 2 * doupCount * pitch });
  (groups[doupCount - 1] as GroupDef).grounds.push(2 * doupCount);
  return { ends, groups };
}

/** 四经绞的一个四梭循环：绕左邻、回原位、绕右邻、回原位。绞经始终压在纬线上。 */
export const NET_CYCLE: PickCell[] = [cell(-1, true), cell(0, true), cell(1, true), cell(0, true)];

/**
 * 四经绞素罗（链式罗）。
 *
 * 依据的说法：两根绞经、两根地经为一组，四梭一循环，用甲、乙两组绞综，
 * 绞经轮流与左右邻的地经相绞。开口细节与古织机未必一致。
 * 绞经要跨过地经，不能穿筘，改用打纬刀。
 */
export function sijing(doupCount = 8): WeaveDef {
  return {
    id: 'sijing',
    ...netLayout(doupCount),
    picks: uniformPicks(NET_CYCLE, doupCount),
    beater: 'sword',
    clothLength: 6,
  };
}
