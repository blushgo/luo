/** 把 v 限制在 [lo, hi]。 */
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 把 v 限制在 [0, 1]。 */
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** 线性插值。 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 平滑阶跃：两端速度为零，阶段衔接处不会有速度突变。输入会先被限制到 [0, 1]。 */
export function smooth(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

/** 数学意义上的取模，结果总在 [0, m)。 */
export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}
