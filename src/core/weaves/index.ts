import type { WeaveDef } from '../types';
import { zhijin, zhuanghua } from './brocade';
import { gauze } from './gauze';
import { hengluo } from './hengluo';
import { hualuo } from './hualuo';
import { jiaohua } from './jiaohua';
import { pinghua } from './pinghua';
import { sanjing } from './sanjing';
import { sijing } from './sijing';
import { zhiluo } from './zhiluo';

export { gauze } from './gauze';
export { hengluo } from './hengluo';
export { hualuo, inFlower } from './hualuo';
export { jiaohua } from './jiaohua';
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

/** 所有内置组织的生成函数。新增组织只需在这里登记一份数据。 */
export const WEAVES: Record<WeaveId, () => WeaveDef> = {
  gauze: () => gauze(),
  hengluo3: () => hengluo(3),
  hengluo5: () => hengluo(5),
  zhiluo: () => zhiluo(),
  sanjing: () => sanjing(),
  sijing: () => sijing(),
  hualuo: () => hualuo(),
  pinghua: () => pinghua(),
  jiaohua: () => jiaohua(),
  zhijin: () => zhijin(),
  zhuanghua: () => zhuanghua(),
};
