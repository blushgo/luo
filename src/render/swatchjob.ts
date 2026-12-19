import {
  WEAVES,
  buildCell,
  buildLoom,
  buildSwatch,
  motifWidth,
  relaxCell,
  tileCell,
} from '../core';
import type { ClothCell, LoomModel, Motif, MotifScale, Swatch, WeaveId } from '../core';
import { rasterizeGeometry, shadeSwatch } from './swatch2d';
import type { SwatchBuffer, SwatchStyle } from './swatch2d';

/** 一次布样绘制请求（主线程发给后台线程）。 */
export interface SwatchRequest {
  id: number;
  weave: WeaveId;
  motif: Motif | null;
  /** 花样放大倍数（没有花样时为 1）。 */
  scale: MotifScale;
  /** 布样的宽、长（模型单位）。 */
  width: number;
  length: number;
  /** 输出像素。 */
  pxWidth: number;
  pxHeight: number;
  /** 是否先让纱线受力松弛（见 core/relax.ts）；省略即用动画里那套理想的走法。 */
  relax?: boolean;
  style: SwatchStyle;
  /**
   * 草稿：每隔这么多个像素算一个（见 swatch2d 的 ShadeOptions.step）。
   * 拖着光源走的时候用；省略即照常画。
   */
  step?: number;
}

export interface SwatchResponse {
  id: number;
  pxWidth: number;
  pxHeight: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * 从组织到像素：建模型、铺布样、求每个取样点落在哪段纱上（几何），再上色。
 * 有花样的组织按花样的整个宽度建模（三维画面里的织机只有 11 根绞经，放大后的花样和本身就宽的花样放不下）。
 *
 * 几何那一步最费时，结果记着最近的一份：只换光的方向、只换颜色时不用重算，只重新上色。
 */
export function renderSwatchRequest(req: SwatchRequest): SwatchResponse {
  const key = geometryKey(req);
  if (kept?.key !== key) {
    // 先放掉上一份再算，免得两份同时占着内存。
    kept = null;
    const model = modelOf(req);
    const ideal = buildSwatch(model, req.width, req.length);
    const swatch = req.relax
      ? {
          ...ideal,
          yarns: tileCell(
            relaxed({ ...req, thickness: req.style.thickness }, model),
            req.width,
            req.length,
          ),
        }
      : ideal;
    kept = { key, swatch, buffer: rasterizeGeometry(swatch, req.pxWidth, req.pxHeight, req.style) };
  }
  const data = shadeSwatch(
    kept.swatch,
    kept.buffer,
    req.style,
    req.step === undefined ? {} : { step: req.step },
  );
  return { id: req.id, pxWidth: req.pxWidth, pxHeight: req.pxHeight, data };
}

/** 最近一次的几何。 */
let kept: { key: string; swatch: Swatch; buffer: SwatchBuffer } | null = null;

/** 决定几何的那些量：组织、花样、布样和画布的大小、纱的粗细与取样数、是否受力、纱的不匀。 */
function geometryKey(req: SwatchRequest): string {
  const s = req.style;
  return [
    req.weave,
    req.motif,
    req.scale,
    req.width,
    req.length,
    req.pxWidth,
    req.pxHeight,
    req.relax === true,
    s.scale,
    s.thickness,
    s.samples ?? 1,
    s.fabric?.uneven ?? 0,
  ].join(':');
}

/** 要一个循环单元里各根纱的位置（显卡的画法用：整块布由它横竖平铺出来）。 */
export interface CellRequest {
  kind: 'cell';
  /** 原样带回去，用来认是不是最近要的那一个。 */
  key: string;
  weave: WeaveId;
  motif: Motif | null;
  scale: MotifScale;
  /** 纱线粗细相对模型的倍数（受力时接触按它算）。 */
  thickness: number;
  /** 受力后的位置，还是动画里那套理想的走法。 */
  relax: boolean;
}

export interface CellResponse {
  kind: 'cell';
  key: string;
  cell: ClothCell;
}

export function cellRequest(req: CellRequest): CellResponse {
  const model = modelOf(req);
  return { kind: 'cell', key: req.key, cell: req.relax ? relaxed(req, model) : buildCell(model) };
}

function modelOf(req: Pick<CellRequest, 'weave' | 'motif' | 'scale'>): LoomModel {
  const def = req.motif
    ? WEAVES[req.weave](req.motif, req.scale, motifWidth(req.motif, req.scale))
    : WEAVES[req.weave]();
  return buildLoom(def);
}

/** 松弛算一次要几百毫秒到一两秒，结果按组织、花样、粗细记下最近的几个：换远近、换颜色都不用重算。 */
const cells = new Map<string, ClothCell>();
const KEEP = 3;

function relaxed(
  req: Pick<CellRequest, 'weave' | 'motif' | 'scale' | 'thickness'>,
  model: LoomModel,
): ClothCell {
  const key = [req.weave, req.motif, req.scale, req.thickness].join(':');
  let cell = cells.get(key);
  if (!cell) {
    cell = relaxCell(buildCell(model), { thickness: req.thickness }).cell;
    if (cells.size >= KEEP) cells.delete(cells.keys().next().value as string);
    cells.set(key, cell);
  }
  return cell;
}
