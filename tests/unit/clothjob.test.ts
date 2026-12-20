import { describe, expect, it } from 'vitest';
import { RELAX_DEFAULTS } from '../../src/core';
import type { ClothCell, WeaveId } from '../../src/core';
import { cellPositions } from '../../src/render/clothmesh';
import {
  MIN_FRAMES,
  STEP_MS,
  cellRequest,
  createJobServer,
  renderSwatchRequest,
} from '../../src/render/swatchjob';
import type {
  CellResponse,
  FrameResponse,
  JobRequest,
  JobResponse,
  RunRequest,
  SwatchRequest,
  TensionLevels,
} from '../../src/render/swatchjob';

const TH = 1.7;
const STEPS = RELAX_DEFAULTS.iterations;
/** 没人来拿中途的帧时，最多走到这一步。 */
const CHUNK = Math.ceil(STEPS / (MIN_FRAMES + 1));

/**
 * 一个后台任务的收发，配一只假的钟：时间只在 pass 里往前走，到点的定时器按先后执行。
 * cost 不为 0 时，每看一次钟时间就过去这么多毫秒（装作算得慢）。
 */
function bench(cost = 0): {
  out: JobResponse[];
  cancel(): void;
  send(req: JobRequest): void;
  pass(ms: number): void;
  cells(): CellResponse[];
  frames(): FrameResponse[];
} {
  let now = 0;
  let order = 0;
  const timers: { at: number; order: number; fn: () => void }[] = [];
  const out: JobResponse[] = [];
  const server = createJobServer((res) => out.push(res), {
    now: () => (now += cost),
    later: (fn, ms) => timers.push({ at: now + ms, order: order++, fn }),
  });
  return {
    out,
    cancel: () => server.cancel(),
    send: (req) => server.handle(req),
    pass(ms) {
      const until = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at || a.order - b.order);
        const next = timers[0];
        if (!next || next.at > until) break;
        timers.shift();
        now = Math.max(now, next.at);
        next.fn();
      }
      now = until;
    },
    cells: () => out.filter((r): r is CellResponse => 'kind' in r && r.kind === 'cell'),
    frames: () => out.filter((r): r is FrameResponse => 'kind' in r && r.kind === 'frame'),
  };
}

function run(
  weave: WeaveId,
  key: string,
  tension: TensionLevels = { warp: 0, weft: 0 },
  more: Partial<RunRequest> = {},
): RunRequest {
  return {
    kind: 'run',
    key,
    weave,
    motif: null,
    scale: 1,
    thickness: TH,
    tension,
    from: null,
    replay: false,
    ...more,
  };
}

function batch(weave: WeaveId, tension: TensionLevels, relax = true): ClothCell {
  return cellRequest({
    kind: 'cell',
    key: 'batch',
    weave,
    motif: null,
    scale: 1,
    thickness: TH,
    relax,
    tension,
  }).cell;
}

/** 一帧一帧要到走完：每要一次过 gap 毫秒。返回各帧。 */
function drain(b: ReturnType<typeof bench>, key: string, gap = STEP_MS): FrameResponse[] {
  const from = b.frames().length;
  for (let i = 0; i < 400; i++) {
    b.send({ kind: 'frame', key });
    b.pass(gap);
    if (b.frames().at(-1)?.done) break;
  }
  return b.frames().slice(from);
}

const flat = (cell: ClothCell): number[] => Array.from(cellPositions(cell));

describe('后台任务：一步一步收紧', () => {
  it('显卡降级时中止收紧，不再交付已排队的旧帧', () => {
    const b = bench();
    b.send(run('gauze', 'cancel', undefined, { replay: true }));
    expect(b.cells()[0]?.live).toBe(true);
    b.send({ kind: 'frame', key: 'cancel' });
    b.cancel();
    b.pass(5000);
    expect(b.frames()).toHaveLength(0);
  });

  it('开始一轮：马上回开头的位置（理想走法），标明后面还有', () => {
    const b = bench();
    b.send(run('gauze', 'a', { warp: 1, weft: 1 }));
    expect(b.out.length).toBe(1);
    const first = b.cells()[0] as CellResponse;
    expect(first.key).toBe('a');
    expect(first.live).toBe(true);
    const ideal = flat(batch('gauze', { warp: 0, weft: 0 }, false));
    flat(first.cell).forEach((v, i) => expect(v).toBeCloseTo(ideal[i] as number, 6));
  });

  it('没人来要，就不发帧；也不一口气算到头：等着把中途的几帧拿走', () => {
    const b = bench();
    b.send(run('gauze', 'a', { warp: 1, weft: -1 }));
    b.pass(10_000);
    expect(b.frames().length).toBe(0);
    // 过了这么久才来要：只走到第一段的末尾，没有走完。
    b.send({ kind: 'frame', key: 'a' });
    b.pass(0);
    const got = b.frames();
    expect(got.length).toBe(1);
    expect(got[0]?.step).toBe(CHUNK);
    expect(got[0]?.done).toBe(false);
    // 之后每拿走一帧，放行一段；中途至少 MIN_FRAMES 帧，再加走完的一帧。
    const rest = drain(b, 'a', 10_000);
    expect(rest.map((f) => f.step)).toEqual(
      Array.from({ length: MIN_FRAMES }, (_, i) => Math.min(STEPS, CHUNK * (i + 2))),
    );
    expect(rest.at(-1)?.done).toBe(true);
    expect(rest.slice(0, -1).every((f) => !f.done)).toBe(true);
  });

  it('按时间放慢：每一步至少隔 STEP_MS，一帧一帧要时步数跟着时间走，大约一秒走完', () => {
    const b = bench();
    b.send(run('hengluo3', 'a', { warp: -1, weft: 1 }));
    b.pass(STEP_MS * 5 + 1);
    b.send({ kind: 'frame', key: 'a' });
    b.pass(0);
    expect(b.frames()[0]?.step).toBe(6);
    const rest = drain(b, 'a');
    const steps = [6, ...rest.map((f) => f.step)];
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1] as number);
    expect(steps.at(-1)).toBe(STEPS);
    // 一帧走一步（开头那一帧之前已经走了几步）。
    expect(rest.length).toBe(STEPS - 6);
    expect(rest.at(-1)?.done).toBe(true);
  });

  it('要帧时还没有新的一步：等算出来再回，只回一次', () => {
    const b = bench();
    b.send(run('gauze', 'a', { warp: 2, weft: 0 }));
    b.send({ kind: 'frame', key: 'a' });
    b.pass(0);
    expect(b.frames().map((f) => f.step)).toEqual([1]);
    b.send({ kind: 'frame', key: 'a' });
    expect(b.frames().length).toBe(1);
    b.pass(STEP_MS - 1);
    expect(b.frames().length).toBe(1);
    b.pass(1);
    expect(b.frames().map((f) => f.step)).toEqual([1, 2]);
    b.pass(STEP_MS * 10);
    expect(b.frames().length).toBe(2);
  });

  it('走完这一轮，位置与一口气算完的逐位相同；每一帧的位置都是有限数、长度不变', () => {
    const b = bench();
    const tension = { warp: 2, weft: -3 };
    b.send(run('sijing', 'a', tension));
    const frames = drain(b, 'a');
    const want = flat(batch('sijing', tension));
    for (const f of frames) {
      expect(f.key).toBe('a');
      expect(f.positions.length).toBe(want.length);
      for (const v of f.positions) expect(Number.isFinite(v)).toBe(true);
    }
    expect(Array.from((frames.at(-1) as FrameResponse).positions)).toEqual(want);
  });

  it('算过的再要：直接给结果，不再一步步走；要求重走（replay）才从理想走法再来', () => {
    const b = bench();
    const tension = { warp: -2, weft: 2 };
    b.send(run('zhiluo', 'a', tension));
    const end = drain(b, 'a').at(-1) as FrameResponse;
    b.send(run('zhiluo', 'b', tension));
    const again = b.cells().at(-1) as CellResponse;
    expect(again.key).toBe('b');
    expect(again.live).toBe(false);
    expect(flat(again.cell)).toEqual(Array.from(end.positions));
    // 给了结果就没有后面的帧了。
    b.send({ kind: 'frame', key: 'b' });
    b.pass(5_000);
    expect(b.frames().at(-1)).toBe(end);

    b.send(run('zhiluo', 'c', tension, { replay: true }));
    const replayed = b.cells().at(-1) as CellResponse;
    expect(replayed.live).toBe(true);
    const ideal = flat(batch('zhiluo', tension, false));
    flat(replayed.cell).forEach((v, i) => expect(v).toBeCloseTo(ideal[i] as number, 6));
    expect(Array.from((drain(b, 'c').at(-1) as FrameResponse).positions)).toEqual(
      Array.from(end.positions),
    );
  });

  it('换了松紧接着走：从现在的位置出发，走完一轮停在新的地方；这样得到的结果不记下来', () => {
    const b = bench();
    const even = { warp: 0, weft: 0 };
    const tight = { warp: 4, weft: -4 };
    b.send(run('sanjing', 'a', even));
    const settled = drain(b, 'a').at(-1) as FrameResponse;
    b.send(run('sanjing', 'b', tight, { from: even }));
    const onward = b.cells().at(-1) as CellResponse;
    expect(onward.live).toBe(true);
    // 开头就是刚才停下来的位置，不是理想走法。
    expect(flat(onward.cell)).toEqual(Array.from(settled.positions));
    const frames = drain(b, 'b');
    expect(frames.length).toBeGreaterThan(MIN_FRAMES);
    const end = frames.at(-1) as FrameResponse;
    expect(end.done).toBe(true);
    const direct = flat(batch('sanjing', tight));
    let max = 0;
    let moved = 0;
    end.positions.forEach((v, i) => {
      max = Math.max(max, Math.abs(v - (direct[i] as number)));
      moved = Math.max(moved, Math.abs(v - (settled.positions[i] as number)));
    });
    expect(moved).toBeGreaterThan(0.02);
    expect(max).toBeLessThan(0.05);
    // 接着走到一半又换：还是从当时的位置出发。
    b.send(run('sanjing', 'c', even, { from: tight }));
    b.send({ kind: 'frame', key: 'c' });
    b.pass(STEP_MS * 3);
    const mid = b.frames().at(-1) as FrameResponse;
    expect(mid.done).toBe(false);
    b.send(run('sanjing', 'd', { warp: -4, weft: 4 }, { from: even }));
    expect(flat((b.cells().at(-1) as CellResponse).cell)).not.toEqual(Array.from(end.positions));
    expect((drain(b, 'd').at(-1) as FrameResponse).done).toBe(true);
  });

  it('接着走，但手头已经不是这块布：有先前那组松紧的结果就从它出发，没有就从理想走法出发', () => {
    const b = bench();
    const even = { warp: 0, weft: 0 };
    b.send(run('gauze', 'a', even));
    const settled = drain(b, 'a').at(-1) as FrameResponse;
    // 中间去算了别的布。
    b.send(run('hengluo3', 'x', even));
    drain(b, 'x');
    b.send(run('gauze', 'b', { warp: 3, weft: 0 }, { from: even }));
    const onward = b.cells().at(-1) as CellResponse;
    expect(onward.live).toBe(true);
    expect(flat(onward.cell)).toEqual(Array.from(settled.positions));
    drain(b, 'b');
    // 这一组（松 3 档）从没算过，手头又换成了别的布：只好从理想走法出发。
    b.send(run('hengluo3', 'y', even));
    b.send(run('gauze', 'c', { warp: 1, weft: 1 }, { from: { warp: -3, weft: -3 } }));
    const fresh = b.cells().at(-1) as CellResponse;
    expect(fresh.live).toBe(true);
    const ideal = flat(batch('gauze', even, false));
    flat(fresh.cell).forEach((v, i) => expect(v).toBeCloseTo(ideal[i] as number, 6));
  });

  it('新的一轮顶掉旧的：再要旧的那一轮的帧，没有回信', () => {
    const b = bench();
    b.send(run('gauze', 'old', { warp: -1, weft: -1 }));
    b.send({ kind: 'frame', key: 'old' });
    b.send(run('hengluo3', 'new', { warp: -1, weft: -1 }));
    b.pass(STEP_MS * 4);
    expect(b.frames().length).toBe(0);
    b.send({ kind: 'frame', key: 'old' });
    b.pass(5_000);
    expect(b.frames().length).toBe(0);
    b.send({ kind: 'frame', key: 'new' });
    b.pass(0);
    expect(b.frames().map((f) => f.key)).toEqual(['new']);
  });

  it('主线程说画得慢（rest）：不再放慢、不再等着来拿，算完只回走完的那一帧，位置与一口气算完的相同', () => {
    const b = bench();
    const tension = { warp: 1, weft: 2 };
    b.send(run('hengluo3', 'a', tension));
    // 先正常拿了一帧，再说慢。
    b.send({ kind: 'frame', key: 'a' });
    b.pass(0);
    expect(b.frames().map((f) => f.step)).toEqual([1]);
    b.send({ kind: 'frame', key: 'a', rest: true });
    // 已经约好的下一步到点（至多 STEP_MS）之后，一口气算完。
    b.pass(STEP_MS);
    const got = b.frames();
    expect(got.length).toBe(2);
    expect(got[1]?.step).toBe(STEPS);
    expect(got[1]?.done).toBe(true);
    expect(Array.from((got[1] as FrameResponse).positions)).toEqual(
      flat(batch('hengluo3', tension)),
    );
    // 说的是别的一轮：不算数。
    b.send(run('gauze', 'b', { warp: 2, weft: 2 }));
    b.send({ kind: 'frame', key: 'a', rest: true });
    b.pass(STEP_MS * 3);
    expect(b.frames().length).toBe(2);
    b.send({ kind: 'frame', key: 'b' });
    b.pass(0);
    expect(b.frames().at(-1)?.done).toBe(false);
  });

  it('布大、算一步比放慢的节奏还慢：不等主线程来拿，自己算到头；来拿时有多少给多少', () => {
    // 每看一次钟过去 STEP_MS：算一步前后各看几次，一步就比节奏慢。
    const b = bench(STEP_MS);
    const tension = { warp: -3, weft: -1 };
    b.send(run('gauze', 'a', tension));
    b.pass(100_000);
    expect(b.frames().length).toBe(0);
    b.send({ kind: 'frame', key: 'a' });
    b.pass(100_000);
    const got = b.frames();
    expect(got.length).toBe(1);
    expect(got[0]?.step).toBe(STEPS);
    expect(got[0]?.done).toBe(true);
    expect(Array.from((got[0] as FrameResponse).positions)).toEqual(flat(batch('gauze', tension)));
  });

  it('别的请求照旧：只要位置的一次回完（理想走法、受力后），画像素的回一张图', () => {
    const b = bench();
    const cell = {
      kind: 'cell',
      key: 'k',
      weave: 'gauze',
      motif: null,
      scale: 1,
      thickness: TH,
      tension: { warp: 0, weft: 0 },
    } as const;
    b.send({ ...cell, relax: false });
    b.send({ ...cell, relax: true });
    const [ideal, relaxed] = b.cells() as [CellResponse, CellResponse];
    expect(ideal.live).toBe(false);
    expect(relaxed.live).toBe(false);
    expect(flat(relaxed.cell)).not.toEqual(flat(ideal.cell));
    const req: SwatchRequest = {
      id: 7,
      weave: 'gauze',
      motif: null,
      scale: 1,
      width: 4,
      length: 3,
      pxWidth: 40,
      pxHeight: 30,
      style: { scale: 10, thickness: 2.6, colors: 'natural', backing: 0x2a2622 },
    };
    b.send(req);
    const img = b.out.at(-1) as JobResponse;
    expect('kind' in img).toBe(false);
    if (!('kind' in img)) {
      expect(img.id).toBe(7);
      expect(img.data.length).toBe(40 * 30 * 4);
    }
    expect(b.frames().length).toBe(0);
  });
});

describe('后台任务：松紧', () => {
  it('只要位置：松紧不同结果不同，0 档与不给松紧时的设定值相同；理想走法不看松紧', () => {
    const even = batch('gauze', { warp: 0, weft: 0 });
    const tight = batch('gauze', { warp: 4, weft: -4 });
    expect(flat(tight)).not.toEqual(flat(even));
    expect(flat(batch('gauze', { warp: 0, weft: 0 }))).toEqual(flat(even));
    expect(flat(batch('gauze', { warp: 4, weft: -4 }, false))).toEqual(
      flat(batch('gauze', { warp: 0, weft: 0 }, false)),
    );
  });

  it('画像素：受力时松紧不同画出来不同，不给就是设定值；不受力时不看松紧', () => {
    const req: SwatchRequest = {
      id: 1,
      weave: 'hengluo3',
      motif: null,
      scale: 1,
      width: 6,
      length: 4.5,
      pxWidth: 120,
      pxHeight: 90,
      relax: true,
      style: { scale: 20, thickness: TH, colors: 'natural', backing: 0x56657a },
    };
    const even = Array.from(renderSwatchRequest(req).data);
    const tight = Array.from(renderSwatchRequest({ ...req, tension: { warp: 4, weft: -4 } }).data);
    expect(tight).not.toEqual(even);
    expect(Array.from(renderSwatchRequest({ ...req, tension: { warp: 0, weft: 0 } }).data)).toEqual(
      even,
    );
    const ideal = Array.from(renderSwatchRequest({ ...req, relax: false }).data);
    expect(
      Array.from(
        renderSwatchRequest({ ...req, relax: false, tension: { warp: 4, weft: -4 } }).data,
      ),
    ).toEqual(ideal);
    expect(ideal).not.toEqual(even);
  });
});
