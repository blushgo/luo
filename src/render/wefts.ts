import { Color } from 'three';
import { DIM, maxWeftRows } from '../core';
import type { Frame, LoomModel, WeftStream } from '../core';
import { PALETTE } from './palette';
import { TubeBatch } from './tubes';

const WEFT_RADIAL = 5;

export const rgb = (hex: number): [number, number, number] => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

/** 一池纬线管：地纬、通梭附加纬、挖梭附加纬各用一池。 */
export interface WeftPool {
  kind: WeftStream['kind'];
  batch: TubeBatch;
  used: number;
  /** 每条管当前是按哪一段纱（weftKey）上的色；NaN 还没上色。 */
  keyOf: Float64Array;
}

/** 附加纬沉在布背时混进去的灰色（线性空间）。 */
const BACK_TINT: [number, number, number] = rgb(0x6f6a60);

/** 卷布辊顶点之外的布，贴着辊面弯下去。原地改写 x、y、z。 */
export function bend(buf: Float32Array, o: number, zr: number): void {
  const z = buf[o + 2] as number;
  if (z >= zr) return;
  const R = DIM.rollerRadius;
  const a = (zr - z) / R;
  const rad = R + (buf[o + 1] as number);
  buf[o + 1] = -R + rad * Math.cos(a);
  buf[o + 2] = zr - rad * Math.sin(a);
}

export function createWeftPools(model: LoomModel): WeftPool[] {
  const pools: WeftPool[] = [];
  const weftPts = model.weftX.length + 1;
  const probe = maxWeftRows(model) + 2;
  const reps = Math.ceil(probe / model.period) + 1;
  const segments = model.segs.flat();
  for (const kind of ['ground', 'through', 'patch'] as const) {
    const segs = segments.filter((g) => model.streams[g.stream]?.kind === kind);
    if (segs.length === 0) continue;
    const lines =
      kind === 'ground' ? probe + 2 : segs.length * reps + model.maxSegs + model.shuttles.length;
    const points = kind === 'patch' ? Math.max(...segs.map((g) => g.i1 - g.i0 + 2)) : weftPts;
    const batch = new TubeBatch(
      Array.from({ length: lines }, () => ({
        points,
        radius: DIM.rWeft,
        color: rgb(PALETTE.wefts.plain),
        // 附加纬画成扁带：金线表示片金，彩纬也压扁一点，俯视时更显眼。
        ...(kind === 'through' ? { flat: [0.45, 2.1] as [number, number] } : {}),
        ...(kind === 'patch' ? { flat: [0.6, 1.9] as [number, number] } : {}),
      })),
      WEFT_RADIAL,
      [0, 1, 0],
    );
    pools.push({ kind, batch, used: 0, keyOf: new Float64Array(lines).fill(NaN) });
  }
  return pools;
}

/**
 * 给一条纬线管上色。附加纬在布背的那几段（经线压在它上面）调暗，
 * 俯视时浮在布面的金线、彩纬才显得出花纹。
 */
function colorWeft(model: LoomModel, pool: WeftPool, line: number, frame: Frame, i: number): void {
  const st = frame.weftStream[i] as number;
  const base = rgb(PALETTE.wefts[model.streams[st]?.color ?? 'plain']);
  if (pool.kind === 'ground') {
    pool.batch.setColor(line, base);
    return;
  }
  const row = frame.weftRow[i] as number;
  const r = ((row % model.period) + model.period) % model.period;
  const g = model.segs[r]?.[(frame.weftKey[i] as number) - row * model.maxSegs];
  const wave = model.weftWave[r];
  if (!g || !wave) {
    pool.batch.setColor(line, base);
    return;
  }
  const k = 0.5;
  const back: [number, number, number] = [
    base[0] * (1 - k) + BACK_TINT[0] * k,
    base[1] * (1 - k) + BACK_TINT[1] * k,
    base[2] * (1 - k) + BACK_TINT[2] * k,
  ];
  const m = g.i1 - g.i0 + 1;
  pool.batch.setColor(line, base, (p) => {
    const t = Math.min(Math.max(p - 1, 0), m - 1);
    const xi = g.dir > 0 ? g.i0 + t : g.i1 - t;
    return (wave[xi] as number) > 0 ? base : back;
  });
}

export function updateWefts(
  pools: WeftPool[],
  model: LoomModel,
  frame: Frame,
  scratch: Float32Array,
): void {
  const zr = model.z.roller;
  // 纬线：按纱的种类分进各池，管的颜色跟着纱走。
  for (const pool of pools) pool.used = 0;
  for (let i = 0; i < frame.weftCount; i++) {
    const st = frame.weftStream[i] as number;
    const stream = model.streams[st];
    const pool = pools.find((p) => p.kind === stream?.kind);
    if (!pool || !stream) continue;
    const line = pool.used++;
    if (line >= pool.keyOf.length) throw new RangeError('纬线池容量不足');
    const key = frame.weftKey[i] as number;
    if (pool.kind === 'ground' ? Number.isNaN(pool.keyOf[line]) : pool.keyOf[line] !== key) {
      colorWeft(model, pool, line, frame, i);
      pool.keyOf[line] = key;
    }
    const src = frame.wefts[i] as Float32Array;
    const count = frame.weftPoints[i] as number;
    if ((src[5] as number) < zr || (src[2] as number) < zr) {
      scratch.set(src.subarray(0, count * 3));
      for (let k = 0; k < count; k++) bend(scratch, k * 3, zr);
      pool.batch.setLine(line, scratch, count);
    } else {
      pool.batch.setLine(line, src, count);
    }
  }
  // 每池的有效管从 0 开始紧排，闲置尾部不改写也不参与绘制和点选。
  for (const pool of pools) pool.batch.commit(pool.used);
}
