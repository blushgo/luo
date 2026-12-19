import type { Content } from '../content/types';
import { MOTIF_WIDTH, TENSION_STEPS, motifWidth } from '../core';
import type { Motif, MotifScale, WeaveId } from '../core';
import { DYE_COLORS, DYE_IDS, DYE_PATTERNS } from '../render/dyes';
import type { Dye, DyeId, DyePattern } from '../render/dyes';
import { buildMesh, cellPositions } from '../render/clothmesh';
import type { ClothGL } from '../render/clothgl';
import type { FabricLook, Light, SwatchColors } from '../render/swatch2d';
import type {
  CellRequest,
  CellResponse,
  FrameResponse,
  JobRequest,
  JobResponse,
  RunRequest,
  SwatchRequest,
  SwatchResponse,
  TensionLevels,
} from '../render/swatchjob';
import { h } from './dom';
import { motifCopy } from './motif';
import { load, save } from './storage';

type Zoom = 'near' | 'far';
/** 画法：看结构（纱画粗，看清怎么绞），或像真布（纱画细，加光泽和影子）。 */
type Look = 'diagram' | 'fabric';
type Relax = 'off' | 'on';

/**
 * 布样的宽（模型单位）：近看两三个绞组，远看几个花样循环。
 * 花样宽几倍，远看就看宽几倍，但最多两倍：再宽，一根纱在屏幕上只剩几个像素，花地就分不清了。
 */
const FIELD: Record<Look, Record<Zoom, number>> = {
  diagram: { near: 7, far: 26 },
  // 像真布：纱细，要看得宽一些才像一块布而不是几根绳。
  fabric: { near: 10, far: 36 },
};
/** 画布的宽高比。 */
const ASPECT = 4 / 3;
/** 纱线粗细的放大倍数：动画里的纱为了看清结构画得很细，织成的布里纱要粗得多。 */
const THICKNESS: Record<Look, number> = { diagram: 2.6, fabric: 1.7 };
/** 衬底：看结构时是深色，孔眼看起来是暗的；像真布时是蓝灰色，丝色的纱和它的影子都看得出来。 */
const BACKING: Record<Look, number> = { diagram: 0x2a2622, fabric: 0x56657a };
/** 像真布又是色织时，衬底换成不偏色的灰：蓝灰色的底会和蓝、绿、紫的纱混在一起。 */
const BACKING_DYED_FABRIC = 0x6e6b66;
/** 像真布的画法参数：凭观感调的，不是量出来的。 */
const FABRIC: FabricLook = {
  sheen: 0.6,
  shadow: 0.5,
  lift: 0.25,
  uneven: 1,
  filaments: 9,
  translucency: 0.6,
  drape: 0.7,
};
/** 光刚打开时从左上方斜着照下来，与“看结构”一致。 */
const LIGHT: Light = { azimuth: 230, elevation: 45 };
/** 光能抬多高、压多低（度）：再低，影子拖得太长，布面大片发黑。 */
const ELEVATION = { min: 25, max: 80 };
/** 拖着光源走的时候先画草稿：隔几个像素算一个，总共大约算这么多个点。 */
const DRAFT_POINTS = 140_000;
/** 色织刚打开时的配色：经线靛蓝、纬线本白，不排条格。 */
const DYE: Dye = { warp: 'indigo', weft: 'white', pattern: 'plain' };
/**
 * 用显卡重画一帧纱超过这么久（毫秒），就算“画得慢”：收紧的过程不演了，直接要结果。
 * 没有真显卡、浏览器拿 CPU 模拟的时候，大块的布一帧要一两秒。
 */
const SLOW_FRAME = 400;
/** 画布像素上限，免得高分屏上一次算太久。 */
const MAX_PIXELS = 1_100_000;

/**
 * “织成的布”卡片：把当前组织（和花样）织成一块布的示意图。
 * 卡片滚进视野后才画，换组织时若不在视野里就等下次进来再画。
 *
 * 两条画法：
 * - 看结构，以及用不了 WebGL2 时的像真布：在后台线程里逐像素算好整张图（swatch2d），传回来贴上。
 * - 像真布：后台线程只算纱的位置，交给显卡画（clothgl）；位置到手之后，换光、换颜色、换远近都是当场重画一帧。
 *   受力后的位置是一步一步算出来的：后台线程每算出新的一步，这边画一帧，看得见纱从理想走法慢慢收紧；
 *   拖松紧滑块时从现在的位置接着算。系统设了“减少动效”时不演这个过程，直接要结果。
 */
export class ClothCard {
  readonly el: HTMLElement;
  private readonly canvas = h('canvas', { class: 'cloth__canvas', role: 'img' });
  private readonly status = h('p', { class: 'cloth__status', role: 'status' });
  private readonly note = h('p', { class: 'cloth__note' });
  private readonly figureNote = h('p', { class: 'cloth__note' });
  private readonly dyeNote = h('p', { class: 'cloth__note' });
  private readonly dyePanel = h('div', { class: 'cloth__dye' });
  private readonly warpBtns = new Map<DyeId, HTMLButtonElement>();
  private readonly weftBtns = new Map<DyeId, HTMLButtonElement>();
  private readonly patternBtns = new Map<DyePattern, HTMLButtonElement>();
  private readonly lookBtns = new Map<Look, HTMLButtonElement>();
  private readonly zoomBtns = new Map<Zoom, HTMLButtonElement>();
  private readonly relaxBtns = new Map<Relax, HTMLButtonElement>();
  private relaxGroup: HTMLElement | null = null;
  private readonly relaxNote = h('p', { class: 'cloth__note' });
  private readonly lightPanel = h('div', { class: 'cloth__light' });
  private readonly lightNote = h('p', { class: 'cloth__note' });
  private readonly azimuthInput: HTMLInputElement;
  private readonly elevationInput: HTMLInputElement;
  private readonly tensionPanel = h('div', { class: 'cloth__light' });
  private readonly tensionNote = h('p', { class: 'cloth__note' });
  private readonly warpInput: HTMLInputElement;
  private readonly weftInput: HTMLInputElement;
  private readonly colorBtns = new Map<SwatchColors, HTMLButtonElement>();
  private look: Look;
  private zoom: Zoom;
  /** 像真布时纱线是否按受力后的位置画（只在像真布时起作用）。 */
  private relax: boolean;
  private colors: SwatchColors;
  private dye: Dye;
  /** 受力后经线、纬线各绷得多紧（档位，0 为设定值）。 */
  private tension: TensionLevels;
  /** 像真布时光从哪里来。 */
  private light: Light;
  /** 正拖着光源：这时只画草稿，松手再照常画。 */
  private drafting = false;
  /** 上一张草稿还没画完时光又动了：等它回来再画下一张。 */
  private queued = false;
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
  /** 发出去还没画完的最近一次请求：后台线程出错时拿它到主线程重算。 */
  private pending: SwatchRequest | null = null;
  /** 显卡的画法：undefined 为还没试过，null 为用不了（改用逐像素的画法）。 */
  private gpu: ClothGL | null | undefined;
  private gpuLoading = false;
  /** 显卡里现在放着哪个循环单元的纱（用请求的键表示），以及最近向后台线程要的是哪个。 */
  private cellHeld = '';
  private cellAsked: CellRequest | RunRequest | null = null;
  /** 显卡里那份位置是哪块布（组织、花样、大小）、按哪组松紧算的；理想走法时松紧为 null。 */
  private heldCloth = '';
  private heldTension: TensionLevels | null = null;
  /** 正看着纱收紧的那一轮（用请求的键表示，就是 cellHeld）；没有则为空。 */
  private running = '';
  /** 已经向后台要了下一步的位置，还没回来。 */
  private frameAsked = false;
  /** 下一次要受力后的位置时，算过的也从头走一遍（刚切到“受力后”）。 */
  private replay = false;
  /** 系统设了“减少动效”：不演收紧的过程。 */
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 没有后台线程时，在主线程里顶替它的那一个。 */
  private local: { handle(req: JobRequest): void } | null = null;
  /** 最近一次用显卡重画纱（不只是换光）用了多久（毫秒）；还没画过为 0。 */
  private heavy = 0;
  /** 已经约好下一帧用显卡重画。 */
  private frame = 0;

  constructor(private readonly t: Content) {
    const c = t.cloth;
    this.figureNote.textContent = c.figureNote;
    this.dyeNote.textContent = c.dye.note;
    this.lightNote.textContent = c.light.note;
    this.light = {
      azimuth: within(load('clothLightAz'), 0, 359) ?? LIGHT.azimuth,
      elevation: within(load('clothLightEl'), ELEVATION.min, ELEVATION.max) ?? LIGHT.elevation,
    };
    const range = (label: string, min: number, max: number, pick: (v: number) => Light) =>
      h('input', {
        class: 'cloth__range',
        type: 'range',
        min,
        max,
        step: 5,
        'aria-label': label,
        // 拖着的时候只画草稿，松手（或按一下方向键）再照常画。
        onInput: (e) => this.setLight(pick(Number((e.target as HTMLInputElement).value)), false),
        onChange: (e) => this.setLight(pick(Number((e.target as HTMLInputElement).value)), true),
      });
    this.azimuthInput = range(c.light.azimuth, 0, 355, (v) => ({ ...this.light, azimuth: v }));
    this.elevationInput = range(c.light.elevation, ELEVATION.min, ELEVATION.max, (v) => ({
      ...this.light,
      elevation: v,
    }));
    this.tensionNote.textContent = c.tension.note;
    this.tension = {
      warp: within(load('clothTenseWarp'), -TENSION_STEPS, TENSION_STEPS) ?? 0,
      weft: within(load('clothTenseWeft'), -TENSION_STEPS, TENSION_STEPS) ?? 0,
    };
    const tense = (label: string, which: keyof TensionLevels): HTMLInputElement =>
      h('input', {
        class: 'cloth__range',
        type: 'range',
        min: -TENSION_STEPS,
        max: TENSION_STEPS,
        step: 1,
        'aria-label': label,
        onInput: (e) =>
          this.setTension({ [which]: Number((e.target as HTMLInputElement).value) }, false),
        onChange: (e) =>
          this.setTension({ [which]: Number((e.target as HTMLInputElement).value) }, true),
      });
    this.warpInput = tense(c.tension.warp, 'warp');
    this.weftInput = tense(c.tension.weft, 'weft');
    this.look = load('clothLook') === 'fabric' ? 'fabric' : 'diagram';
    this.zoom = load('clothZoom') === 'far' ? 'far' : 'near';
    this.relax = load('clothRelax') !== '0';
    const stored = load('clothColors');
    this.colors =
      stored === 'dyed' || stored === 'coded' || stored === 'figure' ? stored : 'natural';
    this.dye = {
      warp: oneOf(DYE_IDS, load('clothWarp')) ?? DYE.warp,
      weft: oneOf(DYE_IDS, load('clothWeft')) ?? DYE.weft,
      pattern: oneOf(DYE_PATTERNS, load('clothStripes')) ?? DYE.pattern,
    };
    const group = <T extends string>(
      label: string,
      ids: readonly T[],
      name: (id: T) => string,
      store: Map<T, HTMLButtonElement>,
      pick: (id: T) => void,
      dot?: (id: T) => number,
    ): HTMLElement =>
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': label },
        ...ids.map((id) => {
          const b = h(
            'button',
            { class: 'seg__btn', type: 'button', 'aria-pressed': 'false', onClick: () => pick(id) },
            dot ? swatchDot(dot(id)) : null,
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
            c.lookLabel,
            ['diagram', 'fabric'] as const,
            (id) => c.looks[id],
            this.lookBtns,
            (id) => this.setLook(id),
          ),
          group(
            c.zoomLabel,
            ['near', 'far'] as const,
            (id) => c.zoom[id],
            this.zoomBtns,
            (id) => this.setZoom(id),
          ),
          (this.relaxGroup = group(
            c.relaxLabel,
            ['off', 'on'] as const,
            (id) => c.relax[id],
            this.relaxBtns,
            (id) => this.setRelax(id === 'on'),
          )),
          group(
            c.colorLabel,
            ['natural', 'dyed', 'coded', 'figure'] as const,
            (id) => c.colors[id],
            this.colorBtns,
            (id) => this.setColors(id),
          ),
        ),
        this.dyePanel,
        this.tensionPanel,
        this.lightPanel,
        this.note,
        this.relaxNote,
        this.tensionNote,
        this.lightNote,
        this.dyeNote,
        this.figureNote,
      ),
    );
    const row = (label: string, seg: HTMLElement): HTMLElement =>
      h(
        'div',
        { class: 'seg-row' },
        h('span', { class: 'seg-row__label', 'aria-hidden': 'true' }, label),
        seg,
      );
    const dot = (id: DyeId): number => DYE_COLORS[id];
    this.dyePanel.append(
      row(
        c.dye.warpLabel,
        group(
          c.dye.warpLabel,
          DYE_IDS,
          (id) => c.dye.names[id],
          this.warpBtns,
          (id) => this.setDye({ warp: id }),
          dot,
        ),
      ),
      row(
        c.dye.weftLabel,
        group(
          c.dye.weftLabel,
          DYE_IDS,
          (id) => c.dye.names[id],
          this.weftBtns,
          (id) => this.setDye({ weft: id }),
          dot,
        ),
      ),
      row(
        c.dye.patternLabel,
        group(
          c.dye.patternLabel,
          DYE_PATTERNS,
          (id) => c.dye.patterns[id],
          this.patternBtns,
          (id) => this.setDye({ pattern: id }),
        ),
      ),
    );
    this.tensionPanel.append(
      row(c.tension.warp, this.warpInput),
      row(c.tension.weft, this.weftInput),
    );
    this.lightPanel.append(
      row(c.light.azimuth, this.azimuthInput),
      row(c.light.elevation, this.elevationInput),
    );
    this.canvas.addEventListener('pointerdown', (e) => this.dragLight(e));
    this.canvas.addEventListener('pointermove', (e) => this.dragLight(e));
    for (const type of ['pointerup', 'pointercancel'] as const)
      this.canvas.addEventListener(type, (e) => this.dragLight(e));
    // 拖到一半指针被别处收走（没有等到松手）：就按现在的位置定下来，免得一直停在草稿上。
    this.canvas.addEventListener('lostpointercapture', () => {
      if (this.drafting) this.setLight(this.light, true);
    });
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
    this.syncButtons();
    this.syncLabel();
    this.request();
  }

  private setLook(look: Look): void {
    this.look = look;
    save('clothLook', look);
    this.syncButtons();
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

  private setRelax(relax: boolean): void {
    // 刚切到受力后：算过的也从理想走法再走一遍，让人看见纱是怎么收紧的。
    if (relax && !this.relax) this.replay = true;
    this.relax = relax;
    save('clothRelax', relax ? '1' : '0');
    this.syncButtons();
    this.syncLabel();
    this.request();
  }

  /**
   * 调经线、纬线的松紧。settle 为否表示还在拖，为真表示定下来了（记住）。
   * 显卡画、又演得出过程的时候，拖到哪儿算到哪儿：纱从现在的位置接着动；否则松手才重算。
   */
  private setTension(change: Partial<TensionLevels>, settle: boolean): void {
    this.tension = { ...this.tension, ...change };
    this.syncTension();
    this.syncLabel();
    if (settle) {
      save('clothTenseWarp', String(this.tension.warp));
      save('clothTenseWeft', String(this.tension.weft));
    }
    if (!this.relaxed()) return;
    const key = this.cellKey();
    // 拖的时候已经照这个值开始算了：松手时不用再来一次。
    if (this.cellHeld === key || this.cellAsked?.key === key) return;
    if (this.gpu && this.lively() && this.visible) {
      this.el.setAttribute('aria-busy', 'true');
      clearTimeout(this.timer);
      this.timer = 0;
      this.send();
    } else if (settle) this.request();
  }

  private syncTension(): void {
    const c = this.t.cloth.tension;
    this.warpInput.value = String(this.tension.warp);
    this.warpInput.setAttribute('aria-valuetext', c.level(this.tension.warp));
    this.weftInput.value = String(this.tension.weft);
    this.weftInput.setAttribute('aria-valuetext', c.level(this.tension.weft));
  }

  /** 实际是否按受力后的位置画：只有像真布才算受力，看结构始终是动画里的理想走法。 */
  private relaxed(): boolean {
    return this.look === 'fabric' && this.relax;
  }

  private setColors(colors: SwatchColors): void {
    this.colors = colors;
    save('clothColors', colors);
    this.syncButtons();
    this.syncLabel();
    this.request();
  }

  private setDye(change: Partial<Dye>): void {
    this.dye = { ...this.dye, ...change };
    save('clothWarp', this.dye.warp);
    save('clothWeft', this.dye.weft);
    save('clothStripes', this.dye.pattern);
    this.syncButtons();
    this.syncLabel();
    this.request();
  }

  /**
   * 移动光源。settle 为否表示还在拖：先画一张草稿；为真表示定下来了：记住，照常画。
   */
  private setLight(light: Light, settle: boolean): void {
    this.light = light;
    this.syncLight();
    if (settle) {
      save('clothLightAz', String(light.azimuth));
      save('clothLightEl', String(light.elevation));
      this.drafting = false;
      this.request();
      return;
    }
    // 显卡画得快，用不着草稿：每一帧都照常画。
    if (this.canPaint()) {
      if (this.visible) this.schedulePaint();
      return;
    }
    this.drafting = true;
    // 一次只画一张草稿：上一张（或一次完整的绘制）还没回来，就等它回来再画。
    if (this.seq !== this.done) this.queued = true;
    else if (this.visible) this.send();
  }

  /**
   * 在布面上按住拖：指针在哪，灯就在哪一边；离画面中心越远，灯压得越低。
   * 只认鼠标和笔：手指在布面上划要留给页面滚动，触屏用滑块。
   */
  private dragLight(e: PointerEvent): void {
    if (this.look !== 'fabric' || e.pointerType === 'touch') return;
    if (e.type === 'pointerdown') {
      if (e.button !== 0) return;
      // 拖的时候不要顺带选中页面上的字。
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
    } else if (!this.canvas.hasPointerCapture(e.pointerId)) return;
    const box = this.canvas.getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    const far = Math.min(1, Math.hypot(dx / (box.width / 2), dy / (box.height / 2)));
    const done = e.type === 'pointerup' || e.type === 'pointercancel';
    if (done) this.canvas.releasePointerCapture(e.pointerId);
    this.setLight(
      {
        azimuth: (Math.round((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360,
        elevation: Math.round(ELEVATION.max - far * (ELEVATION.max - ELEVATION.min)),
      },
      done,
    );
  }

  private syncLight(): void {
    const c = this.t.cloth.light;
    this.azimuthInput.value = String(this.light.azimuth);
    this.azimuthInput.setAttribute(
      'aria-valuetext',
      c.directions[Math.round(this.light.azimuth / 45) % 8] as string,
    );
    this.elevationInput.value = String(this.light.elevation);
    this.elevationInput.setAttribute('aria-valuetext', c.degrees(this.light.elevation));
  }

  /**
   * 实际用的配色：像真布时只有本色和色织（分色、标出花部是看结构用的标注）；
   * 选了“标出花部”而这种组织没有花样时，也按本色画。选择仍然记着。
   */
  private shownColors(): SwatchColors {
    if (this.colors === 'natural' || this.colors === 'dyed') return this.colors;
    if (this.look === 'fabric') return 'natural';
    return this.colors === 'figure' && !this.motif ? 'natural' : this.colors;
  }

  private syncButtons(): void {
    const fabric = this.look === 'fabric';
    for (const [k, b] of this.lookBtns) b.setAttribute('aria-pressed', String(k === this.look));
    for (const [k, b] of this.zoomBtns) b.setAttribute('aria-pressed', String(k === this.zoom));
    this.note.textContent = fabric ? this.t.cloth.fabricNote : this.t.cloth.note;
    if (this.relaxGroup) this.relaxGroup.hidden = !fabric;
    this.relaxNote.hidden = !fabric;
    this.tensionPanel.hidden = !this.relaxed();
    this.tensionNote.hidden = !this.relaxed();
    this.syncTension();
    this.lightPanel.hidden = !fabric;
    this.lightNote.hidden = !fabric;
    this.canvas.classList.toggle('cloth__canvas--light', fabric);
    this.syncLight();
    this.relaxNote.textContent = this.t.cloth.relaxNote[this.relax ? 'on' : 'off'];
    for (const [k, b] of this.relaxBtns)
      b.setAttribute('aria-pressed', String((k === 'on') === this.relax));
    const shown = this.shownColors();
    for (const [k, b] of this.colorBtns) {
      b.setAttribute('aria-pressed', String(k === shown));
      // 分色、标出花部都是看结构用的标注，像真布时收起；“标出花部”只对有花样的组织有意义。
      if (k === 'coded') b.hidden = fabric;
      if (k === 'figure') b.hidden = fabric || !this.motif;
    }
    this.figureNote.hidden = fabric || !this.motif;
    const dyed = shown === 'dyed';
    this.dyePanel.hidden = !dyed;
    this.dyeNote.hidden = !dyed;
    for (const [k, b] of this.warpBtns) b.setAttribute('aria-pressed', String(k === this.dye.warp));
    for (const [k, b] of this.weftBtns) b.setAttribute('aria-pressed', String(k === this.dye.weft));
    for (const [k, b] of this.patternBtns)
      b.setAttribute('aria-pressed', String(k === this.dye.pattern));
  }

  private syncLabel(): void {
    const d = this.t.cloth.dye;
    this.canvas.setAttribute(
      'aria-label',
      this.t.cloth.figure(
        this.weaveName,
        this.motifName,
        this.zoom === 'far',
        this.look === 'fabric',
        this.shownColors() === 'dyed'
          ? d.describe(d.names[this.dye.warp], d.names[this.dye.weft], this.dye.pattern)
          : null,
        this.relaxed(),
        this.relaxed() ? this.t.cloth.tension.describe(this.tension.warp, this.tension.weft) : null,
      ),
    );
  }

  /** 按当前状态请求一次绘制（稍等片刻再发，连着点几下只算最后一次）。 */
  private request(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    if (!this.weave) return;
    // 纱的位置已经在显卡里：下一帧直接重画，不用等。
    if (this.visible && this.canPaint()) {
      this.schedulePaint();
      return;
    }
    // 不在视野里时先标成“待更新”，滚进来再画。
    this.setBusy(true);
    if (this.visible)
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.send();
      }, 50);
  }

  private setBusy(busy: boolean): void {
    if (busy) this.el.setAttribute('aria-busy', 'true');
    else this.el.removeAttribute('aria-busy');
    this.status.textContent = busy ? this.t.cloth.loading : '';
  }

  /** 现在该画多大、多宽的一块布、什么颜色。画布还没有宽度（或还没有组织）时为 null。 */
  private layout(): Layout | null {
    const cssW = this.canvas.clientWidth;
    if (!this.weave || cssW === 0) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    let pxW = Math.round(cssW * dpr);
    let pxH = Math.round(pxW / ASPECT);
    if (pxW * pxH > MAX_PIXELS) {
      const k = Math.sqrt(MAX_PIXELS / (pxW * pxH));
      pxW = Math.round(pxW * k);
      pxH = Math.round(pxH * k);
    }
    // 花样（含放大）的宽度是 11 根绞经的几倍：放大过的、本身就宽的，远看都要看得更宽（至多两倍）。
    const span = this.motif ? motifWidth(this.motif, this.scale) / MOTIF_WIDTH : 1;
    const width = FIELD[this.look][this.zoom] * (this.zoom === 'far' ? Math.min(span, 2) : 1);
    const colors = this.shownColors();
    const dye = colors === 'dyed' ? this.dye : null;
    const perUnit = pxW / width;
    return {
      weave: this.weave,
      pxW,
      pxH,
      width,
      colors,
      dye,
      perUnit,
      backing: dye && this.look === 'fabric' ? BACKING_DYED_FABRIC : BACKING[this.look],
      // 每个模型单位像素少（远看、普通屏）时多取样，纱的边缘才不起锯齿；像真布远看时纱只有两三个像素粗，取 3 样。
      samples: perUnit >= 60 ? 1 : this.look === 'fabric' && perUnit < 24 ? 3 : 2,
    };
  }

  private send(): void {
    const v = this.layout();
    if (!v) {
      this.setBusy(false);
      return;
    }
    const fabric = this.look === 'fabric';
    if (fabric && this.gpu !== null) {
      this.sendCell(v);
      return;
    }
    const { pxW, pxH, width, colors, dye } = v;
    // 草稿：隔几个像素算一个。只有像真布才有光可拖。
    const step =
      fabric && this.drafting
        ? Math.max(2, Math.ceil(Math.sqrt((pxW * pxH) / DRAFT_POINTS)))
        : null;
    const key = [
      this.weave,
      this.motif,
      this.scale,
      this.look,
      this.relaxed(),
      ...(this.relaxed() ? [this.tension.warp, this.tension.weft] : []),
      this.zoom,
      colors,
      ...(dye ? [dye.warp, dye.weft, dye.pattern] : []),
      ...(fabric ? [this.light.azimuth, this.light.elevation, step] : []),
      pxW,
      pxH,
    ].join(':');
    // 与画布上的、或正在算的最近一次相同，就不再算。
    if (this.seq === this.done ? key === this.drawn : key === this.keys.get(this.seq)) {
      if (this.seq === this.done) this.setBusy(false);
      return;
    }
    const req: SwatchRequest = {
      id: ++this.seq,
      weave: v.weave,
      motif: this.motif,
      scale: this.scale,
      width,
      length: width / ASPECT,
      pxWidth: pxW,
      pxHeight: pxH,
      relax: this.relaxed(),
      ...(this.relaxed() ? { tension: this.tension } : {}),
      style: {
        scale: v.perUnit,
        thickness: THICKNESS[this.look],
        colors,
        backing: v.backing,
        samples: v.samples,
        ...(fabric ? { fabric: { ...FABRIC, light: this.light } } : {}),
        ...(dye ? { dye } : {}),
      },
      ...(step ? { step } : {}),
    };
    this.keys.set(req.id, key);
    this.pending = req;
    this.post(req);
  }

  /** 交给后台线程；没有后台线程就在主线程算。 */
  private post(req: JobRequest): void {
    const worker = this.ensureWorker();
    if (worker) worker.postMessage(req);
    else this.runLocal(req);
  }

  /** 哪块布：组织、花样、花样大小。 */
  private clothKey(): string {
    return [this.weave, this.motif, this.scale].join(':');
  }

  /** 显卡里要放哪个循环单元的纱：哪块布、受不受力、受力时经纬各多紧。 */
  private cellKey(): string {
    const relaxed = this.relaxed();
    return [
      this.clothKey(),
      relaxed,
      ...(relaxed ? [this.tension.warp, this.tension.weft] : []),
    ].join(':');
  }

  /** 像真布、显卡可用、纱的位置也已经在显卡里：可以当场重画。 */
  private canPaint(): boolean {
    return this.look === 'fabric' && !!this.gpu?.ready && this.cellHeld === this.cellKey();
  }

  /** 显卡的画法：先备好显卡，再向后台线程要纱的位置；都齐了就画。 */
  private sendCell(v: Layout): void {
    if (this.gpu === undefined) {
      if (this.gpuLoading) return;
      this.gpuLoading = true;
      const settle = (gpu: ClothGL | null): void => {
        this.gpuLoading = false;
        this.gpu = gpu;
        this.request();
      };
      import('../render/clothgl').then(
        (m) => {
          let gpu: ClothGL | null = null;
          try {
            gpu = new m.ClothGL();
          } catch {
            // 没有 WebGL2，或着色器编译不过：改用逐像素的画法。
          }
          settle(gpu);
        },
        () => settle(null),
      );
      return;
    }
    if (this.canPaint()) {
      this.schedulePaint();
      return;
    }
    const key = this.cellKey();
    if (this.cellAsked?.key === key) return;
    const relaxed = this.relaxed();
    const cloth = {
      key,
      weave: v.weave,
      motif: this.motif,
      scale: this.scale,
      thickness: THICKNESS.fabric,
      tension: this.tension,
    };
    // 受力后的位置一步一步要，看得见纱收紧；设了“减少动效”、画得慢、或者画理想走法时，一次要到结果。
    const req: CellRequest | RunRequest =
      relaxed && this.lively()
        ? {
            kind: 'run',
            ...cloth,
            // 画面上已经是这块布受力后的样子（只是松紧不同）：从那儿接着走。
            from: this.heldCloth === this.clothKey() ? this.heldTension : null,
            replay: this.replay,
          }
        : { kind: 'cell', ...cloth, relax: relaxed };
    this.replay = false;
    this.cellAsked = req;
    // 先前那一轮作废（后台线程一次只算一轮）。
    this.running = '';
    this.frameAsked = false;
    this.post(req);
  }

  /** 纱的位置到了：交给显卡，然后画。live 时这只是开头，后面的一步一步要。 */
  private receiveCell(res: CellResponse): void {
    const req = this.cellAsked;
    if (res.key !== req?.key || !this.gpu) return;
    this.cellAsked = null;
    const cloth = [req.weave, req.motif, req.scale].join(':');
    // 同一块布换了松紧接着走：纱还是那些纱，开头的位置就是画面上现在的样子，不用先重画一遍。
    const onward = res.live && req.kind === 'run' && req.from !== null && this.heldCloth === cloth;
    if (!onward) this.gpu.setMesh(buildMesh(res.cell));
    this.gpu.setPositions(cellPositions(res.cell));
    this.cellHeld = res.key;
    this.heldCloth = cloth;
    this.heldTension = req.kind === 'run' || req.relax ? req.tension : null;
    this.running = res.live ? res.key : '';
    this.frameAsked = false;
    if (res.live) this.settling();
    // 等的时候又换了组织或画法：照现在的状态再来一次。
    if (!this.visible || !this.canPaint()) this.request();
    else if (onward && this.canvas.dataset.renderer === 'gpu') this.pull();
    else this.schedulePaint();
  }

  /** 纱又收紧了一步：换上新的位置，画一帧。 */
  private receiveFrame(res: FrameResponse): void {
    if (res.key !== this.running || !this.gpu) return;
    this.frameAsked = false;
    this.gpu.setPositions(res.positions);
    if (res.done) this.running = '';
    // 这时不在视野里、或者换到了别的画法：先不画，回来时接着（见 request）。
    if (this.visible && this.canPaint()) this.schedulePaint();
  }

  /** 收紧的过程演不演：系统没设“减少动效”，这台设备画得也不慢。 */
  private lively(): boolean {
    return !this.still && !this.slow();
  }

  /** 状态栏写上“纱线正在收紧”（已经写着就不动它，免得读屏每一帧都念一遍）。 */
  private settling(): void {
    const text = this.t.cloth.settling;
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  /** 这一帧画完了：向后台要下一步的位置。 */
  private pull(): void {
    if (this.frameAsked || !this.running) return;
    this.frameAsked = true;
    // 画得慢就不要中途的了：让后台尽快算完，只回最后一帧。
    this.post({ kind: 'frame', key: this.running, ...(this.slow() ? { rest: true } : {}) });
  }

  /** 约好下一帧用显卡重画（一帧里约几次也只画一次）。这一小会儿只标“正在画”，不出文字。 */
  private schedulePaint(): void {
    this.el.setAttribute('aria-busy', 'true');
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private paint(): void {
    const v = this.layout();
    const gpu = this.gpu;
    if (!v || !gpu || !this.canPaint()) {
      this.request();
      return;
    }
    let ok = false;
    const began = performance.now();
    try {
      ok = gpu.draw({
        pxWidth: v.pxW,
        pxHeight: v.pxH,
        width: v.width,
        length: v.width / ASPECT,
        thickness: THICKNESS.fabric,
        // 显卡上多取样不费事：近看也取 2 样（取样点太多时显卡那边会自己减）。
        samples: Math.max(2, v.samples),
        backing: v.backing,
        fabric: { ...FABRIC, light: this.light },
        dye: v.dye,
      });
    } catch {
      // 显卡上出了错（比如显存不够）：下面改用逐像素的画法。
    }
    const ctx = ok ? this.canvas.getContext('2d') : null;
    if (!ctx) {
      // 显卡画不了了（上下文丢了）：以后都用逐像素的画法。
      this.gpu = null;
      this.cellHeld = '';
      this.heldCloth = '';
      this.running = '';
      this.request();
      return;
    }
    // 正在后台线程里算的那一张作废。
    this.done = ++this.seq;
    this.pending = null;
    this.drawn = '';
    if (this.canvas.width !== v.pxW || this.canvas.height !== v.pxH) {
      this.canvas.width = v.pxW;
      this.canvas.height = v.pxH;
    }
    // 贴过来这一下要等显卡把这一帧画完，所以到这里为止就是画这一帧实际用的时间。
    ctx.drawImage(gpu.canvas, 0, 0);
    if (gpu.redrew) this.heavy = performance.now() - began;
    this.canvas.dataset.renderer = 'gpu';
    // 纱还在收紧：这一帧只是中途，要下一步；走完了才算画完。
    if (this.running) {
      this.settling();
      this.pull();
    } else this.setBusy(false);
  }

  /** 这台设备上重画一帧纱要很久：收紧的过程演不动，只要结果。 */
  private slow(): boolean {
    return this.heavy > SLOW_FRAME;
  }

  /** 在主线程算：没有后台线程，或者后台线程出了错时用。回信错开到下一个任务里，和后台线程一样。 */
  private runLocal(req: JobRequest): void {
    import('../render/swatchjob')
      .then((m) => {
        this.local ??= m.createJobServer(
          (res) => void window.setTimeout(() => this.receiveJob(res), 0),
        );
        this.local.handle(req);
      })
      .catch(() => {
        if (!('kind' in req)) this.fail(req.id);
        else if (req.kind === 'frame' ? req.key === this.running : this.cellAsked === req) {
          this.cellAsked = null;
          this.running = '';
          this.cellHeld = '';
          this.setBusy(false);
          this.status.textContent = this.t.cloth.failed;
        }
      });
  }

  private receiveJob(res: JobResponse): void {
    if (!('kind' in res)) this.receive(res);
    else if (res.kind === 'cell') this.receiveCell(res);
    else this.receiveFrame(res);
  }

  /** 收到一次结果：只画最近一次请求的。 */
  private receive(res: SwatchResponse): void {
    const key = this.keys.get(res.id) ?? '';
    this.keys.delete(res.id);
    if (res.id !== this.seq) return;
    this.pending = null;
    this.canvas.width = res.pxWidth;
    this.canvas.height = res.pxHeight;
    this.canvas
      .getContext('2d')
      ?.putImageData(new ImageData(res.data, res.pxWidth, res.pxHeight), 0, 0);
    this.drawn = key;
    this.done = res.id;
    this.canvas.dataset.renderer = 'cpu';
    // 这一张（比如拖光时的草稿）回来时，后面还排着一次没发出去的：那一次画完才算画完。
    if (!this.timer) this.setBusy(false);
    // 画这一张的时候光又动了：接着画下一张草稿。
    if (this.queued) {
      this.queued = false;
      if (this.drafting) this.send();
    }
  }

  /** 这一次没画出来：不再显示“正在画”，说明一下；下一次请求照常重试。 */
  private fail(id: number): void {
    this.keys.delete(id);
    if (id !== this.seq) return;
    this.pending = null;
    this.drawn = '';
    this.done = id;
    this.queued = false;
    // 后面还排着一次没发出去的：让它去试，成不成由它说。
    if (this.timer) return;
    this.setBusy(false);
    this.status.textContent = this.t.cloth.failed;
  }

  /**
   * 后台线程；建不起来就在主线程算。
   * 线程脚本加载失败（比如页面开着的时候站点更新了，旧文件已经不在）或算的时候出错，
   * 都不会有回信：这时关掉线程，把还没画完的那一次挪到主线程算，以后也都在主线程算。
   */
  private ensureWorker(): Worker | null {
    if (this.worker === undefined) {
      try {
        const worker = new Worker(new URL('../render/swatch.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (e: MessageEvent<JobResponse>) => this.receiveJob(e.data);
        const broken = (e: Event): void => {
          e.preventDefault();
          if (this.worker !== worker) return;
          worker.terminate();
          this.worker = null;
          if (this.pending) this.runLocal(this.pending);
          if (this.cellAsked) this.runLocal(this.cellAsked);
          else if (this.running) {
            // 收紧到一半后台线程没了：在主线程从头再走这一轮。
            this.running = '';
            this.frameAsked = false;
            this.cellHeld = '';
            this.heldCloth = '';
            this.request();
          }
        };
        worker.onerror = broken;
        worker.onmessageerror = broken;
        this.worker = worker;
      } catch {
        this.worker = null;
      }
    }
    return this.worker;
  }
}

/** 一次绘制的版面：多少像素、看多宽、什么颜色。 */
interface Layout {
  weave: WeaveId;
  pxW: number;
  pxH: number;
  /** 布样的宽（模型单位）。 */
  width: number;
  colors: SwatchColors;
  dye: Dye | null;
  /** 每个模型单位多少像素。 */
  perUnit: number;
  backing: number;
  samples: number;
}

/** 存下来的字符串是不是这几个值之一。 */
function oneOf<T extends string>(ids: readonly T[], value: string | null): T | null {
  return ids.find((id) => id === value) ?? null;
}

/** 存下来的字符串是不是 [min, max] 里的整数。 */
function within(value: string | null, min: number, max: number): number | null {
  const n = value === null || value === '' ? NaN : Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** 颜色按钮前面的小色块（纯装饰）。 */
function swatchDot(color: number): HTMLElement {
  const dot = h('span', { class: 'dye-dot', 'aria-hidden': 'true' });
  dot.style.backgroundColor = `#${color.toString(16).padStart(6, '0')}`;
  return dot;
}
