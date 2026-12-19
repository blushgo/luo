/**
 * 最简线框渲染：把 core 算出的一帧画成 SVG。
 * 只在开发与测试时用来目检模型，不属于正式界面。
 * 用画家算法按远近排序，并给每段线加一圈底色描边，这样能看出谁压着谁。
 */
import type { EndModel, Frame, HealdWire, LoomModel, WeftColor } from '../core';

/** 观察方向：俯视、侧视（从 +x 一侧看）、轴测。 */
export type WireView = 'top' | 'side' | 'iso';

export interface WireOptions {
  view: WireView;
  /** 输出宽度（像素）。 */
  width?: number;
  /** 只画这个范围内的东西（模型坐标）。 */
  clip?: { xMin?: number; xMax?: number; zMin?: number; zMax?: number };
  /** 是否画综丝、筘、梁等机件。 */
  parts?: boolean;
  /** 标题。 */
  title?: string;
}

const COLORS = {
  bg: '#f4f6f7',
  ground: '#2f5d9e',
  doup: '#cf3f28',
  weft: '#b8922f',
  loop: '#3a3226',
  part: '#7b8a92',
  doupHeald: '#8a4fa3',
  backHeald: '#3d8f6b',
  groundHeald: '#5b7fb8',
};

/** 各色纬纱（地纬与上面的 weft 相同）。 */
const WEFT_COLORS: Record<WeftColor, string> = {
  plain: COLORS.weft,
  linen: '#a59d88',
  gold: '#e0a10f',
  rose: '#d4508f',
  jade: '#25875a',
};

interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  depth: number;
  color: string;
  width: number;
  dash?: boolean;
}

type Vec = [number, number, number];

export function renderWireframe(model: LoomModel, frame: Frame, opts: WireOptions): string {
  const width = opts.width ?? 900;
  const clip = opts.clip ?? {};
  const inside = (p: Vec) =>
    p[0] >= (clip.xMin ?? -Infinity) &&
    p[0] <= (clip.xMax ?? Infinity) &&
    p[2] >= (clip.zMin ?? -Infinity) &&
    p[2] <= (clip.zMax ?? Infinity);

  // 投影：返回屏幕坐标（未缩放）和深度（越大越靠近观察者）。
  const a = (-38 * Math.PI) / 180;
  const b = (28 * Math.PI) / 180;
  const project = (p: Vec): [number, number, number] => {
    const [x, y, z] = p;
    if (opts.view === 'top') return [x, -z, y];
    if (opts.view === 'side') return [z, -y, x];
    const xr = x * Math.cos(a) - z * Math.sin(a);
    const zr = x * Math.sin(a) + z * Math.cos(a);
    return [xr, -(y * Math.cos(b) - zr * Math.sin(b)), -(y * Math.sin(b) + zr * Math.cos(b))];
  };

  const segs: Seg[] = [];
  const addLine = (p: Vec, q: Vec, color: string, w: number, dash = false) => {
    if (!inside(p) || !inside(q)) return;
    const [ax, ay, ad] = project(p);
    const [bx, by, bd] = project(q);
    segs.push({ ax, ay, bx, by, depth: (ad + bd) / 2, color, width: w, dash });
  };
  const addPolyline = (buf: Float32Array, count: number, color: string, w: number) => {
    for (let i = 0; i + 1 < count; i++) {
      addLine(
        [buf[i * 3] as number, buf[i * 3 + 1] as number, buf[i * 3 + 2] as number],
        [buf[i * 3 + 3] as number, buf[i * 3 + 4] as number, buf[i * 3 + 5] as number],
        color,
        w,
      );
    }
  };

  model.ends.forEach((e: EndModel, i) => {
    const buf = frame.warps[i] as Float32Array;
    const color = e.kind === 'doup' && !e.plain ? COLORS.doup : COLORS.ground;
    addPolyline(buf, e.stationZ.length, color, e.radius * 2);
  });
  for (let i = 0; i < frame.weftCount; i++) {
    const buf = frame.wefts[i] as Float32Array;
    const color = model.streams[frame.weftStream[i] as number]?.color ?? 'plain';
    addPolyline(buf, frame.weftPoints[i] as number, WEFT_COLORS[color], 0.08);
  }
  frame.loops.forEach((buf) => addPolyline(buf, buf.length / 3, COLORS.loop, 0.03));

  if (opts.parts !== false) {
    const xl = model.xMin - 0.5;
    const xr = model.xMax + 0.5;
    model.wires.forEach((w: HealdWire, i) => {
      const y = frame.wireY[i] as number;
      const doup = w.kind === 'doupA' || w.kind === 'doupB';
      const color = doup
        ? COLORS.doupHeald
        : w.kind === 'back'
          ? COLORS.backHeald
          : COLORS.groundHeald;
      // 绞综从下往上立，顶端出线环；地综、后综的综丝上下贯通。
      addLine([w.x, y - 1.6, w.z], [w.x, doup ? y : y + 1.6, w.z], color, 0.025);
    });
    model.shafts.forEach((s) => {
      if (s.individual) return;
      const y = frame.wireY[s.wires[0] as number] as number;
      const doup = s.kind === 'doupA' || s.kind === 'doupB';
      const color = doup
        ? COLORS.doupHeald
        : s.kind === 'back'
          ? COLORS.backHeald
          : COLORS.groundHeald;
      addLine([xl, y - 1.6, s.z], [xr, y - 1.6, s.z], color, 0.07);
      if (!doup) addLine([xl, y + 1.6, s.z], [xr, y + 1.6, s.z], color, 0.07);
    });
    // 筘或打纬刀。
    if (model.weave.beater === 'reed') {
      addLine([xl, -0.5, frame.beaterZ], [xr, -0.5, frame.beaterZ], COLORS.part, 0.07);
      addLine([xl, 1.2, frame.beaterZ], [xr, 1.2, frame.beaterZ], COLORS.part, 0.07);
      for (const x of model.dents) {
        addLine([x, -0.5, frame.beaterZ], [x, 1.2, frame.beaterZ], COLORS.part, 0.02);
      }
    }
    // 卷布辊、后梁、松经杆。
    addLine([xl, -0.12, model.z.roller], [xr, -0.12, model.z.roller], COLORS.part, 0.2);
    addLine([xl, -0.14, model.z.backBeam], [xr, -0.14, model.z.backBeam], COLORS.part, 0.2);
    addLine([xl, 0.4, frame.easerZ], [xr, 0.4, frame.easerZ], COLORS.part, 0.14);
    // 梭子。
    for (const s of frame.shuttles) {
      addLine([s.x - 0.5, s.y, s.z], [s.x + 0.5, s.y, s.z], '#5c432c', 0.22);
    }
  }

  // 适配画布。
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of segs) {
    minX = Math.min(minX, s.ax, s.bx);
    maxX = Math.max(maxX, s.ax, s.bx);
    minY = Math.min(minY, s.ay, s.by);
    maxY = Math.max(maxY, s.ay, s.by);
  }
  const pad = 24;
  const top = opts.title ? 30 : 0;
  const scale = (width - 2 * pad) / (maxX - minX);
  const height = Math.ceil((maxY - minY) * scale + 2 * pad + top);
  const fx = (x: number) => ((x - minX) * scale + pad).toFixed(1);
  const fy = (y: number) => ((y - minY) * scale + pad + top).toFixed(1);

  segs.sort((p, q) => p.depth - q.depth);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" stroke-linecap="round">`,
    `<rect width="100%" height="100%" fill="${COLORS.bg}"/>`,
  ];
  if (opts.title) {
    parts.push(
      `<text x="${pad}" y="22" font-family="sans-serif" font-size="14" fill="#16232b">${opts.title}</text>`,
    );
  }
  for (const s of segs) {
    const w = Math.max(0.7, s.width * scale);
    const d = `M${fx(s.ax)} ${fy(s.ay)}L${fx(s.bx)} ${fy(s.by)}`;
    parts.push(`<path d="${d}" stroke="${COLORS.bg}" stroke-width="${(w + 2.2).toFixed(1)}"/>`);
    parts.push(`<path d="${d}" stroke="${s.color}" stroke-width="${w.toFixed(1)}"/>`);
  }
  parts.push('</svg>');
  return parts.join('\n');
}
