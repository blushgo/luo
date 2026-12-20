import { PerspectiveCamera, Vector3 } from 'three';
import { DIM } from '../core';
import type { LoomModel } from '../core';
import { frameDims } from './layout';

/** 视角预设的标识符。 */
export const VIEW_IDS = ['all', 'fell', 'heald', 'side', 'top'] as const;
export type ViewId = (typeof VIEW_IDS)[number];

/** 相机姿态：绕 target 的球坐标。 */
export interface Pose {
  target: Vector3;
  /** 到 target 的距离。 */
  radius: number;
  /** 方位角（弧度），0 表示相机在 +z 一侧。 */
  theta: number;
  /** 极角（弧度），0 表示正上方。 */
  phi: number;
}

const DEG = Math.PI / 180;
/** 俯仰限制：不到正上方，也不钻到地面以下。 */
const PHI_MIN = 4 * DEG;
const PHI_MAX = 88 * DEG;

interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

function place(camera: PerspectiveCamera, pose: Pose): void {
  const s = Math.sin(pose.phi);
  camera.position.set(
    pose.target.x + pose.radius * s * Math.sin(pose.theta),
    pose.target.y + pose.radius * Math.cos(pose.phi),
    pose.target.z + pose.radius * s * Math.cos(pose.theta),
  );
  camera.lookAt(pose.target);
  camera.updateMatrixWorld();
}

const probe = new PerspectiveCamera();
const right = new Vector3();
const up = new Vector3();

/**
 * 找到刚好把盒子装进画面的姿态：先定距离，再把盒子的投影挪到画面中央，反复几次。
 * 只在一台内部的"探针相机"上试算，不动真正的相机。
 */
function fit(
  camera: PerspectiveCamera,
  shape: Box | Vector3[],
  theta: number,
  phi: number,
  fill = 0.9,
): Pose {
  probe.fov = camera.fov;
  probe.aspect = camera.aspect;
  probe.near = camera.near;
  probe.far = camera.far;
  probe.updateProjectionMatrix();
  let corners: Vector3[] = [];
  if (Array.isArray(shape)) {
    corners = shape;
  } else {
    for (const x of [shape.min[0], shape.max[0]]) {
      for (const y of [shape.min[1], shape.max[1]]) {
        for (const z of [shape.min[2], shape.max[2]]) corners.push(new Vector3(x, y, z));
      }
    }
  }
  const target = new Vector3();
  for (const c of corners) target.addScaledVector(c, 1 / corners.length);
  const pose: Pose = { target, radius: 10, theta, phi };
  const v = new Vector3();
  const fits = (r: number): boolean => {
    pose.radius = r;
    place(probe, pose);
    return corners.every((c) => {
      v.copy(c).project(probe);
      return Math.abs(v.x) <= fill && Math.abs(v.y) <= fill && v.z < 1;
    });
  };
  const solve = (): void => {
    let lo = 0.5;
    let hi = 120;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    pose.radius = hi;
    place(probe, pose);
  };
  for (let pass = 0; pass < 6; pass++) {
    solve();
    let x0 = 1;
    let x1 = -1;
    let y0 = 1;
    let y1 = -1;
    for (const c of corners) {
      v.copy(c).project(probe);
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    if (Math.abs(cx) < 0.005 && Math.abs(cy) < 0.005) break;
    const halfH = pose.radius * Math.tan((probe.fov * DEG) / 2);
    right.setFromMatrixColumn(probe.matrixWorld, 0);
    up.setFromMatrixColumn(probe.matrixWorld, 1);
    target.addScaledVector(right, cx * halfH * probe.aspect).addScaledVector(up, cy * halfH);
  }
  solve();
  return pose;
}

/** 整台织机的轮廓点：地梁四角、顶梁四角、卷布辊和经轴的两端。 */
function outline(model: LoomModel): Vector3[] {
  const f = frameDims(model);
  const pts: Vector3[] = [];
  for (const x of [f.xl - 0.1, f.xr + 0.1]) {
    pts.push(new Vector3(x, f.floor, f.zFront), new Vector3(x, f.floor, f.zBack));
    pts.push(new Vector3(x, f.top, f.zPostA), new Vector3(x, f.top, f.zPostB));
    pts.push(new Vector3(x, 0.15, model.z.roller - DIM.rollerRadius - 0.1));
    pts.push(new Vector3(x, 0.8, model.z.easerRest + 0.2));
    pts.push(new Vector3(x, model.doupBeam[0] + 0.3, f.zBack));
  }
  return pts;
}

/** 根据织机尺寸和画布宽高比算出某个预设视角。 */
export function presetPose(
  model: LoomModel,
  view: ViewId,
  camera: PerspectiveCamera,
  aspect: number,
): Pose {
  camera.aspect = aspect;
  const { xMin, xMax } = model;
  const lastShaft = model.shafts[model.shafts.length - 1]?.z ?? 5;
  const firstShaft = model.shafts[0]?.z ?? 3;
  const lift = DIM.shedSlope * lastShaft;
  const xc = (xMin + xMax) / 2;
  const narrow = aspect < 1.2;
  switch (view) {
    case 'all':
      return fit(
        camera,
        outline(model),
        (narrow ? 230 : 232) * DEG,
        (narrow ? 54 : 58) * DEG,
        0.96,
      );
    case 'fell':
      return fit(
        camera,
        { min: [xc - 1.5, -0.2, -1.7], max: [xc + 1.5, 0.5, 1.5] },
        200 * DEG,
        52 * DEG,
      );
    case 'heald':
      return fit(
        camera,
        {
          min: [xc - (narrow ? 0.6 : 0.9), -0.6, firstShaft - 0.5],
          max: [xc + (narrow ? 0.6 : 0.9), lift, lastShaft + 0.5],
        },
        212 * DEG,
        42 * DEG,
      );
    case 'side':
      return fit(
        camera,
        { min: [xc, -0.7, -1.3], max: [xc, lift + 0.4, model.z.easerRest + 0.3] },
        270 * DEG,
        86 * DEG,
        0.92,
      );
    case 'top': {
      const length = Math.min(-model.z.roller, 16);
      const width = xMax - xMin + 0.8;
      // 布比画面"更长"时横过来看：织口在右，卷布辊在左。
      const sideways = length / width > 1 / aspect + 0.25;
      return fit(
        camera,
        { min: [xMin - 0.4, 0, -length], max: [xMax + 0.4, 0, 0.5] },
        (sideways ? 270 : 180) * DEG,
        PHI_MIN,
        0.95,
      );
    }
  }
}

/**
 * 相机控制：单指或鼠标拖动旋转，双指或滚轮缩放，双击复位；预设之间平滑过渡。
 * 不依赖 three 的 OrbitControls，省体积，也便于限制俯仰角。
 */
export class OrbitRig {
  readonly camera = new PerspectiveCamera(30, 1.6, 0.1, 200);
  private pose: Pose = { target: new Vector3(), radius: 12, theta: Math.PI, phi: 1 };
  private home: Pose = { ...this.pose, target: new Vector3() };
  private manual = false;
  private from: Pose | null = null;
  private tweenT = 1;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private moved = 0;
  /** 相机变了（需要重绘）。 */
  onChange: () => void = () => {};
  /** 用户动手拖动或缩放了。 */
  onInteract: () => void = () => {};
  /** 一次没有拖动的点按（用于点选部件）。 */
  onTap: (clientX: number, clientY: number) => void = () => {};

  constructor(private readonly el: HTMLElement) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('wheel', this.wheel, { passive: false });
    el.addEventListener('dblclick', this.reset);
    place(this.camera, this.pose);
  }

  dispose(): void {
    const { el } = this;
    el.removeEventListener('pointerdown', this.down);
    el.removeEventListener('pointermove', this.move);
    el.removeEventListener('pointerup', this.up);
    el.removeEventListener('pointercancel', this.up);
    el.removeEventListener('wheel', this.wheel);
    el.removeEventListener('dblclick', this.reset);
  }

  /** 设定目标姿态（一个预设）。animate 为 false 时直接到位。 */
  goTo(pose: Pose, animate: boolean): void {
    this.manual = false;
    this.home = { ...pose, target: pose.target.clone() };
    if (animate) {
      this.from = { ...this.pose, target: this.pose.target.clone() };
      // 方位角走近路。
      const d = this.home.theta - this.from.theta;
      this.from.theta += Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      this.tweenT = 0;
    } else {
      this.from = null;
      this.tweenT = 1;
      this.apply(this.home);
    }
    this.onChange();
  }

  /** 是否还在过渡中（需要继续推进）。 */
  get animating(): boolean {
    return this.tweenT < 1;
  }

  /** 推进过渡动画。 */
  tick(dt: number): void {
    if (this.tweenT >= 1 || !this.from) return;
    this.tweenT = Math.min(1, this.tweenT + dt / 0.7);
    const t = this.tweenT;
    const e = t * t * (3 - 2 * t);
    const a = this.from;
    const b = this.home;
    if (t >= 1) {
      // 最后一帧直接落在目标上，不留浮点误差。
      this.from = null;
      this.apply(b);
      this.onChange();
      return;
    }
    this.apply({
      target: a.target.clone().lerp(b.target, e),
      radius: a.radius + (b.radius - a.radius) * e,
      theta: a.theta + (b.theta - a.theta) * e,
      phi: a.phi + (b.phi - a.phi) * e,
    });
    this.onChange();
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** 画幅变化后重算预设。手动构图保留视角和相对预设的缩放倍数。 */
  refit(home: Pose): void {
    if (!this.manual) {
      this.goTo(home, false);
      return;
    }
    const zoom = this.pose.radius / this.home.radius;
    this.home = { ...home, target: home.target.clone() };
    this.apply({ ...this.pose, target: home.target, radius: home.radius * zoom });
    this.onChange();
  }

  private apply(pose: Pose): void {
    this.pose = { ...pose, target: pose.target.clone() };
    place(this.camera, this.pose);
    this.camera.updateProjectionMatrix();
  }

  /** Keyboard and explicit controls use the same bounds as direct manipulation. */
  adjust(dx: number, dy: number, factor: number): void {
    this.stopTween();
    if (dx || dy) this.rotate(dx, dy);
    if (factor !== 1) this.zoom(factor);
    this.onInteract();
  }

  private stopTween(): void {
    this.tweenT = 1;
    this.from = null;
  }

  private rotate(dx: number, dy: number): void {
    this.manual = true;
    const k = (Math.PI * 1.2) / Math.max(200, this.el.clientHeight);
    this.pose.theta -= dx * k;
    this.pose.phi = Math.min(PHI_MAX, Math.max(PHI_MIN, this.pose.phi - dy * k));
    this.apply(this.pose);
    this.onChange();
  }

  private zoom(factor: number): void {
    this.manual = true;
    const r = this.pose.radius * factor;
    this.pose.radius = Math.min(this.home.radius * 2.5, Math.max(this.home.radius * 0.3, r));
    this.apply(this.pose);
    this.onChange();
  }

  private readonly down = (e: PointerEvent): void => {
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) this.moved = 0;
    if (this.pointers.size === 2) this.pinch = this.spread();
  };

  private readonly move = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    this.moved += Math.abs(dx) + Math.abs(dy);
    if (this.moved < 4) return;
    this.stopTween();
    if (this.pointers.size === 1) {
      this.rotate(dx, dy);
      this.onInteract();
    } else if (this.pointers.size === 2) {
      const s = this.spread();
      if (this.pinch > 0 && s > 0) this.zoom(this.pinch / s);
      this.pinch = s;
      this.onInteract();
    }
  };

  private readonly up = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size === 0 && this.moved < 4 && e.type === 'pointerup') {
      this.onTap(e.clientX, e.clientY);
    }
    this.pinch = 0;
  };

  private readonly wheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.stopTween();
    this.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0015));
    this.onInteract();
  };

  private readonly reset = (): void => {
    this.goTo(this.home, !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}

/** Industrial GLB is Y-up, with the operator at +Z. Distances are in metres. */
export const INDUSTRIAL_VIEWS = ['whole', 'head', 'heddles', 'rapier', 'warp', 'cloth'] as const;
export type IndustrialView = (typeof INDUSTRIAL_VIEWS)[number];

export function industrialPose(view: IndustrialView, camera: PerspectiveCamera): Pose {
  const aspect = camera.aspect;
  const detail = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    theta: number,
    tilt: number,
  ): Pose => ({
    target: new Vector3(x, y, z),
    theta: theta * DEG,
    phi: (90 - tilt) * DEG,
    radius: Math.max(w / aspect, h) / (2 * Math.tan((camera.fov * DEG) / 2)),
  });
  switch (view) {
    case 'whole':
      return fit(
        camera,
        { min: [-1.97, 0, -1.23], max: [1.879, 3.298, 1.11] },
        26 * DEG,
        75 * DEG,
        aspect < 0.89 ? 1.043 : 0.982,
      );
    case 'head':
      return detail(0, 2.587, 0, 3.47, 1.88, -18, 10);
    case 'heddles':
      return detail(0.06, 1.15, 0.031, 0.74, 0.477, 16, 31);
    case 'rapier':
      return detail(-0.46, 1.05, 0.32, 2.12, 1.21, -19, 33);
    case 'warp':
      return detail(0, 0.805, -0.824, 3.3, 1.55, 157, 19);
    case 'cloth':
      return detail(0, 0.79, 0.794, 2.758, 1.36, 13, 25);
  }
}
