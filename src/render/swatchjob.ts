import { WEAVES, buildLoom, buildSwatch } from '../core';
import type { MotifId, WeaveId } from '../core';
import { rasterizeSwatch } from './swatch2d';
import type { SwatchStyle } from './swatch2d';

/** 一次布样绘制请求（主线程发给后台线程）。 */
export interface SwatchRequest {
  id: number;
  weave: WeaveId;
  motif: MotifId | null;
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

/** 从组织到像素：建模型、铺布样、逐像素画。 */
export function renderSwatchRequest(req: SwatchRequest): SwatchResponse {
  const model = buildLoom(WEAVES[req.weave](req.motif ?? undefined));
  const swatch = buildSwatch(model, req.width, req.length);
  const data = rasterizeSwatch(swatch, req.pxWidth, req.pxHeight, req.style);
  return { id: req.id, pxWidth: req.pxWidth, pxHeight: req.pxHeight, data };
}
