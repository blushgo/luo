import type { CellYarn, ClothCell } from '../core';
import { PALETTE } from './palette';

/**
 * 把布的一个循环单元（见 core/relax.ts）整理成显卡用的几张表。只做数组的整理，不碰 WebGL，可以单独测。
 *
 * 显卡上画的是“节点之间的一小段纱”：一段一个矩形，片元里求这一段圆柱在哪儿、多高（见 clothgl.ts）。
 * 节点的位置每一帧都可能变（纱在受力收紧），所以位置单独一张表，其余的（哪两个节点连成一段、
 * 每根纱多粗、什么颜色）只在换组织时整理一次。整块布是这个单元横竖平铺出来的，铺多少块由显卡按实例去画。
 */

/** 各张表都按这个宽度折行存成二维纹理。 */
export const TABLE_WIDTH = 1024;
/** 节点表：每个节点占几个纹素。 */
export const NODE_TEXELS = 2;
/** 纱线表：每根纱占几个纹素。 */
export const YARN_TEXELS = 3;
/** 纱的截面高与宽之比（整块布沿高度压扁这么多；与 swatch2d 的画法一致）。 */
export const FLAT = 0.6;

/** 纱沿哪个方向首尾相接（表里存的数）。 */
export const WRAP = { x: 0, z: 1, none: 2 } as const;
/** 纱怎么上色（表里存的数）：经线和地纬可以染色，附加纬保留自己的颜色。 */
export const TINT = { warp: 0, weft: 1, fixed: 2 } as const;

export interface ClothMesh {
  /** 循环单元的宽、长，横向几个绞组、纵向几梭。 */
  width: number;
  length: number;
  groups: number;
  picks: number;
  /** 节点间距的标称值（模型单位）。 */
  spacing: number;
  nodeCount: number;
  yarnCount: number;
  /** 各根纱的第一个节点、节点数、首尾相接的方向（{@link WRAP}）。 */
  yarnBase: Int32Array;
  yarnNodes: Int32Array;
  yarnWrap: Uint8Array;
  /**
   * 纱线表，每根纱 {@link YARN_TEXELS} 个纹素（每个 4 个数）：
   *   [半径, 竖向倍数, 横向倍数, 首尾相接的方向]
   *   [循环内的编号, 上色方式, 这根纱在一个循环里的长度（随位置变，见 packNodes）, 是否金线]
   *   [自己的颜色 r, g, b（0 到 255；可以染色的纱不用）, 0]
   */
  yarns: Float32Array;
}

/** 附加纬画成扁带（与 swatch2d 相同）：返回 [竖向倍数, 横向倍数]。 */
function ribbon(y: CellYarn): [number, number] {
  if (y.stream === 'through') return [0.45, 2.1];
  if (y.stream === 'patch') return [0.6, 1.9];
  return [1, 1];
}

/** 表按 {@link TABLE_WIDTH} 折行后要多少行；数组补到整行。 */
export function tableRows(texels: number): number {
  return Math.max(1, Math.ceil(texels / TABLE_WIDTH));
}

function table(texels: number): Float32Array {
  return new Float32Array(tableRows(texels) * TABLE_WIDTH * 4);
}

/** 整理一个循环单元里不随位置变的部分。 */
export function buildMesh(cell: ClothCell): ClothMesh {
  const yarnCount = cell.yarns.length;
  const yarnBase = new Int32Array(yarnCount);
  const yarnNodes = new Int32Array(yarnCount);
  const yarnWrap = new Uint8Array(yarnCount);
  const yarns = table(yarnCount * YARN_TEXELS);
  let at = 0;
  cell.yarns.forEach((y, yi) => {
    const n = y.points.length / 3;
    yarnBase[yi] = at;
    yarnNodes[yi] = n;
    at += n;
    const wrap = y.wrap === 'x' ? WRAP.x : y.wrap === 'z' ? WRAP.z : WRAP.none;
    yarnWrap[yi] = wrap;
    const [fv, fh] = ribbon(y);
    const fixed = y.kind === 'weft' && y.stream !== 'ground';
    const color = fixed ? PALETTE.wefts[y.color ?? 'plain'] : 0;
    yarns.set(
      [
        y.radius,
        fv,
        fh,
        wrap,
        y.index,
        fixed ? TINT.fixed : y.kind === 'weft' ? TINT.weft : TINT.warp,
        0,
        y.color === 'gold' ? 1 : 0,
        (color >> 16) & 0xff,
        (color >> 8) & 0xff,
        color & 0xff,
        0,
      ],
      yi * YARN_TEXELS * 4,
    );
  });
  return {
    width: cell.width,
    length: cell.length,
    groups: cell.groups,
    picks: cell.picks,
    spacing: cell.spacing,
    nodeCount: at,
    yarnCount,
    yarnBase,
    yarnNodes,
    yarnWrap,
    yarns,
  };
}

/** 把循环单元里各根纱的节点坐标接成一个数组（依次为 x、y、z），顺序与 {@link buildMesh} 的节点编号一致。 */
export function cellPositions(cell: ClothCell): Float32Array {
  const total = cell.yarns.reduce((s, y) => s + y.points.length, 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const y of cell.yarns) {
    out.set(y.points, at);
    at += y.points.length;
  }
  return out;
}

/** 线段表：每一段一个纹素，[起点节点, 终点节点, 终点要不要横向挪一个循环, 要不要纵向挪一个循环]。 */
export interface SegmentTable {
  count: number;
  data: Float32Array;
}

/**
 * 每隔 stride 个节点连一段（远看时一段纱在屏幕上不到一个像素，用不着那么密）。
 * 首尾相接的纱最后多一段跨过边界回到起点；不相接的纱保留两个端点。
 */
export function segmentTable(mesh: ClothMesh, stride: number): SegmentTable {
  const step = Math.max(1, Math.round(stride));
  const picks: number[] = [];
  for (let yi = 0; yi < mesh.yarnCount; yi++) {
    const base = mesh.yarnBase[yi] as number;
    const n = mesh.yarnNodes[yi] as number;
    const wrap = mesh.yarnWrap[yi] as number;
    if (n < 2) continue;
    if (wrap === WRAP.none) {
      const m = Math.max(1, Math.round((n - 1) / step));
      for (let j = 0; j < m; j++) {
        const a = Math.round((j * (n - 1)) / m);
        const b = Math.round(((j + 1) * (n - 1)) / m);
        picks.push(base + a, base + b, 0, 0);
      }
    } else {
      // 至少留两段：只剩一段的话它的两头是同一个节点。
      const m = Math.max(2, Math.round(n / step));
      for (let j = 0; j < m; j++) {
        const a = Math.floor((j * n) / m);
        const last = j === m - 1;
        const b = last ? 0 : Math.floor(((j + 1) * n) / m);
        picks.push(
          base + a,
          base + b,
          last && wrap === WRAP.x ? 1 : 0,
          last && wrap === WRAP.z ? 1 : 0,
        );
      }
    }
  }
  const count = picks.length / 4;
  const data = table(count);
  data.set(picks);
  return { count, data };
}

/**
 * 节点表，每个节点 {@link NODE_TEXELS} 个纹素：
 *   [x, y, z, 从这根纱的起点量到这里的长度（只算平面上的）]
 *   [纱在这里的方向（平面上两个分量、高度一个分量，已归一化）, 属于第几根纱]
 * 方向取前后两段的平均，所以沿着纱是连续变的；高度按画的时候那样放大（thickness）再压扁（{@link FLAT}）。
 * 顺带把每根纱在一个循环里的长度写进纱线表。positions 是各节点的 x、y、z（见 {@link cellPositions}）。
 */
export function packNodes(
  mesh: ClothMesh,
  positions: Float32Array,
  thickness: number,
  out: Float32Array = table(mesh.nodeCount * NODE_TEXELS),
): Float32Array {
  const { width: W, length: L } = mesh;
  const squash = thickness * FLAT;
  for (let yi = 0; yi < mesh.yarnCount; yi++) {
    const base = mesh.yarnBase[yi] as number;
    const n = mesh.yarnNodes[yi] as number;
    const wrap = mesh.yarnWrap[yi] as number;
    const closed = wrap !== WRAP.none;
    const ox = wrap === WRAP.x ? W : 0;
    const oz = wrap === WRAP.z ? L : 0;
    // 第 j 段从节点 j 到节点 j + 1（首尾相接时最后一段回到节点 0）：先求每一段的单位方向和平面长度。
    const segs = closed ? n : n - 1;
    let mile = 0;
    // 上一段的方向；首尾相接时节点 0 的“上一段”是最后一段。
    let px = 0;
    let py = 0;
    let ph = 0;
    if (closed && n > 1) [px, py, ph] = direction(positions, base + n - 1, base, ox, oz, squash);
    for (let j = 0; j < n; j++) {
      const o = (base + j) * NODE_TEXELS * 4;
      const p = (base + j) * 3;
      let dx = 0;
      let dy = 0;
      let dh = 0;
      let run = 0;
      if (j < segs) {
        const wrapped = j === n - 1;
        const q = wrapped ? base : base + j + 1;
        [dx, dy, dh, run] = direction(
          positions,
          base + j,
          q,
          wrapped ? ox : 0,
          wrapped ? oz : 0,
          squash,
        );
      }
      out[o] = positions[p] as number;
      out[o + 1] = positions[p + 1] as number;
      out[o + 2] = positions[p + 2] as number;
      out[o + 3] = mile;
      const sx = px + dx;
      const sy = py + dy;
      const sh = ph + dh;
      const l = Math.hypot(sx, sy, sh) || 1;
      out[o + 4] = sx / l;
      out[o + 5] = sy / l;
      out[o + 6] = sh / l;
      out[o + 7] = yi;
      mile += run;
      px = dx;
      py = dy;
      ph = dh;
    }
    mesh.yarns[(yi * YARN_TEXELS + 1) * 4 + 2] = mile;
  }
  return out;
}

/** 从节点 a 到节点 b（b 另加位移）的单位方向（平面两个分量、压扁后的高度一个分量）和平面上的长度。 */
function direction(
  p: Float32Array,
  a: number,
  b: number,
  ox: number,
  oz: number,
  squash: number,
): [number, number, number, number] {
  const dx = (p[b * 3] as number) + ox - (p[a * 3] as number);
  const dz = (p[b * 3 + 2] as number) + oz - (p[a * 3 + 2] as number);
  const dh = ((p[b * 3 + 1] as number) - (p[a * 3 + 1] as number)) * squash;
  const l = Math.hypot(dx, dz, dh) || 1;
  return [dx / l, dz / l, dh / l, Math.hypot(dx, dz)];
}

/** 一块宽 width、长 length 的布要把循环单元横竖各铺几块、从第几块铺起（四周各多铺一些，纱伸出边界一点）。 */
export function tiling(
  mesh: ClothMesh,
  width: number,
  length: number,
): { first: [number, number]; count: [number, number] } {
  const nx = Math.ceil((width + OVERHANG) / mesh.width);
  const nz = Math.ceil((length + OVERHANG) / mesh.length);
  return { first: [-1, -1], count: [nx + 2, nz + 2] };
}

/** 纱伸出布样边界多少（与 core/relax.ts 的 tileCell 相同）。 */
const OVERHANG = 0.6;
