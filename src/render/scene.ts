import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PlaneGeometry,
  Raycaster,
  Scene,
  SphereGeometry,
  Sphere,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Material, Object3D } from 'three';
import { DIM, maxWeftRows } from '../core';
import type { Frame, GroupDef, HealdKind, LoomModel, WeftStream } from '../core';
import { OrbitRig, presetPose } from './camera';
import { frameDims } from './layout';
import type { ViewId } from './camera';
import { PALETTE } from './palette';
import { TubeBatch } from './tubes';
import type { TubeSpec } from './tubes';

/** 可以贴标签、可以点开解释的部件。 */
export const PART_IDS = [
  'roller',
  'fell',
  'reed',
  'sword',
  'doupA',
  'doupB',
  'loop',
  'groundHeald',
  'backHeald',
  'backBeam',
  'easer',
  'shuttle',
  'weft',
  'groundWarp',
  'doupWarp',
  'suppWeft',
] as const;
export type PartId = (typeof PART_IDS)[number];

/** 一个标签在画布上的位置（CSS 像素）。 */
export interface LabelAnchor {
  id: PartId;
  x: number;
  y: number;
  /** 是否在画面内且朝向相机。 */
  visible: boolean;
}

const SIGMA = DIM.shedSlope;
const WARP_RADIAL = 6;
const WEFT_RADIAL = 5;
const CORNER = 0.1;

const rgb = (hex: number): [number, number, number] => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

/** 一池纬线管：地纬、通梭附加纬、挖梭附加纬各用一池。 */
interface WeftPool {
  kind: WeftStream['kind'];
  batch: TubeBatch;
  /** 池里有几条管。 */
  lines: number;
  /** 每条管当前是按哪一段纱（weftKey）上的色；NaN 还没上色。 */
  keyOf: Float64Array;
}

/** 附加纬沉在布背时混进去的灰色（线性空间）。 */
const BACK_TINT: [number, number, number] = rgb(0x6f6a60);

const HEALD_PART: Record<HealdKind, PartId> = {
  ground: 'groundHeald',
  back: 'backHeald',
  doupA: 'doupA',
  doupB: 'doupB',
};

/** WebGL 是否可用。 */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/**
 * 织机的 three.js 场景。只认识 LoomModel 和 Frame，不认识具体组织。
 * 按需渲染：只有调用 {@link invalidate} 之后的下一次 {@link render} 才真正重绘。
 */
export class LoomScene {
  readonly rig: OrbitRig;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly sky = new HemisphereLight(0xffffff, 0xb4bcc0, 2.7);
  private readonly root = new Group();
  private readonly raycaster = new Raycaster();
  private model: LoomModel | null = null;
  private dirty = true;
  private width = 1;
  private height = 1;
  private view: ViewId = 'all';

  // 随组织重建的内容。
  private disposables: { dispose(): void }[] = [];
  private warps: TubeBatch | null = null;
  private warpMesh: Mesh | null = null;
  private weftPools: WeftPool[] = [];
  private bobbins: InstancedMesh | null = null;
  private readonly bobbinStream: number[] = [];
  private loops: TubeBatch | null = null;
  private loopRings: InstancedMesh | null = null;
  private motif: InstancedMesh | null = null;
  private readonly anchorWire = new Map<PartId, number>();
  private motifPitch = 0.6;
  private wireMesh: InstancedMesh | null = null;
  private eyeMesh: InstancedMesh | null = null;
  private shaftGroups: { group: Group; wire: number }[] = [];
  private beater: Group | null = null;
  private easer: Group | null = null;
  private roller: Group | null = null;
  private shuttles: Group[] = [];
  private scratch = new Float32Array(0);
  private halfTop = 2;
  private halfBottom = 2;
  private highlight: ReadonlySet<number> | null = null;
  private readonly anchors = new Map<PartId, Vector3>();
  private readonly mat4 = new Matrix4();
  private readonly v3 = new Vector3();

  private readonly materials = {
    yarn: new MeshLambertMaterial({ vertexColors: true }),
    yarnDim: new MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    }),
    weft: new MeshLambertMaterial({ vertexColors: true }),
    /** 金线：带一点高光。 */
    weftShiny: new MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x6b5520 }),
    loop: new MeshLambertMaterial({ vertexColors: true }),
    wood: new MeshLambertMaterial({ color: PALETTE.wood }),
    woodDark: new MeshLambertMaterial({ color: PALETTE.woodDark }),
    steel: new MeshLambertMaterial({ color: PALETTE.steel }),
    instanced: new MeshLambertMaterial({ color: 0xffffff }),
    sword: new MeshLambertMaterial({ color: PALETTE.wood, side: DoubleSide }),
    motif: new MeshBasicMaterial({
      color: PALETTE.motif,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
    groundYarn: new MeshLambertMaterial({ color: PALETTE.ground }),
    doupYarn: new MeshLambertMaterial({ color: PALETTE.doup }),
    weftYarn: new MeshLambertMaterial({ color: PALETTE.weft }),
  };

  /** 相机动了或内容变了，标签需要重新定位。 */
  onLayout: () => void = () => {};
  /** WebGL 上下文丢失 / 恢复。 */
  onContextLost: () => void = () => {};
  onContextRestored: () => void = () => {};

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.scene.add(this.sky);
    const sun = new DirectionalLight(0xffffff, 1.5);
    sun.position.set(-4, 9, -6);
    this.scene.add(sun);
    this.scene.add(this.root);
    this.rig = new OrbitRig(canvas);
    this.rig.onChange = () => this.invalidate();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onContextLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.invalidate();
      this.onContextRestored();
    });
  }

  /** 当前是否需要重绘。 */
  get needsRender(): boolean {
    return this.dirty;
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** 画布尺寸变化时调用（CSS 像素）。像素比上限 2。 */
  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    this.rig.setAspect(this.width / this.height);
    if (this.model) {
      this.rig.goTo(presetPose(this.model, this.view, this.rig.camera, this.aspect), false);
    }
    this.invalidate();
  }

  private get aspect(): number {
    return this.width / this.height;
  }

  /** 切换视角预设。 */
  setView(view: ViewId, animate: boolean): void {
    this.view = view;
    if (!this.model) return;
    this.rig.goTo(presetPose(this.model, view, this.rig.camera, this.aspect), animate);
  }

  /** 只让这几根经线保持原色，其余半透明（null 取消）。参数是经线下标。 */
  setHighlight(ends: ReadonlySet<number> | null): void {
    this.highlight = ends;
    this.applyHighlight();
    this.invalidate();
  }

  /** 深色背景下把环境光调亮一点，深色木件才不会糊进背景里。 */
  setDark(dark: boolean): void {
    this.sky.intensity = dark ? 3.4 : 2.7;
    this.invalidate();
  }

  /** 真正重绘一帧（若需要）。返回是否画了。 */
  render(): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    this.renderer.render(this.scene, this.rig.camera);
    this.onLayout();
    return true;
  }

  /** 上一帧的绘制统计：三角形数和绘制调用数（性能测量用）。 */
  stats(): { triangles: number; calls: number } {
    const { triangles, calls } = this.renderer.info.render;
    return { triangles, calls };
  }

  dispose(): void {
    this.clear();
    this.rig.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
    this.renderer.dispose();
  }

  // ———————————————————— 搭建 ————————————————————

  private clear(): void {
    this.root.clear();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.shaftGroups = [];
    this.anchors.clear();
  }

  private mesh(geometry: BufferGeometry, material: Material, part?: PartId): Mesh {
    this.disposables.push(geometry);
    const m = new Mesh(geometry, material);
    if (part) m.userData.part = part;
    return m;
  }

  private box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: Material,
    part?: PartId,
  ): Mesh {
    const m = this.mesh(new BoxGeometry(w, h, d), material, part);
    m.position.set(x, y, z);
    return m;
  }

  /** 沿 x 方向的圆柱（辊、梁）。 */
  private bar(radius: number, length: number, material: Material, part?: PartId): Mesh {
    const m = this.mesh(new CylinderGeometry(radius, radius, length, 20), material, part);
    m.rotation.z = Math.PI / 2;
    return m;
  }

  /** 换一种组织：按 model 重建全部网格。 */
  setModel(model: LoomModel): void {
    this.clear();
    this.model = model;
    this.highlight = null;
    const { xMin, xMax } = model;
    const xl = xMin - 0.55;
    const xr = xMax + 0.55;
    const span = xr - xl;
    const xc = (xl + xr) / 2;
    const dims = frameDims(model);
    const { maxLift, floor } = dims;
    this.halfTop = dims.halfTop;
    this.halfBottom = dims.halfBottom;
    const M = this.materials;

    // —— 经线 ——
    let maxPts = 0;
    const warpSpecs: TubeSpec[] = model.ends.map((e) => {
      const points = model.nFront + (e.stationZ.length - model.nFront - 1) * 3 + 1;
      maxPts = Math.max(maxPts, points);
      const isDoup = e.kind === 'doup' && !e.plain;
      return {
        points,
        radius: e.radius,
        color: rgb(isDoup ? PALETTE.doup : PALETTE.ground),
        twist: isDoup,
      };
    });
    this.warps = new TubeBatch(warpSpecs, WARP_RADIAL, [0, 1, 0]);
    this.warpMesh = new Mesh(this.warps.geometry, [M.yarn, M.yarnDim]);
    this.setupDynamic(this.warpMesh, model);
    this.root.add(this.warpMesh);

    // —— 纬线 ——
    // 地纬、通梭附加纬、挖梭附加纬各一池。纬线一梭梭往后移，管的颜色跟着它所在的纱换。
    const weftPts = model.weftX.length + 1;
    maxPts = Math.max(maxPts, weftPts);
    const probe = maxWeftRows(model) + 2;
    const reps = Math.ceil(probe / model.period) + 1;
    this.weftPools = [];
    for (const kind of ['ground', 'through', 'patch'] as const) {
      const segs = model.segs.flat().filter((g) => model.streams[g.stream]?.kind === kind);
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
      const mesh = new Mesh(batch.geometry, kind === 'through' ? M.weftShiny : M.weft);
      mesh.userData.part = 'weft';
      this.setupDynamic(mesh, model);
      this.root.add(mesh);
      this.disposables.push(batch);
      this.weftPools.push({ kind, batch, lines, keyOf: new Float64Array(lines).fill(NaN) });
    }
    this.scratch = new Float32Array(maxPts * 3);

    // —— 挖梭的小纬管 ——
    this.bobbins = null;
    if (model.streams.some((st) => st.kind === 'patch')) {
      const geo = new CylinderGeometry(0.035, 0.035, 0.28, 8);
      geo.rotateZ(Math.PI / 2);
      this.disposables.push(geo);
      this.bobbins = new InstancedMesh(geo, M.instanced, model.maxSegs);
      this.bobbins.frustumCulled = false;
      this.bobbins.userData.part = 'shuttle';
      this.bobbinStream.length = model.maxSegs;
      this.bobbinStream.fill(-2);
      this.root.add(this.bobbins);
    }

    // —— 花部的衬底（只有带花纹的组织才有）——
    this.motif = null;
    if (model.weave.motif) {
      const plane = new PlaneGeometry(1, 1);
      plane.rotateX(-Math.PI / 2);
      this.disposables.push(plane);
      this.motif = new InstancedMesh(plane, M.motif, probe * model.weave.groups.length);
      this.motif.frustumCulled = false;
      this.motif.count = 0;
      this.root.add(this.motif);
    }

    // —— 线环 ——
    if (model.loops.length) {
      this.loops = new TubeBatch(
        model.loops.map((l) => ({
          points: (l.under.length + 1) * 4 + 1,
          radius: DIM.rLoop,
          color: rgb(PALETTE.loop),
        })),
        5,
        [0, 0, 1],
      );
      const loopMesh = new Mesh(this.loops.geometry, M.loop);
      loopMesh.userData.part = 'loop';
      this.setupDynamic(loopMesh, model);
      this.root.add(loopMesh);
      const ring = new TorusGeometry(DIM.rDoup + DIM.rLoop + 0.004, DIM.rLoop, 6, 14);
      this.disposables.push(ring);
      this.loopRings = new InstancedMesh(ring, M.instanced, model.loops.length);
      this.loopRings.userData.part = 'loop';
      this.loopRings.frustumCulled = false;
      const c = new Color(PALETTE.loop);
      for (let i = 0; i < model.loops.length; i++) this.loopRings.setColorAt(i, c);
      this.root.add(this.loopRings);
    } else {
      this.loops = null;
      this.loopRings = null;
    }
    this.disposables.push(this.warps);
    if (this.loops) this.disposables.push(this.loops);

    // —— 综丝与综眼 ——
    const wireGeo = new CylinderGeometry(0.011, 0.011, 1, 5);
    const eyeGeo = new TorusGeometry(0.05, 0.012, 5, 10);
    this.disposables.push(wireGeo, eyeGeo);
    this.wireMesh = new InstancedMesh(wireGeo, M.instanced, model.wires.length);
    this.eyeMesh = new InstancedMesh(eyeGeo, M.instanced, model.wires.length);
    this.wireMesh.frustumCulled = false;
    this.eyeMesh.frustumCulled = false;
    model.wires.forEach((w, i) => {
      const c = new Color(PALETTE.heald[w.kind]);
      this.wireMesh?.setColorAt(i, c);
      this.eyeMesh?.setColorAt(i, c);
    });
    this.wireMesh.userData.wires = true;
    this.eyeMesh.userData.wires = true;
    this.root.add(this.wireMesh, this.eyeMesh);

    // —— 综框 ——
    model.shafts.forEach((s) => {
      const doup = s.kind === 'doupA' || s.kind === 'doupB';
      const part = HEALD_PART[s.kind];
      const mat = new MeshLambertMaterial({ color: PALETTE.heald[s.kind] });
      this.disposables.push(mat);
      const g = new Group();
      g.position.z = s.z;
      if (s.individual) {
        // 每根综丝独立提升：只有固定的导板，综丝从板里穿过。
        g.add(this.box(span, 0.1, 0.09, xc, -this.halfBottom - 0.35, 0, mat, part));
        if (!doup) {
          // 上导板用两根立柱和下导板连成固定的架子，不然像悬在半空。
          const lo = -this.halfBottom - 0.35;
          const hi = 2 * maxLift + 0.7;
          g.add(this.box(span, 0.1, 0.09, xc, hi, 0, mat, part));
          for (const x of [xl, xr]) {
            g.add(this.box(0.07, hi - lo, 0.07, x, (hi + lo) / 2, 0, mat, part));
          }
        }
        this.root.add(g);
      } else {
        const bottom = doup ? -1.8 : -this.halfBottom;
        const top = doup ? -1.0 : this.halfTop;
        g.add(this.box(span, 0.1, 0.07, xc, bottom, 0, mat, part));
        if (!doup) g.add(this.box(span, 0.1, 0.07, xc, top, 0, mat, part));
        for (const x of [xl, xr]) {
          g.add(this.box(0.07, top - bottom, 0.07, x, (top + bottom) / 2, 0, mat, part));
        }
        this.root.add(g);
        this.shaftGroups.push({ group: g, wire: s.wires[0] ?? 0 });
      }
    });

    // —— 筘或打纬刀 ——
    this.beater = new Group();
    if (model.weave.beater === 'reed') {
      const top = SIGMA * model.z.beaterRest + 0.28;
      const bottom = -0.5;
      this.beater.add(this.box(span, 0.1, 0.1, xc, top, 0, M.woodDark, 'reed'));
      this.beater.add(this.box(span, 0.14, 0.12, xc, bottom, 0, M.woodDark, 'reed'));
      const dentGeo = new BoxGeometry(0.014, top - bottom, 0.06);
      this.disposables.push(dentGeo);
      const dents = new InstancedMesh(dentGeo, M.steel, model.dents.length);
      dents.userData.part = 'reed';
      model.dents.forEach((x, i) => {
        dents.setMatrixAt(i, this.mat4.makeTranslation(x, (top + bottom) / 2, 0));
      });
      this.beater.add(dents);
      this.anchors.set('reed', new Vector3(xr, top, 0));
    } else {
      this.beater.add(this.swordMesh(span + 0.6, xc));
      this.anchors.set('sword', new Vector3(xr + 0.2, 0.1, 0.25));
    }
    this.root.add(this.beater);

    // —— 卷布辊 ——
    const R = DIM.rollerRadius;
    this.roller = new Group();
    this.roller.position.set(0, -R, model.z.roller);
    const core = this.bar(R - 0.12, span + 0.5, M.wood, 'roller');
    core.position.x = xc;
    this.roller.add(core);
    for (const x of [xl - 0.25, xr + 0.25]) {
      const cap = this.bar(R + 0.02, 0.08, M.woodDark, 'roller');
      cap.position.x = x;
      this.roller.add(cap);
      // 辊端的把手，转起来能看出卷取。
      const peg = this.box(0.06, 2 * R + 0.5, 0.06, x, 0, 0, M.woodDark, 'roller');
      this.roller.add(peg);
    }
    this.root.add(this.roller);
    this.anchors.set('roller', new Vector3(xr + 0.3, 0.05, model.z.roller));

    // —— 地经后梁、松经杆、经轴 ——
    const beam = this.bar(0.1, span + 0.3, M.wood, 'backBeam');
    beam.position.set(xc, -DIM.rGround - 0.1, model.z.backBeam);
    this.root.add(beam);
    this.anchors.set('backBeam', new Vector3(xr + 0.15, -0.1, model.z.backBeam));

    this.easer = new Group();
    const easerBar = this.bar(0.07, span + 0.3, M.woodDark, 'easer');
    easerBar.position.set(xc, DIM.easerY - DIM.rDoup - 0.07, 0);
    this.easer.add(easerBar);
    this.root.add(this.easer);

    const groundBeam = this.bar(0.3, span, M.groundYarn, 'groundWarp');
    groundBeam.position.set(xc, model.groundBeam[0] - 0.15, model.groundBeam[1] + 0.27);
    const doupBeam = this.bar(0.26, span, M.doupYarn, 'doupWarp');
    doupBeam.position.set(xc, model.doupBeam[0] - 0.13, model.doupBeam[1] + 0.23);
    this.root.add(groundBeam, doupBeam);
    for (const b of [groundBeam, doupBeam]) {
      for (const x of [xl - 0.02, xr + 0.02]) {
        const flange = this.bar(0.42, 0.06, M.woodDark);
        flange.position.set(x, b.position.y, b.position.z);
        this.root.add(flange);
      }
    }

    // —— 机架 ——
    const { zFront, zBack } = dims;
    for (const x of [xl - 0.32, xr + 0.32]) {
      this.root.add(
        this.box(0.12, 0.14, zBack - zFront, x, floor, (zFront + zBack) / 2, M.woodDark),
      );
      // 前柱托着卷布辊，后柱托着后梁、松经杆和经轴。
      this.root.add(
        this.box(0.12, -R - floor, 0.12, x, (floor - R) / 2, model.z.roller, M.woodDark),
      );
      const zb = model.z.easerRest + 0.2;
      this.root.add(this.box(0.12, 0.7 - floor, 0.12, x, (floor + 0.7) / 2, zb, M.woodDark));
    }
    // 架综的高架、踏板和提综的连杆都省略了：它们会挡住最该看清的地方。

    // —— 梭子与梭箱 ——
    // 每种用梭子投的纬纱一把梭子；第二把起的梭箱依次往外排，共用一块梭箱板。
    this.shuttles = model.shuttles.map((st) => {
      const g = new Group();
      const hull = this.mesh(new SphereGeometry(1, 14, 8), M.wood, 'shuttle');
      hull.scale.set(0.52, 0.085, 0.15);
      const color = model.streams[st]?.color ?? 'plain';
      const yarn = new MeshLambertMaterial({ color: PALETTE.wefts[color] });
      this.disposables.push(yarn);
      const pirn = this.mesh(new CylinderGeometry(0.05, 0.05, 0.5, 8), yarn, 'shuttle');
      pirn.rotation.z = Math.PI / 2;
      pirn.position.y = 0.045;
      g.add(hull, pirn);
      this.root.add(g);
      return g;
    });
    const extra = (model.shuttles.length - 1) * DIM.boxStep;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? xMin - DIM.boxOffset : xMax + DIM.boxOffset;
      const x = x0 + (side * extra) / 2;
      // 有几把梭子时梭箱板放低：不用的梭子搁在板上，投梭的那把从它上面飞过。
      const y = model.shuttleY - 0.13 - (model.shuttles.length > 1 ? DIM.shuttleDrop : 0);
      this.root.add(
        this.box(1.25 + extra, 0.05, 0.5, x, y, model.z.shuttle, M.woodDark, 'shuttle'),
      );
      // 梭箱的支脚，立在机架的地梁上。
      const leg = side < 0 ? xl - 0.32 : xr + 0.32;
      this.root.add(
        this.box(0.08, y - floor, 0.08, leg, (y + floor) / 2, model.z.shuttle, M.woodDark),
      );
    }

    // 标签的锚点都放在幅宽中间偏右一点：总览里看得到，特写里也不会跑出画面。
    const ax = xc + 1.0;
    this.anchors.set('fell', new Vector3(xc + 1.25, 0.02, 0));
    this.anchors.set('easer', new Vector3(ax, DIM.easerY, model.z.easerRest));
    this.anchors.get('backBeam')?.setX(ax);
    this.anchors.get('reed')?.setX(xc + 0.6);
    this.anchors.get('roller')?.set(xc - 1.2, 0.02, model.z.roller);
    this.anchors.set('shuttle', new Vector3());
    this.anchors.set('loop', new Vector3());
    this.anchorWire.clear();
    for (const s of model.shafts) {
      const part = HEALD_PART[s.kind];
      if (this.anchorWire.has(part)) continue;
      // 取这片综上离锚点最近的那根综丝。
      let best = s.wires[0] ?? 0;
      for (const w of s.wires) {
        const a = model.wires[w];
        const b = model.wires[best];
        if (a && b && Math.abs(a.x - ax) < Math.abs(b.x - ax)) best = w;
      }
      this.anchorWire.set(part, best);
      this.anchors.set(part, new Vector3());
    }
    this.applyHighlight();
    this.rig.goTo(presetPose(model, this.view, this.rig.camera, this.aspect), false);
    this.invalidate();
  }

  private setupDynamic(mesh: Mesh, model: LoomModel): void {
    mesh.frustumCulled = false;
    // 顶点每帧都在变，给一个固定的大包围球，点选时不必重算。
    mesh.geometry.boundingSphere = new Sphere(
      new Vector3(0, 0, (model.zStart + model.doupBeam[1]) / 2),
      (model.doupBeam[1] - model.zStart) / 2 + (model.xMax - model.xMin) + 4,
    );
  }

  /** 打纬刀：前薄后厚的木刀，斜着躺在梭口里。 */
  private swordMesh(length: number, xc: number): Mesh {
    const depth = 0.55;
    const thin = 0.012;
    const thick = 0.09;
    const h = length / 2;
    // 截面是个楔形（z 向前薄后厚），沿 x 拉伸。
    const quad = (pts: number[][]): number[] => {
      const [a, b, c, d] = pts as [number[], number[], number[], number[]];
      return [...a, ...b, ...c, ...a, ...c, ...d];
    };
    const f = (x: number, top: boolean, back: boolean): number[] => [
      x,
      ((top ? 1 : -1) * (back ? thick : thin)) / 2,
      back ? depth : 0,
    ];
    const pos = [
      ...quad([f(-h, true, false), f(h, true, false), f(h, true, true), f(-h, true, true)]),
      ...quad([f(-h, false, false), f(-h, false, true), f(h, false, true), f(h, false, false)]),
      ...quad([f(-h, true, true), f(h, true, true), f(h, false, true), f(-h, false, true)]),
      ...quad([f(-h, true, false), f(-h, false, false), f(h, false, false), f(h, true, false)]),
      ...quad([f(-h, true, false), f(-h, true, true), f(-h, false, true), f(-h, false, false)]),
      ...quad([f(h, true, false), f(h, false, false), f(h, false, true), f(h, true, true)]),
    ];
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.computeVertexNormals();
    const m = this.mesh(geo, this.materials.sword, 'sword');
    m.position.x = xc;
    m.userData.length = length;
    return m;
  }

  private applyHighlight(): void {
    const { warps, warpMesh, model } = this;
    if (!warps || !warpMesh || !model) return;
    const geo = warps.geometry;
    geo.clearGroups();
    model.ends.forEach((_, i) => {
      const [start, count] = warps.indexRange[i] as [number, number];
      const dim = this.highlight !== null && !this.highlight.has(i);
      geo.addGroup(start, count, dim ? 1 : 0);
    });
    // 半透明的线后画，免得挡住高亮的那组。
    warpMesh.renderOrder = this.highlight !== null ? 1 : 0;
  }

  // ———————————————————— 逐帧更新 ————————————————————

  /** 卷布辊顶点之外的布，贴着辊面弯下去。原地改写 x、y、z。 */
  private bend(buf: Float32Array, o: number, zr: number): void {
    const z = buf[o + 2] as number;
    if (z >= zr) return;
    const R = DIM.rollerRadius;
    const a = (zr - z) / R;
    const rad = R + (buf[o + 1] as number);
    buf[o + 1] = -R + rad * Math.cos(a);
    buf[o + 2] = zr - rad * Math.sin(a);
  }

  /**
   * 给一条纬线管上色。附加纬在布背的那几段（经线压在它上面）调暗，
   * 俯视时浮在布面的金线、彩纬才显得出花纹。
   */
  private colorWeft(pool: WeftPool, line: number, frame: Frame, i: number): void {
    const model = this.model;
    if (!model) return;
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

  /** 把 core 算出的一帧写进网格。 */
  update(frame: Frame): void {
    const { model, warps, scratch } = this;
    if (!model || !warps) return;
    const zr = model.z.roller;
    const nf = model.nFront;

    // 经线：布面段照抄（过辊处弯下去），综区的拐点倒个小圆角。
    model.ends.forEach((e, ei) => {
      const src = frame.warps[ei] as Float32Array;
      const ns = e.stationZ.length;
      scratch.set(src.subarray(0, nf * 3));
      for (let i = 0; i < nf && (scratch[i * 3 + 2] as number) < zr; i++)
        this.bend(scratch, i * 3, zr);
      let o = nf * 3;
      for (let i = nf; i < ns - 1; i++) {
        const p = (i - 1) * 3;
        const k = i * 3;
        const q = (i + 1) * 3;
        for (let c = 0; c < 3; c++) {
          const kv = src[k + c] as number;
          scratch[o + c] = kv;
          scratch[o + 3 + c] = kv;
          scratch[o + 6 + c] = kv;
        }
        const lp = Math.hypot(
          (src[p] as number) - (src[k] as number),
          (src[p + 1] as number) - (src[k + 1] as number),
          (src[p + 2] as number) - (src[k + 2] as number),
        );
        const lq = Math.hypot(
          (src[q] as number) - (src[k] as number),
          (src[q + 1] as number) - (src[k + 1] as number),
          (src[q + 2] as number) - (src[k + 2] as number),
        );
        const tp = lp > 1e-6 ? Math.min(CORNER / lp, 0.45) : 0;
        const tq = lq > 1e-6 ? Math.min(CORNER / lq, 0.45) : 0;
        for (let c = 0; c < 3; c++) {
          const kv = src[k + c] as number;
          const a = kv + ((src[p + c] as number) - kv) * tp;
          const b = kv + ((src[q + c] as number) - kv) * tq;
          scratch[o + c] = a;
          scratch[o + 3 + c] = (a + 2 * kv + b) / 4;
          scratch[o + 6 + c] = b;
        }
        o += 9;
      }
      scratch[o] = src[ns * 3 - 3] as number;
      scratch[o + 1] = src[ns * 3 - 2] as number;
      scratch[o + 2] = src[ns * 3 - 1] as number;
      warps.setLine(ei, scratch, o / 3 + 1);
    });
    warps.commit();

    // 纬线：按纱的种类分进各池，管的颜色跟着纱走。
    const used = this.weftPools.map(() => 0);
    for (let i = 0; i < frame.weftCount; i++) {
      const st = frame.weftStream[i] as number;
      const stream = model.streams[st];
      const pi = this.weftPools.findIndex((p) => p.kind === stream?.kind);
      const pool = this.weftPools[pi];
      if (!pool || !stream) continue;
      const line = used[pi] as number;
      if (line >= pool.lines) continue;
      used[pi] = line + 1;
      const key = frame.weftKey[i] as number;
      if (pool.kind === 'ground' ? Number.isNaN(pool.keyOf[line]) : pool.keyOf[line] !== key) {
        this.colorWeft(pool, line, frame, i);
        pool.keyOf[line] = key;
      }
      const src = frame.wefts[i] as Float32Array;
      const count = frame.weftPoints[i] as number;
      if ((src[5] as number) < zr || (src[2] as number) < zr) {
        scratch.set(src.subarray(0, count * 3));
        for (let k = 0; k < count; k++) this.bend(scratch, k * 3, zr);
        pool.batch.setLine(line, scratch, count);
      } else {
        pool.batch.setLine(line, src, count);
      }
    }
    this.weftPools.forEach((pool, pi) => {
      // 没用到的纬线收成一个点，藏进卷布辊里。
      scratch[0] = 0;
      scratch[1] = -DIM.rollerRadius;
      scratch[2] = zr;
      for (let line = used[pi] as number; line < pool.lines; line++)
        pool.batch.setLine(line, scratch, 1);
      pool.batch.commit();
    });

    // 挖梭的小纬管：只在投纬时出现在纱头上。
    if (this.bobbins) {
      const color = new Color();
      for (let k = 0; k < model.maxSegs; k++) {
        const b = k * 4;
        const size = frame.bobbins[b + 3] as number;
        this.mat4
          .makeScale(size, size, size)
          .setPosition(
            frame.bobbins[b] as number,
            frame.bobbins[b + 1] as number,
            frame.bobbins[b + 2] as number,
          );
        this.bobbins.setMatrixAt(k, this.mat4);
        const st = frame.bobbinStream[k] as number;
        if (st >= 0 && st !== this.bobbinStream[k]) {
          color.set(PALETTE.wefts[model.streams[st]?.color ?? 'plain']);
          this.bobbins.setColorAt(k, color);
          this.bobbinStream[k] = st;
          if (this.bobbins.instanceColor) this.bobbins.instanceColor.needsUpdate = true;
        }
      }
      this.bobbins.instanceMatrix.needsUpdate = true;
    }

    // 花部衬底：垫在已经织好的那几梭下面，跟着布走。
    const cells = model.weave.motif;
    if (this.motif && cells) {
      const { groups, ends } = model.weave;
      const mid = Math.floor((model.weftX.length + 1) / 2) * 3 + 2;
      let n = 0;
      for (let i = 0; i < frame.weftCount; i++) {
        if (frame.weftStream[i] !== 0) continue;
        const z = (frame.wefts[i] as Float32Array)[mid] as number;
        if (z > 0.001 || z < zr + 0.3) continue;
        const r = (((frame.weftRow[i] as number) % model.period) + model.period) % model.period;
        const depth =
          ((model.gapBefore[r] as number) + (model.gapBefore[(r + 1) % model.period] as number)) /
          2;
        const flags = cells[r];
        for (let g = 0; g < groups.length; g++) {
          if (!flags?.[g]) continue;
          const x = ends[(groups[g] as GroupDef).doup]?.x ?? 0;
          const next = ends[groups[g + 1]?.doup ?? -1]?.x ?? x + this.motifPitch;
          this.motifPitch = next - x;
          this.mat4
            .makeScale(this.motifPitch, 1, depth)
            .setPosition(x - this.motifPitch / 4, -0.17, z);
          this.motif.setMatrixAt(n++, this.mat4);
        }
      }
      this.motif.count = n;
      this.motif.instanceMatrix.needsUpdate = true;
    }

    // 线环与套在绞经上的小环。
    if (this.loops && this.loopRings) {
      frame.loops.forEach((buf, i) => {
        const n = buf.length / 3;
        this.loops?.setLine(i, buf, n);
        this.loopRings?.setMatrixAt(
          i,
          this.mat4.makeTranslation(
            buf[n * 3 - 3] as number,
            buf[n * 3 - 2] as number,
            buf[n * 3 - 1] as number,
          ),
        );
      });
      this.loops.commit();
      this.loopRings.instanceMatrix.needsUpdate = true;
      const first = frame.loops[Math.floor(frame.loops.length / 2)];
      if (first) {
        const mid = Math.floor(first.length / 6) * 3;
        this.anchors
          .get('loop')
          ?.set(first[mid] as number, first[mid + 1] as number, first[mid + 2] as number);
      }
    }

    // 综丝：只改高度。
    const { wireMesh, eyeMesh } = this;
    if (wireMesh && eyeMesh) {
      model.wires.forEach((w, i) => {
        const y = frame.wireY[i] as number;
        const doup = w.kind === 'doupA' || w.kind === 'doupB';
        const shaft = model.shafts[w.shaft];
        // 绞综从下往上立，顶端出线环；地综、后综的综丝上下贯通，中间是综眼。
        const lo = !doup
          ? y - this.halfBottom
          : shaft?.individual
            ? -this.halfBottom - 0.3
            : y - 1.65;
        const hi = doup ? y : y + this.halfTop;
        this.mat4.makeScale(1, hi - lo, 1).setPosition(w.x, (hi + lo) / 2, w.z);
        wireMesh.setMatrixAt(i, this.mat4);
        if (doup) this.mat4.makeScale(0.55, 0.55, 0.55).setPosition(w.x, y, w.z);
        else this.mat4.makeTranslation(w.x, y, w.z);
        eyeMesh.setMatrixAt(i, this.mat4);
      });
      wireMesh.instanceMatrix.needsUpdate = true;
      eyeMesh.instanceMatrix.needsUpdate = true;
    }
    for (const s of this.shaftGroups) {
      const w = model.wires[s.wire];
      const y = frame.wireY[s.wire] as number;
      const doup = w?.kind === 'doupA' || w?.kind === 'doupB';
      // 绞综的综框跟着顶端走；地综、后综的综框以综眼为中心。
      s.group.position.y = doup ? y + DIM.restDrop : y;
    }
    for (const [part, wi] of this.anchorWire) {
      const w = model.wires[wi];
      if (!w) continue;
      const doup = w.kind === 'doupA' || w.kind === 'doupB';
      // 绞综的标签指在综丝中段，地综、后综的指在综眼上方。
      this.anchors.get(part)?.set(w.x, (frame.wireY[wi] as number) + (doup ? -0.45 : 0.4), w.z);
    }

    // 筘 / 打纬刀。
    if (this.beater) {
      if (model.weave.beater === 'reed') {
        this.beater.position.set(0, 0, frame.beaterZ);
        this.anchors.get('reed')?.setZ(frame.beaterZ);
      } else {
        // 刀刃贴着新纬，刀身沿梭口的中分面斜躺；抽刀时沿纬向滑出去。
        const z = frame.beaterZ - DIM.beaterContact + DIM.rWeft + 0.012;
        const slope = model.shuttleY / model.z.shuttle;
        const sword = this.beater.children[0];
        const length = (sword?.userData.length as number | undefined) ?? 8;
        this.beater.position.set((1 - frame.beaterIn) * (length + 0.4), slope * z + 0.004, z);
        this.beater.rotation.x = -Math.atan(slope);
        const mid = (model.xMin + model.xMax) / 2;
        this.anchors
          .get('sword')
          ?.set(mid + 0.6 + this.beater.position.x, slope * z + 0.1, z + 0.25);
      }
    }

    if (this.easer) {
      this.easer.position.z = frame.easerZ;
      this.anchors.get('easer')?.setZ(frame.easerZ);
    }
    if (this.roller) this.roller.rotation.x = -frame.advance / DIM.rollerRadius;
    this.shuttles.forEach((g, q) => {
      const pose = frame.shuttles[q];
      if (pose) g.position.set(pose.x, pose.y, pose.z);
    });
    this.anchors.get('shuttle')?.set(frame.shuttle.x, frame.shuttle.y + 0.12, frame.shuttle.z);
    this.invalidate();
  }

  // ———————————————————— 标签与点选 ————————————————————

  /** 各部件标签在画布上的位置。 */
  labelAnchors(): LabelAnchor[] {
    const out: LabelAnchor[] = [];
    const cam = this.rig.camera;
    for (const [id, p] of this.anchors) {
      this.v3.copy(p).project(cam);
      const x = (this.v3.x * 0.5 + 0.5) * this.width;
      const y = (-this.v3.y * 0.5 + 0.5) * this.height;
      const visible =
        this.v3.z > -1 &&
        this.v3.z < 1 &&
        x > 8 &&
        x < this.width - 8 &&
        y > 8 &&
        y < this.height - 8;
      out.push({ id, x, y, visible });
    }
    return out;
  }

  /** 画布上某点（相对画布的 CSS 像素）下面是哪个部件。 */
  pick(x: number, y: number): PartId | null {
    const { model, warps, warpMesh } = this;
    if (!model) return null;
    const ndc = new Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const hits = this.raycaster.intersectObjects(this.root.children, true);
    for (const hit of hits) {
      if (
        hit.object === warpMesh &&
        warps &&
        hit.faceIndex !== undefined &&
        hit.faceIndex !== null
      ) {
        const at = hit.faceIndex * 3;
        const ei = warps.indexRange.findIndex(([s, c]) => at >= s && at < s + c);
        const e = model.ends[ei];
        // 高亮模式下，半透明的线不拦点击。
        if (e && this.highlight !== null && !this.highlight.has(ei)) continue;
        return e?.kind === 'doup' && !e.plain ? 'doupWarp' : 'groundWarp';
      }
      if (hit.object.userData.wires && hit.instanceId !== undefined) {
        const w = model.wires[hit.instanceId];
        if (w) return HEALD_PART[w.kind];
      }
      let o: Object3D | null = hit.object;
      while (o) {
        const part = o.userData.part as PartId | undefined;
        if (part) return part;
        o = o.parent;
      }
    }
    return null;
  }
}
