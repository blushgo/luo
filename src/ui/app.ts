import { industrialText } from '../content/zh-CN';
import type { Content, StageFacts, WeaveGroupKey } from '../content/types';
import {
  MOTIF_IDS,
  MOTIF_SCALES,
  MOTIF_WIDTH,
  STAGES,
  WEAVES,
  WEAVE_IDS,
  WEAVE_MOTIFS,
  advance,
  buildLoom,
  computeFrame,
  createFrame,
  decodeMotif,
  encodeMotif,
  initialState,
  isCustomMotif,
  motifCells,
  motifGrid,
  motifScales,
  motifWidth,
  nextStage,
  pickInfo,
  prevStage,
  stageSkipped,
  startOf,
} from '../core';
import type {
  Frame,
  LoomModel,
  LoomState,
  Motif,
  MotifId,
  MotifScale,
  Stage,
  WeaveId,
} from '../core';
import { VIEW_IDS } from '../render/camera';
import type { ViewId } from '../render/camera';
import { LoomScene, webglAvailable } from '../render/scene';
import type { PartId } from '../render/scene';
import { ClothCard } from './cloth';
import { h, icon } from './dom';
import { LabelLayer } from './labels';
import type { Rect } from './labels';
import { RenderMetrics } from './metrics';
import { MotifEditor } from './editor';
import { motifCopy, motifPreview } from './motif';
import { formatRoute, motifOf, parseRoute, scaleOf } from './route';
import type { Route } from './route';
import { load, save } from './storage';
import { Tour } from './tour';

type Mode = 'play' | 'pause' | 'step';

/** 花样按钮：内置花样加一个“自己画”。 */
type MotifButton = MotifId | 'custom';

/** 供端到端测试和性能测量使用的小接口，挂在 window.__luo 上。 */
export interface LuoDebug {
  /** 暂停并跳到指定状态。 */
  seek(pick: number, stage: Stage, progress: number): void;
  state(): LoomState & {
    weave: WeaveId;
    motif: Motif | null;
    scale: MotifScale | null;
    view: ViewId;
    mode: Mode;
  };
  /** 最近一秒内实际绘制的帧数。 */
  fps(): number;
  /** 最近若干帧里，模型计算加网格改写的平均耗时（毫秒）。 */
  cpuMs(): number;
  /** 最近若干帧里，提交绘制（renderer.render）的平均耗时（毫秒）。 */
  drawMs(): number;
  /** 分段耗时、连续帧间隔分位数和最近一次布样耗时（毫秒）。 */
  timings(): ReturnType<RenderMetrics['timings']> & { clothMs: number };
  /** 性能脚本预热后开始独立取样，不影响播放进度。 */
  resetMetrics(): void;
  /** 上一帧的三角形数和绘制调用数。 */
  stats(): { triangles: number; calls: number };
  /** 相机位置（没有三维画面时为空）。 */
  camera(): number[];
  /** 是否有 WebGL 画面（否则是降级页）。 */
  webgl: boolean;
}

declare global {
  interface Window {
    __luo?: LuoDebug;
  }
}

const SPEED_MIN = 0.3;
const SPEED_MAX = 3;

/** 组织按钮分三排。 */
const WEAVE_GROUPS: [WeaveGroupKey, WeaveId[]][] = [
  ['plain', ['gauze', 'hengluo3', 'hengluo5', 'zhiluo', 'sanjing', 'sijing']],
  ['figured', ['hualuo', 'pinghua', 'jiaohua']],
  ['brocade', ['zhijin', 'zhuanghua']],
];

/** 第 i 种组织的数字快捷键：1–9、0 对应前十种，之后没有。 */
function weaveShortcut(i: number): string | undefined {
  return i >= 0 && i < 10 ? String((i + 1) % 10) : undefined;
}

/** 画布上要贴标签的部件，按"挤不下时谁优先"排序。 */
const LABEL_ORDER: PartId[] = [
  'fell',
  'loop',
  'doupA',
  'doupB',
  'backHeald',
  'groundHeald',
  'reed',
  'sword',
  'easer',
  'shuttle',
  'roller',
  'backBeam',
];

export class App {
  /** 搭好的织机，按“组织.花样”缓存。 */
  private readonly models = new Map<string, LoomModel>();
  private model!: LoomModel;
  private frame!: Frame;
  private state!: LoomState;
  private route: Route;
  private mode: Mode;
  private stepTarget: LoomState | null = null;
  private speed: number;
  private labelsOn = true;
  private highlightOn = false;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private scene: LoomScene | null = null;
  private raf = 0;
  private last = 0;
  private shownKey = '';
  private metrics = new RenderMetrics();
  private inView = true;
  private popOpener: HTMLElement | null = null;
  private tour: Tour | null = null;
  private size: [number, number] = [1, 1];
  private blocked: Rect[] = [];

  // —— DOM ——
  private readonly viewport: HTMLElement;
  private readonly canvas = h('canvas', { class: 'viewport__canvas', role: 'img' });
  private readonly sceneDesc = h('p', { class: 'sr-only', id: 'scene-desc' });
  private readonly labels: LabelLayer;
  private readonly fsBtn: HTMLButtonElement;
  private readonly pop: HTMLElement;
  private readonly popTitle = h('h2', { class: 'pop__title', id: 'pop-title' });
  private readonly popBody = h('p', { class: 'pop__body' });
  private readonly popClose: HTMLButtonElement;
  private readonly fallback = h('div', { class: 'fallback', hidden: true });
  private readonly lost = h('p', { class: 'viewport__lost', role: 'status', hidden: true });
  private readonly stepBtns = new Map<Stage, HTMLButtonElement>();
  private readonly captionEl = h('p', { class: 'caption__title' });
  private readonly explainEl = h('p', { class: 'caption__body' });
  private readonly playBtn: HTMLButtonElement;
  private readonly playLabel = h('span');
  private readonly nextBtn: HTMLButtonElement;
  private readonly speedOut = h('output', { class: 'speed__value', for: 'speed' });
  private readonly weaveBtns = new Map<WeaveId, HTMLButtonElement>();
  private readonly suppLegend: HTMLButtonElement;
  private readonly weftSwatch: HTMLElement;
  private readonly viewBtns = new Map<ViewId, HTMLButtonElement>();
  private readonly introEl = h('p', { class: 'weave-intro' });
  private readonly motifField = h('div', { class: 'field motif' });
  private readonly motifBtns = new Map<MotifButton, HTMLButtonElement>();
  private readonly editor: MotifEditor;
  /** 最近看过的内置花样：“自己画”第一次打开时拿它当底稿。 */
  /** 最近看过的、和格子一样宽的内置花样：“自己画”拿它当底稿（卷草这类宽花样放不进格子）。 */
  private lastPreset: MotifId = MOTIF_IDS[0];
  private readonly scaleBtns = new Map<MotifScale, HTMLButtonElement>();
  private readonly scaleNote = h('p', { class: 'motif__note motif__scale-note' });
  private readonly motifFig = h('div', { class: 'motif__fig' });
  private readonly motifDesc = h('p', { class: 'motif__desc' });
  private readonly motifNote = h('p', { class: 'motif__note' });
  private readonly watchEl = h('p');
  private readonly mechEl = h('p');
  private readonly labelsBtn: HTMLButtonElement;
  private readonly highlightBtn: HTMLButtonElement;
  private readonly themeBtn: HTMLButtonElement;
  private readonly cloth: ClothCard;

  constructor(
    private readonly root: HTMLElement,
    private readonly t: Content,
  ) {
    document.documentElement.lang = t.lang;
    this.route = parseRoute(window.location.hash);
    const storedSpeed = Number(load('speed'));
    this.speed =
      storedSpeed >= SPEED_MIN && storedSpeed <= SPEED_MAX ? Math.round(storedSpeed * 10) / 10 : 1;
    this.mode = this.reduced ? 'pause' : 'play';
    this.editor = new MotifEditor(
      t,
      (grid) => this.drawMotif(encodeMotif(grid)),
      () => this.drawMotif(encodeMotif(motifGrid(this.lastPreset))),
    );

    // —— 画面 ——
    this.labels = new LabelLayer((id, opener) => this.openPart(id, opener));
    this.fsBtn = h('button', {
      class: 'icon-btn viewport__fs',
      type: 'button',
      onClick: () => this.toggleMax(),
    });
    this.popClose = h(
      'button',
      {
        class: 'icon-btn pop__close',
        type: 'button',
        'aria-label': t.viewport.close,
        onClick: () => this.closePart(),
      },
      icon('close'),
    );
    this.pop = h(
      'div',
      { class: 'pop', role: 'dialog', 'aria-labelledby': 'pop-title', hidden: true },
      this.popClose,
      this.popTitle,
      this.popBody,
    );
    const legendItem = (part: PartId, cls: string, text: string): HTMLButtonElement => {
      const b = h(
        'button',
        { class: 'legend__item', type: 'button', onClick: () => this.openPart(part, b) },
        h('span', { class: `swatch swatch--${cls}`, 'aria-hidden': 'true' }),
        text,
      );
      return b;
    };
    const weftLegend = legendItem('weft', 'weft', t.legend.weft);
    this.weftSwatch = weftLegend.firstElementChild as HTMLElement;
    this.suppLegend = legendItem('suppWeft', 'supp', '');
    this.suppLegend.hidden = true;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.canvas.setAttribute('aria-label', t.viewport.label);
    this.canvas.setAttribute('aria-describedby', 'scene-desc');
    this.viewport = h(
      'div',
      { class: 'viewport', id: 'viewport' },
      this.canvas,
      this.sceneDesc,
      this.labels.el,
      h(
        'div',
        { class: 'legend', role: 'group', 'aria-label': t.legend.label },
        legendItem('groundWarp', 'ground', t.legend.ground),
        legendItem('doupWarp', 'doup', t.legend.doup),
        weftLegend,
        this.suppLegend,
      ),
      this.fsBtn,
      h(
        'p',
        { class: 'viewport__hint', 'aria-hidden': 'true' },
        coarse ? t.hint.touch : t.hint.mouse,
      ),
      this.lost,
      this.fallback,
      this.pop,
    );

    // —— 步骤条与说明 ——
    const steps = h('ol', { class: 'steps', 'aria-label': t.stepsLabel });
    STAGES.forEach((stage, i) => {
      const b = h(
        'button',
        { class: 'step', type: 'button', onClick: () => this.jumpTo(stage) },
        h('span', { class: 'step__no', 'aria-hidden': 'true' }, String(i + 1)),
        h('span', { class: 'step__name' }, t.stages[stage]),
      );
      this.stepBtns.set(stage, b);
      steps.append(h('li', null, b));
    });
    const caption = h(
      'div',
      { class: 'caption', 'aria-live': 'polite', 'aria-atomic': 'true' },
      this.captionEl,
      this.explainEl,
    );

    // —— 操作卡片 ——
    this.playBtn = h(
      'button',
      { class: 'btn btn--primary btn--play', type: 'button', onClick: () => this.togglePlay() },
      icon('play'),
      this.playLabel,
    );
    this.nextBtn = h(
      'button',
      {
        class: 'btn',
        type: 'button',
        'aria-keyshortcuts': 'ArrowRight',
        onClick: () => this.next(),
      },
      t.transport.next,
      icon('next'),
    );
    const prevBtn = h(
      'button',
      {
        class: 'btn',
        type: 'button',
        'aria-keyshortcuts': 'ArrowLeft',
        onClick: () => this.prev(),
      },
      icon('prev'),
      t.transport.prev,
    );
    const speedInput = h('input', {
      class: 'speed__range',
      id: 'speed',
      type: 'range',
      min: SPEED_MIN,
      max: SPEED_MAX,
      step: 0.1,
      value: this.speed,
      onInput: () => this.setSpeed(Number(speedInput.value)),
    });
    const segGroup = <T extends string | number>(
      label: string,
      ids: readonly T[],
      name: (id: T) => string,
      store: Map<T, HTMLButtonElement>,
      pick: (id: T) => void,
      shortcut?: (i: number) => string | undefined,
    ): HTMLElement => {
      const group = h('div', { class: 'seg', role: 'group', 'aria-label': label });
      ids.forEach((id, i) => {
        const b = h(
          'button',
          {
            class: 'seg__btn',
            type: 'button',
            'aria-pressed': 'false',
            'aria-keyshortcuts': shortcut?.(i),
            onClick: () => pick(id),
          },
          name(id),
        );
        store.set(id, b);
        group.append(b);
      });
      return group;
    };
    this.labelsBtn = h(
      'button',
      {
        class: 'seg__btn',
        type: 'button',
        'aria-pressed': 'true',
        onClick: () => this.setLabels(!this.labelsOn),
      },
      t.toggles.labels,
    );
    this.highlightBtn = h(
      'button',
      {
        class: 'seg__btn',
        type: 'button',
        'aria-pressed': 'false',
        onClick: () => this.setHighlight(!this.highlightOn),
      },
      t.toggles.highlight,
    );
    this.motifField.append(
      h('h2', { class: 'field__label' }, t.motifLabel),
      segGroup<MotifButton>(
        t.motifLabel,
        [...MOTIF_IDS, 'custom'],
        (id) => (id === 'custom' ? t.motifCustom.button : t.motifs[id].name),
        this.motifBtns,
        (id) => this.navigate({ ...this.route, motif: id === 'custom' ? this.customMotif() : id }),
      ),
      h(
        'div',
        { class: 'seg-row motif__scale' },
        h('span', { class: 'seg-row__label', 'aria-hidden': 'true' }, t.motifScaleLabel),
        segGroup(
          t.motifScaleLabel,
          MOTIF_SCALES,
          (s) => t.motifScales[s],
          this.scaleBtns,
          (s) => this.navigate({ ...this.route, scale: s }),
        ),
      ),
      this.editor.el,
      h(
        'div',
        { class: 'motif__body' },
        this.motifFig,
        h('div', null, this.motifDesc, this.motifNote, this.scaleNote),
      ),
    );
    const controls = h(
      'section',
      { class: 'card controls', id: 'controls' },
      h(
        'div',
        { class: 'transport' },
        h(
          'div',
          { class: 'transport__btns', role: 'group', 'aria-label': t.transport.label },
          prevBtn,
          this.playBtn,
          this.nextBtn,
        ),
        h(
          'div',
          { class: 'speed' },
          h('label', { class: 'speed__label', for: 'speed' }, t.transport.speed),
          speedInput,
          this.speedOut,
        ),
      ),
      h(
        'div',
        { class: 'field' },
        h('h2', { class: 'field__label' }, t.weaveLabel),
        ...WEAVE_GROUPS.map(([key, ids]) =>
          h(
            'div',
            { class: 'seg-row' },
            h('span', { class: 'seg-row__label', 'aria-hidden': 'true' }, t.weaveGroups[key]),
            segGroup(
              t.weaveGroups[key],
              ids,
              (id) => t.weaves[id].name,
              this.weaveBtns,
              (id) => this.navigate({ weave: id, view: this.route.view }),
              (i) => weaveShortcut(WEAVE_IDS.indexOf(ids[i] as WeaveId)),
            ),
          ),
        ),
      ),
      this.introEl,
      this.motifField,
      h(
        'div',
        { class: 'field' },
        h('h2', { class: 'field__label' }, t.viewLabel),
        segGroup(
          t.viewLabel,
          VIEW_IDS,
          (id) => t.views[id],
          this.viewBtns,
          (id) => this.navigate({ ...this.route, view: id }),
        ),
      ),
      h(
        'div',
        { class: 'field field--toggles' },
        h('div', { class: 'seg' }, this.labelsBtn, this.highlightBtn),
      ),
    );

    // —— 页面骨架 ——
    this.themeBtn = h('button', {
      class: 'icon-btn',
      type: 'button',
      onClick: () => this.toggleTheme(),
    });
    const a = t.about;
    const about = h(
      'footer',
      { class: 'about' },
      h('h2', { class: 'about__title' }, a.title),
      h('p', null, a.lead),
      h('ul', null, ...a.simplifications.map((s) => h('li', null, s))),
      h('h3', null, a.heritageTitle),
      h('p', null, a.heritage),
      a.references.length > 0 && h('h3', null, a.referencesTitle),
      a.references.length > 0 &&
        h(
          'ol',
          { class: 'about__refs' },
          ...a.references.map((r) =>
            h(
              'li',
              null,
              r.text,
              r.url ? ' ' : null,
              r.url ? h('a', { href: r.url, rel: 'noopener' }, r.url) : null,
            ),
          ),
        ),
      h('h3', null, a.shortcutsTitle),
      h('p', null, a.shortcuts),
    );
    this.cloth = new ClothCard(t);
    const page = h(
      'div',
      { class: 'page' },
      h('a', { class: 'skip', href: '#controls' }, t.skipToControls),
      h(
        'header',
        { class: 'masthead' },
        h(
          'div',
          null,
          h('h1', { class: 'masthead__title' }, t.title),
          h('p', { class: 'masthead__sub' }, t.subtitle),
        ),
        h(
          'div',
          { class: 'masthead__actions' },
          h(
            'a',
            {
              class: 'machine-link',
              href: '?mode=industrial' + location.hash,
              onClick: (e) => {
                (e.currentTarget as HTMLAnchorElement).href = '?mode=industrial' + location.hash;
              },
            },
            icon('cube'),
            industrialText.entry,
          ),
          this.themeBtn,
        ),
      ),
      h(
        'main',
        { class: 'layout' },
        h('div', { class: 'layout__stage' }, this.viewport, steps, caption),
        h(
          'div',
          { class: 'layout__side' },
          controls,
          h(
            'div',
            { class: 'cards' },
            h(
              'section',
              { class: 'card' },
              h('h2', { class: 'card__title' }, t.cards.watch),
              this.watchEl,
            ),
            h(
              'section',
              { class: 'card' },
              h('h2', { class: 'card__title' }, t.cards.mechanism),
              this.mechEl,
            ),
          ),
        ),
      ),
      this.cloth.el,
      about,
    );
    this.root.replaceChildren(page);

    // —— 三维场景（失败则走降级页）——
    if (webglAvailable()) {
      try {
        const scene = new LoomScene(this.canvas);
        scene.rig.onChange = () => {
          scene.invalidate();
          this.schedule();
        };
        scene.rig.onInteract = () => this.tour?.notify('rotate');
        scene.rig.onTap = (x, y) => {
          const r = this.canvas.getBoundingClientRect();
          const part = scene.pick(x - r.left, y - r.top);
          if (part) this.openPart(part, null);
          else this.closePart();
        };
        scene.onContextLost = () => {
          this.lost.textContent = t.fallback.lost;
          this.lost.hidden = false;
          this.syncActivity();
        };
        scene.onContextRestored = () => {
          this.lost.hidden = true;
          this.syncActivity();
        };
        this.scene = scene;
      } catch {
        this.scene = null;
      }
    }
    if (!this.scene) {
      this.mode = 'pause';
      this.viewport.classList.add('viewport--fallback');
      this.fallback.hidden = false;
      this.labels.setShown(false);
    }

    const sizes = new ResizeObserver(() => this.resize());
    sizes.observe(this.viewport);
    for (const el of this.viewport.querySelectorAll('.legend, .viewport__fs, .viewport__hint')) {
      sizes.observe(el);
    }
    new IntersectionObserver((entries) => {
      const visible = entries.at(-1)?.isIntersecting ?? false;
      if (visible === this.inView) return;
      this.inView = visible;
      this.syncActivity();
    }).observe(this.viewport);
    window.addEventListener('hashchange', () =>
      this.applyRoute(parseRoute(window.location.hash), true),
    );
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => this.syncActivity());
    document.addEventListener('fullscreenchange', () => this.syncMax());
    window
      .matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', () => this.syncTheme());

    this.setSpeed(this.speed);
    this.syncTheme();
    this.syncMax();
    this.resize();
    this.setWeave(this.route);
    this.setView(this.route.view, false);
    this.syncMode();

    if (this.scene && load('tour') !== '1') {
      const healdBtn = this.viewBtns.get('heald');
      if (healdBtn) {
        this.tour = new Tour(t, page, [this.viewport, this.nextBtn, healdBtn], () => {
          save('tour', '1');
          this.tour = null;
        });
        this.tour.start();
      }
    }

    window.__luo = {
      seek: (pick, stage, progress) => {
        this.mode = 'pause';
        this.stepTarget = null;
        this.state = { pick, stage, progress };
        this.syncMode();
        this.applyState();
        this.schedule();
      },
      state: () => ({
        ...this.state,
        weave: this.route.weave,
        motif: motifOf(this.route),
        scale: scaleOf(this.route),
        view: this.route.view,
        mode: this.mode,
      }),
      fps: () => this.metrics.fps(performance.now()),
      cpuMs: () => this.metrics.model.average() + this.metrics.mesh.average(),
      drawMs: () => this.metrics.draw.average(),
      timings: () => ({ ...this.metrics.timings(), clothMs: this.cloth.lastDrawMs }),
      resetMetrics: () => {
        this.metrics = new RenderMetrics();
      },
      stats: () => this.scene?.stats() ?? { triangles: 0, calls: 0 },
      camera: () => this.scene?.rig.camera.position.toArray() ?? [],
      webgl: this.scene !== null,
    };
  }

  // ———————————————————— 状态切换 ————————————————————

  /**
   * 用户操作引起的切换：立即生效，同时写进地址栏（产生历史记录）。
   * 随后到来的 hashchange 发现状态已一致，什么也不做；前进后退仍由 hashchange 生效。
   * 不能等 hashchange 再生效：连按 ] 时，第二次按键会基于还没更新的状态计算。
   */
  private navigate(route: Route, replace = false): void {
    this.applyRoute(route, true);
    const hash = formatRoute(route);
    if (window.location.hash === hash) return;
    // 画花样时每一笔都改地址，用 replaceState 免得后退键要按几十下。
    if (replace) window.history.replaceState(window.history.state, '', hash);
    else window.location.hash = hash;
  }

  /** “自己画”打开时的花样：上次画的，没有就拿最近看过的内置花样当底稿。 */
  private customMotif(): Motif {
    const saved = load('customMotif');
    return isCustomMotif(saved) ? saved : encodeMotif(motifGrid(this.lastPreset));
  }

  /** 画好一笔：记下来，换上新花样，地址栏同步（不产生历史记录）。 */
  private drawMotif(code: Motif): void {
    save('customMotif', code);
    this.navigate({ ...this.route, motif: code }, true);
  }

  private applyRoute(route: Route, animate: boolean): void {
    const weaveChanged = route.weave !== this.route.weave;
    const motifChanged =
      motifOf(route) !== motifOf(this.route) || scaleOf(route) !== scaleOf(this.route);
    const viewChanged = route.view !== this.route.view;
    this.route = route;
    if (weaveChanged || motifChanged) this.setWeave(route);
    if (weaveChanged || viewChanged) this.setView(route.view, animate && !weaveChanged);
    if (viewChanged && route.view === 'heald') this.tour?.notify('heald');
  }

  private setWeave(route: Route): void {
    const id = route.weave;
    const motif = motifOf(route);
    const scale = scaleOf(route) ?? 1;
    const cacheKey = motif ? `${id}.${motif}.${scale}` : id;
    let model = this.models.get(cacheKey);
    if (!model) {
      model = buildLoom(WEAVES[id](motif ?? undefined, scale));
      // 自己画的花样每改一笔就换一个，不缓存。
      if (!isCustomMotif(motif)) this.models.set(cacheKey, model);
    }
    this.model = model;
    this.frame = createFrame(model);
    this.state = initialState(model);
    this.stepTarget = null;
    if (this.mode === 'step') this.mode = 'pause';
    this.closePart();

    const { t } = this;
    const copy = t.weaves[id];
    this.introEl.textContent = copy.intro;
    this.watchEl.textContent = copy.watch;
    this.mechEl.textContent = copy.mechanism;
    document.title = t.docTitle(copy.name);
    for (const [key, b] of this.weaveBtns) b.setAttribute('aria-pressed', String(key === id));
    this.showMotif(id, motif, scale, model.weave.groups.length);
    this.cloth.show(id, motif, scale);

    this.scene?.setModel(model);
    this.weftSwatch.setAttribute(
      'class',
      `swatch swatch--${model.streams[0]?.color === 'linen' ? 'weft-linen' : 'weft'}`,
    );
    const supp = model.streams.find((st) => st.kind !== 'ground');
    this.suppLegend.hidden = !supp;
    if (supp && supp.kind !== 'ground') {
      const swatch = this.suppLegend.firstElementChild;
      this.suppLegend.replaceChildren(...(swatch ? [swatch] : []), t.legend.supp[supp.kind]);
      swatch?.setAttribute('class', `swatch swatch--supp-${supp.kind}`);
    }
    const kinds = new Set(model.shafts.map((s) => s.kind));
    const has: Record<string, boolean> = {
      reed: model.weave.beater === 'reed',
      sword: model.weave.beater === 'sword',
      doupA: kinds.has('doupA'),
      doupB: kinds.has('doupB'),
      loop: model.loops.length > 0,
      groundHeald: kinds.has('ground'),
      backHeald: kinds.has('back'),
    };
    this.labels.setParts(
      LABEL_ORDER.filter((p) => has[p] ?? true).map((p) => ({ id: p, name: this.partName(p) })),
    );
    this.applyHighlight();
    this.syncMode();
    this.applyState(true);
    this.schedule();
  }

  /** 花样选择：组织能换花样时显示按钮、小图和说明，否则整块隐藏。 */
  private showMotif(id: WeaveId, motif: Motif | null, scale: MotifScale, doupCount: number): void {
    this.motifField.hidden = !motif;
    if (!motif) return;
    const custom = isCustomMotif(motif);
    if (!custom && motifWidth(motif) === MOTIF_WIDTH) this.lastPreset = motif;
    const options = WEAVE_MOTIFS[id] ?? [];
    for (const [key, b] of this.motifBtns) {
      b.hidden = key !== 'custom' && !options.includes(key);
      b.setAttribute('aria-pressed', String(key === 'custom' ? custom : key === motif));
    }
    const scales = motifScales(motif);
    for (const [key, b] of this.scaleBtns) {
      b.setAttribute('aria-pressed', String(key === scale));
      b.disabled = !scales.includes(key);
    }
    this.editor.el.hidden = !custom;
    if (custom) this.editor.set(decodeMotif(motif) ?? [], this.t.motifs[this.lastPreset].name);
    const copy = motifCopy(this.t, motif);
    // 小图画整个花样；花样比织机宽时，框出三维画面里看得见的那几根绞经。
    const width = motifWidth(motif, scale);
    const cells = motifCells(motif, Math.max(width, doupCount), scale);
    const wide = width > doupCount;
    const k0 = Math.floor((width - doupCount) / 2);
    this.motifFig.replaceChildren(
      motifPreview(
        cells,
        this.t.motifPreview(copy.name, wide ? doupCount : null),
        Math.max(1, width / MOTIF_WIDTH),
        wide ? [k0, k0 + doupCount] : null,
      ),
    );
    this.motifDesc.textContent = copy.desc;
    this.motifNote.textContent = this.t.motifNote[id] ?? '';
    const picks = cells.length * 4;
    this.scaleNote.hidden = !wide;
    this.scaleNote.textContent = !wide
      ? ''
      : scale === 1
        ? this.t.motifWideNote(width, picks, doupCount)
        : this.t.motifScaleNote(scale, width, picks, doupCount);
  }

  private partName(id: PartId): string {
    const paired = this.model.shafts.some((s) => s.kind === 'doupB');
    return id === 'doupA' && paired ? this.t.pairedDoupName : this.t.parts[id].name;
  }

  private setView(view: ViewId, animate: boolean): void {
    for (const [key, b] of this.viewBtns) b.setAttribute('aria-pressed', String(key === view));
    this.scene?.setView(view, animate && !this.reduced);
    this.describe();
    this.schedule();
  }

  private setSpeed(v: number): void {
    this.speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(v * 10) / 10));
    const text = this.t.transport.speedValue(this.speed);
    this.speedOut.textContent = text;
    document.getElementById('speed')?.setAttribute('aria-valuetext', text);
    save('speed', String(this.speed));
  }

  private setLabels(on: boolean): void {
    this.labelsOn = on;
    this.labelsBtn.setAttribute('aria-pressed', String(on));
    this.labels.setShown(on && this.scene !== null);
    this.scene?.invalidate();
    this.schedule();
  }

  private setHighlight(on: boolean): void {
    this.highlightOn = on;
    this.highlightBtn.setAttribute('aria-pressed', String(on));
    this.applyHighlight();
    this.schedule();
  }

  /** 高亮哪一组：取中间那个真的会绞的组，连同它绕过的地经。 */
  private applyHighlight(): void {
    if (!this.highlightOn) {
      this.scene?.setHighlight(null);
      return;
    }
    const groups = this.model.weave.groups.filter(
      (g) => g.wrapLeft.length + g.wrapRight.length > 0,
    );
    const g = groups[Math.floor(groups.length / 2)];
    this.scene?.setHighlight(
      g ? new Set([g.doup, ...g.grounds, ...g.wrapLeft, ...g.wrapRight]) : null,
    );
  }

  // ———————————————————— 播放 ————————————————————

  private togglePlay(): void {
    this.mode = this.mode === 'pause' ? 'play' : 'pause';
    this.stepTarget = null;
    this.syncMode();
    this.schedule();
  }

  /** 下一步：把当前阶段走完，停在下一个阶段的开头。 */
  private next(): void {
    this.tour?.notify('next');
    this.stepTarget = nextStage(this.model, this.state);
    if (this.scene && !this.reduced && this.active) {
      this.mode = 'step';
    } else {
      // 没有动画可看（降级页或用户要求减少动态）时直接跳过去。
      this.state = this.stepTarget;
      this.stepTarget = null;
      this.mode = 'pause';
      this.applyState();
    }
    this.syncMode();
    this.schedule();
  }

  private prev(): void {
    this.mode = 'pause';
    this.stepTarget = null;
    this.state = prevStage(this.model, this.state);
    this.syncMode();
    this.applyState();
    this.schedule();
  }

  private jumpTo(stage: Stage): void {
    if (stageSkipped(this.model, this.state.pick, stage)) return;
    if (this.mode === 'step') this.mode = 'pause';
    this.stepTarget = null;
    this.state = startOf(this.model, this.state.pick, stage);
    this.syncMode();
    this.applyState();
    this.schedule();
  }

  private syncMode(): void {
    const playing = this.mode === 'play';
    this.playLabel.textContent = playing ? this.t.transport.pause : this.t.transport.play;
    this.playBtn.querySelector('svg')?.replaceWith(icon(playing ? 'pause' : 'play'));
    this.playBtn.setAttribute('aria-keyshortcuts', 'Space');
  }

  private get active(): boolean {
    return this.inView && !document.hidden && !this.scene?.contextLost;
  }

  /** 离屏或中断不改变用户的播放选择，回来后的首帧也不补走这段时间。 */
  private syncActivity(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
    this.metrics.suspend();
    if (this.active) {
      this.scene?.invalidate();
      this.schedule();
    }
  }

  private schedule(): void {
    if (this.raf || !this.active) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    if (!this.active) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    let again = false;
    if (this.mode !== 'pause') {
      const before = this.state;
      const target = this.stepTarget;
      const after = advance(this.model, before, dt * this.speed);
      if (target && (after.stage !== before.stage || after.pick !== before.pick)) {
        this.state = target;
        this.stepTarget = null;
        this.mode = 'pause';
        this.syncMode();
      } else {
        this.state = after;
      }
      this.applyState();
      again = this.mode !== 'pause';
    }
    const scene = this.scene;
    if (scene) {
      if (scene.rig.animating) {
        scene.rig.tick(dt);
        again = true;
      }
      this.drawScene(scene);
    }
    if (again) this.schedule();
    else {
      this.last = 0;
      this.metrics.idle();
    }
  };

  private drawScene(scene: LoomScene): void {
    const start = performance.now();
    if (!scene.render()) return;
    const submitted = performance.now();
    this.metrics.draw.record(submitted - start);
    this.metrics.rendered(submitted);
    if (this.labelsOn) {
      this.labels.update(
        scene.labelAnchors(),
        this.size[0],
        this.size[1],
        this.blocked,
        this.state.stage,
      );
    }
    this.metrics.labels.record(performance.now() - submitted);
  }

  /** 把当前状态算成一帧，交给场景，并在阶段变化时更新文字。 */
  private applyState(force = false): void {
    const t0 = performance.now();
    computeFrame(this.model, this.state, this.frame);
    const modeled = performance.now();
    this.metrics.model.record(modeled - t0);
    this.scene?.update(this.frame);
    this.metrics.mesh.record(performance.now() - modeled);

    const { pick, stage, progress } = this.state;
    const key = `${this.route.weave}.${motifOf(this.route) ?? ''}:${pick}:${stage}`;
    const current = this.stepBtns.get(stage);
    current?.style.setProperty('--p', progress.toFixed(3));
    if (key === this.shownKey && !force) return;
    this.shownKey = key;
    for (const [id, b] of this.stepBtns) {
      const skipped = stageSkipped(this.model, pick, id);
      b.classList.toggle('is-current', id === stage);
      b.classList.toggle('is-skipped', skipped);
      if (id === stage) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
      if (skipped) {
        b.setAttribute('aria-disabled', 'true');
        b.title = this.t.stepSkipped;
      } else {
        b.removeAttribute('aria-disabled');
        b.removeAttribute('title');
      }
    }
    this.captionEl.textContent = this.t.caption(pick + 1, stage);
    this.explainEl.textContent = this.t.explain[stage](this.facts(pick));
    this.describe();
    if (!this.scene) void this.drawFallback();
  }

  private facts(pick: number): StageFacts {
    const info = pickInfo(this.model, pick);
    const { model } = this;
    return {
      pullA: info.twist.pullA,
      pullB: info.twist.pullB,
      releaseA: info.twist.releaseA,
      releaseB: info.twist.releaseB,
      stay: info.stay,
      liftDoupA: info.lift.doupA,
      liftDoupB: info.lift.doupB,
      liftBack: info.lift.back,
      liftGround: info.lift.ground,
      crossing: !stageSkipped(model, pick, 'twist'),
      twoDoupHealds: model.shafts.some((s) => s.kind === 'doupB'),
      individual: model.shafts.some((s) => s.individual),
      sword: model.weave.beater === 'sword',
      weft: info.weft,
    };
  }

  /** 画布的文字替代：组织、阶段和说明，放在 DOM 里给读屏软件。 */
  private describe(): void {
    const { t } = this;
    const motif = motifOf(this.route);
    const name = t.weaves[this.route.weave].name;
    const motifName = motif
      ? t.motifWithScale(motifCopy(t, motif).name, scaleOf(this.route) ?? 1)
      : '';
    this.sceneDesc.textContent = t.viewport.describe(
      motif ? `${name}（${motifName}）` : name,
      this.captionEl.textContent ?? '',
      this.explainEl.textContent ?? '',
      t.views[this.route.view],
    );
  }

  // ———————————————————— 画面周边 ————————————————————

  private resize(): void {
    const w = this.viewport.clientWidth;
    const hgt = this.viewport.clientHeight;
    if (!w || !hgt) return;
    const changed = w !== this.size[0] || hgt !== this.size[1];
    this.size = [w, hgt];
    this.labels.resetWidths();
    // 图例、全屏按钮和操作提示占掉的角落，标签要让开。
    const box = this.viewport.getBoundingClientRect();
    this.blocked = [
      ...this.viewport.querySelectorAll('.legend, .viewport__fs, .viewport__hint'),
    ].map((el) => {
      const r = el.getBoundingClientRect();
      return [r.left - box.left, r.top - box.top, r.width, r.height];
    });
    if (!this.scene) return;
    if (changed) this.scene.resize(w, hgt);
    else this.scene.invalidate();
    // 尺寸变了要立刻重画，否则画布会闪一下空白。
    if (this.active && this.model) this.drawScene(this.scene);
  }

  private openPart(id: PartId, opener: HTMLElement | null): void {
    this.popTitle.textContent = this.partName(id);
    this.popBody.textContent = this.t.parts[id].body;
    this.pop.hidden = false;
    this.viewport.classList.add('has-pop');
    this.popOpener = opener;
    if (opener) this.popClose.focus({ preventScroll: true });
  }

  private closePart(): void {
    if (this.pop.hidden) return;
    const hadFocus = this.pop.contains(document.activeElement);
    this.pop.hidden = true;
    this.viewport.classList.remove('has-pop');
    if (hadFocus && this.popOpener?.isConnected) this.popOpener.focus({ preventScroll: true });
    this.popOpener = null;
  }

  private toggleMax(): void {
    const el = this.viewport;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen();
    } else if (el.classList.contains('is-max')) {
      el.classList.remove('is-max');
      this.syncMax();
    } else if (typeof el.requestFullscreen === 'function') {
      el.requestFullscreen().catch(() => {
        el.classList.add('is-max');
        this.syncMax();
      });
    } else {
      // iPhone 的 Safari 不支持元素全屏：用铺满视口代替。
      el.classList.add('is-max');
      this.syncMax();
    }
  }

  private syncMax(): void {
    const max =
      document.fullscreenElement === this.viewport || this.viewport.classList.contains('is-max');
    document.body.classList.toggle('no-scroll', this.viewport.classList.contains('is-max'));
    const label = max ? this.t.viewport.exitFullscreen : this.t.viewport.fullscreen;
    this.fsBtn.setAttribute('aria-label', label);
    this.fsBtn.title = label;
    this.fsBtn.replaceChildren(icon(max ? 'shrink' : 'expand'));
  }

  private toggleTheme(): void {
    const dark = this.isDark();
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    save('theme', dark ? 'light' : 'dark');
    this.syncTheme();
  }

  private isDark(): boolean {
    const set = document.documentElement.dataset.theme;
    if (set === 'dark' || set === 'light') return set === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private syncTheme(): void {
    const dark = this.isDark();
    const label = dark ? this.t.theme.toLight : this.t.theme.toDark;
    this.themeBtn.setAttribute('aria-label', label);
    this.themeBtn.title = label;
    this.themeBtn.replaceChildren(icon(dark ? 'sun' : 'moon'));
    this.scene?.setDark(dark);
    this.schedule();
  }

  private async drawFallback(): Promise<void> {
    const { t } = this;
    const weave = this.route.weave;
    const { renderWireframe } = await import('../render/diagram');
    if (weave !== this.route.weave) return;
    const svg = renderWireframe(this.model, this.frame, { view: 'iso', width: 900, parts: true });
    const img = h('img', {
      class: 'fallback__img',
      alt: t.fallback.diagramAlt(t.weaves[weave].name),
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    });
    this.fallback.replaceChildren(
      h('h2', { class: 'fallback__title' }, t.fallback.title),
      h('p', { class: 'fallback__text' }, t.fallback.noWebgl),
      img,
    );
  }

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target instanceof HTMLElement ? e.target : null;
    const tag = el?.tagName ?? '';
    const field = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      if (this.viewport.classList.contains('is-max')) this.toggleMax();
      else this.closePart();
      return;
    }
    if (e.key === ' ' || e.code === 'Space') {
      // 焦点在按钮上时，空格本来就是"按下这个按钮"，不抢。
      if (field || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      this.togglePlay();
    } else if (e.key === 'ArrowRight' && !field) {
      e.preventDefault();
      this.next();
    } else if (e.key === 'ArrowLeft' && !field) {
      e.preventDefault();
      this.prev();
    } else if (/^[0-9]$/.test(e.key) && !e.shiftKey && !field) {
      const id = WEAVE_IDS[(Number(e.key) + 9) % 10];
      if (id) this.navigate({ weave: id, view: this.route.view });
    } else if ((e.key === '[' || e.key === ']') && !field) {
      const i = WEAVE_IDS.indexOf(this.route.weave) + (e.key === ']' ? 1 : -1);
      const id = WEAVE_IDS[(i + WEAVE_IDS.length) % WEAVE_IDS.length];
      if (id) this.navigate({ weave: id, view: this.route.view });
    }
  }
}
