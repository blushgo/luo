import { CUSTOM_MAX_ROWS, MOTIF_WIDTH } from '../core';
import type { Content } from '../content/types';
import { h } from './dom';

/** 循环最短几格：一格的花样每个循环都一样，画不出什么，至少给两格。 */
export const CUSTOM_MIN_ROWS = 2;

type Grid = boolean[][];

/**
 * 画花样的格子。布局和花样小图一致：横向是织造先后（一列一个四梭循环），
 * 竖向是一根根绞经。点一下切换一格，按住拖动时一路刷成同一种（按下那格切换后的样子）。
 *
 * 读屏和键盘：整张格子是 role="grid"，选中（aria-selected）的格是花部；
 * 只有一格可以用 Tab 进入，方向键移动，空格或回车切换。
 *
 * 每次改完（松开指针、按一次键、按一次按钮）调用 onChange，交给页面去重建织机。
 */
export class MotifEditor {
  readonly el: HTMLElement;
  private grid: Grid = [];
  private cells: HTMLElement[][] = [];
  private focus: [number, number] = [0, 0];
  private mirror = false;
  /** 拖动时刷成什么：null 表示没在拖。 */
  private paint: boolean | null = null;
  private dirty = false;
  private readonly gridEl: HTMLElement;
  private readonly mirrorBtn: HTMLButtonElement;
  private readonly restartBtn: HTMLButtonElement;
  private readonly lengthOut: HTMLElement;
  private readonly shorterBtn: HTMLButtonElement;
  private readonly longerBtn: HTMLButtonElement;
  private readonly wrapEl: HTMLElement;
  private readonly panEl: HTMLElement;
  private readonly panBackBtn: HTMLButtonElement;
  private readonly panOnBtn: HTMLButtonElement;

  constructor(
    private readonly t: Content,
    private readonly onChange: (grid: Grid) => void,
    private readonly onRestart: () => void,
  ) {
    const c = t.motifCustom;
    const helpId = 'motif-editor-help';
    this.gridEl = h('div', {
      class: 'editor__grid',
      role: 'grid',
      'aria-label': c.gridLabel,
      'aria-multiselectable': 'true',
      'aria-describedby': helpId,
      onPointerdown: (e) => this.onDown(e as PointerEvent),
      onPointermove: (e) => this.onMove(e as PointerEvent),
      onPointerup: () => this.onUp(),
      onPointercancel: () => this.onUp(),
      onLostpointercapture: () => this.onUp(),
      onKeydown: (e) => this.onKey(e as KeyboardEvent),
    });
    // 一按就做完的操作用普通按钮；“上下对称”是开关，和其他分段按钮一样带 aria-pressed。
    const btn = (label: string, onClick: () => void, attrs: Record<string, string> = {}) =>
      h('button', { class: 'btn', type: 'button', onClick, ...attrs }, label);
    this.mirrorBtn = h(
      'button',
      {
        class: 'seg__btn',
        type: 'button',
        'aria-pressed': 'false',
        onClick: () => this.setMirror(!this.mirror),
      },
      c.mirror,
    );
    this.restartBtn = btn('', () => this.onRestart());
    this.shorterBtn = btn('−', () => this.resize(this.grid.length - 1), {
      'aria-label': c.shorter,
    });
    this.longerBtn = btn('+', () => this.resize(this.grid.length + 1), { 'aria-label': c.longer });
    this.lengthOut = h('span', { class: 'editor__length', 'aria-live': 'polite' });
    // 格子上手指一拖就是画，没法用手指把它左右推；格子比屏幕宽时给两个按钮来挪。
    this.wrapEl = h('div', { class: 'editor__wrap', onScroll: () => this.syncPan() }, this.gridEl);
    this.panBackBtn = btn(c.panBack, () => this.pan(-1));
    this.panOnBtn = btn(c.panOn, () => this.pan(1));
    this.panEl = h('div', { class: 'editor__pan', hidden: true }, this.panBackBtn, this.panOnBtn);
    new ResizeObserver(() => this.syncPan()).observe(this.wrapEl);
    this.el = h(
      'div',
      { class: 'editor' },
      h('p', { class: 'editor__note', id: helpId }, c.help),
      this.wrapEl,
      this.panEl,
      h(
        'div',
        { class: 'editor__tools' },
        btn(c.clear, () => this.apply((g) => g.map((row) => row.map(() => false)))),
        btn(c.invert, () => this.apply((g) => g.map((row) => row.map((f) => !f)))),
        this.mirrorBtn,
        this.restartBtn,
      ),
      h(
        'div',
        { class: 'seg-row editor__len' },
        h('span', { class: 'seg-row__label', 'aria-hidden': 'true' }, c.lengthLabel),
        h(
          'div',
          { class: 'seg', role: 'group', 'aria-label': c.lengthLabel },
          this.shorterBtn,
          this.lengthOut,
          this.longerBtn,
        ),
      ),
      h('p', { class: 'editor__note' }, c.share),
    );
  }

  /** 显示一张花样；restartName 是“照……重画”里的内置花样名。 */
  set(grid: readonly (readonly boolean[])[], restartName: string): void {
    const next = grid.map((row) => Array.from({ length: MOTIF_WIDTH }, (_, k) => row[k] === true));
    const rebuild = next.length !== this.grid.length;
    this.grid = next;
    this.restartBtn.textContent = this.t.motifCustom.restart(restartName);
    if (rebuild) this.build();
    else this.refresh();
  }

  /** 当前的花样（第 c 个四梭循环、第 k 根绞经）。 */
  value(): Grid {
    return this.grid.map((row) => [...row]);
  }

  private build(): void {
    const cols = this.grid.length;
    const [fc, fk] = this.focus;
    this.focus = [Math.min(fc, cols - 1), fk];
    const hadFocus = this.gridEl.contains(document.activeElement);
    this.gridEl.style.setProperty('--cols', String(cols));
    this.cells = this.grid.map(() => []);
    const rows: HTMLElement[] = [];
    for (let k = 0; k < MOTIF_WIDTH; k++) {
      const row = h('div', { class: 'editor__row', role: 'row' });
      for (let c = 0; c < cols; c++) {
        const cell = h('div', {
          class: 'editor__cell',
          role: 'gridcell',
          'aria-label': this.t.motifCustom.cell(c + 1, k + 1),
          'data-c': c,
          'data-k': k,
          tabindex: -1,
        });
        (this.cells[c] as HTMLElement[]).push(cell);
        row.append(cell);
      }
      rows.push(row);
    }
    this.gridEl.replaceChildren(...rows);
    this.refresh();
    this.syncPan();
    if (hadFocus) this.cellAt(...this.focus)?.focus();
  }

  private refresh(): void {
    this.grid.forEach((row, c) => row.forEach((f, k) => this.paintCell(c, k, f)));
    const [fc, fk] = this.focus;
    for (const col of this.cells) for (const el of col) el.tabIndex = -1;
    const focusCell = this.cellAt(fc, fk) ?? this.cellAt(0, 0);
    if (focusCell) focusCell.tabIndex = 0;
    const n = this.grid.length;
    this.lengthOut.textContent = this.t.motifCustom.length(n);
    this.shorterBtn.disabled = n <= CUSTOM_MIN_ROWS;
    this.longerBtn.disabled = n >= CUSTOM_MAX_ROWS;
  }

  private cellAt(c: number, k: number): HTMLElement | undefined {
    return this.cells[c]?.[k];
  }

  private paintCell(c: number, k: number, flower: boolean): void {
    const el = this.cellAt(c, k);
    if (!el) return;
    el.classList.toggle('is-flower', flower);
    el.setAttribute('aria-selected', String(flower));
  }

  /** 改一格（对称时连同对面那格）。返回是否真的变了。 */
  private setCell(c: number, k: number, flower: boolean): boolean {
    const row = this.grid[c];
    if (!row) return false;
    let changed = false;
    for (const kk of this.mirror ? [k, MOTIF_WIDTH - 1 - k] : [k]) {
      if (row[kk] !== flower) {
        row[kk] = flower;
        this.paintCell(c, kk, flower);
        changed = true;
      }
    }
    return changed;
  }

  private apply(fn: (g: Grid) => Grid): void {
    this.grid = fn(this.value());
    this.refresh();
    this.emit();
  }

  private resize(n: number): void {
    const rows = Math.max(CUSTOM_MIN_ROWS, Math.min(CUSTOM_MAX_ROWS, n));
    if (rows === this.grid.length) return;
    const next = Array.from(
      { length: rows },
      (_, c) => this.grid[c] ?? Array.from({ length: MOTIF_WIDTH }, () => false),
    );
    this.grid = next.map((row) => [...row]);
    this.build();
    this.emit();
  }

  /** 格子比容器宽时显示“前面 / 后面”，到头的那个不能按。 */
  private syncPan(): void {
    const { scrollLeft, scrollWidth, clientWidth } = this.wrapEl;
    const over = scrollWidth - clientWidth;
    // 容器宽度为 0 说明还没显示出来，等显示了再算。
    this.panEl.hidden = clientWidth === 0 || over <= 1;
    this.panBackBtn.disabled = scrollLeft <= 1;
    this.panOnBtn.disabled = scrollLeft >= over - 1;
  }

  private pan(dir: 1 | -1): void {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.wrapEl.scrollBy({
      left: dir * this.wrapEl.clientWidth * 0.6,
      behavior: smooth ? 'smooth' : 'auto',
    });
    // 不带动画时位置当场就变了，按钮能不能按也当场更新（带动画时由 scroll 事件更新）。
    this.syncPan();
  }

  private setMirror(on: boolean): void {
    this.mirror = on;
    this.mirrorBtn.setAttribute('aria-pressed', String(on));
  }

  private emit(): void {
    this.dirty = false;
    this.onChange(this.value());
  }

  private cellOf(target: EventTarget | null): [number, number] | null {
    if (!(target instanceof HTMLElement) || !target.classList.contains('editor__cell')) return null;
    return [Number(target.dataset.c), Number(target.dataset.k)];
  }

  private moveFocus(c: number, k: number): void {
    const cols = this.grid.length;
    const cc = Math.max(0, Math.min(cols - 1, c));
    const kk = Math.max(0, Math.min(MOTIF_WIDTH - 1, k));
    this.cellAt(...this.focus)?.setAttribute('tabindex', '-1');
    this.focus = [cc, kk];
    const el = this.cellAt(cc, kk);
    if (el) {
      el.tabIndex = 0;
      el.focus();
    }
  }

  private onDown(e: PointerEvent): void {
    const at = this.cellOf(e.target);
    if (!at || e.button !== 0) return;
    e.preventDefault();
    const [c, k] = at;
    this.moveFocus(c, k);
    this.paint = !(this.grid[c]?.[k] ?? false);
    this.dirty = this.setCell(c, k, this.paint) || this.dirty;
    this.gridEl.setPointerCapture(e.pointerId);
  }

  private onMove(e: PointerEvent): void {
    if (this.paint === null) return;
    const at = this.cellOf(document.elementFromPoint(e.clientX, e.clientY));
    if (!at) return;
    this.dirty = this.setCell(at[0], at[1], this.paint) || this.dirty;
  }

  private onUp(): void {
    if (this.paint === null) return;
    this.paint = null;
    if (this.dirty) this.emit();
  }

  private onKey(e: KeyboardEvent): void {
    const [c, k] = this.focus;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [c - 1, k],
      ArrowRight: [c + 1, k],
      ArrowUp: [c, k - 1],
      ArrowDown: [c, k + 1],
      Home: [0, k],
      End: [this.grid.length - 1, k],
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      this.moveFocus(...move);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (this.setCell(c, k, !(this.grid[c]?.[k] ?? false))) this.emit();
    }
  }
}
