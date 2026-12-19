import type { PickCell, WeaveDef } from '../types';
import { cell } from './layout';
import { netLayout } from './sijing';

/** 经线间距：比四经绞略宽，给筘齿留出位置。 */
const PITCH = 0.36;
/** 花纹每个两梭单元的半宽（以绞经根数计）：1、3、5、7、5、3、1 根，是一个菱形。 */
const HALF_WIDTHS = [0, 1, 2, 3, 2, 1, 0];
/** 花纹前后各留几梭平纹。 */
const LEAD = 1;
const TAIL = 5;

/**
 * 平纹地起绞花：平纹作地，花部局部起二经绞。
 *
 * 地部每根绞经都留在原位，和地经一上一下织平纹，布面密实；
 * 花部的绞经每两梭绕左邻地经绞一次，绞口撑开纬线，孔眼排成花纹。
 * 每根绞经只绕自己左边那根地经，所以可以穿筘。
 *
 * 花部从奇数梭开始、占偶数梭：这样花部前一梭的平纹正好是绞经在上，
 * 绞经在两梭都压着纬线的时候换边。
 */
export function jiaohua(doupCount = 11): WeaveDef {
  const units = HALF_WIDTHS.length;
  const period = LEAD + 2 * units + TAIL;
  const picks: PickCell[][] = [];
  const motif: boolean[][] = [];
  const center = (doupCount - 1) / 2;
  for (let r = 0; r < period; r++) {
    const u = Math.floor((r - LEAD) / 2);
    const half = r >= LEAD ? HALF_WIDTHS[u] : undefined;
    const flags = Array.from(
      { length: doupCount },
      (_, k) => half !== undefined && Math.abs(k - center) <= half,
    );
    motif.push(flags);
    picks.push(
      flags.map((f) => (f ? cell((r - LEAD) % 2 === 0 ? -1 : 0, true) : cell(0, r % 2 === 0))),
    );
  }
  return {
    id: 'jiaohua',
    ...netLayout(doupCount, PITCH, false),
    picks,
    beater: 'reed',
    clothLength: 11,
    motif,
  };
}
