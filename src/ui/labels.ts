import type { LabelAnchor, PartId } from '../render/scene';
import { h } from './dom';

interface Item {
  id: PartId;
  button: HTMLButtonElement;
  line: SVGLineElement;
  width: number;
}

/** 画面上的一块矩形：x、y、宽、高（CSS 像素）。 */
export type Rect = [number, number, number, number];

const HEIGHT = 24;
const GAP = 10;

/**
 * 画布上的部件标签：DOM 按钮叠在三维画面上，位置由场景里的锚点投影而来。
 * 互相挡住时先上下挪，挪不开就暂时隐藏，保证标签不重叠。
 */
export class LabelLayer {
  readonly el = h('div', { class: 'labels' });
  private readonly svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private readonly items = new Map<PartId, Item>();
  private shown = true;

  constructor(private readonly onPick: (id: PartId, opener: HTMLElement) => void) {
    this.svg.setAttribute('class', 'labels__lines');
    this.svg.setAttribute('aria-hidden', 'true');
    this.el.append(this.svg);
  }

  /** 设定这台织机上有哪些标签（换组织时调用）。 */
  setParts(parts: { id: PartId; name: string }[]): void {
    for (const it of this.items.values()) {
      it.button.remove();
      it.line.remove();
    }
    this.items.clear();
    for (const p of parts) {
      const button = h(
        'button',
        { class: 'tag', type: 'button', onClick: () => this.onPick(p.id, button) },
        p.name,
      );
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      this.svg.append(line);
      this.el.append(button);
      this.items.set(p.id, { id: p.id, button, line, width: 0 });
    }
  }

  setShown(shown: boolean): void {
    this.shown = shown;
    this.el.hidden = !shown;
  }

  /**
   * 按锚点重新摆放。width / height 是画布的 CSS 尺寸；
   * blocked 是画面上已被图例、按钮占掉的矩形（x, y, 宽, 高）。
   */
  update(anchors: LabelAnchor[], width: number, height: number, blocked: Rect[]): void {
    if (!this.shown) return;
    const placed: Rect[] = [];
    const byId = new Map(anchors.map((a) => [a.id, a]));
    // 按 setParts 给的顺序摆：排在前面的优先占位置。
    for (const it of this.items.values()) {
      const a = byId.get(it.id);
      if (!a) continue;
      if (!it.width) it.width = it.button.offsetWidth;
      let ok = a.visible && it.width > 0;
      let x = 0;
      let y = 0;
      if (ok) {
        ok = false;
        const right = a.x + GAP + it.width < width - 6;
        x = right ? a.x + GAP : a.x - GAP - it.width;
        for (const dy of [0, -HEIGHT - 3, HEIGHT + 3, -2 * HEIGHT - 6, 2 * HEIGHT + 6]) {
          y = a.y - HEIGHT / 2 + dy;
          if (x < 6 || y < 6 || y + HEIGHT > height - 6) continue;
          const hit = (r: Rect): boolean =>
            x < r[0] + r[2] + 4 &&
            x + it.width + 4 > r[0] &&
            y < r[1] + r[3] + 3 &&
            y + HEIGHT + 3 > r[1];
          if (placed.some(hit) || blocked.some(hit)) continue;
          ok = true;
          break;
        }
      }
      it.button.style.visibility = ok ? 'visible' : 'hidden';
      it.line.style.visibility = ok ? 'visible' : 'hidden';
      if (!ok) continue;
      placed.push([x, y, it.width, HEIGHT]);
      it.button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const lx = x > a.x ? x : x + it.width;
      it.line.setAttribute('x1', a.x.toFixed(1));
      it.line.setAttribute('y1', a.y.toFixed(1));
      it.line.setAttribute('x2', lx.toFixed(1));
      it.line.setAttribute('y2', (y + HEIGHT / 2).toFixed(1));
    }
  }
}
