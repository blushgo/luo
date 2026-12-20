/** 测试用的几何工具。折线都是 xyz 依次排列的 Float32Array。 */

/** 两条线段之间的最短距离。 */
export function segSegDistance(p: Float32Array, i: number, q: Float32Array, j: number): number {
  const p1x = p[i] as number;
  const p1y = p[i + 1] as number;
  const p1z = p[i + 2] as number;
  const q1x = q[j] as number;
  const q1y = q[j + 1] as number;
  const q1z = q[j + 2] as number;
  const d1x = (p[i + 3] as number) - p1x;
  const d1y = (p[i + 4] as number) - p1y;
  const d1z = (p[i + 5] as number) - p1z;
  const d2x = (q[j + 3] as number) - q1x;
  const d2y = (q[j + 4] as number) - q1y;
  const d2z = (q[j + 5] as number) - q1z;
  const rx = p1x - q1x;
  const ry = p1y - q1y;
  const rz = p1z - q1z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  const EPS = 1e-12;
  let s: number;
  let t: number;
  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > EPS ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const dx = rx + d1x * s - d2x * t;
  const dy = ry + d1y * s - d2y * t;
  const dz = rz + d1z * s - d2z * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 两条沿 z 单调的折线之间的最短距离。
 * 只比较 z 范围相近的线段对（相差超过 reach 的不可能更近）。
 */
export function polylineDistance(a: Float32Array, b: Float32Array, reach: number): number {
  const na = a.length / 3;
  const nb = b.length / 3;
  let best = Infinity;
  let j0 = 0;
  for (let i = 0; i + 1 < na; i++) {
    const zLo = Math.min(a[i * 3 + 2] as number, a[i * 3 + 5] as number) - reach;
    const zHi = Math.max(a[i * 3 + 2] as number, a[i * 3 + 5] as number) + reach;
    while (j0 + 1 < nb && Math.max(b[j0 * 3 + 2] as number, b[j0 * 3 + 5] as number) < zLo) j0++;
    for (let j = j0; j + 1 < nb; j++) {
      if (Math.min(b[j * 3 + 2] as number, b[j * 3 + 5] as number) > zHi) break;
      const d = segSegDistance(a, i * 3, b, j * 3);
      if (d < best) best = d;
    }
  }
  return best;
}

/** 两条任意折线之间的最短距离（逐段比较，线段不多时用）。 */
export function polylineDistanceBrute(a: Float32Array, b: Float32Array): number {
  let best = Infinity;
  for (let i = 0; i + 3 < a.length; i += 3) {
    for (let j = 0; j + 3 < b.length; j += 3) {
      const d = segSegDistance(a, i, b, j);
      if (d < best) best = d;
    }
  }
  return best;
}

/** 两帧之间同一条折线上对应点的最大位移。 */
export function maxPointShift(a: Float32Array, b: Float32Array): number {
  let best = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.hypot(
      (a[i] as number) - (b[i] as number),
      (a[i + 1] as number) - (b[i + 1] as number),
      (a[i + 2] as number) - (b[i + 2] as number),
    );
    if (d > best) best = d;
  }
  return best;
}

/** 折线沿 z 单调，二分找包含 z 的第一段，返回末端 z 在缓冲区里的下标。 */
export function segmentEnd(line: Float32Array, z: number): number {
  let lo = 1;
  let hi = line.length / 3 - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((line[mid * 3 + 2] as number) < z) lo = mid + 1;
    else hi = mid;
  }
  const end = lo * 3 + 2;
  if (z >= (line[end - 3] as number) && z <= (line[end] as number)) return end;
  throw new Error(`z = ${z} 不在折线范围内`);
}

/** 沿 z 单调的折线在 z 处的 [x, y]（线性插值）。 */
export function atZ(line: Float32Array, z: number): [number, number] {
  const end = segmentEnd(line, z);
  const z0 = line[end - 3] as number;
  const z1 = line[end] as number;
  const t = z1 > z0 ? (z - z0) / (z1 - z0) : 0;
  const x = line[end - 5] as number;
  const y = line[end - 4] as number;
  return [x + ((line[end - 2] as number) - x) * t, y + ((line[end - 1] as number) - y) * t];
}

/** 沿 x 排列的纬线（跳过第一个回弯点）在 x 处的 y。 */
export function weftYAtX(weft: Float32Array, x: number): number {
  const n = weft.length / 3;
  for (let i = 1; i + 1 < n; i++) {
    const x0 = weft[i * 3] as number;
    const x1 = weft[i * 3 + 3] as number;
    if ((x >= x0 && x <= x1) || (x <= x0 && x >= x1)) {
      const t = x1 !== x0 ? (x - x0) / (x1 - x0) : 0;
      return (
        (weft[i * 3 + 1] as number) +
        ((weft[i * 3 + 4] as number) - (weft[i * 3 + 1] as number)) * t
      );
    }
  }
  throw new Error(`x = ${x} 不在纬线范围内`);
}
