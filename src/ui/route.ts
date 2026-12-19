import { WEAVE_IDS, WEAVE_MOTIFS } from '../core';
import type { MotifId, WeaveId } from '../core';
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
  /** 花样；只对能换花样的组织有意义，省略即默认花样。 */
  motif?: MotifId;
}

export const DEFAULT_ROUTE: Route = { weave: 'gauze', view: 'all' };

/** 这条路由实际用的花样：组织不能换花样时为 null，省略时为默认花样。 */
export function motifOf(route: Route): MotifId | null {
  const options = WEAVE_MOTIFS[route.weave];
  if (!options) return null;
  return route.motif && options.includes(route.motif) ? route.motif : (options[0] ?? null);
}

/**
 * 解析 hash；认不出的部分退回默认值。
 * 花样写在组织短名后面，用点隔开，例如 `#hua.bei-top`；默认花样不写。
 */
export function parseRoute(hash: string): Route {
  const [wm = '', v] = hash.replace(/^#/, '').split('-');
  const [w, m] = wm.split('.');
  const weave = WEAVE_IDS.find((id) => WEAVE_SLUGS[id] === w) ?? DEFAULT_ROUTE.weave;
  const view = VIEW_IDS.find((id) => id === v) ?? DEFAULT_ROUTE.view;
  const options = WEAVE_MOTIFS[weave];
  const motif = options?.slice(1).find((id) => id === m);
  return motif ? { weave, view, motif } : { weave, view };
}

export function formatRoute(route: Route): string {
  const motif = motifOf(route);
  const suffix = motif && motif !== WEAVE_MOTIFS[route.weave]?.[0] ? `.${motif}` : '';
  return `#${WEAVE_SLUGS[route.weave]}${suffix}-${route.view}`;
}
