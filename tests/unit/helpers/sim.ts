import {
  STAGES,
  WEAVES,
  WEAVE_IDS,
  WEAVE_MOTIFS,
  buildLoom,
  initialState,
  nextStage,
} from '../../../src/core';
import type { LoomModel, LoomState, MotifId, WeaveId } from '../../../src/core';

export { WEAVE_IDS };

/**
 * 所有组织加上每种非默认花样，例如 `hualuo.bei`。
 * 需要逐一过模拟、拓扑检查的地方用它代替 WEAVE_IDS。
 */
export const VARIANTS: string[] = WEAVE_IDS.flatMap((id) => [
  id,
  ...(WEAVE_MOTIFS[id] ?? []).slice(1).map((m) => `${id}.${m}`),
]);

const cache = new Map<string, LoomModel>();

/** 组织（可带花样，如 `hualuo.hui`）对应的织机模型，带缓存。 */
export function loomOf(key: WeaveId | string): LoomModel {
  let model = cache.get(key);
  if (!model) {
    const [id, motif] = key.split('.') as [WeaveId, MotifId | undefined];
    model = buildLoom(WEAVES[id](motif));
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
