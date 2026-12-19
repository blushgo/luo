import { DIM } from '../dims';
import type { EndDef, GroupDef, PickCell, SuppPick, SuppSpan, WeaveDef, WeftColor } from '../types';
import { cell, pairedLayout } from './layout';

/**
 * 加纬显花的两种罗共用的地：三梭横罗。
 * 每段平纹的头两梭之后各插一梭附加纬，附加纬梭前后的绞经都不换边。
 * 一个循环 10 梭：地 附 地 附 地 | 地 附 地 附 地。
 */
const GROUND: PickCell[] = [
  cell(-1, true),
  cell(-1, false),
  cell(-1, true),
  cell(0, true),
  cell(0, false),
  cell(0, true),
];
/** 地纬梭后面是否跟一梭附加纬。 */
const SUPP_AFTER = [true, true, false, true, true, false];
/** 一个花纹循环里有几个横罗循环。 */
const CYCLES = 4;
/** 组数与组距。 */
const GROUPS = 9;
const PITCH = 0.75;

/** 花样里的一格：'.' 不显花，其余字符是颜色的代号。 */
type Grid = readonly string[];

/**
 * 花样：每行对应一梭附加纬（从第一个循环起依次往后），每个字符对应一组经线。
 * 都是示意花样，不对应具体文物。
 */
const LOZENGE: Grid = [
  '.........',
  '....#....',
  '...###...',
  '..#####..',
  '.###.###.',
  '###...###',
  '.###.###.',
  '..#####..',
  '...###...',
  '....#....',
  '.........',
  '.........',
  '.........',
  '.........',
  '.........',
  '.........',
];
const FLOWER: Grid = [
  '.........',
  '....R....',
  '...RRR...',
  '..RRRRR..',
  '..RRRRR..',
  '..RRRRR..',
  '...RRR...',
  '....J....',
  'JJ..J..JJ',
  '.JJ.J.JJ.',
  '..JJJJJ..',
  '....J....',
  '.........',
  '.........',
  '.........',
  '.........',
];
const COLORS: Record<string, WeftColor> = { '#': 'gold', R: 'rose', J: 'jade' };

/**
 * 显花的地方由哪根经线把附加纬钉住：本组地经，每隔两组一根，逐梭错开一组，
 * 这样钉结点斜着排开，附加纬的浮长不超过三组。钉法是示意。
 */
function binds(group: number, s: number): boolean {
  return (group + s) % 3 === 0;
}

/**
 * 按花样生成一种加纬显花的罗。
 * @param through true：通梭（织金），每一行都投，不显花的地方沉到布背；
 *                false：挖梭（妆花），每块花一段，没有花的那一行干脆不投。
 */
function brocade(id: string, grid: Grid, through: boolean): WeaveDef {
  const { ends, groups } = pairedLayout(GROUPS, PITCH);
  const picks: PickCell[][] = [];
  const supp: (SuppPick | null)[] = [];
  const row = (c: PickCell) => groups.map(() => ({ ...c }));
  let s = 0;
  for (let c = 0; c < CYCLES; c++) {
    GROUND.forEach((g, i) => {
      picks.push(row(g));
      supp.push(null);
      if (!SUPP_AFTER[i]) return;
      const line = grid[s] ?? '';
      const sp = through ? throughPick(ends, groups, line, s) : patchPick(ends, groups, line, s);
      s++;
      if (!sp) return;
      picks.push(row(cell(g.pos, true)));
      supp.push(sp);
    });
  }
  return { id, ends, groups, picks, beater: 'reed', clothLength: 15, supp, weftColor: 'linen' };
}

/** 显花的组：地经按钉结规律压在附加纬上，其余经线都在下面。 */
function overOf(ends: EndDef[], groups: GroupDef[], line: string, s: number, rest: boolean) {
  return ends.map((e) => {
    if (line[e.group] === '.' || line[e.group] === undefined) return rest;
    return e.kind === 'ground' && (groups[e.group] as GroupDef).grounds[0] !== undefined
      ? binds(e.group, s)
      : false;
  });
}

function throughPick(ends: EndDef[], groups: GroupDef[], line: string, s: number): SuppPick {
  const ch = [...line].find((c) => c !== '.') ?? '#';
  return {
    mode: 'through',
    color: COLORS[ch] ?? 'gold',
    over: overOf(ends, groups, line, s, true),
  };
}

function patchPick(ends: EndDef[], groups: GroupDef[], line: string, s: number): SuppPick | null {
  const spans: SuppSpan[] = [];
  /** 一组经线占的横向范围：左绞位到绞经原位，两边各留一点。 */
  const extent = (g: number): [number, number] => {
    const grp = groups[g] as GroupDef;
    const ground = (ends[grp.grounds[0] as number] as EndDef).x;
    const doup = (ends[grp.doup] as EndDef).x;
    return [ground - DIM.off - 0.2, doup + 0.2];
  };
  for (let g = 0; g < line.length; g++) {
    const ch = line[g] as string;
    if (ch === '.') continue;
    let h = g;
    while (line[h + 1] === ch) h++;
    spans.push({ x0: extent(g)[0], x1: extent(h)[1], color: COLORS[ch] ?? 'rose' });
    g = h;
  }
  if (spans.length === 0) return null;
  return { mode: 'patch', spans, over: overOf(ends, groups, line, s, false) };
}

/**
 * 织金罗：三梭横罗作地，另用一把梭子投金线（附加纬）。
 * 金线从布边投到布边：花纹处经线大多留在下层，金线浮在布面，只由少数地经钉住；
 * 花纹以外经线全部提起，金线沉到布背。
 */
export function zhijin(): WeaveDef {
  return brocade('zhijin', LOZENGE, true);
}

/**
 * 妆花罗：三梭横罗作地，花部用几个小纬管分别织入不同颜色的彩纬。
 * 每个小纬管只在自己那块花的范围里来回，到边就折回（挖梭），所以一行里能有好几种颜色。
 */
export function zhuanghua(): WeaveDef {
  return brocade('zhuanghua', FLOWER, false);
}
