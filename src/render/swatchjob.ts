import {
  WEAVES,
  buildCell,
  buildLoom,
  buildSwatch,
  motifWidth,
  relaxCell,
  tileCell,
} from '../core';
import type { ClothCell, LoomModel, Motif, MotifScale, WeaveId } from '../core';
import { rasterizeSwatch } from './swatch2d';
import type { SwatchStyle } from './swatch2d';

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
}

export interface SwatchResponse {
  id: number;
  pxWidth: number;
  pxHeight: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * 从组织到像素：建模型、铺布样、逐像素画。
 * 有花样的组织按花样的整个宽度建模（三维画面里的织机只有 11 根绞经，放大后的花样和本身就宽的花样放不下）。
 */
export function renderSwatchRequest(req: SwatchRequest): SwatchResponse {
  const def = req.motif
    ? WEAVES[req.weave](req.motif, req.scale, motifWidth(req.motif, req.scale))
    : WEAVES[req.weave]();
  const model = buildLoom(def);
  const ideal = buildSwatch(model, req.width, req.length);
  const swatch = req.relax
    ? { ...ideal, yarns: tileCell(relaxed(req, model), req.width, req.length) }
    : ideal;
  const data = rasterizeSwatch(swatch, req.pxWidth, req.pxHeight, req.style);
  return { id: req.id, pxWidth: req.pxWidth, pxHeight: req.pxHeight, data };
}

/** 松弛算一次要几百毫秒到一两秒，结果按组织、花样、粗细记下最近的几个：换远近、换颜色都不用重算。 */
const cells = new Map<string, ClothCell>();
const KEEP = 3;

function relaxed(req: SwatchRequest, model: LoomModel): ClothCell {
  const key = [req.weave, req.motif, req.scale, req.style.thickness].join(':');
  let cell = cells.get(key);
  if (!cell) {
    cell = relaxCell(buildCell(model), { thickness: req.style.thickness }).cell;
    if (cells.size >= KEEP) cells.delete(cells.keys().next().value as string);
    cells.set(key, cell);
  }
  return cell;
}
