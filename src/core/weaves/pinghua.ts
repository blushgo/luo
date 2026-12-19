import type { PickCell, WeaveDef } from '../types';
import { cell } from './layout';
import { DEFAULT_MOTIF, motifCells } from './motifs';
import type { MotifId, MotifScale } from './motifs';
import { NET_CYCLE, netLayout } from './sijing';

/** 花部的四梭：绞经留在原位，与地经一上一下织平纹。 */
export const PLAIN_CYCLE: PickCell[] = [
  cell(0, false),
  cell(0, true),
  cell(0, false),
  cell(0, true),
];

/**
 * 罗地起平纹花：四经绞罗作地，花部改织平纹。
 *
 * 花部的绞经不再换边，和地经一上一下交织，孔眼消失，花纹就显出来——
 * 和"花罗"正好相反：那里是网状地上起疏朗的孔花，这里是网状地上起密实的平纹花。
 *
 * 花部四梭的平纹从"绞经在下"开始、以"绞经在上"结束，
 * 这样花部前后两梭都是绞经压着纬线，地部的绞经才能在两梭之间正常换边。
 * 花部左边那根地部绞经本该绕右邻，可右邻地经此时在织平纹，这一梭就留在原位。
 *
 * 花样与花罗共用（见 {@link motifCells}），一格是四梭 × 一根绞经。花样是示意，不对应具体文物。
 */
export function pinghua(
  doupCount = 11,
  motif: MotifId = DEFAULT_MOTIF,
  scale: MotifScale = 1,
): WeaveDef {
  const grid = motifCells(motif, doupCount, scale);
  const flower = (c: number, k: number): boolean => grid[c]?.[k] === true;
  const picks: PickCell[][] = [];
  const cells: boolean[][] = [];
  grid.forEach((cycleRow, c) => {
    for (let i = 0; i < 4; i++) {
      const row: PickCell[] = [];
      cells.push([...cycleRow]);
      for (let k = 0; k < doupCount; k++) {
        let next = { ...(flower(c, k) ? PLAIN_CYCLE[i] : NET_CYCLE[i]) } as PickCell;
        if (next.pos === 1 && flower(c, k + 1)) next = cell(0, true);
        row.push(next);
      }
      picks.push(row);
    }
  });
  return {
    id: 'pinghua',
    ...netLayout(doupCount),
    picks,
    beater: 'sword',
    clothLength: 15,
    motif: cells,
  };
}
