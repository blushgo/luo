import type { Stage } from '../core';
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
/** 小屏优先留出当前步骤所用部件的位置，DOM 和键盘焦点顺序仍按原有顺序。 */
const PRIORITY: Record<Stage, readonly PartId[]> = {
  twist: ['loop', 'doupA', 'doupB'],
  shed: ['doupA', 'doupB', 'groundHeald', 'backHeald'],
  insert: ['shuttle'],
  beat: ['reed', 'sword'],
  takeup: ['roller'],
};

/**
 * 画布上的部件标签：DOM 按钮叠在三维画面上，位置由场景里的锚点投影而来。
 * 互相挡住时先上下挪，挪不开就暂时隐藏，保证标签不重叠。
 */
export class LabelLayer {
  readonly el = h('div', { class: 'labels' });
  private readonly svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private readonly items = new Map<PartId, Item>();
  private shown = true;
  private readonly touch = window.matchMedia('(pointer: coarse)');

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

  resetWidths(): void {
    for (const it of this.items.values()) it.width = 0;
  }

  /**
   * 按锚点重新摆放。width / height 是画布的 CSS 尺寸；
   * blocked 是画面上已被图例、按钮占掉的矩形（x, y, 宽, 高）。
   */
  update(
    anchors: LabelAnchor[],
    width: number,
    height: number,
    blocked: Rect[],
    stage: Stage,
  ): void {
    if (!this.shown) return;
    const placed: Rect[] = [];
    const byId = new Map(anchors.map((a) => [a.id, a]));
    // 与触屏上的 .tag::after 一致，连同扩大的点击区域一起避让。
    const padX = this.touch.matches ? 4 : 0;
    const padY = this.touch.matches ? 8 : 0;
    const step = HEIGHT + 2 * padY + 3;
    const items = [...this.items.values()];
    if (width < 500) {
      const rank = (it: Item): number => {
        if (it.button === document.activeElement) return 0;
        if (it.id === 'fell') return 1;
        return PRIORITY[stage].includes(it.id) ? 2 : 3;
      };
      items.sort((a, b) => rank(a) - rank(b));
    }
    for (const it of items) {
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
        for (const dy of [0, -step, step, -2 * step, 2 * step]) {
          y = a.y - HEIGHT / 2 + dy;
          if (x < 6 || y - padY < 6 || y + HEIGHT + padY > height - 6) continue;
          const hit = (r: Rect): boolean =>
            x - padX < r[0] + r[2] + 4 &&
            x + it.width + padX + 4 > r[0] &&
            y - padY < r[1] + r[3] + 3 &&
            y + HEIGHT + padY + 3 > r[1];
          if (placed.some(hit) || blocked.some(hit)) continue;
          ok = true;
          break;
        }
      }
      it.button.style.visibility = ok ? 'visible' : 'hidden';
      it.line.style.visibility = ok ? 'visible' : 'hidden';
      if (!ok) continue;
      placed.push([x - padX, y - padY, it.width + 2 * padX, HEIGHT + 2 * padY]);
      it.button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const lx = x > a.x ? x : x + it.width;
      it.line.setAttribute('x1', a.x.toFixed(1));
      it.line.setAttribute('y1', a.y.toFixed(1));
      it.line.setAttribute('x2', lx.toFixed(1));
      it.line.setAttribute('y2', (y + HEIGHT / 2).toFixed(1));
    }
  }
}
