import { WEAVE_IDS } from '../core';
import type { WeaveId } from '../core';
import { VIEW_IDS } from '../render/camera';
import type { ViewId } from '../render/camera';

/** 地址栏里用的短名，例如 `#si-heald` = 四经绞素罗 + 综片特写。 */
export const WEAVE_SLUGS: Record<WeaveId, string> = {
  gauze: 'sha',
  hengluo3: 'heng3',
  hengluo5: 'heng5',
  zhiluo: 'zhi',
  sanjing: 'san',
  sijing: 'si',
  hualuo: 'hua',
  pinghua: 'ping',
  jiaohua: 'jiao',
  zhijin: 'jin',
  zhuanghua: 'zhuang',
};

export interface Route {
  weave: WeaveId;
  view: ViewId;
}

export const DEFAULT_ROUTE: Route = { weave: 'gauze', view: 'all' };

/** 解析 hash；认不出的部分退回默认值。 */
export function parseRoute(hash: string): Route {
  const [w, v] = hash.replace(/^#/, '').split('-');
  const weave = WEAVE_IDS.find((id) => WEAVE_SLUGS[id] === w) ?? DEFAULT_ROUTE.weave;
  const view = VIEW_IDS.find((id) => id === v) ?? DEFAULT_ROUTE.view;
  return { weave, view };
}

export function formatRoute(route: Route): string {
  return `#${WEAVE_SLUGS[route.weave]}-${route.view}`;
}
