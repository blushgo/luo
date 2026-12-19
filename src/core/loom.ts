import { DIM } from './dims';
import { mod, smooth } from './math';
import { cellAt, endRadius, liftAt, slotsOf, suppAt, validateWeave } from './pattern';
import type {
  EndModel,
  HealdKind,
  HealdWire,
  LoomModel,
  LoopModel,
  Shaft,
  Transition,
  WeaveDef,
  WeftColor,
  WeftSeg,
  WeftStream,
} from './types';

/** 同一种综里，动作不同的经线超过这个数，就不再分片，改为每根综丝独立提升。 */
const MAX_SHAFTS_PER_KIND = 2;

/**
 * 根据组织数据搭出织机。
 *
 * 综片是推导出来的：把"每一梭动作完全相同"的经线归到同一片综上。
 * 所以二经绞纱得到一片绞综、一片地综、一片后综；四经绞罗多出乙组绞综；
 * 花罗的绞经各走各的，同一排综丝就不再连成一片。
 *
 * @throws 组织数据在织造上不成立时（见 `validateWeave`）
 */
export function buildLoom(weave: WeaveDef): LoomModel {
  const problems = validateWeave(weave);
  if (problems.length) {
    throw new Error(`组织 ${weave.id} 的数据有问题：\n${problems.join('\n')}`);
  }
  const period = weave.picks.length;
  const rows = Array.from({ length: period }, (_, r) => r);
  const nEnds = weave.ends.length;
  /** 每梭每根经线是否提起：综片分配、布面高度和纬线屈曲都从它来。 */
  const lift = rows.map((r) => weave.ends.map((_, i) => liftAt(weave, r, i)));

  // —— 综片分配 ——
  type Want = { kind: HealdKind; end: number; x: number; key: string };
  const wants: Want[] = [];
  weave.ends.forEach((e, i) => {
    const g = weave.groups[e.group];
    if (!g) throw new Error('unreachable');
    const cells = rows.map((r) => cellAt(weave, r, e.group));
    const up = rows.map((r) => (lift[r] as boolean[])[i] === true);
    if (e.kind === 'ground') {
      wants.push({
        kind: 'ground',
        end: i,
        x: e.x,
        key: up.map((u) => (u ? 1 : 0)).join(''),
      });
      return;
    }
    const slots = slotsOf(weave, e.group);
    wants.push({
      kind: 'back',
      end: i,
      x: e.x,
      key: cells.map((c, r) => (up[r] && c.pos === 0 ? 1 : 0)).join(''),
    });
    const side = (pos: -1 | 1) =>
      cells.map((c, r) => (c.pos === pos ? (up[r] ? 2 : 1) : 0)).join('');
    if (g.wrapLeft.length) wants.push({ kind: 'doupA', end: i, x: slots[0], key: side(-1) });
    if (g.wrapRight.length) wants.push({ kind: 'doupB', end: i, x: slots[2], key: side(1) });
  });

  const shafts: Shaft[] = [];
  const wires: HealdWire[] = [];
  let z: number = DIM.zFirstHeald;
  let lastKind: HealdKind | null = null;
  for (const kind of ['doupA', 'doupB', 'ground', 'back'] as const) {
    const mine = wants.filter((w) => w.kind === kind);
    if (mine.length === 0) continue;
    const keys = [...new Set(mine.map((w) => w.key))];
    const individual = keys.length > MAX_SHAFTS_PER_KIND;
    const classes = individual ? [mine] : keys.map((k) => mine.filter((w) => w.key === k));
    for (const members of classes) {
      if (lastKind !== null) {
        const fromDoup = lastKind === 'doupA' || lastKind === 'doupB';
        const toDoup = kind === 'doupA' || kind === 'doupB';
        z += fromDoup ? (toDoup ? DIM.doupPlanePitch : DIM.doupToGround) : DIM.planePitch;
      }
      lastKind = kind;
      const shaft: Shaft = { kind, z, wires: [], individual };
      for (const w of members) {
        shaft.wires.push(wires.length);
        wires.push({ kind, end: w.end, shaft: shafts.length, x: w.x, z });
      }
      shafts.push(shaft);
    }
  }
  const zBackBeam = z + DIM.backToBeam;
  const zEaser = zBackBeam + DIM.beamToEaser;

  // —— 每根经线的采样方案 ——
  const zStart = -(weave.clothLength + DIM.rollerWrap);
  const nFront = Math.round((DIM.gapTwist - zStart) / DIM.dz) + 1;
  const groundBeam: [number, number] = [DIM.groundBeamDy, zBackBeam + DIM.groundBeamDz];
  const doupBeam: [number, number] = [DIM.doupBeamDy, zEaser + DIM.doupBeamDz];
  const wireOf = (end: number, kind: HealdKind) =>
    wires.findIndex((w) => w.end === end && w.kind === kind);
  const ends: EndModel[] = weave.ends.map((e, i) => {
    const zs: number[] = [];
    for (let k = 0; k < nFront; k++) zs.push(zStart + k * DIM.dz);
    const isDoup = e.kind === 'doup';
    const wireEye = wireOf(i, isDoup ? 'back' : 'ground');
    const wireA = isDoup ? wireOf(i, 'doupA') : -1;
    const wireB = isDoup ? wireOf(i, 'doupB') : -1;
    const zA = wireA >= 0 ? (wires[wireA] as HealdWire).z : NaN;
    const zB = wireB >= 0 ? (wires[wireB] as HealdWire).z : NaN;
    const zEye = (wires[wireEye] as HealdWire).z;
    let stationA = -1;
    let stationB = -1;
    if (wireA >= 0) {
      stationA = zs.length;
      zs.push(zA, zA + DIM.vDrop, zA + DIM.vBack);
    }
    if (wireB >= 0) {
      stationB = zs.length;
      zs.push(zB, zB + DIM.vDrop, zB + DIM.vBack);
    }
    const stationEye = zs.length;
    zs.push(zEye, isDoup ? zEaser : zBackBeam, isDoup ? doupBeam[1] : groundBeam[1]);
    return {
      kind: e.kind,
      group: e.group,
      x: e.x,
      radius: endRadius(e),
      plain: e.plain === true,
      slots: isDoup ? slotsOf(weave, e.group) : [e.x, e.x, e.x],
      stationZ: Float32Array.from(zs),
      zEye,
      wireEye,
      zA,
      zB,
      wireA,
      wireB,
      stationA,
      stationB,
      stationEye,
    };
  });

  const loops: LoopModel[] = [];
  ends.forEach((e, i) => {
    // 线环途中可能经过的地经：在绞综与绞经最远位置之间的那些。
    const between = (lo: number, hi: number) =>
      ends.flatMap((g, gi) => (g.kind === 'ground' && g.x > lo && g.x < hi ? [gi] : []));
    if (e.wireA >= 0) {
      loops.push({ end: i, side: -1, wire: e.wireA, under: between(e.slots[0], e.slots[2]) });
    }
    if (e.wireB >= 0) {
      loops.push({
        end: i,
        side: 1,
        wire: e.wireB,
        under: between(e.slots[0], e.slots[2]).reverse(),
      });
    }
  });

  // —— 布面：每两梭之间每根经线怎么走 ——
  const xAt = (r: number, i: number): number => {
    const e = ends[i] as EndModel;
    return e.kind === 'ground' ? e.x : (e.slots[cellAt(weave, r, e.group).pos + 1] as number);
  };
  const yAt = (r: number, i: number): number => {
    const e = ends[i] as EndModel;
    const up = (lift[mod(r, period)] as boolean[])[i] === true;
    if (e.kind === 'ground') return up ? DIM.hGround : -DIM.hGround;
    const h = e.plain ? DIM.hGround : DIM.hDoup;
    return up ? h : -h;
  };
  const trans: Transition[][] = rows.map((r) => {
    const sweeps: [number, number][] = [];
    for (let i = 0; i < nEnds; i++) {
      if ((ends[i] as EndModel).kind !== 'doup') continue;
      const a = xAt(r, i);
      const b = xAt(r + 1, i);
      if (a !== b) sweeps.push([Math.min(a, b), Math.max(a, b)]);
    }
    return ends.map((e, i): Transition => {
      const x0 = xAt(r, i);
      const x1 = xAt(r + 1, i);
      const crossed = e.kind === 'ground' && sweeps.some(([lo, hi]) => lo < e.x && e.x < hi);
      return { x0, x1, y0: yAt(r, i), y1: yAt(r + 1, i), mid: x0 !== x1 ? 1 : crossed ? 2 : 0 };
    });
  });
  const gapBefore = rows.map((r) => {
    const prev = trans[(r - 1 + period) % period] as Transition[];
    return prev.some((t) => t.mid !== 0) ? DIM.gapTwist : DIM.gapPlain;
  });
  const twistRow = rows.map((r) =>
    (trans[(r - 1 + period) % period] as Transition[]).some((t) => t.mid === 1),
  );
  const cum: number[] = [0];
  for (let r = 1; r < period; r++) cum.push((cum[r - 1] as number) + (gapBefore[r] as number));
  const periodLength = (cum[period - 1] as number) + (gapBefore[0] as number);

  // —— 纬线 ——
  let xMin = Infinity;
  let xMax = -Infinity;
  for (const e of ends) {
    xMin = Math.min(xMin, e.slots[0]);
    xMax = Math.max(xMax, e.slots[2]);
  }
  const nWeft = Math.ceil((xMax - xMin + 2 * DIM.weftMargin) / DIM.weftDx) + 1;
  const weftX = new Float32Array(nWeft);
  for (let i = 0; i < nWeft; i++) {
    weftX[i] = xMin - DIM.weftMargin + ((xMax - xMin + 2 * DIM.weftMargin) * i) / (nWeft - 1);
  }
  const weftWave = rows.map((r) => {
    const pts: [number, number][] = ends.map((_, i) => [
      xAt(r, i),
      yAt(r, i) > 0 ? -DIM.weftWave : DIM.weftWave,
    ]);
    pts.sort((a, b) => a[0] - b[0]);
    pts.unshift([(pts[0] as [number, number])[0] - 0.2, 0]);
    pts.push([(pts[pts.length - 1] as [number, number])[0] + 0.2, 0]);
    const wave = new Float32Array(nWeft);
    let k = 0;
    for (let i = 0; i < nWeft; i++) {
      const x = weftX[i] as number;
      while (k < pts.length - 2 && x > (pts[k + 1] as [number, number])[0]) k++;
      const [xa, ya] = pts[k] as [number, number];
      const [xb, yb] = pts[k + 1] as [number, number];
      wave[i] = ya + (yb - ya) * smooth((x - xa) / (xb - xa));
    }
    return wave;
  });

  const weft = weftSegments(weave, weftX);

  // —— 筘齿：立在相邻两组之间 ——
  const dents: number[] = [];
  if (weave.beater === 'reed') {
    const extents = weave.groups
      .map((g) => {
        const xs = [
          ...g.grounds.map((id) => (ends[id] as EndModel).x),
          ...(ends[g.doup] as EndModel).slots,
        ];
        return [Math.min(...xs), Math.max(...xs)] as [number, number];
      })
      .sort((a, b) => a[0] - b[0]);
    const first = extents[0] as [number, number];
    const last = extents[extents.length - 1] as [number, number];
    let pad = 0.2;
    for (let i = 1; i < extents.length; i++) {
      const gap = (extents[i] as [number, number])[0] - (extents[i - 1] as [number, number])[1];
      pad = gap / 2;
      dents.push((extents[i - 1] as [number, number])[1] + gap / 2);
    }
    dents.unshift(first[0] - pad);
    dents.push(last[1] + pad);
  }

  return {
    weave,
    period,
    ends,
    wires,
    shafts,
    loops,
    nFront,
    gapBefore,
    cum,
    periodLength,
    twistRow,
    trans,
    weftX,
    weftWave,
    xMin,
    xMax,
    dents,
    zStart,
    groundBeam,
    doupBeam,
    z: {
      roller: -weave.clothLength,
      shuttle: DIM.zShuttle,
      beaterRest: DIM.zBeaterRest,
      backBeam: zBackBeam,
      easerRest: zEaser,
    },
    shuttleY: 0.5 * DIM.shedSlope * DIM.zShuttle,
    lift,
    ...weft,
  };
}

/**
 * 每梭的各段纬纱：属于哪种纱、占哪些采样点、往哪边投、和上一段怎么接。
 *
 * 地纬和通梭附加纬各有一把梭子，每投一梭换一次方向。
 * 挖梭附加纬每块花一段：如果最近的上一梭附加纬里有同色、横向重叠的一段，就接着它往回走，
 * 否则算新起的头。方向逐段推下去，必须在一个循环里闭合。
 */
function weftSegments(
  weave: WeaveDef,
  weftX: Float32Array,
): Pick<LoomModel, 'streams' | 'segs' | 'maxSegs' | 'shuttles' | 'prevOf' | 'nextOf'> {
  const period = weave.picks.length;
  const nx = weftX.length;
  const streams: WeftStream[] = [{ kind: 'ground', color: weave.weftColor ?? 'plain' }];
  const streamOf = (kind: WeftStream['kind'], color: WeftColor): number => {
    const i = streams.findIndex((s) => s.kind === kind && s.color === color);
    if (i >= 0) return i;
    streams.push({ kind, color });
    return streams.length - 1;
  };
  type Raw = { stream: number; i0: number; i1: number };
  const raw: Raw[][] = [];
  for (let r = 0; r < period; r++) {
    const sp = suppAt(weave, r);
    if (!sp) raw.push([{ stream: 0, i0: 0, i1: nx - 1 }]);
    else if (sp.mode === 'through')
      raw.push([{ stream: streamOf('through', sp.color), i0: 0, i1: nx - 1 }]);
    else {
      raw.push(
        sp.spans.map((s) => {
          let i0 = 0;
          while (i0 < nx - 1 && (weftX[i0] as number) < s.x0) i0++;
          let i1 = nx - 1;
          while (i1 > i0 && (weftX[i1] as number) > s.x1) i1--;
          return { stream: streamOf('patch', s.color), i0, i1 };
        }),
      );
    }
  }
  const has = (r: number, s: number) => (raw[mod(r, period)] as Raw[]).some((g) => g.stream === s);
  const scan = (s: number, step: 1 | -1) =>
    Array.from({ length: period }, (_, r) => {
      for (let d = 1; d <= period; d++) if (has(r + step * d, s)) return d;
      return 0;
    });
  const prevOf = streams.map((_, s) => scan(s, -1));
  const nextOf = streams.map((_, s) => scan(s, 1));

  // 每段接在哪一段后面：[几梭之前, 那一梭的第几段]；新起的头为 null。
  const link = (r: number, g: Raw): [number, number] | null => {
    const kind = (streams[g.stream] as WeftStream).kind;
    if (kind !== 'patch') {
      const back = (prevOf[g.stream] as number[])[r] as number;
      const row = raw[mod(r - back, period)] as Raw[];
      return [back, row.findIndex((h) => h.stream === g.stream)];
    }
    for (let back = 1; back < period; back++) {
      if (!suppAt(weave, r - back)) continue;
      const pr = mod(r - back, period);
      const row = raw[pr] as Raw[];
      // 一段只能接一段：上一梭里已经被左边的段接走的，就不再接。
      const taken = claimed[pr] as Set<number>;
      const k = row.findIndex(
        (h, i) => !taken.has(i) && h.stream === g.stream && h.i0 <= g.i1 && h.i1 >= g.i0,
      );
      if (k < 0) return null;
      taken.add(k);
      return [back, k];
    }
    return null;
  };
  const claimed = raw.map(() => new Set<number>());
  const links = raw.map((row, r) => row.map((g) => link(r, g)));
  // 推两个循环：第二遍的结果应当与第一遍相同，否则往返闭合不了。
  const dirs: (1 | -1)[][] = [];
  for (let t = 0; t < 2 * period; t++) {
    const r = t % period;
    dirs.push(
      (links[r] as ([number, number] | null)[]).map((l) => {
        if (!l || t - l[0] < 0) return 1;
        return (((dirs[t - l[0]] as (1 | -1)[])[l[1]] as number) > 0 ? -1 : 1) as 1 | -1;
      }),
    );
  }
  const dirOf = (r: number, k: number) => (dirs[r + period] as (1 | -1)[])[k] as 1 | -1;
  const segs: WeftSeg[][] = raw.map((row, r) =>
    row.map((g, k) => {
      const dir = dirOf(r, k);
      if ((dirs[r] as (1 | -1)[])[k] !== dir)
        throw new Error(`组织 ${weave.id} 第 ${r} 梭的纬纱往返在一个循环里闭合不了`);
      const l = (links[r] as ([number, number] | null)[])[k];
      if (!l) return { ...g, dir, back: 0, turn: dir > 0 ? g.i0 : g.i1 };
      // 回弯点在上一段的出口：上一段方向相反，出口和这一段的入口在同一侧。
      const pr = mod(r - l[0], period);
      const prev = (raw[pr] as Raw[])[l[1]] as Raw;
      return { ...g, dir, back: l[0], turn: dirOf(pr, l[1]) > 0 ? prev.i1 : prev.i0 };
    }),
  );
  return {
    streams,
    segs,
    maxSegs: Math.max(...segs.map((row) => row.length)),
    shuttles: streams.flatMap((s, i) => (s.kind === 'patch' ? [] : [i])),
    prevOf,
    nextOf,
  };
}
