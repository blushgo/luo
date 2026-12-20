/** 布样几何缓冲最多约 450 万个样。CPU 路径每样 22 字节，另有输出和纱线数据。 */
const MAX_SAMPLES = 4_500_000;

/** 在输出像素数已受限的前提下，按总取样量及纹理边长逐档降低超采样。 */
export function samplesPerAxis(
  width: number,
  height: number,
  requested: number,
  limit = Infinity,
): number {
  let ss = Math.max(1, Math.min(3, Math.round(requested)));
  while (ss > 1 && (width * height * ss * ss > MAX_SAMPLES || Math.max(width, height) * ss > limit))
    ss--;
  return ss;
}
