import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from 'three';

/** 一条管线的规格。 */
export interface TubeSpec {
  /** 中心线最多有多少个点。 */
  points: number;
  /** 管半径。 */
  radius: number;
  /** 基色（线性空间 RGB，0..1）。 */
  color: [number, number, number];
  /** 是否加一圈螺旋暗纹（绞经用，红蓝之外的非颜色区分）。 */
  twist?: boolean;
  /** 扁带截面（片金）：竖向半径乘以 flat[0]，横向乘以 flat[1]。不给就是圆管。 */
  flat?: [number, number];
}

/**
 * 一批可逐帧改写的管状网格，共用一个几何体。
 * 几何体只建一次；每帧调用 {@link setLine} 原地改写顶点和法线，不重新分配。
 */
export class TubeBatch {
  readonly geometry = new BufferGeometry();
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly posAttr: BufferAttribute;
  private readonly normAttr: BufferAttribute;
  /** 每条线在顶点数组里的起始顶点。 */
  private readonly vertexStart: number[] = [];
  /** 每条线在索引数组里的范围 [起点, 个数]。 */
  readonly indexRange: [number, number][] = [];
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly colors: Float32Array;
  private readonly colorAttr: BufferAttribute;

  /**
   * @param specs 每条线的规格
   * @param radial 每圈的顶点数
   * @param up 用来定管壁朝向的参考方向（应当不与任何线段平行）
   */
  constructor(
    private readonly specs: TubeSpec[],
    private readonly radial: number,
    private readonly up: [number, number, number],
  ) {
    let nv = 0;
    let ni = 0;
    for (const s of specs) {
      this.vertexStart.push(nv);
      nv += s.points * radial;
      const count = (s.points - 1) * radial * 6 + (radial - 2) * 6;
      this.indexRange.push([ni, count]);
      ni += count;
    }
    this.positions = new Float32Array(nv * 3);
    this.normals = new Float32Array(nv * 3);
    const colors = new Float32Array(nv * 3);
    this.colors = colors;
    const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let o = 0;
    specs.forEach((s, li) => {
      const v0 = this.vertexStart[li] as number;
      for (let i = 0; i < s.points; i++) {
        for (let j = 0; j < radial; j++) {
          // 螺旋暗纹：沿线每走一点，暗带绕管壁转一格。
          const dark = s.twist === true && (i + j) % radial < radial / 3;
          const k = dark ? 0.62 : 1;
          const c = (v0 + i * radial + j) * 3;
          colors[c] = s.color[0] * k;
          colors[c + 1] = s.color[1] * k;
          colors[c + 2] = s.color[2] * k;
        }
      }
      for (let i = 0; i + 1 < s.points; i++) {
        for (let j = 0; j < radial; j++) {
          const a = v0 + i * radial + j;
          const b = v0 + i * radial + ((j + 1) % radial);
          const c = a + radial;
          const d = b + radial;
          // B = T × N，先绕截面走，再沿纱前进，三角形正面才朝外。
          index[o++] = a;
          index[o++] = b;
          index[o++] = c;
          index[o++] = b;
          index[o++] = d;
          index[o++] = c;
        }
      }
      // 两端封口。
      const last = v0 + (s.points - 1) * radial;
      for (let j = 1; j + 1 < radial; j++) {
        index[o++] = v0;
        index[o++] = v0 + j + 1;
        index[o++] = v0 + j;
        index[o++] = last;
        index[o++] = last + j;
        index[o++] = last + j + 1;
      }
    });
    this.posAttr = new BufferAttribute(this.positions, 3);
    this.normAttr = new BufferAttribute(this.normals, 3);
    this.posAttr.setUsage(DynamicDrawUsage);
    this.normAttr.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', this.normAttr);
    this.colorAttr = new BufferAttribute(colors, 3);
    // 首次建缓冲区会整块上传，清掉之前标记的局部范围。
    this.colorAttr.onUpload(() => this.colorAttr.clearUpdateRanges());
    this.geometry.setAttribute('color', this.colorAttr);
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.cos = new Float32Array(radial);
    this.sin = new Float32Array(radial);
    for (let j = 0; j < radial; j++) {
      this.cos[j] = Math.cos((j / radial) * Math.PI * 2);
      this.sin[j] = Math.sin((j / radial) * Math.PI * 2);
    }
  }

  /**
   * 用一条中心线改写第 line 条管。
   * @param pts xyz 依次排列
   * @param count 有效点数；不足规格点数时，其余的圈收在最后一个点上
   */
  setLine(line: number, pts: ArrayLike<number>, count: number): void {
    const spec = this.specs[line];
    if (!spec) return;
    const { radial, positions, normals, cos, sin } = this;
    const [ux, uy, uz] = this.up;
    const r = spec.radius;
    const fy = spec.flat?.[0] ?? 1;
    const fz = spec.flat?.[1] ?? 1;
    let v = (this.vertexStart[line] as number) * 3;
    // 进、出两段的单位方向；零长度的段沿用上一个有效方向。
    let ix = 0;
    let iy = 0;
    let iz = 1;
    for (let i = 0; i < spec.points; i++) {
      const k = Math.min(i, count - 1);
      const c3 = k * 3;
      let ox1 = ix;
      let oy1 = iy;
      let oz1 = iz;
      if (k + 1 < count) {
        const dx = (pts[c3 + 3] as number) - (pts[c3] as number);
        const dy = (pts[c3 + 4] as number) - (pts[c3 + 1] as number);
        const dz = (pts[c3 + 5] as number) - (pts[c3 + 2] as number);
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len > 1e-6) {
          ox1 = dx / len;
          oy1 = dy / len;
          oz1 = dz / len;
        }
      }
      if (i === 0) {
        ix = ox1;
        iy = oy1;
        iz = oz1;
      }
      // 圈放在进、出方向的角平分面上（斜接），拐角处管子才不会被掐细。
      let tx = ix + ox1;
      let ty = iy + oy1;
      let tz = iz + oz1;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (tl > 1e-6) {
        tx /= tl;
        ty /= tl;
        tz /= tl;
      } else {
        tx = ox1;
        ty = oy1;
        tz = oz1;
      }
      // 拐弯所在平面的法向（弯轴）和斜接的拉长系数。
      let ax = iy * oz1 - iz * oy1;
      let ay = iz * ox1 - ix * oz1;
      let az = ix * oy1 - iy * ox1;
      const al = Math.sqrt(ax * ax + ay * ay + az * az);
      const cosHalf = tx * ix + ty * iy + tz * iz;
      const miter = al > 1e-4 && k > 0 && k + 1 < count ? 1 / Math.max(cosHalf, 0.5) - 1 : 0;
      if (al > 1e-4) {
        ax /= al;
        ay /= al;
        az /= al;
      }
      // 法向 N = up 去掉切向分量；副法向 B = T × N。
      const d = ux * tx + uy * ty + uz * tz;
      let nx = ux - d * tx;
      let ny = uy - d * ty;
      let nz = uz - d * tz;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const bx = ty * nz - tz * ny;
      const by = tz * nx - tx * nz;
      const bz = tx * ny - ty * nx;
      const px = pts[k * 3] as number;
      const py = pts[k * 3 + 1] as number;
      const pz = pts[k * 3 + 2] as number;
      for (let j = 0; j < radial; j++) {
        const c = cos[j] as number;
        const s = sin[j] as number;
        // 扁带：截面是椭圆，法向按椭圆的梯度方向。
        const ox = c * fy * nx + s * fz * bx;
        const oy = c * fy * ny + s * fz * by;
        const oz = c * fy * nz + s * fz * bz;
        const gx = (c / fy) * nx + (s / fz) * bx;
        const gy = (c / fy) * ny + (s / fz) * by;
        const gz = (c / fy) * nz + (s / fz) * bz;
        const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
        normals[v] = gx / gl;
        normals[v + 1] = gy / gl;
        normals[v + 2] = gz / gl;
        // 垂直于弯轴的分量按斜接系数拉长，沿弯轴的分量不变。
        const along = ox * ax + oy * ay + oz * az;
        const m = r * miter;
        positions[v] = px + r * ox + m * (ox - along * ax);
        positions[v + 1] = py + r * oy + m * (oy - along * ay);
        positions[v + 2] = pz + r * oz + m * (oz - along * az);
        v += 3;
      }
      ix = ox1;
      iy = oy1;
      iz = oz1;
    }
  }

  /**
   * 改写第 line 条管的颜色（不带螺旋暗纹）。
   * @param pointColor 可选：按中心线上的第几个点给出颜色；不给就整条用 color
   */
  setColor(
    line: number,
    color: [number, number, number],
    pointColor?: (point: number) => [number, number, number],
  ): void {
    const spec = this.specs[line];
    if (!spec) return;
    const v0 = this.vertexStart[line] as number;
    for (let i = 0; i < spec.points; i++) {
      const c3 = pointColor ? pointColor(i) : color;
      for (let j = 0; j < this.radial; j++) {
        const c = (v0 + i * this.radial + j) * 3;
        this.colors[c] = c3[0];
        this.colors[c + 1] = c3[1];
        this.colors[c + 2] = c3[2];
      }
    }
    this.colorAttr.addUpdateRange(v0 * 3, spec.points * this.radial * 3);
    this.colorAttr.needsUpdate = true;
  }

  /** 只绘制从第 0 条起、本帧连续写过的管。绘制范围用索引数，上传范围用浮点数。 */
  commit(lines = this.specs.length): void {
    const next = this.indexRange[lines];
    const indices = next ? next[0] : (this.geometry.index?.count ?? 0);
    this.geometry.setDrawRange(0, indices);
    if (!lines) return;
    for (const attr of [this.posAttr, this.normAttr]) {
      // 同一帧可能多次更新，最后一次写满了全部有效顶点。
      attr.clearUpdateRanges();
      if (next) attr.addUpdateRange(0, (this.vertexStart[lines] as number) * 3);
      attr.needsUpdate = true;
    }
  }

  /** 同一材质、索引连续的纱合成一次绘制，不改变点选用的三角形顺序。 */
  groupByHighlight(ends: ReadonlySet<number> | null): void {
    const geo = this.geometry;
    geo.clearGroups();
    this.indexRange.forEach(([start, count], i) => {
      const material = ends && !ends.has(i) ? 1 : 0;
      const last = geo.groups.at(-1);
      if (last?.materialIndex === material) last.count += count;
      else geo.addGroup(start, count, material);
    });
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
