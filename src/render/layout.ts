import { DIM } from '../core';
import type { LoomModel } from '../core';

/** 机架和综框的尺寸。场景按它搭机架，相机按它取景，两边保持一致。 */
export interface FrameDims {
  /** 最靠后那片综的最大提升量。 */
  maxLift: number;
  /** 综眼到综框上、下横梁的距离：都要大于最大提升量，别的经线才能从框里穿过。 */
  halfTop: number;
  halfBottom: number;
  /** 地梁的高度，和综框提到最高时上横梁的高度。 */
  floor: number;
  top: number;
  /** 左右立柱的位置。 */
  xl: number;
  xr: number;
  /** 地梁的前后端。 */
  zFront: number;
  zBack: number;
  /** 综片所占的前后范围。 */
  zPostA: number;
  zPostB: number;
}

export function frameDims(model: LoomModel): FrameDims {
  const lastShaft = model.shafts[model.shafts.length - 1]?.z ?? 5;
  const maxLift = DIM.shedSlope * lastShaft;
  const halfBottom = maxLift + 0.5;
  return {
    maxLift,
    halfTop: maxLift + 0.4,
    halfBottom,
    floor: -halfBottom - 0.45,
    top: 2 * maxLift + 0.45,
    xl: model.xMin - 0.87,
    xr: model.xMax + 0.87,
    zFront: model.z.roller - 0.15,
    zBack: model.doupBeam[1] + 0.6,
    zPostA: DIM.zFirstHeald,
    zPostB: lastShaft,
  };
}
