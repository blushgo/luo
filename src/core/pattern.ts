import { DIM } from './dims';
import { mod } from './math';
import type { EndDef, PickCell, SuppPick, WeaveDef } from './types';

/** 第 row 梭（任意整数，按循环取模）第 group 组的状态。 */
export function cellAt(weave: WeaveDef, row: number, group: number): PickCell {
  const r = weave.picks[mod(row, weave.picks.length)];
  const c = r?.[group];
  if (!c) throw new Error(`组织 ${weave.id} 缺少第 ${row} 梭第 ${group} 组的数据`);
  return c;
}

/** 第 row 梭（按循环取模）的附加纬；是地纬梭则为 null。 */
export function suppAt(weave: WeaveDef, row: number): SuppPick | null {
  return weave.supp?.[mod(row, weave.picks.length)] ?? null;
}

/** 第 row 梭第 end 根经线在布面上的 x。 */
function endXAt(weave: WeaveDef, row: number, end: number): number {
  const e = endOf(weave, end);
  if (e.kind === 'ground') return e.x;
  return slotsOf(weave, e.group)[cellAt(weave, row, e.group).pos + 1] as number;
}

/**
 * 第 row 梭开口时，第 end 根经线是否被提起（压在这一梭纬线上面）。
 * - 地纬梭：绞经 dUp 时提起，地经反过来；
 * - 附加纬梭：按 `over` 逐根决定；挖梭时不在任何一段里的经线保持上一梭的位置。
 */
export function liftAt(weave: WeaveDef, row: number, end: number): boolean {
  const e = endOf(weave, end);
  for (let back = 0; back < weave.picks.length; back++) {
    const r = row - back;
    const sp = suppAt(weave, r);
    if (!sp) {
      const c = cellAt(weave, r, e.group);
      return e.kind === 'ground' ? !c.dUp : c.dUp;
    }
    if (sp.mode === 'through') return sp.over[end] === true;
    const x = endXAt(weave, r, end);
    if (sp.spans.some((s) => x > s.x0 && x < s.x1)) return sp.over[end] === true;
  }
  throw new Error(`组织 ${weave.id} 没有地纬梭`);
}

/** 经线半径：绞经略粗；只织平纹的"绞经"按地经处理。 */
export function endRadius(end: EndDef): number {
  return end.kind === 'doup' && !end.plain ? DIM.rDoup : DIM.rGround;
}

/**
 * 一组绞经的三个横向位置 [左、原位、右] 的 x。
 * 左位在被绕地经中最左一根的左侧 `off` 处，右位同理；没有对应绞综时等于原位。
 */
export function slotsOf(weave: WeaveDef, group: number): [number, number, number] {
  const g = weave.groups[group];
  if (!g) throw new Error(`没有第 ${group} 组`);
  const home = endOf(weave, g.doup).x;
  const xs = (ids: number[]) => ids.map((i) => endOf(weave, i).x);
  const left = g.wrapLeft.length ? Math.min(...xs(g.wrapLeft)) - DIM.off : home;
  const right = g.wrapRight.length ? Math.max(...xs(g.wrapRight)) + DIM.off : home;
  return [left, home, right];
}

function endOf(weave: WeaveDef, index: number): EndDef {
  const e = weave.ends[index];
  if (!e) throw new Error(`没有第 ${index} 根经线`);
  return e;
}

/** 第 row 梭时每根经线在布面上的 x。 */
export function rowXs(weave: WeaveDef, row: number): number[] {
  return weave.ends.map((e) => {
    if (e.kind === 'ground') return e.x;
    const slots = slotsOf(weave, e.group);
    return slots[cellAt(weave, row, e.group).pos + 1] as number;
  });
}

/**
 * 检查一份组织数据在织造上是否成立。返回问题列表，空数组表示通过。
 *
 * 检查的内容：
 * - 数据完整，经线按 x 排好；
 * - 用到的横向位置有对应的绞综（wrapLeft / wrapRight）；
 * - 任何一梭里，任意两根经线在布面上都不重叠；
 * - 同一梭里一根地经最多被一根绞经绕住（两根绞经不能抢同一根地经）；
 * - 两梭之间换边的绞经，途中不会撞上别的绞经；
 * - 用筘时绞经只绕本组的地经（否则它要跨过筘齿，只能改用打纬刀）。
 */
export function validateWeave(weave: WeaveDef): string[] {
  const problems: string[] = [];
  const { ends, groups, picks } = weave;
  const eps = 1e-9;

  for (let i = 1; i < ends.length; i++) {
    if ((ends[i] as EndDef).x < (ends[i - 1] as EndDef).x) problems.push(`经线 ${i} 没有按 x 排序`);
  }
  groups.forEach((g, gi) => {
    const d = ends[g.doup];
    if (!d || d.kind !== 'doup' || d.group !== gi) problems.push(`第 ${gi} 组的绞经引用有误`);
    for (const id of [...g.grounds, ...g.wrapLeft, ...g.wrapRight]) {
      if (ends[id]?.kind !== 'ground') problems.push(`第 ${gi} 组引用的 ${id} 不是地经`);
    }
    for (const id of g.grounds) {
      if (ends[id]?.group !== gi) problems.push(`地经 ${id} 不属于第 ${gi} 组`);
    }
    if (d) {
      if (g.wrapLeft.some((id) => (ends[id]?.x ?? 0) >= d.x)) {
        problems.push(`第 ${gi} 组 wrapLeft 里有不在绞经左侧的地经`);
      }
      if (g.wrapRight.some((id) => (ends[id]?.x ?? 0) <= d.x)) {
        problems.push(`第 ${gi} 组 wrapRight 里有不在绞经右侧的地经`);
      }
    }
    if (weave.beater === 'reed') {
      const own = new Set(g.grounds);
      if ([...g.wrapLeft, ...g.wrapRight].some((id) => !own.has(id))) {
        problems.push(`第 ${gi} 组的绞经要绕别组的地经，无法穿筘，应改用打纬刀`);
      }
    }
  });
  if (picks.length === 0) problems.push('没有任何一梭');
  if (weave.motif) {
    const ok =
      weave.motif.length === picks.length &&
      weave.motif.every((row) => row.length === groups.length);
    if (!ok) problems.push('花纹区 motif 的形状与 picks 不一致');
  }
  picks.forEach((row, r) => {
    if (row.length !== groups.length) problems.push(`第 ${r} 梭的组数不对`);
  });
  if (weave.supp) {
    if (weave.supp.length !== picks.length) problems.push('附加纬 supp 的长度与 picks 不一致');
    if (weave.supp.every((sp) => sp !== null)) problems.push('至少要有一梭地纬');
    weave.supp.forEach((sp, r) => {
      if (!sp) return;
      if (sp.over.length !== ends.length) problems.push(`第 ${r} 梭附加纬的 over 长度不对`);
      if (sp.mode === 'patch') {
        if (sp.spans.length === 0) problems.push(`第 ${r} 梭挖梭附加纬没有任何一段`);
        sp.spans.forEach((s, k) => {
          if (!(s.x1 > s.x0)) problems.push(`第 ${r} 梭附加纬第 ${k} 段的范围不对`);
          const next = sp.spans[k + 1];
          if (next && next.x0 < s.x1)
            problems.push(`第 ${r} 梭附加纬的各段要从左到右排开、互不重叠`);
        });
      }
    });
  }
  if (problems.length) return problems;
  // 附加纬梭不绞转：前后两梭绞经都不换边。
  weave.supp?.forEach((sp, r) => {
    if (!sp) return;
    groups.forEach((_, gi) => {
      const pos = cellAt(weave, r, gi).pos;
      if (cellAt(weave, r - 1, gi).pos !== pos || cellAt(weave, r + 1, gi).pos !== pos) {
        problems.push(`第 ${r} 梭是附加纬，第 ${gi} 组的绞经不能在它前后换边`);
      }
    });
  });

  const radius = ends.map(endRadius);
  for (let r = 0; r < picks.length; r++) {
    const xs = rowXs(weave, r);
    const next = rowXs(weave, r + 1);

    // 横向位置必须有对应的绞综。
    groups.forEach((g, gi) => {
      const { pos } = cellAt(weave, r, gi);
      if (pos === -1 && g.wrapLeft.length === 0) problems.push(`第 ${r} 梭第 ${gi} 组没有左绞综`);
      if (pos === 1 && g.wrapRight.length === 0) problems.push(`第 ${r} 梭第 ${gi} 组没有右绞综`);
    });

    // 同一梭里任意两根线不重叠。
    for (let a = 0; a < ends.length; a++) {
      for (let b = a + 1; b < ends.length; b++) {
        const need = (radius[a] as number) + (radius[b] as number);
        if (Math.abs((xs[a] as number) - (xs[b] as number)) < need - eps) {
          problems.push(`第 ${r} 梭经线 ${a} 与 ${b} 在布面上重叠`);
        }
      }
    }

    // 一根地经同一梭最多被一根绞经绕住。
    const wrappedBy = new Map<number, number>();
    groups.forEach((g, gi) => {
      const { pos } = cellAt(weave, r, gi);
      const wrap = pos === -1 ? g.wrapLeft : pos === 1 ? g.wrapRight : [];
      for (const id of wrap) {
        const other = wrappedBy.get(id);
        if (other !== undefined) {
          problems.push(`第 ${r} 梭第 ${other} 组与第 ${gi} 组的绞经抢同一根地经 ${id}`);
        }
        wrappedBy.set(id, gi);
      }
    });

    // 换边途中不撞别的绞经。
    for (const g of groups) {
      const a = g.doup;
      const lo = Math.min(xs[a] as number, next[a] as number);
      const hi = Math.max(xs[a] as number, next[a] as number);
      if (hi - lo < eps) continue;
      for (const h of groups) {
        const b = h.doup;
        if (b === a) continue;
        const need = (radius[a] as number) + (radius[b] as number);
        const blo = Math.min(xs[b] as number, next[b] as number);
        const bhi = Math.max(xs[b] as number, next[b] as number);
        if (bhi > lo - need + eps && blo < hi + need - eps) {
          problems.push(`第 ${r} 梭之后绞经 ${a} 换边时会撞上绞经 ${b}`);
        }
      }
    }
  }
  return problems;
}
