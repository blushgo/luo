import type { PickCell, WeaveDef } from '../types';
import { cell, pairedLayout, uniformPicks } from './layout';

/**
 * 横罗：先织奇数梭平纹，再绞一次。
 *
 * 平纹段里绞经和地经轮流在上（绞经、地经、绞经……），所以梭数必须是奇数：
 * 绞口两侧的两梭都要由绞经压住纬线，绞经才能在中间从地经下方换边。
 * 一个完整循环是 2 × weftsPerRib 梭：前一半绞经在左侧，后一半回到原位。
 *
 * @param weftsPerRib 每段平纹的梭数（3、5、7……）
 */
export function hengluo(weftsPerRib: number, groupCount = 8): WeaveDef {
  if (weftsPerRib % 2 !== 1 || weftsPerRib < 3) {
    throw new Error('横罗每段平纹的梭数必须是不小于 3 的奇数');
  }
  const column: PickCell[] = [];
  for (const pos of [-1, 0] as const) {
    for (let i = 0; i < weftsPerRib; i++) column.push(cell(pos, i % 2 === 0));
  }
  return {
    id: `hengluo${weftsPerRib}`,
    ...pairedLayout(groupCount, 0.75),
    picks: uniformPicks(column, groupCount),
    beater: 'reed',
    clothLength: 6,
  };
}
