const SVG = 'http://www.w3.org/2000/svg';

/** 小图里一格的宽高：一格是四梭 × 一根绞经，和俯视布面里的比例大致相同。 */
const CELL_W = 24;
const CELL_H = 7;

/**
 * 花样小图：横向是织造先后（一列一个四梭循环），竖向是一根根绞经。
 * 花部、地部的颜色由样式表的 .motif-cell--flower / .motif-cell--ground 决定。
 */
export function motifPreview(cells: readonly (readonly boolean[])[], label: string): SVGSVGElement {
  const cols = cells.length;
  const rows = cells[0]?.length ?? 0;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'motif__svg');
  svg.setAttribute('viewBox', `0 0 ${cols * CELL_W} ${rows * CELL_H}`);
  svg.setAttribute('width', String(cols * CELL_W));
  svg.setAttribute('height', String(rows * CELL_H));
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
  return svg;
}
