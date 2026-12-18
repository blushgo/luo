import { STAGES, WEAVES, WEAVE_IDS, buildLoom, initialState, nextStage } from '../../../src/core';
import type { LoomModel, LoomState, WeaveId } from '../../../src/core';

export { WEAVE_IDS };

const cache = new Map<WeaveId, LoomModel>();

export function loomOf(id: WeaveId): LoomModel {
  let model = cache.get(id);
  if (!model) {
    model = buildLoom(WEAVES[id]());
    cache.set(id, model);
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
