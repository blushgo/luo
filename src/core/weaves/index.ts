import type { WeaveDef } from '../types';
import { gauze } from './gauze';
import { hengluo } from './hengluo';

export { gauze } from './gauze';
export { hengluo } from './hengluo';

/** 所有内置组织的生成函数，按界面上的顺序排列。 */
export const WEAVES: Record<string, () => WeaveDef> = {
  gauze: () => gauze(),
  hengluo3: () => hengluo(3),
  hengluo5: () => hengluo(5),
};

/** 内置组织的标识符。 */
export type WeaveId = keyof typeof WEAVES;
