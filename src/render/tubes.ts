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
          index[o++] = a;
          index[o++] = c;
          index[o++] = b;
          index[o++] = b;
          index[o++] = c;
          index[o++] = d;
        }
      }
      // 两端封口。
      const last = v0 + (s.points - 1) * radial;
      for (let j = 1; j + 1 < radial; j++) {
        index[o++] = v0;
        index[o++] = v0 + j;
        index[o++] = v0 + j + 1;
        index[o++] = last;
        index[o++] = last + j + 1;
        index[o++] = last + j;
      }
    });
    this.posAttr = new BufferAttribute(this.positions, 3);
    this.normAttr = new BufferAttribute(this.normals, 3);
    this.posAttr.setUsage(DynamicDrawUsage);
    this.normAttr.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', this.normAttr);
    this.geometry.setAttribute('color', new BufferAttribute(colors, 3));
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
        const ox = c * nx + s * bx;
        const oy = c * ny + s * by;
        const oz = c * nz + s * bz;
        normals[v] = ox;
        normals[v + 1] = oy;
        normals[v + 2] = oz;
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

  /** 改写完一帧后调用，把数据交给 GPU。 */
  commit(): void {
    this.posAttr.needsUpdate = true;
    this.normAttr.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
