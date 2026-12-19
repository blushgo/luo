import { mod } from '../core/math';
import type { SwatchYarn } from '../core';

/**
 * 色织：纱先染好再织，经线、纬线可以不同色，还可以两色相间排成条、格。
 * 这里的颜色是随手取的示意色，不对应具体的染料或色名的考证。
 */
export const DYE_IDS = ['white', 'apricot', 'red', 'purple', 'indigo', 'green'] as const;
export type DyeId = (typeof DYE_IDS)[number];

/** 各色纱的颜色（0xRRGGBB）；white 就是没染的丝色。 */
export const DYE_COLORS: Record<DyeId, number> = {
  white: 0xebe2c8,
  apricot: 0xe6a544,
  red: 0xc4423a,
  purple: 0x9163ad,
  indigo: 0x3f66ad,
  green: 0x3f8463,
};

/** 两色怎么排：素（经一色、纬一色），或两色相间成经向的条、纬向的条、格子。 */
export const DYE_PATTERNS = ['plain', 'warp', 'weft', 'check'] as const;
export type DyePattern = (typeof DYE_PATTERNS)[number];

/** 条、格每隔多少个绞组（经向）或多少梭（纬向）换一次颜色。 */
export const DYE_BAND = 6;

export interface Dye {
  /** 经线的颜色，纬线的颜色。 */
  warp: DyeId;
  weft: DyeId;
  pattern: DyePattern;
}

/**
 * 色织时一根纱的颜色。附加纬（金线、彩纬）不在这里管，保持原来的颜色。
 * 条、格：经线每 DYE_BAND 个绞组、纬线每 DYE_BAND 梭，在“自己的颜色”和“对方的颜色”之间换一次。
 */
export function dyeOf(y: Pick<SwatchYarn, 'kind' | 'lane'>, dye: Dye): number {
  const weft = y.kind === 'weft';
  const striped = dye.pattern === 'check' || dye.pattern === (weft ? 'weft' : 'warp');
  const other = striped && mod(Math.floor(y.lane / DYE_BAND), 2) === 1;
  return DYE_COLORS[weft !== other ? dye.weft : dye.warp];
}

/** 色织时经线、纬线各自的颜色（0xRRGGBB）。 */
export function dyeColors(dye: Dye): [number, number] {
  return [DYE_COLORS[dye.warp], DYE_COLORS[dye.weft]];
}
