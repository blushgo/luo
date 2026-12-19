import { isCustomMotif } from '../core';
import type { Motif } from '../core';
import type { Content } from '../content/types';

const SVG = 'http://www.w3.org/2000/svg';

/** 小图里一格的宽高：一格是四梭 × 一根绞经，和俯视布面里的比例大致相同。 */
const CELL_W = 24;
const CELL_H = 7;

/**
 * 花样小图：横向是织造先后（一列一个四梭循环），竖向是一根根绞经。
 * 花部、地部的颜色由样式表的 .motif-cell--flower / .motif-cell--ground 决定。
 * 放大 scale 倍的花样格子画小 scale 倍，小图大小不变；visible 给出时，
 * 用框标出三维画面里看得见的那几根绞经 [起, 止)。
 */
export function motifPreview(
  cells: readonly (readonly boolean[])[],
  label: string,
  scale = 1,
  visible: [number, number] | null = null,
): SVGSVGElement {
  const cols = cells.length;
  const rows = cells[0]?.length ?? 0;
  const svg = document.createElementNS(SVG, 'svg');
  const W = cols * CELL_W;
  const H = rows * CELL_H;
  svg.setAttribute('class', 'motif__svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', String(W / scale));
  svg.setAttribute('height', String(H / scale));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  cells.forEach((col, c) => {
    col.forEach((flower, k) => {
      const r = document.createElementNS(SVG, 'rect');
      r.setAttribute('class', `motif-cell motif-cell--${flower ? 'flower' : 'ground'}`);
      r.setAttribute('x', String(c * CELL_W + 0.5));
      r.setAttribute('y', String(k * CELL_H + 0.5));
      r.setAttribute('width', String(CELL_W - 1));
      r.setAttribute('height', String(CELL_H - 1));
      svg.append(r);
    });
  });
  if (visible) {
    const frame = document.createElementNS(SVG, 'rect');
    frame.setAttribute('class', 'motif__visible');
    frame.setAttribute('x', '1');
    frame.setAttribute('y', String(visible[0] * CELL_H + 1));
    frame.setAttribute('width', String(W - 2));
    frame.setAttribute('height', String((visible[1] - visible[0]) * CELL_H - 2));
    svg.append(frame);
  }
  return svg;
}

/** 花样的名字和说明：内置花样查表，自己画的花样用统一的称呼。 */
export function motifCopy(t: Content, motif: Motif): { name: string; desc: string } {
  return isCustomMotif(motif) ? t.motifCustom : t.motifs[motif];
}
