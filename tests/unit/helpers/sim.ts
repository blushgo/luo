import {
  STAGES,
  WEAVES,
  WEAVE_IDS,
  WEAVE_MOTIFS,
  buildLoom,
  initialState,
  nextStage,
} from '../../../src/core';
import type { LoomModel, LoomState, Motif, MotifScale, WeaveId } from '../../../src/core';

export { WEAVE_IDS };

/**
 * 放大后的花样：三维画面里的织机只取正中 11 根绞经，花部可能一直顶到边上，
 * 每种组织挑一种过一遍。
 */
const SCALED = ['hualuo.gui.3', 'pinghua.sanhua.2', 'jiaohua.sheng.3'];

/**
 * 自己画的花样：挑几种边界最多的画法（棋盘、两边顶到头、整行全花再全地），
 * 每种组织一种，过一遍完整的模拟和拓扑检查。编码见 encodeMotif。
 */
const CUSTOM = ['hualuo.x5552aa', 'pinghua.x2aa555401', 'jiaohua.x7ff000555.2'];

/**
 * 所有组织加上每种非默认花样（例如 `hualuo.bei`），再加几种放大后的花样（例如 `hualuo.ling.2`）
 * 和自己画的花样（例如 `hualuo.x5552aa`）。
 * 需要逐一过模拟、拓扑检查的地方用它代替 WEAVE_IDS。
 */
export const VARIANTS: string[] = [
  ...WEAVE_IDS.flatMap((id) => [id, ...(WEAVE_MOTIFS[id] ?? []).slice(1).map((m) => `${id}.${m}`)]),
  ...SCALED,
  ...CUSTOM,
];

const cache = new Map<string, LoomModel>();

/** 组织（可带花样和倍数，如 `hualuo.hui`、`hualuo.ling.2`）对应的织机模型，带缓存。 */
export function loomOf(key: WeaveId | string): LoomModel {
  let model = cache.get(key);
  if (!model) {
    const [id, motif, scale] = key.split('.') as [WeaveId, Motif | undefined, string | undefined];
    model = buildLoom(WEAVES[id](motif, scale ? (Number(scale) as MotifScale) : undefined));
    cache.set(key, model);
  }
  return model;
}

/** 从开场起依次走过 picks 梭的每个有效阶段开头。 */
export function stageStarts(model: LoomModel, picks: number): LoomState[] {
  const out: LoomState[] = [];
  let s = initialState(model);
  while (s.pick < picks) {
    out.push(s);
    s = nextStage(model, s);
  }
  return out;
}

export { STAGES };
