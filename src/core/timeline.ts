import { clamp01, mod } from './math';
import { cellAt, suppAt } from './pattern';
import type { LoomModel, LoomState, PickInfo, Stage } from './types';

/** 一梭的五个阶段，按先后顺序。 */
export const STAGES: readonly Stage[] = ['twist', 'shed', 'insert', 'beat', 'takeup'];

/** 1× 速度下每个阶段的时长（秒）。 */
export const STAGE_SECONDS: Readonly<Record<Stage, number>> = {
  twist: 1.4,
  shed: 1.3,
  insert: 1.4,
  beat: 1.0,
  takeup: 1.2,
};

/** 这一梭是否跳过某个阶段。只有"绞转"会被跳过：本梭没有任何绞经换边时。 */
export function stageSkipped(model: LoomModel, pick: number, stage: Stage): boolean {
  return stage === 'twist' && model.twistRow[mod(pick, model.period)] !== true;
}

/** 开场状态：第 0 梭的第一个有效阶段（此前的布已经织好）。 */
export function initialState(model: LoomModel): LoomState {
  return startOf(model, 0, 'twist');
}

/** 某一梭某阶段的开头；若该阶段被跳过，则顺延到下一个有效阶段。 */
export function startOf(model: LoomModel, pick: number, stage: Stage): LoomState {
  let i = STAGES.indexOf(stage);
  while (stageSkipped(model, pick, STAGES[i] as Stage)) i++;
  return { pick, stage: STAGES[i] as Stage, progress: 0 };
}

/** 下一个有效阶段的开头（"下一步"走完当前阶段后停在这里）。 */
export function nextStage(model: LoomModel, s: LoomState): LoomState {
  const i = STAGES.indexOf(s.stage);
  if (i === STAGES.length - 1) return startOf(model, s.pick + 1, 'twist');
  return startOf(model, s.pick, STAGES[i + 1] as Stage);
}

/**
 * "上一步"：阶段进行到一半时回到本阶段开头；已在开头则回到上一个有效阶段的开头。
 * 不会退到开场状态之前。
 */
export function prevStage(model: LoomModel, s: LoomState): LoomState {
  if (s.progress > 1e-6) return { ...s, progress: 0 };
  let pick = s.pick;
  let i = STAGES.indexOf(s.stage);
  do {
    i--;
    if (i < 0) {
      pick--;
      i = STAGES.length - 1;
    }
    if (pick < 0) return initialState(model);
  } while (stageSkipped(model, pick, STAGES[i] as Stage));
  return { pick, stage: STAGES[i] as Stage, progress: 0 };
}

/**
 * 把状态向前推进 dt 秒（按 1× 速度计；调速由调用方把 dt 乘上倍率）。
 * 会自动跨过阶段和梭的边界，并跳过无效阶段。
 */
export function advance(model: LoomModel, s: LoomState, dt: number): LoomState {
  let { pick, stage } = s;
  let t = clamp01(s.progress) * STAGE_SECONDS[stage] + Math.max(0, dt);
  for (;;) {
    const dur = STAGE_SECONDS[stage];
    if (t < dur) return { pick, stage, progress: t / dur };
    t -= dur;
    ({ pick, stage } = nextStage(model, { pick, stage, progress: 0 }));
  }
}

/** 从开场起经过 seconds 秒后的状态。 */
export function stateAtTime(model: LoomModel, seconds: number): LoomState {
  return advance(model, initialState(model), seconds);
}

/** 第 pick 梭里各机件做了什么（哪片综拽线、哪片综提起），供界面生成阶段说明。 */
export function pickInfo(model: LoomModel, pick: number): PickInfo {
  const { weave } = model;
  const info: PickInfo = {
    twist: { pullA: false, releaseA: false, pullB: false, releaseB: false },
    lift: { doupA: false, doupB: false, back: false, ground: false },
    stay: false,
    dir: model.segs[mod(pick, model.period)]?.[0]?.dir ?? 1,
    weft: suppAt(weave, pick)?.mode ?? 'ground',
  };
  const lift = model.lift[mod(pick, model.period)] as boolean[];
  let anyTwist = false;
  let anyStill = false;
  weave.groups.forEach((g, gi) => {
    const cur = cellAt(weave, pick, gi);
    const prev = cellAt(weave, pick - 1, gi);
    if (prev.pos !== cur.pos) {
      anyTwist = true;
      if (prev.pos === -1) info.twist.releaseA = true;
      if (prev.pos === 1) info.twist.releaseB = true;
      if (cur.pos === -1) info.twist.pullA = true;
      if (cur.pos === 1) info.twist.pullB = true;
    } else if (g.wrapLeft.length + g.wrapRight.length > 0) {
      anyStill = true;
    }
    if (g.grounds.some((id) => lift[id])) info.lift.ground = true;
    if (lift[g.doup]) {
      if (cur.pos === 0) info.lift.back = true;
      else if (cur.pos === -1) info.lift.doupA = true;
      else info.lift.doupB = true;
    }
  });
  info.stay = anyTwist && anyStill;
  return info;
}
