import {
  WEAVES,
  buildCell,
  buildLoom,
  buildSwatch,
  createRelaxer,
  motifWidth,
  relaxCell,
  tensionAt,
  tileCell,
} from '../core';
import type { ClothCell, LoomModel, Motif, MotifScale, Relaxer, Swatch, WeaveId } from '../core';
import { rasterizeGeometry, shadeSwatch } from './swatch2d';
import type { SwatchBuffer, SwatchStyle } from './swatch2d';

/** 经线、纬线的松紧各调到第几档（见 core 的 tensionAt；0 为设定值）。 */
export interface TensionLevels {
  warp: number;
  weft: number;
}

const EVEN: TensionLevels = { warp: 0, weft: 0 };

/** 一次布样绘制请求（主线程发给后台线程）。 */
export interface SwatchRequest {
  id: number;
  weave: WeaveId;
  motif: Motif | null;
  /** 花样放大倍数（没有花样时为 1）。 */
  scale: MotifScale;
  /** 布样的宽、长（模型单位）。 */
  width: number;
  length: number;
  /** 输出像素。 */
  pxWidth: number;
  pxHeight: number;
  /** 是否先让纱线受力松弛（见 core/relax.ts）；省略即用动画里那套理想的走法。 */
  relax?: boolean;
  /** 受力时经纬的松紧；省略即都用设定值。 */
  tension?: TensionLevels;
  style: SwatchStyle;
  /**
   * 草稿：每隔这么多个像素算一个（见 swatch2d 的 ShadeOptions.step）。
   * 拖着光源走的时候用；省略即照常画。
   */
  step?: number;
}

export interface SwatchResponse {
  id: number;
  pxWidth: number;
  pxHeight: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * 从组织到像素：建模型、铺布样、求每个取样点落在哪段纱上（几何），再上色。
 * 有花样的组织按花样的整个宽度建模（三维画面里的织机只有 11 根绞经，放大后的花样和本身就宽的花样放不下）。
 *
 * 几何那一步最费时，结果记着最近的一份：只换光的方向、只换颜色时不用重算，只重新上色。
 */
export function renderSwatchRequest(req: SwatchRequest): SwatchResponse {
  const key = geometryKey(req);
  if (kept?.key !== key) {
    // 先放掉上一份再算，免得两份同时占着内存。
    kept = null;
    const model = modelOf(req);
    const ideal = buildSwatch(model, req.width, req.length);
    const swatch = req.relax
      ? {
          ...ideal,
          yarns: tileCell(
            relaxed(
              { ...req, thickness: req.style.thickness, tension: req.tension ?? EVEN },
              model,
            ),
            req.width,
            req.length,
          ),
        }
      : ideal;
    kept = { key, swatch, buffer: rasterizeGeometry(swatch, req.pxWidth, req.pxHeight, req.style) };
  }
  const data = shadeSwatch(
    kept.swatch,
    kept.buffer,
    req.style,
    req.step === undefined ? {} : { step: req.step },
  );
  return { id: req.id, pxWidth: req.pxWidth, pxHeight: req.pxHeight, data };
}

/** 最近一次的几何。 */
let kept: { key: string; swatch: Swatch; buffer: SwatchBuffer } | null = null;

/** 决定几何的那些量：组织、花样、布样和画布的大小、纱的粗细与取样数、是否受力、纱的不匀。 */
function geometryKey(req: SwatchRequest): string {
  const s = req.style;
  return [
    req.weave,
    req.motif,
    req.scale,
    req.width,
    req.length,
    req.pxWidth,
    req.pxHeight,
    req.relax === true,
    req.relax ? (req.tension?.warp ?? 0) : 0,
    req.relax ? (req.tension?.weft ?? 0) : 0,
    s.scale,
    s.thickness,
    s.samples ?? 1,
    s.fabric?.uneven ?? 0,
  ].join(':');
}

/** 要一个循环单元里各根纱的位置（显卡的画法用：整块布由它横竖平铺出来）。 */
export interface CellRequest {
  kind: 'cell';
  /** 原样带回去，用来认是不是最近要的那一个。 */
  key: string;
  weave: WeaveId;
  motif: Motif | null;
  scale: MotifScale;
  /** 纱线粗细相对模型的倍数（受力时接触按它算）。 */
  thickness: number;
  /** 受力后的位置，还是动画里那套理想的走法。 */
  relax: boolean;
  /** 受力时经纬的松紧。 */
  tension: TensionLevels;
}

export interface CellResponse {
  kind: 'cell';
  key: string;
  cell: ClothCell;
  /** 为真时这只是开头的位置，纱还在收紧：接着用 frame 请求一帧一帧要后面的。 */
  live: boolean;
}

export function cellRequest(req: CellRequest): CellResponse {
  const model = modelOf(req);
  return {
    kind: 'cell',
    key: req.key,
    cell: req.relax ? relaxed(req, model) : buildCell(model),
    live: false,
  };
}

function modelOf(req: Pick<CellRequest, 'weave' | 'motif' | 'scale'>): LoomModel {
  const def = req.motif
    ? WEAVES[req.weave](req.motif, req.scale, motifWidth(req.motif, req.scale))
    : WEAVES[req.weave]();
  return buildLoom(def);
}

/**
 * 松弛算一次要几百毫秒到一两秒，结果按组织、花样、粗细、松紧记下最近的几个：换远近、换颜色都不用重算。
 * 这里只记“从理想走法出发、按这组松紧走完一轮”的结果：同样的输入总是同一个。
 */
const cells = new Map<string, ClothCell>();
const KEEP = 3;

type Relaxed = Pick<CellRequest, 'weave' | 'motif' | 'scale' | 'thickness' | 'tension'>;

/** 同一块布（不管松紧）的键，和再加上松紧的键。 */
function clothKey(req: Relaxed): string {
  return [req.weave, req.motif, req.scale, req.thickness].join(':');
}

function settledKey(req: Relaxed, tension: TensionLevels = req.tension): string {
  return [clothKey(req), tension.warp, tension.weft].join(':');
}

function remember(key: string, cell: ClothCell): void {
  cells.delete(key);
  if (cells.size >= KEEP) cells.delete(cells.keys().next().value as string);
  cells.set(key, cell);
}

function relaxed(req: Relaxed, model: LoomModel): ClothCell {
  const key = settledKey(req);
  let cell = cells.get(key);
  if (!cell) {
    cell = relaxCell(buildCell(model), {
      thickness: req.thickness,
      tension: tensionAt(req.tension.warp, req.tension.weft),
    }).cell;
    remember(key, cell);
  }
  return cell;
}

/**
 * 看着纱收紧：开始一轮。回信是一个 CellResponse（开头的位置；live 为真时后面还有），
 * 之后每发一个 FrameRequest，等算出新的一步就回一个 FrameResponse，直到 done。
 * 走完这一轮的位置与一口气算完的（cellRequest）相同，只要是从理想走法出发的。
 */
export interface RunRequest extends Relaxed {
  kind: 'run';
  key: string;
  /**
   * 从哪儿接着走：画面上现在是这块布按另一组松紧停下来的样子，就给那一组（拖松紧滑块时）；
   * 从理想走法出发则为 null。接不上（手头没有那一组的位置）时也从理想走法出发。
   */
  from: TensionLevels | null;
  /** 算过的也从头再走一遍（刚切到“受力后”时用）；否则算过的直接给结果。 */
  replay: boolean;
}

export interface FrameRequest {
  kind: 'frame';
  key: string;
  /** 这边画得慢，别一步一步给了：尽快算完这一轮，只回走完的那一帧。 */
  rest?: boolean;
}

export interface FrameResponse {
  kind: 'frame';
  key: string;
  /** 这一轮走到了第几步，走完了没有。 */
  step: number;
  done: boolean;
  /** 各节点的位置，顺序与开头那个循环单元里的纱、节点一致（见 clothmesh 的 cellPositions）。 */
  positions: Float32Array<ArrayBuffer>;
}

export type JobRequest = SwatchRequest | CellRequest | RunRequest | FrameRequest;
export type JobResponse = SwatchResponse | CellResponse | FrameResponse;

/** 钟和定时器：测试时换成假的。 */
export interface JobClock {
  now(): number;
  later(fn: () => void, ms: number): void;
}

/** 收紧的过程放慢到看得见：每一步至少隔这么久（毫秒），60 步大约一秒。算得慢的就能多快算多快。 */
export const STEP_MS = 16;
/** 画得再慢，中途也至少让人看到这么多帧：没人来要下一帧，就不往后算。 */
export const MIN_FRAMES = 2;
/** 一口气最多算这么久（毫秒）就停一下，好收新的请求。 */
const BUDGET = 12;

interface Run {
  key: string;
  cloth: string;
  relaxer: Relaxer;
  /** 这一轮从什么时候开始、已经交出去几帧、交到了第几步。 */
  started: number;
  frames: number;
  sent: number;
  /** 主线程说画得慢：不再放慢、不再等它来拿，算完为止，只交最后一帧。 */
  rest: boolean;
  /** 这一轮已经算了几步、花了多久（毫秒）：看算一步是不是比放慢的节奏还慢。 */
  steps: number;
  spent: number;
  /** 走完后把结果记在哪个键下；不是从理想走法出发的不记。 */
  store: string | null;
}

/**
 * 后台任务的收发：布样的像素、循环单元的位置、一步一步收紧的位置，都从这里走。
 * 后台线程里用它；没有后台线程时主线程也用它（post 那头要自己错开到下一个任务里）。
 */
export function createJobServer(
  post: (res: JobResponse, transfer: Transferable[]) => void,
  clock: JobClock = { now: () => performance.now(), later: (fn, ms) => void setTimeout(fn, ms) },
): { handle(req: JobRequest): void; cancel(): void } {
  let run: Run | null = null;
  /** 主线程在等哪一轮的下一帧。 */
  let wanted: string | null = null;
  let ticking = false;

  const start = (req: RunRequest): CellResponse => {
    const cloth = clothKey(req);
    const tension = tensionAt(req.tension.warp, req.tension.weft);
    const begin = (relaxer: Relaxer, store: string | null): CellResponse => {
      run = {
        key: req.key,
        cloth,
        relaxer,
        started: clock.now(),
        frames: 0,
        sent: 0,
        rest: false,
        steps: 0,
        spent: 0,
        store,
      };
      return { kind: 'cell', key: req.key, cell: relaxer.result().cell, live: true };
    };
    // 正算着（或刚算完）同一块布：换了松紧，从现在的位置接着走。
    if (req.from && run?.cloth === cloth) {
      run.relaxer.retune(tension);
      return begin(run.relaxer, null);
    }
    const settled = cells.get(settledKey(req));
    if (settled && !req.replay && !req.from) {
      run = null;
      return { kind: 'cell', key: req.key, cell: settled, live: false };
    }
    const ideal = buildCell(modelOf(req));
    const options = { thickness: req.thickness, tension };
    const from = req.from ? cells.get(settledKey(req, req.from)) : undefined;
    return from
      ? begin(createRelaxer(ideal, options, from), null)
      : begin(createRelaxer(ideal, options), settledKey(req));
  };

  /**
   * 这一刻最多可以走到第几步：按时间放慢，并且等着主线程把中途的几帧拿走。
   * 布大、算一步比放慢的节奏还慢时不等：本来就快不了，主线程画得再慢也别让它拖着。
   */
  const allowed = (r: Run, now: number): number => {
    if (r.rest) return r.relaxer.iterations;
    const paced = Math.min(r.relaxer.iterations, Math.floor((now - r.started) / STEP_MS) + 1);
    if (r.spent > r.steps * STEP_MS) return paced;
    const chunk = Math.ceil(r.relaxer.iterations / (MIN_FRAMES + 1));
    return Math.min(paced, (r.frames + 1) * chunk);
  };

  /** 主线程在等、又有新的一步：交出去。 */
  const flush = (): void => {
    if (!run || wanted !== run.key || run.relaxer.step === run.sent) return;
    const r = run.relaxer;
    if (run.rest && !r.done) return;
    const positions = r.positions() as Float32Array<ArrayBuffer>;
    run.sent = r.step;
    run.frames++;
    wanted = null;
    post({ kind: 'frame', key: run.key, step: r.step, done: r.done, positions }, [
      positions.buffer,
    ]);
  };

  const schedule = (): void => {
    if (!run || ticking || run.relaxer.done) return;
    const r = run.relaxer;
    const now = clock.now();
    if (r.step < allowed(run, now)) {
      ticking = true;
      clock.later(tick, 0);
      return;
    }
    // 是时间没到（而不是等主线程来拿）：到点再算。
    const due = run.started + r.step * STEP_MS;
    if (due > now) {
      ticking = true;
      clock.later(tick, due - now);
    }
  };

  const tick = (): void => {
    ticking = false;
    if (!run) return;
    const r = run.relaxer;
    const t0 = clock.now();
    // 每次至少走一步（只要放行），再看时间够不够接着走。
    while (!r.done && r.step < allowed(run, clock.now())) {
      r.advance();
      run.steps++;
      if (clock.now() - t0 >= BUDGET) break;
    }
    run.spent += clock.now() - t0;
    if (r.done && run.store) {
      remember(run.store, r.result().cell);
      run.store = null;
    }
    flush();
    schedule();
  };

  return {
    cancel() {
      run = null;
      wanted = null;
    },
    handle(req) {
      // 转到显卡绘制后，不再保留整张布样的 CPU 几何缓冲。
      if ('kind' in req) kept = null;
      if (!('kind' in req)) {
        const res = renderSwatchRequest(req);
        post(res, [res.data.buffer]);
      } else if (req.kind === 'cell') {
        // 受力后的位置在这边记着，所以只复制、不转交。
        post(cellRequest(req), []);
      } else if (req.kind === 'run') {
        wanted = null;
        post(start(req), []);
        schedule();
      } else {
        wanted = req.key;
        if (req.rest && run?.key === req.key) run.rest = true;
        flush();
        schedule();
      }
    },
  };
}
