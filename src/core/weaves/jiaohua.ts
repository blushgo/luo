import type { PickCell, WeaveDef } from '../types';
import { cell } from './layout';
import { DEFAULT_MOTIF, motifCells } from './motifs';
import type { MotifId, MotifScale } from './motifs';
import { netLayout } from './sijing';

/** 经线间距：比四经绞略宽，给筘齿留出位置。 */
const PITCH = 0.36;
/** 花样网格每一格往后错开几梭：花部从奇数梭开始。 */
const LEAD = 1;

/**
 * 平纹地起绞花：平纹作地，花部局部起二经绞。
 *
 * 地部每根绞经都留在原位，和地经一上一下织平纹，布面密实；
 * 花部的绞经每两梭绕左邻地经绞一次，绞口撑开纬线，孔眼排成花纹。
 * 每根绞经只绕自己左边那根地经，所以可以穿筘。
 *
 * 花样与花罗共用（见 {@link motifCells}），一格是四梭 × 一根绞经，即两次绞。
 * 每格整体往后错开一梭，花部从奇数梭开始、占偶数梭：这样花部前一梭的平纹正好是绞经在上，
 * 绞经在两梭都压着纬线的时候换边。花样是示意，不对应具体文物。
 */
export function jiaohua(
  doupCount = 11,
  motif: MotifId = DEFAULT_MOTIF,
  scale: MotifScale = 1,
): WeaveDef {
  const grid = motifCells(motif, doupCount, scale);
  const period = grid.length * 4;
  const picks: PickCell[][] = [];
  const cells: boolean[][] = [];
  for (let r = 0; r < period; r++) {
    const shifted = (r - LEAD + period) % period;
    const flags = (grid[Math.floor(shifted / 4)] ?? []).map((f) => f);
    cells.push(flags);
    picks.push(
      flags.map((f) => (f ? cell(shifted % 2 === 0 ? -1 : 0, true) : cell(0, r % 2 === 0))),
    );
  }
  return {
    id: 'jiaohua',
    ...netLayout(doupCount, PITCH, false),
    picks,
    beater: 'reed',
    clothLength: 11,
    motif: cells,
  };
}
