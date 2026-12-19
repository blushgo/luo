import type { PickCell, WeaveDef } from '../types';
import { cell } from './layout';
import { DEFAULT_MOTIF, motifCells, motifWraps } from './motifs';
import type { Motif, MotifScale } from './motifs';
import { NET_CYCLE, netLayout } from './sijing';

/**
 * 花罗的花纹：花样 motif 的第 cycle 个四梭循环里，第 doup 根绞经是否在花纹区。
 * 超出网格的循环或绞经都算地部。花样是示意，不对应具体文物。
 */
export function inFlower(
  cycle: number,
  doup: number,
  doupCount: number,
  motif: Motif = DEFAULT_MOTIF,
  scale: MotifScale = 1,
): boolean {
  return motifCells(motif, doupCount, scale)[cycle]?.[doup] === true;
}

/**
 * 花罗：四经绞作地，花纹区改为二经绞。
 *
 * 地部每个循环是：绕左邻、回原位、绕右邻、回原位。花纹区的绞经第 3 梭仍绕左邻。
 * 花纹左边缘处，边缘内侧的绞经第 3 梭绕左邻，边缘外侧那根本该绕右邻——
 * 两根会抢同一根地经，所以外侧那根这一梭留在原位。
 * 每根绞经走哪边由花纹决定，综不再整片同动。
 *
 * 花样见 {@link motifCells}；默认是菱纹，循环的相位让开场时一个完整的菱形正好在布面上。
 */
export function hualuo(
  doupCount = 11,
  motif: Motif = DEFAULT_MOTIF,
  scale: MotifScale = 1,
): WeaveDef {
  const grid = motifCells(motif, doupCount, scale);
  // 右邻（k + 1）到了最后一根时绕回第 0 根：花样左右相接，接缝处也不能两根绞经抢一根地经。
  const wraps = motifWraps(motif, doupCount, scale);
  const flower = (c: number, k: number): boolean => grid[c]?.[wraps ? k % doupCount : k] === true;
  const picks: PickCell[][] = [];
  const cells: boolean[][] = [];
  grid.forEach((cycleRow, c) => {
    for (let i = 0; i < 4; i++) {
      const row: PickCell[] = [];
      cells.push([...cycleRow]);
      for (let k = 0; k < doupCount; k++) {
        let next = { ...(NET_CYCLE[i] as PickCell) };
        if (i === 2) {
          if (flower(c, k)) next = cell(-1, true);
          else if (flower(c, k + 1)) next = cell(0, true);
        }
        row.push(next);
      }
      picks.push(row);
    }
  });
  return {
    id: 'hualuo',
    ...netLayout(doupCount),
    picks,
    beater: 'sword',
    clothLength: 15,
    motif: cells,
  };
}
