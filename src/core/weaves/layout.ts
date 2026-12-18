import { DIM } from '../dims';
import type { EndDef, GroupDef, PickCell, Pos } from '../types';

/** 经线布局：所有经线和分组。 */
export interface Layout {
  ends: EndDef[];
  groups: GroupDef[];
}

/**
 * "一绞一地"成对布局：每组一根地经、一根绞经，绞经原位贴在地经右侧，
 * 绞转时被拽到地经左侧。组与组之间留出空隙，就是布面上的孔眼。
 *
 * @param count 组数
 * @param pitch 相邻两组地经的间距
 */
export function pairedLayout(count: number, pitch: number): Layout {
  const ends: EndDef[] = [];
  const groups: GroupDef[] = [];
  const x0 = -((count - 1) * pitch) / 2 - DIM.off / 2;
  for (let g = 0; g < count; g++) {
    const xGround = x0 + g * pitch;
    const ground = ends.length;
    ends.push({ kind: 'ground', group: g, x: xGround });
    const doup = ends.length;
    ends.push({ kind: 'doup', group: g, x: xGround + DIM.off });
    groups.push({ doup, grounds: [ground], wrapLeft: [ground], wrapRight: [] });
  }
  return { ends, groups };
}

/** 生成一格。 */
export function cell(pos: Pos, dUp: boolean): PickCell {
  return { pos, dUp };
}

/** 所有组在同一梭状态相同时，把一列状态铺成整张表。 */
export function uniformPicks(column: PickCell[], groupCount: number): PickCell[][] {
  return column.map((c) => Array.from({ length: groupCount }, () => ({ ...c })));
}
