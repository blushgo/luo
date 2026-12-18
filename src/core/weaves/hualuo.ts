import type { PickCell, WeaveDef } from '../types';
import { cell } from './layout';
import { NET_CYCLE, netLayout } from './sijing';

/** 菱形每个循环的半宽（以绞经根数计）：1、5、9、5、1 根。 */
const DIAMOND_HALF_WIDTHS = [0, 2, 4, 2, 0];
/** 菱形之后留一个四梭循环的素地，再重复。 */
const BLANK_CYCLES = 1;

/**
 * 花罗的花纹：第 cycle 个四梭循环里，第 doup 根绞经是否在花纹区。
 * 菱形是示意花样，不对应具体文物。
 */
export function inFlower(cycle: number, doup: number, doupCount: number): boolean {
  const half = DIAMOND_HALF_WIDTHS[cycle];
  if (half === undefined) return false;
  return Math.abs(doup - (doupCount - 1) / 2) <= half;
}

/**
 * 花罗：四经绞作地，花纹区改为二经绞。
 *
 * 地部每个循环是：绕左邻、回原位、绕右邻、回原位。花纹区的绞经第 3 梭仍绕左邻。
 * 花纹左边缘处，边缘内侧的绞经第 3 梭绕左邻，边缘外侧那根本该绕右邻——
 * 两根会抢同一根地经，所以外侧那根这一梭留在原位。
 * 每根绞经走哪边由花纹决定，综不再整片同动。
 *
 * 循环的相位这样安排：开场时一个完整的菱形正好在布面上。
 */
export function hualuo(doupCount = 11): WeaveDef {
  const cycles = DIAMOND_HALF_WIDTHS.length + BLANK_CYCLES;
  const picks: PickCell[][] = [];
  const motif: boolean[][] = [];
  for (let c = 0; c < cycles; c++) {
    for (let i = 0; i < 4; i++) {
      const row: PickCell[] = [];
      motif.push(Array.from({ length: doupCount }, (_, k) => inFlower(c, k, doupCount)));
      for (let k = 0; k < doupCount; k++) {
        let next = { ...(NET_CYCLE[i] as PickCell) };
        if (i === 2) {
          if (inFlower(c, k, doupCount)) next = cell(-1, true);
          else if (inFlower(c, k + 1, doupCount)) next = cell(0, true);
        }
        row.push(next);
      }
      picks.push(row);
    }
  }
  return {
    id: 'hualuo',
    ...netLayout(doupCount),
    picks,
    beater: 'sword',
    clothLength: 15,
    motif,
  };
}
