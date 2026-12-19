import { MOTIF_SCALES, WEAVE_IDS, WEAVE_MOTIFS } from '../core';
import type { MotifId, MotifScale, WeaveId } from '../core';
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
  /** 花样的放大倍数；只对能换花样的组织有意义，省略即原大。 */
  scale?: MotifScale;
}

export const DEFAULT_ROUTE: Route = { weave: 'gauze', view: 'all' };

/** 这条路由实际用的花样：组织不能换花样时为 null，省略时为默认花样。 */
export function motifOf(route: Route): MotifId | null {
  const options = WEAVE_MOTIFS[route.weave];
  if (!options) return null;
  return route.motif && options.includes(route.motif) ? route.motif : (options[0] ?? null);
}

/** 这条路由实际用的放大倍数：组织不能换花样时为 null，省略时为 1。 */
export function scaleOf(route: Route): MotifScale | null {
  if (!WEAVE_MOTIFS[route.weave]) return null;
  return route.scale && MOTIF_SCALES.includes(route.scale) ? route.scale : 1;
}

/**
 * 解析 hash；认不出的部分退回默认值。
 * 花样和放大倍数写在组织短名后面，用点隔开，例如 `#hua.bei-top`、`#hua.ling.2-top`；
 * 默认花样、原大都不写（放大时花样总要写出来）。
 */
export function parseRoute(hash: string): Route {
  const [wm = '', v] = hash.replace(/^#/, '').split('-');
  const [w, m, z] = wm.split('.');
  const weave = WEAVE_IDS.find((id) => WEAVE_SLUGS[id] === w) ?? DEFAULT_ROUTE.weave;
  const view = VIEW_IDS.find((id) => id === v) ?? DEFAULT_ROUTE.view;
  const route: Route = { weave, view };
  const options = WEAVE_MOTIFS[weave];
  if (!options) return route;
  const motif = options.slice(1).find((id) => id === m);
  if (motif) route.motif = motif;
  const scale = MOTIF_SCALES.find((s) => s > 1 && String(s) === z);
  if (scale && options.some((id) => id === m)) route.scale = scale;
  return route;
}

export function formatRoute(route: Route): string {
  const motif = motifOf(route);
  const scale = scaleOf(route) ?? 1;
  let suffix = '';
  if (motif && scale > 1) suffix = `.${motif}.${scale}`;
  else if (motif && motif !== WEAVE_MOTIFS[route.weave]?.[0]) suffix = `.${motif}`;
  return `#${WEAVE_SLUGS[route.weave]}${suffix}-${route.view}`;
}
