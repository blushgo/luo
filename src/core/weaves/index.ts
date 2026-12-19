import type { WeaveDef } from '../types';
import { zhijin, zhuanghua } from './brocade';
import { gauze } from './gauze';
import { hengluo } from './hengluo';
import { hualuo } from './hualuo';
import { jiaohua } from './jiaohua';
import { MOTIF_IDS } from './motifs';
import type { Motif, MotifId, MotifScale } from './motifs';
import { pinghua } from './pinghua';
import { sanjing } from './sanjing';
import { sijing } from './sijing';
import { zhiluo } from './zhiluo';

export { gauze } from './gauze';
export { hengluo } from './hengluo';
export { hualuo, inFlower } from './hualuo';
export { jiaohua } from './jiaohua';
export {
  CUSTOM_MAX_ROWS,
  DEFAULT_MOTIF,
  MOTIF_IDS,
  MOTIF_MAX_WIDTH,
  MOTIF_SCALES,
  MOTIF_WIDTH,
  decodeMotif,
  encodeMotif,
  isCustomMotif,
  motifCells,
  motifGrid,
  motifScales,
  motifWidth,
  motifWraps,
} from './motifs';
export type { CustomMotif, Motif, MotifId, MotifScale } from './motifs';
export { pinghua } from './pinghua';
export { zhijin, zhuanghua } from './brocade';
export { sanjing } from './sanjing';
export { sijing } from './sijing';
export { zhiluo } from './zhiluo';

/** 内置组织的标识符，按界面上的顺序。 */
export const WEAVE_IDS = [
  'gauze',
  'hengluo3',
  'hengluo5',
  'zhiluo',
  'sanjing',
  'sijing',
  'hualuo',
  'pinghua',
  'jiaohua',
  'zhijin',
  'zhuanghua',
] as const;

/** 内置组织的标识符。 */
export type WeaveId = (typeof WEAVE_IDS)[number];

/**
 * 所有内置组织的生成函数。新增组织只需在这里登记一份数据。
 * 有花样可选的组织（见 {@link WEAVE_MOTIFS}）接受花样（内置或自己画的）、放大倍数和绞经数，其余忽略它们。
 * 绞经数默认 11（三维画面里的织机）；“织成的布”用花样的整个宽度。
 */
export const WEAVES: Record<
  WeaveId,
  (motif?: Motif, scale?: MotifScale, doupCount?: number) => WeaveDef
> = {
  gauze: () => gauze(),
  hengluo3: () => hengluo(3),
  hengluo5: () => hengluo(5),
  zhiluo: () => zhiluo(),
  sanjing: () => sanjing(),
  sijing: () => sijing(),
  hualuo: (motif, scale, doupCount = 11) => hualuo(doupCount, motif, scale),
  pinghua: (motif, scale, doupCount = 11) => pinghua(doupCount, motif, scale),
  jiaohua: (motif, scale, doupCount = 11) => jiaohua(doupCount, motif, scale),
  zhijin: () => zhijin(),
  zhuanghua: () => zhuanghua(),
};

/** 可以换花样的组织，以及它们可选的内置花样（第一个是默认）。这些组织也都能用自己画的花样。 */
export const WEAVE_MOTIFS: Partial<Record<WeaveId, readonly MotifId[]>> = {
  hualuo: MOTIF_IDS,
  pinghua: MOTIF_IDS,
  jiaohua: MOTIF_IDS,
};
