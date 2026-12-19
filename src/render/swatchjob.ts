import { WEAVES, buildLoom, buildSwatch, motifWidth } from '../core';
import type { Motif, MotifScale, WeaveId } from '../core';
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
  const swatch = buildSwatch(model, req.width, req.length);
  const data = rasterizeSwatch(swatch, req.pxWidth, req.pxHeight, req.style);
  return { id: req.id, pxWidth: req.pxWidth, pxHeight: req.pxHeight, data };
}
