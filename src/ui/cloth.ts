import type { Content } from '../content/types';
import type { Motif, MotifScale, WeaveId } from '../core';
import type { SwatchColors } from '../render/swatch2d';
import type { SwatchRequest, SwatchResponse } from '../render/swatchjob';
import { h } from './dom';
import { motifCopy } from './motif';
import { load, save } from './storage';

type Zoom = 'near' | 'far';

/** 布样的宽（模型单位）：近看两三个绞组，远看几个花样循环（花样放大几倍，远看就看宽几倍）。 */
const FIELD: Record<Zoom, number> = { near: 7, far: 26 };
/** 画布的宽高比。 */
const ASPECT = 4 / 3;
/** 纱线粗细的放大倍数：动画里的纱为了看清结构画得很细，织成的布里纱要粗得多。 */
const THICKNESS = 2.6;
/** 衬底：深色，孔眼看起来是暗的。 */
const BACKING = 0x2a2622;
/** 画布像素上限，免得高分屏上一次算太久。 */
const MAX_PIXELS = 1_100_000;

/**
 * “织成的布”卡片：把当前组织（和花样）织成一块布的示意图。
 * 计算放在后台线程；卡片滚进视野后才画，换组织时若不在视野里就等下次进来再画。
 */
export class ClothCard {
  readonly el: HTMLElement;
  private readonly canvas = h('canvas', { class: 'cloth__canvas', role: 'img' });
  private readonly status = h('p', { class: 'cloth__status', role: 'status' });
  private readonly zoomBtns = new Map<Zoom, HTMLButtonElement>();
  private readonly colorBtns = new Map<SwatchColors, HTMLButtonElement>();
  private zoom: Zoom;
  private colors: SwatchColors;
  private weave: WeaveId | null = null;
  private motif: Motif | null = null;
  private scale: MotifScale = 1;
  private weaveName = '';
  private motifName: string | null = null;
  private visible = false;
  /** 画布上现在画的内容（用请求的键表示），以及它来自第几次请求。 */
  private drawn = '';
  private done = 0;
  private seq = 0;
  private readonly keys = new Map<number, string>();
  private timer = 0;
  private worker: Worker | null | undefined;

  constructor(private readonly t: Content) {
    const c = t.cloth;
    this.zoom = load('clothZoom') === 'far' ? 'far' : 'near';
    this.colors = load('clothColors') === 'coded' ? 'coded' : 'natural';
    const group = <T extends string>(
      label: string,
      ids: readonly T[],
      name: (id: T) => string,
      store: Map<T, HTMLButtonElement>,
      pick: (id: T) => void,
    ): HTMLElement =>
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': label },
        ...ids.map((id) => {
          const b = h(
            'button',
            { class: 'seg__btn', type: 'button', 'aria-pressed': 'false', onClick: () => pick(id) },
            name(id),
          );
          store.set(id, b);
          return b;
        }),
      );
    this.el = h(
      'section',
      { class: 'card cloth', id: 'cloth', 'aria-labelledby': 'cloth-title' },
      h('div', { class: 'cloth__fig' }, this.canvas, this.status),
      h(
        'div',
        { class: 'cloth__text' },
        h('h2', { class: 'card__title', id: 'cloth-title' }, c.title),
        h('p', null, c.lead),
        h(
          'div',
          { class: 'cloth__opts' },
          group(
            c.zoomLabel,
            ['near', 'far'] as const,
            (id) => c.zoom[id],
            this.zoomBtns,
            (id) => this.setZoom(id),
          ),
          group(
            c.colorLabel,
            ['natural', 'coded'] as const,
            (id) => c.colors[id],
            this.colorBtns,
            (id) => this.setColors(id),
          ),
        ),
        h('p', { class: 'cloth__note' }, c.note),
      ),
    );
    this.syncButtons();
    new IntersectionObserver(
      (entries) => {
        this.visible = entries.some((e) => e.isIntersecting);
        if (this.visible) this.request();
      },
      { rootMargin: '200px' },
    ).observe(this.el);
    new ResizeObserver(() => this.request()).observe(this.canvas);
  }

  /** 换组织、花样或花样大小。 */
  show(weave: WeaveId, motif: Motif | null, scale: MotifScale): void {
    this.weave = weave;
    this.motif = motif;
    this.scale = motif ? scale : 1;
    this.weaveName = this.t.weaves[weave].name;
    this.motifName = motif
      ? this.t.motifWithScale(motifCopy(this.t, motif).name, this.scale)
      : null;
    this.syncLabel();
    this.request();
  }

  private setZoom(zoom: Zoom): void {
    this.zoom = zoom;
    save('clothZoom', zoom);
    this.syncButtons();
    this.syncLabel();
    this.request();
  }

  private setColors(colors: SwatchColors): void {
    this.colors = colors;
    save('clothColors', colors);
    this.syncButtons();
    this.request();
  }

  private syncButtons(): void {
    for (const [k, b] of this.zoomBtns) b.setAttribute('aria-pressed', String(k === this.zoom));
    for (const [k, b] of this.colorBtns) b.setAttribute('aria-pressed', String(k === this.colors));
  }

  private syncLabel(): void {
    this.canvas.setAttribute(
      'aria-label',
      this.t.cloth.figure(this.weaveName, this.motifName, this.zoom === 'far'),
    );
  }

  /** 按当前状态请求一次绘制（稍等片刻再发，连着点几下只算最后一次）。 */
  private request(): void {
    clearTimeout(this.timer);
    if (!this.weave) return;
    // 不在视野里时先标成“待更新”，滚进来再画。
    this.setBusy(true);
    if (this.visible) this.timer = window.setTimeout(() => this.send(), 50);
  }

  private setBusy(busy: boolean): void {
    if (busy) this.el.setAttribute('aria-busy', 'true');
    else this.el.removeAttribute('aria-busy');
    this.status.textContent = busy ? this.t.cloth.loading : '';
  }

  private send(): void {
    const cssW = this.canvas.clientWidth;
    if (!this.weave || cssW === 0) {
      this.setBusy(false);
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    let pxW = Math.round(cssW * dpr);
    let pxH = Math.round(pxW / ASPECT);
    if (pxW * pxH > MAX_PIXELS) {
      const k = Math.sqrt(MAX_PIXELS / (pxW * pxH));
      pxW = Math.round(pxW * k);
      pxH = Math.round(pxH * k);
    }
    const width = FIELD[this.zoom] * (this.zoom === 'far' ? this.scale : 1);
    const key = [this.weave, this.motif, this.scale, this.zoom, this.colors, pxW, pxH].join(':');
    // 与画布上的、或正在算的最近一次相同，就不再算。
    if (this.seq === this.done ? key === this.drawn : key === this.keys.get(this.seq)) {
      if (this.seq === this.done) this.setBusy(false);
      return;
    }
    const req: SwatchRequest = {
      id: ++this.seq,
      weave: this.weave,
      motif: this.motif,
      scale: this.scale,
      width,
      length: width / ASPECT,
      pxWidth: pxW,
      pxHeight: pxH,
      style: {
        scale: pxW / width,
        thickness: THICKNESS,
        colors: this.colors,
        backing: BACKING,
        // 每个模型单位像素少（远看、普通屏）时多取样，纱的边缘才不起锯齿。
        samples: pxW / width < 60 ? 2 : 1,
      },
    };
    this.keys.set(req.id, key);
    const worker = this.ensureWorker();
    if (worker) {
      worker.postMessage(req);
    } else {
      void import('../render/swatchjob').then((m) => this.receive(m.renderSwatchRequest(req)));
    }
  }

  /** 收到一次结果：只画最近一次请求的。 */
  private receive(res: SwatchResponse): void {
    const key = this.keys.get(res.id) ?? '';
    this.keys.delete(res.id);
    if (res.id !== this.seq) return;
    this.canvas.width = res.pxWidth;
    this.canvas.height = res.pxHeight;
    this.canvas
      .getContext('2d')
      ?.putImageData(new ImageData(res.data, res.pxWidth, res.pxHeight), 0, 0);
    this.drawn = key;
    this.done = res.id;
    this.setBusy(false);
  }

  /** 后台线程；建不起来（极少数环境）就在主线程算。 */
  private ensureWorker(): Worker | null {
    if (this.worker === undefined) {
      try {
        this.worker = new Worker(new URL('../render/swatch.worker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.onmessage = (e: MessageEvent<SwatchResponse>) => this.receive(e.data);
      } catch {
        this.worker = null;
      }
    }
    return this.worker;
  }
}
