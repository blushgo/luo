import { STAGES, WEAVES, buildLoom, initialState, nextStage } from '../../../src/core';
import type { LoomModel, LoomState } from '../../../src/core';

/** M1 已实现的组织。 */
export const WEAVE_IDS = Object.keys(WEAVES);

export function loomOf(id: string): LoomModel {
  const make = WEAVES[id];
  if (!make) throw new Error(`未知组织 ${id}`);
  return buildLoom(make());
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
