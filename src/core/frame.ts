import { DIM, SLIDE_FRACTION } from './dims';
import { clamp01, lerp, mod, smooth } from './math';
import { cellAt } from './pattern';
import type {
  EndModel,
  Frame,
  HealdWire,
  LoomModel,
  LoomState,
  Pos,
  Transition,
  WeftSeg,
} from './types';

/*
 * 每根经线的中心线是 z 的单值函数，采样点的 z 固定（只有绞经末端跟着松经杆移动），
 * 每一帧只改写 x、y。这样阶段之间天然连续，也方便渲染层原地改写顶点。
 *
 * 最后织入的一梭记作第 j 梭，位于 z = zj。
 * - z ≤ zj：已织好的布，按组织数据逐梭生成（见 evalTransition）；
 * - z > zj：尚未锁定的部分，有三种"形态"，在阶段内两两混合：
 *     U  刚打完纬、梭口还开着：从第 j 梭直线拉向综眼；
 *     L  综平：紧贴第 j 梭之后，绞经压到下层、地经抬到上层，再直线拉向综眼。
 *        这样绞经无论横向怎么走，都确实在地经下方；
 *     C  梭口已开、绞口滑到织口：第 j → j+1 梭之间已是成品布的形状，
 *        从织口直线拉向综眼。
 *   绞转：L，线环把综区的绞经横向拽过去（或放回来）；
 *   开口：先把横向走位从 L 滑成 C（绞口滑到织口），再把高度从 L 抬成 C；
 *   投纬、打纬：C；
 *   卷取并综平：U → L。
 */

const SIGMA = DIM.shedSlope;
const LOOP_CLEAR = DIM.rGround + DIM.rLoop + 0.012;
/** 线环折线每段再细分的份数。 */
export const LOOP_SUBDIV = 4;
/** 用打纬刀时，卷取阶段先抽刀、再综平；这是抽刀占的进度。 */
const SWORD_EXIT = 0.3;

type Variant = 0 | 1 | 2; // U, L, C
const U: Variant = 0;
const L: Variant = 1;
const C: Variant = 2;

/** 循环内第 0 梭到第 k 梭的累计距离（k 可为任意整数）。 */
export function rowOffset(model: LoomModel, k: number): number {
  const q = Math.floor(k / model.period);
  return q * model.periodLength + (model.cum[k - q * model.period] as number);
}

/** 第 k-1 梭与第 k 梭之间的纬距。 */
export function gapOf(model: LoomModel, k: number): number {
  return model.gapBefore[mod(k, model.period)] as number;
}

/** 为一台织机分配一帧所需的全部缓冲区。 */
export function createFrame(model: LoomModel): Frame {
  const maxWefts = maxWeftRows(model) * model.maxSegs + model.maxSegs + model.shuttles.length;
  const weftLen = (model.weftX.length + 1) * 3;
  const shuttles = model.shuttles.map(() => ({ x: 0, y: 0, z: 0, dir: 1 as 1 | -1 }));
  return {
    warps: model.ends.map((e) => new Float32Array(e.stationZ.length * 3)),
    weftCount: 0,
    wefts: Array.from({ length: maxWefts }, () => new Float32Array(weftLen)),
    weftRow: new Array<number>(maxWefts).fill(0),
    weftKey: new Array<number>(maxWefts).fill(0),
    weftStream: new Array<number>(maxWefts).fill(0),
    weftPoints: new Array<number>(maxWefts).fill(0),
    weftState: new Array<number>(maxWefts).fill(0),
    loops: model.loops.map((l) => new Float32Array(((l.under.length + 1) * LOOP_SUBDIV + 1) * 3)),
    wireY: new Float32Array(model.wires.length),
    beaterZ: model.z.beaterRest,
    beaterIn: 1,
    easerZ: model.z.easerRest,
    shuttle: shuttles[0] as Frame['shuttle'],
    shuttles,
    bobbins: new Float32Array(model.maxSegs * 4),
    bobbinStream: new Array<number>(model.maxSegs).fill(-1),
    advance: 0,
  };
}

/** 布面里最多同时有几梭纬线（从织口到采样起点）。 */
export function maxWeftRows(model: LoomModel): number {
  return Math.ceil(-model.zStart / DIM.gapPlain) + 3;
}

// —— 内部暂存，避免逐帧分配 ——
let ox = 0;
let oy = 0;
const knotsFree = new Float64Array(6);
const knotsHeld = new Float64Array(15);
let frontRow = new Int32Array(0);
let frontDz = new Float64Array(0);
let frontGap = new Float64Array(0);
const loopTmp = new Float64Array(64 * 2);

/** 贴着纬线走一小段之后再离开的缓动（d 为离开纬线的经向距离）。 */
function capEase(d: number): number {
  return smooth((d - DIM.cap) / (DIM.dive - DIM.cap));
}

/**
 * 布面上两梭之间的中心线。结果写入 ox、oy。
 * @param dz 距离前一梭的经向距离
 * @param gap 两梭的纬距
 */
function evalTransition(tr: Transition, dz: number, gap: number): void {
  if (tr.mid === 0) {
    ox = tr.x0;
    oy = tr.y0 + (tr.y1 - tr.y0) * smooth((dz - DIM.cap) / (gap - 2 * DIM.cap));
    return;
  }
  // 绞口：绞经先下压（地经先上抬），在中段横向换位，再回到下一梭的高度。
  const mid = tr.mid === 1 ? -DIM.dDoup : DIM.dGround;
  if (dz < DIM.dive) oy = tr.y0 + (mid - tr.y0) * capEase(dz);
  else if (dz > gap - DIM.dive) oy = tr.y1 + (mid - tr.y1) * capEase(gap - dz);
  else oy = mid;
  const s0 = DIM.dive + 0.01;
  ox = tr.x0 + (tr.x1 - tr.x0) * smooth((dz - s0) / (gap - 2 * s0));
}

/**
 * 布面上一根经线从第 r 梭走到第 r+1 梭途中、距第 r 梭 dz 处的中心线位置 [x, 高度]。
 * 与动画里布面那一段用的是同一条曲线；供布样（{@link buildSwatch}）使用。
 */
export function clothCenterline(tr: Transition, dz: number, gap: number): [number, number] {
  evalTransition(tr, dz, gap);
  return [ox, oy];
}

/** 这一帧里与具体经线无关的量。 */
interface Phase {
  n: number;
  j: number;
  zj: number;
  gapNext: number;
  takeup: boolean;
  /** 横向走位、高度分别从形态 V0 混到 V1 的权重。 */
  wx: number;
  wy: number;
  /** 综的提升量 0..1。 */
  lift: number;
  /** 绞转（线环拽绞经）的进度 0..1。 */
  twistP: number;
}

function resolvePhase(model: LoomModel, s: LoomState): Phase {
  const n = s.pick;
  const p = clamp01(s.progress);
  if (s.stage === 'takeup') {
    const sword = model.weave.beater === 'sword';
    const close = sword ? smooth((p - SWORD_EXIT) / (1 - SWORD_EXIT)) : smooth(p);
    const gapNext = gapOf(model, n + 1);
    return {
      n,
      j: n,
      zj: -gapNext * smooth(p),
      gapNext,
      takeup: true,
      wx: close,
      wy: close,
      lift: 1 - close,
      twistP: 1,
    };
  }
  const base = { n, j: n - 1, zj: -gapOf(model, n), gapNext: gapOf(model, n), takeup: false };
  if (s.stage === 'twist') return { ...base, wx: 0, wy: 0, lift: 0, twistP: smooth(p) };
  if (s.stage === 'shed') {
    const twisted = model.twistRow[mod(n, model.period)] === true;
    const slide = twisted ? smooth(p / SLIDE_FRACTION) : 1;
    const open = twisted ? smooth((p - SLIDE_FRACTION) / (1 - SLIDE_FRACTION)) : smooth(p);
    return { ...base, wx: slide, wy: open, lift: open, twistP: 1 };
  }
  return { ...base, wx: 1, wy: 1, lift: 1, twistP: 1 };
}

/**
 * 计算某一时刻的全部几何。纯函数：同样的 model 和 state 得到同样的结果。
 * @param out 可选的输出缓冲（由 {@link createFrame} 创建）；传入则原地改写并返回它。
 */
export function computeFrame(model: LoomModel, state: LoomState, out?: Frame): Frame {
  const frame = out ?? createFrame(model);
  const ph = resolvePhase(model, state);
  const { n, j, zj } = ph;
  const { weave, period, nFront } = model;
  const p = clamp01(state.progress);
  const zBackBeam = model.z.backBeam;

  // 已织好的布：每个前段采样点落在哪两梭之间。
  if (frontRow.length < nFront) {
    frontRow = new Int32Array(nFront);
    frontDz = new Float64Array(nFront);
    frontGap = new Float64Array(nFront);
  }
  const z0 = model.zStart;
  let nCloth = 0;
  {
    let kLow = j - 1;
    let gap = gapOf(model, j);
    let zLow = zj - gap;
    for (let i = nFront - 1; i >= 0; i--) {
      const z = z0 + i * DIM.dz;
      if (z > zj + 1e-9) continue;
      if (nCloth === 0) nCloth = i + 1;
      while (z < zLow) {
        gap = gapOf(model, kLow);
        kLow--;
        zLow -= gap;
      }
      frontRow[i] = mod(kLow, period);
      frontDz[i] = z - zLow;
      frontGap[i] = gap;
    }
  }

  const rj = mod(j, period);
  const transJ = model.trans[rj] as Transition[];
  const v0: Variant = ph.takeup ? U : L;
  const v1: Variant = ph.takeup ? L : C;

  // 一条尚未锁定的中心线在 z 处的位置（单一形态、单一综区折线）。
  let xj = 0;
  let yj = 0;
  let yLayer = 0;
  let trJ = transJ[0] as Transition;
  const evalVariant = (v: Variant, z: number, knots: Float64Array, nk: number): void => {
    let qx: number;
    let qy: number;
    let qz: number;
    if (v === U) {
      qx = xj;
      qy = yj;
      qz = zj;
    } else if (v === L) {
      qz = zj + DIM.dive;
      if (z <= qz) {
        ox = xj;
        oy = yj + (yLayer - yj) * capEase(z - zj);
        return;
      }
      qx = xj;
      qy = yLayer;
    } else {
      qz = zj + ph.gapNext;
      if (z <= qz) {
        evalTransition(trJ, z - zj, ph.gapNext);
        return;
      }
      qx = trJ.x1;
      qy = trJ.y1;
    }
    for (let k = 0; k < nk; k++) {
      const kx = knots[k * 3] as number;
      const ky = knots[k * 3 + 1] as number;
      const kz = knots[k * 3 + 2] as number;
      if (z <= kz) {
        const t = (z - qz) / (kz - qz);
        ox = qx + (kx - qx) * t;
        oy = qy + (ky - qy) * t;
        return;
      }
      qx = kx;
      qy = ky;
      qz = kz;
    }
    ox = qx;
    oy = qy;
  };
  let bx = 0;
  let by = 0;
  const evalBlend = (z: number, knots: Float64Array, nk: number): void => {
    if (ph.wx <= 0 && ph.wy <= 0) {
      evalVariant(v0, z, knots, nk);
      bx = ox;
      by = oy;
    } else if (ph.wx >= 1 && ph.wy >= 1) {
      evalVariant(v1, z, knots, nk);
      bx = ox;
      by = oy;
    } else {
      evalVariant(v0, z, knots, nk);
      const ax = ox;
      const ay = oy;
      evalVariant(v1, z, knots, nk);
      bx = lerp(ax, ox, ph.wx);
      by = lerp(ay, oy, ph.wy);
    }
  };

  let maxExtra = 0;
  const iLen0 = Math.round((-DIM.gapTwist - model.zStart) / DIM.dz);

  for (let ei = 0; ei < model.ends.length; ei++) {
    const e = model.ends[ei] as EndModel;
    const buf = frame.warps[ei] as Float32Array;
    const zs = e.stationZ;
    const ns = zs.length;
    const cellN = cellAt(weave, n, e.group);
    trJ = transJ[ei] as Transition;
    xj = trJ.x0;
    yj = trJ.y0;

    // 已织好的布。
    for (let i = 0; i < nCloth; i++) {
      const tr = (model.trans[frontRow[i] as number] as Transition[])[ei] as Transition;
      evalTransition(tr, frontDz[i] as number, frontGap[i] as number);
      buf[i * 3] = ox;
      buf[i * 3 + 1] = oy;
      buf[i * 3 + 2] = zs[i] as number;
    }

    const lifted = (model.lift[mod(n, period)] as boolean[])[ei] === true;
    if (e.kind === 'ground') {
      yLayer = DIM.dGround;
      const lift = lifted ? ph.lift : 0;
      const eyeY = SIGMA * e.zEye * lift;
      frame.wireY[e.wireEye] = eyeY;
      knotsFree[0] = e.x;
      knotsFree[1] = eyeY;
      knotsFree[2] = e.zEye;
      knotsFree[3] = e.x;
      knotsFree[4] = 0;
      knotsFree[5] = zBackBeam;
      for (let i = nCloth; i < ns - 1; i++) {
        const z = zs[i] as number;
        evalBlend(z, knotsFree, 2);
        buf[i * 3] = bx;
        buf[i * 3 + 1] = by;
        buf[i * 3 + 2] = z;
      }
      // 越过后梁，向下退到经轴。
      buf[ns * 3 - 3] = e.x;
      buf[ns * 3 - 2] = model.groundBeam[0];
      buf[ns * 3 - 1] = model.groundBeam[1];
      continue;
    }

    // —— 绞经 ——
    yLayer = -DIM.dDoup;
    const cur = cellN.pos;
    const prev: Pos = ph.takeup ? cur : cellAt(weave, n - 1, e.group).pos;
    // 哪一侧的线环在起作用，以及它拉住绞经的程度 0..1。
    let side: Pos = cur;
    let engage = cur !== 0 ? 1 : 0;
    if (prev !== cur) {
      const t = ph.twistP;
      if (prev === 0) {
        engage = t;
      } else if (cur === 0) {
        side = prev;
        engage = 1 - t;
      } else if (t < 0.5) {
        side = prev;
        engage = 1 - smooth(t * 2);
      } else {
        engage = smooth(t * 2 - 1);
      }
    }
    const up = lifted ? ph.lift : 0;
    const liftBack = cur === 0 ? up : 0;
    const liftSide = cur !== 0 ? up : 0;
    const home = e.slots[1];
    const eyeY = -DIM.restDrop + (SIGMA * e.zEye + DIM.restDrop) * liftBack;
    frame.wireY[e.wireEye] = eyeY;

    // 自由状态：直接拉向后综综眼。
    knotsFree[0] = home;
    knotsFree[1] = eyeY;
    knotsFree[2] = e.zEye;
    knotsFree[3] = home;
    knotsFree[4] = DIM.easerY;
    knotsFree[5] = model.z.easerRest;

    // 被线环拉住：先到绞综顶端，再下探，从地经下方穿回原位，然后才到后综。
    let held = false;
    if (side !== 0 && engage > 0) {
      held = true;
      const zc = side < 0 ? e.zA : e.zB;
      const sx = e.slots[side + 1] as number;
      knotsHeld[0] = sx;
      knotsHeld[1] = -DIM.restDrop + (SIGMA * zc + DIM.restDrop) * liftSide;
      knotsHeld[2] = zc;
      knotsHeld[3] = sx;
      knotsHeld[4] = -DIM.restDrop;
      knotsHeld[5] = zc + DIM.vDrop;
      knotsHeld[6] = home;
      knotsHeld[7] = -DIM.restDrop;
      knotsHeld[8] = zc + DIM.vBack;
      knotsHeld.set(knotsFree, 9);
    }
    // 绞综顶端高度：放松 → 拉住 → 提起。
    if (e.wireA >= 0) {
      const eg = side === -1 ? engage : 0;
      const lf = cur === -1 ? liftSide : 0;
      frame.wireY[e.wireA] =
        -DIM.restDrop - DIM.slack * (1 - eg) + (SIGMA * e.zA + DIM.restDrop) * lf;
    }
    if (e.wireB >= 0) {
      const eg = side === 1 ? engage : 0;
      const lf = cur === 1 ? liftSide : 0;
      frame.wireY[e.wireB] =
        -DIM.restDrop - DIM.slack * (1 - eg) + (SIGMA * e.zB + DIM.restDrop) * lf;
    }

    for (let i = nCloth; i < ns - 2; i++) {
      const z = zs[i] as number;
      if (!held) {
        evalBlend(z, knotsFree, 2);
      } else if (engage >= 1) {
        evalBlend(z, knotsHeld, 5);
      } else {
        evalBlend(z, knotsFree, 2);
        const fx = bx;
        const fy = by;
        evalBlend(z, knotsHeld, 5);
        bx = lerp(fx, bx, engage);
        by = lerp(fy, by, engage);
      }
      buf[i * 3] = bx;
      buf[i * 3 + 1] = by;
      buf[i * 3 + 2] = z;
    }

    // 路径比直线长出多少：决定松经杆前移多少。
    let len = 0;
    for (let i = iLen0; i < e.stationEye; i++) {
      const dx = (buf[i * 3 + 3] as number) - (buf[i * 3] as number);
      const dy = (buf[i * 3 + 4] as number) - (buf[i * 3 + 1] as number);
      const dz = (buf[i * 3 + 5] as number) - (buf[i * 3 + 2] as number);
      len += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    const extra = len - (e.zEye - (zs[iLen0] as number));
    if (extra > maxExtra) maxExtra = extra;
  }

  // 松经杆前移放线，绞经末端跟着它。
  const easerZ = model.z.easerRest - Math.min(DIM.easerMax, DIM.easerGain * maxExtra);
  frame.easerZ = easerZ;
  for (let ei = 0; ei < model.ends.length; ei++) {
    const e = model.ends[ei] as EndModel;
    if (e.kind !== 'doup') continue;
    const buf = frame.warps[ei] as Float32Array;
    const i = e.stationZ.length - 2;
    buf[i * 3] = e.slots[1];
    buf[i * 3 + 1] = DIM.easerY;
    buf[i * 3 + 2] = easerZ;
    // 越过松经杆，向下退到经轴。
    buf[i * 3 + 3] = e.slots[1];
    buf[i * 3 + 4] = model.doupBeam[0];
    buf[i * 3 + 5] = model.doupBeam[1];
  }

  computeLoops(model, frame);
  computeBeaterAndWeft(model, state, ph, p, frame);
  frame.advance = rowOffset(model, j) - zj;
  return frame;
}

/**
 * 线环：从绞综顶端出发，经途中每根地经的下方，到绞经所在位置。
 *
 * 折线的顶点个数固定：顶端、每根"可能要从下方绕过"的地经各一个拐点、绞经。
 * 绞经还没越过某根地经时，那根地经的拐点就收在绞经身上；这样跨帧一一对应，不会跳变。
 * 每段再等分成 LOOP_SUBDIV 小段，方便渲染成圆滑的管。
 */
function computeLoops(model: LoomModel, frame: Frame): void {
  const iFront = model.nFront - 1;
  for (let li = 0; li < model.loops.length; li++) {
    const lp = model.loops[li];
    if (!lp) continue;
    const e = model.ends[lp.end] as EndModel;
    const wire = model.wires[lp.wire] as HealdWire;
    const st = lp.side < 0 ? e.stationA : e.stationB;
    const warp = frame.warps[lp.end] as Float32Array;
    const tx = wire.x;
    const ty = frame.wireY[lp.wire] as number;
    const zc = wire.z;
    const dx = warp[st * 3] as number;
    const dy = warp[st * 3 + 1] as number;
    const dirX = lp.side < 0 ? 1 : -1; // 线环从绞综出发朝哪边伸
    let np = 0;
    loopTmp[0] = tx;
    loopTmp[1] = ty;
    np++;
    for (const gi of lp.under) {
      const g = model.ends[gi] as EndModel;
      if ((dx - g.x) * dirX <= 0) {
        // 绞经还没越过这根地经：拐点收在绞经处。
        loopTmp[np * 2] = dx;
        loopTmp[np * 2 + 1] = dy;
      } else {
        const gb = frame.warps[gi] as Float32Array;
        const zf = g.stationZ[iFront] as number;
        const yf = gb[iFront * 3 + 1] as number;
        const ye = gb[g.stationEye * 3 + 1] as number;
        const yg = yf + ((ye - yf) * (zc - zf)) / (g.zEye - zf);
        const yLine = ty + ((dy - ty) * (g.x - tx)) / (dx - tx);
        loopTmp[np * 2] = g.x;
        loopTmp[np * 2 + 1] = Math.min(yg - LOOP_CLEAR, yLine);
      }
      np++;
    }
    loopTmp[np * 2] = dx;
    loopTmp[np * 2 + 1] = dy;
    np++;

    const outBuf = frame.loops[li] as Float32Array;
    let o = 0;
    for (let i = 0; i + 1 < np; i++) {
      for (let k = 0; k < LOOP_SUBDIV; k++) {
        const t = k / LOOP_SUBDIV;
        outBuf[o++] = lerp(loopTmp[i * 2] as number, loopTmp[i * 2 + 2] as number, t);
        outBuf[o++] = lerp(loopTmp[i * 2 + 1] as number, loopTmp[i * 2 + 3] as number, t);
        outBuf[o++] = zc;
      }
    }
    outBuf[o] = dx;
    outBuf[o + 1] = dy;
    outBuf[o + 2] = zc;
  }
}

/** 筘（或打纬刀）、梭子和所有纬线。 */
function computeBeaterAndWeft(
  model: LoomModel,
  state: LoomState,
  ph: Phase,
  p: number,
  frame: Frame,
): void {
  const { n, j, zj } = ph;
  const sword = model.weave.beater === 'sword';
  const rest = sword ? DIM.zShuttle + 0.3 : model.z.beaterRest;

  // 筘 / 打纬刀。
  let beaterZ = rest;
  let beaterIn = sword ? 0 : 1;
  if (state.stage === 'beat') {
    if (sword) {
      beaterIn = smooth(p / 0.3);
      beaterZ = lerp(rest, DIM.beaterContact, smooth((p - 0.3) / 0.7));
    } else {
      beaterZ = lerp(rest, DIM.beaterContact, smooth(p));
    }
  } else if (state.stage === 'takeup') {
    if (sword) {
      beaterIn = 1 - smooth(p / SWORD_EXIT);
      beaterZ = lerp(DIM.beaterContact, rest, smooth((p - SWORD_EXIT) / (1 - SWORD_EXIT)));
    } else {
      beaterZ = lerp(DIM.beaterContact, rest, smooth(p / 0.6));
    }
  }
  frame.beaterZ = beaterZ;
  frame.beaterIn = beaterIn;

  const { weftX, period, segs, maxSegs } = model;
  const nx = weftX.length;
  const rn = mod(n, period);
  const segN = segs[rn] as WeftSeg[];
  const flying = state.stage === 'insert' || state.stage === 'beat';
  /** 第 n 梭的纱已经离开梭子（投纬、打纬、卷取）。 */
  const thrown = flying || state.stage === 'takeup';
  const sy = model.shuttleY;
  const zShuttle = model.z.shuttle;
  const zEnd = model.zStart;
  const offJ = rowOffset(model, j);
  /** 第 k 梭（k ≤ j）纬线所在的 z。 */
  const rowZ = (k: number): number => zj - (offJ - rowOffset(model, k));
  const exitX = (g: WeftSeg) => (g.dir > 0 ? weftX[g.i1] : weftX[g.i0]) as number;
  const keyOf = (row: number, seg: number) => row * maxSegs + seg;

  // 梭子：每种用梭子投的纬纱一把，每投一梭换一次方向；不投的时候停在上一梭的出口侧。
  // 第二把起的梭箱依次往外排。外面那把投梭时要从里面那把停的地方经过，
  // 所以有几把梭子时，不用的都放低搁在梭箱板上：轮到谁，开口时拿起来，投过去、打完纬，卷取时再放下。
  const multi = model.shuttles.length > 1;
  const lastRow: number[] = [];
  model.shuttles.forEach((s, q) => {
    const pose = frame.shuttles[q] as Frame['shuttle'];
    const boxL = model.xMin - DIM.boxOffset - q * DIM.boxStep;
    const boxR = model.xMax + DIM.boxOffset + q * DIM.boxStep;
    const gi = segN.findIndex((g) => g.stream === s);
    let last: number;
    if (gi >= 0 && thrown) {
      const g = segN[gi] as WeftSeg;
      const from = g.dir > 0 ? boxL : boxR;
      const to = g.dir > 0 ? boxR : boxL;
      pose.x = state.stage === 'insert' ? lerp(from, to, smooth(p)) : to;
      pose.dir = g.dir;
      last = n;
    } else {
      last = n - ((model.prevOf[s] as number[])[rn] as number);
      const g = (segs[mod(last, period)] as WeftSeg[]).find((h) => h.stream === s) as WeftSeg;
      pose.x = g.dir > 0 ? boxR : boxL;
      pose.dir = g.dir;
    }
    let lift = 1;
    if (multi) {
      if (gi < 0 || state.stage === 'twist') lift = 0;
      else if (state.stage === 'shed') lift = smooth(p);
      else if (state.stage === 'takeup') lift = 1 - smooth(p);
    }
    pose.y = sy - DIM.shuttleDrop * (1 - lift);
    pose.z = zShuttle;
    lastRow.push(last);
  });

  // 布里的纬线，从最新的一梭往卷布辊方向排。
  let count = 0;
  let zk = zj;
  const cap = frame.wefts.length - maxSegs - model.shuttles.length;
  for (let k = j; zk >= zEnd && count + maxSegs <= cap; k--) {
    const rk = mod(k, period);
    const offK = rowOffset(model, k);
    (segs[rk] as WeftSeg[]).forEach((g, gi) => {
      const zTurn = g.back > 0 ? zk - (offK - rowOffset(model, k - g.back)) : NaN;
      const buf = frame.wefts[count] as Float32Array;
      writeSeg(model, buf, rk, g, zk, Math.max(zTurn, zEnd));
      frame.weftRow[count] = k;
      frame.weftKey[count] = keyOf(k, gi);
      frame.weftStream[count] = g.stream;
      frame.weftPoints[count] = g.i1 - g.i0 + 2;
      frame.weftState[count] = 0;
      count++;
    });
    zk -= gapOf(model, k);
  }

  // 还没进布的纱：每把梭子里的纱都连着它上一梭的梭尾。
  // 这段"待投"的纱采样点全收在梭子处，只有回弯点连着布边；它与将要投的那一段同号。
  const pending = (q: number, tx: number, ty: number, tz: number): void => {
    const s = model.shuttles[q] as number;
    const last = lastRow[q] as number;
    const row = last + ((model.nextOf[s] as number[])[mod(last, period)] as number);
    const pose = frame.shuttles[q] as Frame['shuttle'];
    const buf = frame.wefts[count] as Float32Array;
    frame.weftRow[count] = row;
    frame.weftKey[count] = keyOf(
      row,
      (segs[mod(row, period)] as WeftSeg[]).findIndex((h) => h.stream === s),
    );
    frame.weftStream[count] = s;
    frame.weftPoints[count] = nx + 1;
    frame.weftState[count] = 2;
    count++;
    buf[0] = tx;
    buf[1] = ty;
    buf[2] = tz;
    for (let i = 1; i <= nx; i++) {
      buf[i * 3] = pose.x;
      buf[i * 3 + 1] = pose.y;
      buf[i * 3 + 2] = pose.z;
    }
  };

  frame.bobbins.fill(0);
  frame.bobbinStream.fill(-1);
  const tails: [number, number, number][] = [];
  if (flying) {
    const zw = state.stage === 'beat' ? Math.min(zShuttle, beaterZ - DIM.beaterContact) : zShuttle;
    const amp = 1 - zw / zShuttle;
    const yBase = (sy / zShuttle) * zw;
    const wave = model.weftWave[rn] as Float32Array;
    segN.forEach((g, gi) => {
      const buf = frame.wefts[count] as Float32Array;
      const m = g.i1 - g.i0 + 1;
      frame.weftRow[count] = n;
      frame.weftKey[count] = keyOf(n, gi);
      frame.weftStream[count] = g.stream;
      frame.weftPoints[count] = m + 1;
      frame.weftState[count] = 1;
      count++;
      const zTurn = g.back > 0 ? rowZ(n - g.back) : zj;
      const q = model.shuttles.indexOf(g.stream);
      // 纱头：梭子，或者挖梭的小纬管。小纬管从布边回弯处出发，一边升到梭口里一边横穿过去。
      let tx: number;
      let ty: number;
      let tz: number;
      let w = 1;
      if (q >= 0) {
        const pose = frame.shuttles[q] as Frame['shuttle'];
        tx = pose.x;
        ty = sy;
        tz = zShuttle;
      } else {
        const t = state.stage === 'insert' ? smooth(p) : 1;
        w = state.stage === 'insert' ? smooth(p / 0.35) : 1;
        tx = lerp(weftX[g.turn] as number, exitX(g), t);
        ty = lerp(0, sy, w);
        tz = lerp(zTurn, zShuttle, w);
        if (state.stage === 'insert') {
          const b = gi * 4;
          frame.bobbins[b] = tx;
          frame.bobbins[b + 1] = ty;
          frame.bobbins[b + 2] = tz;
          frame.bobbins[b + 3] = Math.min(1, p / 0.12, (1 - p) / 0.12);
          frame.bobbinStream[gi] = g.stream;
        }
      }
      buf[0] = weftX[g.turn] as number;
      buf[1] = 0;
      buf[2] = zTurn;
      for (let t = 0; t < m; t++) {
        const xi = g.dir > 0 ? g.i0 + t : g.i1 - t;
        const x = weftX[xi] as number;
        const laid = state.stage === 'beat' || (g.dir > 0 ? x <= tx : x >= tx);
        const o = (t + 1) * 3;
        if (laid) {
          buf[o] = x;
          buf[o + 1] = lerp(0, yBase + (wave[xi] as number) * amp, w);
          buf[o + 2] = lerp(zTurn, zw, w);
        } else {
          buf[o] = tx;
          buf[o + 1] = ty;
          buf[o + 2] = tz;
        }
      }
      // 新起的头没有回弯：回弯点贴着第一点，和织进布里以后一致。
      if (g.back === 0) {
        buf[0] = buf[3] as number;
        buf[1] = buf[4] as number;
        buf[2] = buf[5] as number;
      }
      if (q >= 0)
        tails[q] = [buf[m * 3] as number, buf[m * 3 + 1] as number, buf[m * 3 + 2] as number];
    });
  }
  model.shuttles.forEach((s, q) => {
    const tail = tails[q];
    if (tail) {
      pending(q, tail[0], tail[1], tail[2]);
      return;
    }
    const last = lastRow[q] as number;
    const g = (segs[mod(last, period)] as WeftSeg[]).find((h) => h.stream === s) as WeftSeg;
    pending(q, exitX(g), 0, rowZ(last));
  });
  frame.weftCount = count;
}

/**
 * 写入布面里的一段纬纱：第一个点是连着同一根纱上一段的布边回弯点
 * （新起的头没有回弯，这一点与第二点重合），其后从入口侧排到出口侧。
 */
function writeSeg(
  model: LoomModel,
  buf: Float32Array,
  r: number,
  g: WeftSeg,
  z: number,
  zTurn: number,
): void {
  const { weftX } = model;
  const wave = model.weftWave[r] as Float32Array;
  const m = g.i1 - g.i0 + 1;
  for (let t = 0; t < m; t++) {
    const xi = g.dir > 0 ? g.i0 + t : g.i1 - t;
    const o = (t + 1) * 3;
    buf[o] = weftX[xi] as number;
    buf[o + 1] = wave[xi] as number;
    buf[o + 2] = z;
  }
  if (Number.isNaN(zTurn)) {
    buf[0] = buf[3] as number;
    buf[1] = buf[4] as number;
    buf[2] = z;
  } else {
    buf[0] = weftX[g.turn] as number;
    buf[1] = 0;
    buf[2] = zTurn;
  }
}
