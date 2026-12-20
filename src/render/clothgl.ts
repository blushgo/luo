import { TABLE_WIDTH, packNodes, segmentTable, tableRows, tiling } from './clothmesh';
import type { ClothMesh } from './clothmesh';
import {
  BLUR_FRAG,
  COVER_FRAG,
  SCREEN_VERT,
  SEGMENT_VERT,
  SHADE_FRAG,
  TOP_FRAG,
  UNDER_FRAG,
} from './clothshaders';
import { dyeColors, DYE_PATTERNS } from './dyes';
import type { Dye } from './dyes';
import { samplesPerAxis } from './sampling';
import { SILK, lightVector } from './swatch2d';
import type { FabricLook } from './swatch2d';

/** 细丝绕着纱轴转：每走一个模型单位，丝在截面上挪过这么多根（与 swatch2d 相同）。 */
const FILAMENT_TWIST = 1.6;
/** 影子的底稿抹开时前后各取几个纹素：底稿按这个数放粗。 */
const BLUR_TAPS = 4;

/** 画一帧要知道的事。 */
export interface ClothView {
  /** 输出像素。 */
  pxWidth: number;
  pxHeight: number;
  /** 布样的宽、长（模型单位）。 */
  width: number;
  length: number;
  /** 纱线粗细相对模型的倍数。 */
  thickness: number;
  /** 每个像素在每个方向上想取几个样（取样点太多时会自动减少）。 */
  samples: number;
  /** 衬底颜色（0xRRGGBB）。 */
  backing: number;
  fabric: FabricLook;
  /** 色织的配色；省略即本色。 */
  dye: Dye | null;
}

/**
 * 像真布的显卡画法：把布的一个循环单元铺成一块布，画到自己的一张（不显示的）画布上。
 * 几何那两遍只在纱的位置、画面大小变了的时候重做；影子的底稿另外在颜色变了的时候重做；
 * 只换光的方向时只重做最后的上色。
 *
 * 用不了 WebGL2（或着色器编译不过）时构造函数抛错，调用的一方改用 CPU 的画法。
 */
export class ClothGL {
  readonly canvas: HTMLCanvasElement;
  /** 上下文丢了：之后画不了，调用的一方改用 CPU 的画法。 */
  private lost = false;
  onLost: (() => void) | null = null;
  /** 最近一次 draw 有没有重做几何那一步（纱的位置或画面大小变了才重做；它比只换光费时得多）。 */
  redrew = false;
  private readonly gl: WebGL2RenderingContext;
  private readonly top: Program;
  private readonly under: Program;
  private readonly cover: Program;
  private readonly blur: Program;
  private readonly shade: Program;
  private readonly nodes: WebGLTexture;
  private readonly segs: WebGLTexture;
  private readonly yarns: WebGLTexture;
  private mesh: ClothMesh | null = null;
  private positions: Float32Array | null = null;
  private nodeData: Float32Array | null = null;
  /** 节点表按哪个粗细整理的（方向里含高度的放大倍数）。 */
  private packed = -1;
  private segCount = 0;
  private stride = 0;
  /** 记几何的几张纹理，和它们现在的大小。 */
  private readonly gA: WebGLTexture;
  private readonly gB: WebGLTexture;
  private readonly gC: WebGLTexture;
  private readonly gU: WebGLTexture;
  private readonly depth: WebGLRenderbuffer;
  private readonly fbTop: WebGLFramebuffer;
  private readonly fbUnder: WebGLFramebuffer;
  private gW = 0;
  private gH = 0;
  /** 影子的底稿（两张来回倒）。 */
  private readonly cover0: WebGLTexture;
  private readonly cover1: WebGLTexture;
  private readonly fbCover0: WebGLFramebuffer;
  private readonly fbCover1: WebGLFramebuffer;
  private cW = 0;
  private cH = 0;
  /** 现在几张纹理里存的是按什么画出来的。 */
  private geometryKey = '';
  private coverKey = '';
  /** 纱的位置每换一次加一。 */
  private version = 0;
  /** 纹理最大能有多宽。 */
  private readonly limit: number;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cloth__gl';
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) throw new Error('没有 WebGL2');
    this.gl = gl;
    this.canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        this.lost = true;
        this.onLost?.();
      },
      { once: true },
    );
    this.top = program(gl, SEGMENT_VERT, TOP_FRAG);
    this.under = program(gl, SEGMENT_VERT, UNDER_FRAG);
    this.cover = program(gl, SCREEN_VERT, COVER_FRAG);
    this.blur = program(gl, SCREEN_VERT, BLUR_FRAG);
    this.shade = program(gl, SCREEN_VERT, SHADE_FRAG);
    this.nodes = texture(gl, gl.NEAREST);
    this.segs = texture(gl, gl.NEAREST);
    this.yarns = texture(gl, gl.NEAREST);
    this.gA = texture(gl, gl.NEAREST);
    this.gB = texture(gl, gl.NEAREST);
    this.gC = texture(gl, gl.NEAREST);
    this.gU = texture(gl, gl.NEAREST);
    this.cover0 = texture(gl, gl.LINEAR);
    this.cover1 = texture(gl, gl.LINEAR);
    this.depth = gl.createRenderbuffer();
    this.fbTop = gl.createFramebuffer();
    this.fbUnder = gl.createFramebuffer();
    this.fbCover0 = gl.createFramebuffer();
    this.fbCover1 = gl.createFramebuffer();
    this.limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.resizeCover(1, 1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.BLEND);
    gl.disable(gl.DITHER);
    gl.depthFunc(gl.LESS);
  }

  dispose(): void {
    this.onLost = null;
    this.lost = true;
    const { gl } = this;
    if (gl.isContextLost()) return;
    gl.useProgram(null);
    for (const p of [this.top, this.under, this.cover, this.blur, this.shade])
      gl.deleteProgram(p.id);
    for (const fb of [this.fbTop, this.fbUnder, this.fbCover0, this.fbCover1])
      gl.deleteFramebuffer(fb);
    gl.deleteRenderbuffer(this.depth);
    for (const tex of [
      this.nodes,
      this.segs,
      this.yarns,
      this.gA,
      this.gB,
      this.gC,
      this.gU,
      this.cover0,
      this.cover1,
    ])
      gl.deleteTexture(tex);
  }

  /** 换一个循环单元（换组织、花样时）。之后要再给一次位置。 */
  setMesh(mesh: ClothMesh): void {
    this.mesh = mesh;
    this.positions = null;
    this.nodeData = null;
    this.stride = 0;
    this.version++;
  }

  /** 纱的位置（各节点的 x、y、z，顺序与循环单元里的节点编号一致）。 */
  setPositions(positions: Float32Array): void {
    this.positions = positions;
    this.packed = -1;
    this.version++;
  }

  /** 有没有可画的东西。 */
  get ready(): boolean {
    return !this.lost && this.mesh !== null && this.positions !== null;
  }

  /** 画一帧到 {@link canvas}。画不了（上下文丢了、还没给数据）时返回 false。 */
  draw(view: ClothView): boolean {
    const { gl, mesh, positions } = this;
    if (this.lost || gl.isContextLost() || !mesh || !positions) return false;
    const { pxWidth: outW, pxHeight: outH, fabric } = view;
    const perUnit = outW / view.width;
    // 取样数：太多就减，纹理也不能超过显卡的上限。
    const { limit } = this;
    const ss = samplesPerAxis(outW, outH, view.samples, limit);
    const W = outW * ss;
    const H = outH * ss;
    const scale = perUnit * ss;
    if (this.canvas.width !== outW || this.canvas.height !== outH) {
      this.canvas.width = outW;
      this.canvas.height = outH;
    }

    // —— 表 ——
    // 一段纱在画面上不到两三个像素时隔几个节点连一段。
    const stride = Math.max(1, Math.min(4, Math.floor(2.5 / (mesh.spacing * perUnit))));
    if (stride !== this.stride) {
      const table = segmentTable(mesh, stride);
      this.segCount = table.count;
      this.stride = stride;
      upload(gl, this.segs, table.data);
      this.geometryKey = '';
    }
    if (this.packed !== view.thickness) {
      this.nodeData = packNodes(mesh, positions, view.thickness, this.nodeData ?? undefined);
      this.packed = view.thickness;
      upload(gl, this.nodes, this.nodeData);
      // 每根纱在一个循环里的长度也在这时更新了。
      upload(gl, this.yarns, mesh.yarns);
    }
    const tiles = tiling(mesh, view.width, view.length);

    // —— 几何 ——
    const geometryKey = [
      this.version,
      W,
      H,
      scale,
      view.thickness,
      fabric.uneven,
      stride,
      tiles.count,
    ].join(':');
    this.redrew = geometryKey !== this.geometryKey;
    if (this.redrew) {
      this.resizeGeometry(W, H);
      gl.viewport(0, 0, W, H);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      const instances = this.segCount * tiles.count[0] * tiles.count[1];
      const segment = (p: Program): void => {
        gl.useProgram(p.id);
        this.bind(p, 'uNodes', 0, this.nodes);
        this.bind(p, 'uSegs', 1, this.segs);
        this.bind(p, 'uYarns', 2, this.yarns);
        gl.uniform1i(p.at('uSegCount'), this.segCount);
        gl.uniform2i(p.at('uTiles'), tiles.count[0], tiles.count[1]);
        gl.uniform2i(p.at('uTile0'), tiles.first[0], tiles.first[1]);
        gl.uniform2f(p.at('uCell'), mesh.width, mesh.length);
        gl.uniform2f(p.at('uSize'), W, H);
        gl.uniform1f(p.at('uScale'), scale);
        gl.uniform1f(p.at('uThickness'), view.thickness);
        gl.uniform1f(p.at('uUneven'), fabric.uneven);
        gl.uniform1f(p.at('uTwist'), FILAMENT_TWIST);
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbTop);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
      gl.clearBufferiv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
      gl.clearBufferuiv(gl.COLOR, 2, [255, 255, 255, 255]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      segment(this.top);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instances);
      // 第二遍：跳过最上面那根纱。
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbUnder);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.clearBufferuiv(gl.COLOR, 0, [255, 255, 255, 255]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      segment(this.under);
      this.bind(this.under, 'uTop', 3, this.gC);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instances);
      gl.disable(gl.DEPTH_TEST);
      this.geometryKey = geometryKey;
      this.coverKey = '';
    }
    gl.disable(gl.DEPTH_TEST);

    // —— 颜色 ——
    const [warp, weft] = view.dye ? dyeColors(view.dye) : [SILK, SILK];
    const pattern = view.dye ? DYE_PATTERNS.indexOf(view.dye.pattern) : 0;
    const yarnUniforms = (p: Program): void => {
      this.bind(p, 'uYarns', 2, this.yarns);
      gl.uniform2i(p.at('uTile0'), tiles.first[0], tiles.first[1]);
      gl.uniform2i(p.at('uLanes'), mesh.groups, mesh.picks);
      gl.uniform3f(p.at('uWarp'), (warp >> 16) & 0xff, (warp >> 8) & 0xff, warp & 0xff);
      gl.uniform3f(p.at('uWeft'), (weft >> 16) & 0xff, (weft >> 8) & 0xff, weft & 0xff);
      gl.uniform1i(p.at('uPattern'), pattern);
    };

    // —— 影子的底稿 ——
    // 抹开的范围与 CPU 的画法相同（布离衬底的高度 × 0.6）；底稿放粗到这个范围只有几个纹素。
    const reach = Math.max(1, Math.round(fabric.lift * perUnit * 0.6));
    const block = Math.max(1, Math.floor(reach / BLUR_TAPS));
    const radius = Math.max(1, Math.round(reach / block));
    const cW = Math.ceil(outW / block);
    const cH = Math.ceil(outH / block);
    const shadowed = fabric.shadow > 0;
    const coverKey = [geometryKey, warp, weft, pattern, block, radius].join(':');
    if (shadowed && coverKey !== this.coverKey) {
      this.resizeCover(cW, cH);
      gl.viewport(0, 0, cW, cH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbCover0);
      gl.useProgram(this.cover.id);
      this.bind(this.cover, 'uC', 0, this.gC);
      gl.uniform1i(this.cover.at('uBlock'), block * ss);
      yarnUniforms(this.cover);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(this.blur.id);
      gl.uniform1i(this.blur.at('uRadius'), radius);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbCover1);
      this.bind(this.blur, 'uSrc', 0, this.cover0);
      gl.uniform2i(this.blur.at('uDir'), 1, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbCover0);
      this.bind(this.blur, 'uSrc', 0, this.cover1);
      gl.uniform2i(this.blur.at('uDir'), 0, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.coverKey = coverKey;
    }

    // —— 上色 ——
    const L = fabric.light
      ? lightVector(fabric.light)
      : lightVector({ azimuth: 230, elevation: 45 });
    const hl = Math.hypot(L[0], L[1], L[2] + 1);
    const p = this.shade;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, outW, outH);
    gl.useProgram(p.id);
    this.bind(p, 'uA', 0, this.gA);
    this.bind(p, 'uB', 1, this.gB);
    this.bind(p, 'uC', 3, this.gC);
    this.bind(p, 'uU', 4, this.gU);
    this.bind(p, 'uCover', 5, this.cover0);
    yarnUniforms(p);
    gl.uniform2f(p.at('uOut'), outW, outH);
    gl.uniform2f(p.at('uCoverSpan'), cW * block, cH * block);
    gl.uniform1i(p.at('uSamples'), ss);
    gl.uniform1f(p.at('uPerUnit'), perUnit);
    gl.uniform1f(p.at('uThickness'), view.thickness);
    gl.uniform3f(p.at('uL'), L[0], L[1], L[2]);
    gl.uniform3f(p.at('uH'), L[0] / hl, L[1] / hl, (L[2] + 1) / hl);
    gl.uniform2f(p.at('uShadowShift'), (-L[0] / L[2]) * perUnit, (-L[1] / L[2]) * perUnit);
    gl.uniform3f(
      p.at('uBacking'),
      (view.backing >> 16) & 0xff,
      (view.backing >> 8) & 0xff,
      view.backing & 0xff,
    );
    gl.uniform1f(p.at('uSheen'), fabric.sheen);
    gl.uniform1f(p.at('uShadow'), shadowed ? fabric.shadow : 0);
    gl.uniform1f(p.at('uLift'), fabric.lift);
    gl.uniform1f(p.at('uUneven'), fabric.uneven);
    gl.uniform1f(p.at('uTransl'), Math.min(1, Math.max(0, fabric.translucency ?? 0)));
    gl.uniform1f(p.at('uDrape'), fabric.drape ?? 0);
    gl.uniform1i(p.at('uFilaments'), Math.max(0, Math.round(fabric.filaments ?? 0)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return !gl.isContextLost();
  }

  private bind(p: Program, name: string, unit: number, tex: WebGLTexture): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(p.at(name), unit);
  }

  private resizeGeometry(W: number, H: number): void {
    if (W === this.gW && H === this.gH) return;
    const { gl } = this;
    this.gW = W;
    this.gH = H;
    const alloc = (tex: WebGLTexture, internal: number, format: number, type: number): void => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, W, H, 0, format, type, null);
    };
    alloc(this.gA, gl.RGBA16I, gl.RGBA_INTEGER, gl.SHORT);
    alloc(this.gB, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    alloc(this.gC, gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE);
    alloc(this.gU, gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
    const attach = (fb: WebGLFramebuffer, colors: WebGLTexture[]): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      colors.forEach((tex, i) =>
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, tex, 0),
      );
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('帧缓冲不完整');
    };
    attach(this.fbTop, [this.gA, this.gB, this.gC]);
    attach(this.fbUnder, [this.gU]);
  }

  private resizeCover(W: number, H: number): void {
    if (W === this.cW && H === this.cH) return;
    const { gl } = this;
    this.cW = W;
    this.cH = H;
    for (const [tex, fb] of [
      [this.cover0, this.fbCover0],
      [this.cover1, this.fbCover1],
    ] as const) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('阴影帧缓冲不完整');
    }
  }
}

/** 一段编译好的着色器程序，和按名字查到的各个量的位置。 */
interface Program {
  id: WebGLProgram;
  at(name: string): WebGLUniformLocation | null;
}

function program(gl: WebGL2RenderingContext, vert: string, frag: string): Program {
  const id = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('建不了着色器');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(`着色器编译不过：${gl.getShaderInfoLog(shader) ?? ''}`);
    gl.attachShader(id, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS))
    throw new Error(`着色器连接不上：${gl.getProgramInfoLog(id) ?? ''}`);
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    id,
    at(name) {
      let loc = cache.get(name);
      if (loc === undefined) {
        loc = gl.getUniformLocation(id, name);
        cache.set(name, loc);
      }
      return loc;
    },
  };
}

function texture(gl: WebGL2RenderingContext, filter: number): WebGLTexture {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

/** 把一张按 TABLE_WIDTH 折行的表传上去（每个纹素 4 个浮点数）。 */
function upload(gl: WebGL2RenderingContext, tex: WebGLTexture, data: Float32Array): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    TABLE_WIDTH,
    tableRows(data.length / 4),
    0,
    gl.RGBA,
    gl.FLOAT,
    data,
  );
}
