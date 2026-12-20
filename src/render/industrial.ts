import type { Group } from 'three';
import {
  CanvasTexture,
  NeutralToneMapping,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitRig, industrialPose } from './camera';
import type { IndustrialView } from './camera';

/** The small floor falloff anchors the levelling feet even with the studio lights off axis. */
function floorShade() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  function falloff(x: number, y: number, w: number, h: number, opacity: number) {
    ctx.save();
    ctx.translate(256 + x * 64, 256 + y * 64);
    ctx.scale(w * 64, h * 64);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(18,39,40,' + opacity + ')');
    g.addColorStop(0.52, 'rgba(18,39,40,' + opacity * 0.48 + ')');
    g.addColorStop(1, 'rgba(18,39,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  falloff(0, -0.03, 2.72, 1.61, 0.34);
  for (const x of [-1.255, 1.255]) {
    falloff(x, 0, 0.49, 1.48, 0.39);
    for (const y of [0.73, -0.04, -0.87]) falloff(x, y, 0.23, 0.21, 0.72);
  }
  const shade = new Mesh(
    new PlaneGeometry(8, 8),
    new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = -0.001;
  return shade;
}

export class IndustrialScene {
  private readonly world = new Scene();
  private readonly renderer: WebGLRenderer;
  private readonly rig: OrbitRig;
  private readonly sun = new DirectionalLight(0xfff2d9, 2.05);
  private readonly reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly observer: ResizeObserver;
  private view: IndustrialView = 'whole';
  private frame = 0;
  private previous = 0;
  private width = 0;
  private height = 0;
  private pixelRatio = 0;
  private suspended = false;
  private ready = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onLost: (lost: boolean) => void,
  ) {
    const renderer = (this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    }));
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 0.86;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.rig = new OrbitRig(canvas);
    this.rig.camera.fov = 26;
    this.rig.camera.near = 0.025;
    this.rig.camera.far = 100;
    this.rig.onChange = () => this.request();
    this.sun.position.set(-3.3, 6.6, 4.4);
    this.sun.target.position.set(0, 1.33, 0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(2048);
    Object.assign(this.sun.shadow.camera, {
      left: -3,
      right: 3,
      top: 3,
      bottom: -3,
      near: 0.5,
      far: 16,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00022;
    this.sun.shadow.normalBias = 0.003;
    this.sun.shadow.radius = 3;
    const rim = new DirectionalLight(0xd0f0ff, 1.21);
    rim.position.set(3, 4, -4);
    this.world.add(this.sun, this.sun.target, rim, new HemisphereLight(0xe3efff, 0xecd6b8, 0.53));
    this.world.add(floorShade());
    this.environment();
    this.observer = new ResizeObserver(() => this.request());
    this.observer.observe(canvas);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.suspended = true;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.canvas.dataset.ready = 'false';
      this.onLost(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.suspended = false;
      this.environment();
      this.width = 0;
      this.request();
      this.onLost(false);
    });
  }

  private environment() {
    const pmrem = new PMREMGenerator(this.renderer);
    const studio = new RoomEnvironment();
    this.world.environment?.dispose();
    this.world.environment = pmrem.fromScene(studio, 0.04).texture;
    this.world.environmentIntensity = 0.74;
    studio.dispose();
    pmrem.dispose();
    this.renderer.shadowMap.needsUpdate = true;
  }

  async load(url: string) {
    const asset = await new GLTFLoader().loadAsync(url);
    this.mount(asset.scene);
  }

  private mount(group: Group) {
    group.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const material = obj.material;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (material instanceof MeshStandardMaterial && material.map)
        material.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    });
    this.world.add(group);
    this.ready = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.request();
  }

  // 修改画布尺寸会清空 WebGL 缓冲。观察器只请求下一帧，等到真正绘制时再调整尺寸。
  private fitBuffer() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const ratio = Math.min(Math.max(1.5, window.devicePixelRatio), 2, Math.sqrt(4300000 / w / h));
    if (w === this.width && h === this.height && ratio === this.pixelRatio) return;
    this.width = w;
    this.height = h;
    this.pixelRatio = ratio;
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this.rig.setAspect(w / h);
    this.rig.refit(industrialPose(this.view, this.rig.camera));
  }

  focus(id: IndustrialView) {
    this.view = id;
    this.rig.goTo(industrialPose(id, this.rig.camera), !this.reduce.matches);
  }
  move(dx: number, dy: number, factor: number) {
    this.rig.adjust(dx, dy, factor);
  }
  private request() {
    if (!this.frame && !this.suspended && this.ready)
      this.frame = requestAnimationFrame(this.render);
  }
  private render = (now: number) => {
    if (this.suspended) return;
    this.fitBuffer();
    this.frame = 0;
    const dt = this.previous ? Math.min(0.075, (now - this.previous) / 1000) : 1 / 60;
    this.previous = now;
    if (this.rig.animating) this.rig.tick(dt);
    const start = performance.now();
    this.renderer.render(this.world, this.rig.camera);
    if (import.meta.env.DEV || location.search.includes('measure=1')) {
      const { calls, triangles } = this.renderer.info.render;
      this.canvas.dataset.stats = JSON.stringify({
        calls,
        triangles,
        ms: performance.now() - start,
      });
    }
    if (this.canvas.dataset.ready !== 'true') this.canvas.dataset.ready = 'true';
  };
}
