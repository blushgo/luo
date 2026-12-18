import { DIM } from '../dims';
import type { EndDef, GroupDef, PickCell, WeaveDef } from '../types';
import { cell } from './layout';

/**
 * 直罗：每三组里一组每梭都绞，另两组只织平纹。
 *
 * 绞组两侧留出空隙，孔眼就沿经向排成直条。平纹组的两根线机构上一根穿地综、
 * 一根穿后综（标记 plain），都按地经的颜色和粗细显示。
 * 平纹组与绞组共用同一片后综：后综提起的那一梭，绞组的绞经在原位升起，
 * 平纹组里穿后综的那根也升起；另一梭由平纹地综提起另一根。
 *
 * @param units 重复单元数（每单元三组）
 */
export function zhiluo(units = 3): WeaveDef {
  const ends: EndDef[] = [];
  const groups: GroupDef[] = [];
  /** 平纹段四根线的间距。 */
  const plainPitch = 0.22;
  /** 绞组到平纹段的空隙（孔眼宽度）。 */
  const hole = 0.36;
  const unitWidth = DIM.off + hole + 3 * plainPitch + hole + DIM.off;
  const x0 = -(units * unitWidth) / 2 + DIM.off;
  for (let u = 0; u < units; u++) {
    const base = x0 + u * unitWidth;
    // 绞组：地经在左，绞经原位在右。
    let g = groups.length;
    let ground = ends.length;
    ends.push({ kind: 'ground', group: g, x: base });
    ends.push({ kind: 'doup', group: g, x: base + DIM.off });
    groups.push({ doup: ground + 1, grounds: [ground], wrapLeft: [ground], wrapRight: [] });
    // 两个平纹组，四根线等距。
    for (let k = 0; k < 2; k++) {
      g = groups.length;
      ground = ends.length;
      const x = base + DIM.off + hole + 2 * k * plainPitch;
      ends.push({ kind: 'ground', group: g, x });
      ends.push({ kind: 'doup', group: g, x: x + plainPitch, plain: true });
      groups.push({ doup: ground + 1, grounds: [ground], wrapLeft: [], wrapRight: [] });
    }
  }
  const row = (leno: PickCell, plain: PickCell): PickCell[] =>
    groups.map((_, g) => ({ ...(g % 3 === 0 ? leno : plain) }));
  return {
    id: 'zhiluo',
    ends,
    groups,
    picks: [row(cell(-1, true), cell(0, false)), row(cell(0, true), cell(0, true))],
    beater: 'reed',
    clothLength: 6,
  };
}
