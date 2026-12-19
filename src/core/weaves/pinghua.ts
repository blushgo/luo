import type { PickCell, WeaveDef } from '../types';
import { cell } from './layout';
import { NET_CYCLE, netLayout } from './sijing';

/** 花纹每个四梭循环的半宽（以绞经根数计）：3、5、7、5、3 根。 */
const HALF_WIDTHS = [1, 2, 3, 2, 1];
/** 花纹之后留一个四梭循环的素地，再重复。 */
const BLANK_CYCLES = 1;
/** 花部的四梭：绞经留在原位，与地经一上一下织平纹。 */
const PLAIN_CYCLE: PickCell[] = [cell(0, false), cell(0, true), cell(0, false), cell(0, true)];

/** 第 cycle 个四梭循环里，第 doup 组是否在花部。花样是示意，不对应具体文物。 */
function inFlower(cycle: number, doup: number, doupCount: number): boolean {
  const half = HALF_WIDTHS[cycle];
  if (half === undefined) return false;
  return Math.abs(doup - (doupCount - 1) / 2) <= half;
}

/**
 * 罗地起平纹花：四经绞罗作地，花部改织平纹。
 *
 * 花部的绞经不再换边，和地经一上一下交织，孔眼消失，花纹就显出来——
 * 和"花罗"正好相反：那里是网状地上起疏朗的孔花，这里是网状地上起密实的平纹花。
 *
 * 花部四梭的平纹从"绞经在下"开始、以"绞经在上"结束，
 * 这样花部前后两梭都是绞经压着纬线，地部的绞经才能在两梭之间正常换边。
 * 花部左边那根地部绞经本该绕右邻，可右邻地经此时在织平纹，这一梭就留在原位。
 */
export function pinghua(doupCount = 11): WeaveDef {
  const cycles = HALF_WIDTHS.length + BLANK_CYCLES;
  const picks: PickCell[][] = [];
  const motif: boolean[][] = [];
  for (let c = 0; c < cycles; c++) {
    for (let i = 0; i < 4; i++) {
      const row: PickCell[] = [];
      motif.push(Array.from({ length: doupCount }, (_, k) => inFlower(c, k, doupCount)));
      for (let k = 0; k < doupCount; k++) {
        let next = { ...(inFlower(c, k, doupCount) ? PLAIN_CYCLE[i] : NET_CYCLE[i]) } as PickCell;
        if (next.pos === 1 && inFlower(c, k + 1, doupCount)) next = cell(0, true);
        row.push(next);
      }
      picks.push(row);
    }
  }
  return {
    id: 'pinghua',
    ...netLayout(doupCount),
    picks,
    beater: 'sword',
    clothLength: 15,
    motif,
  };
}
