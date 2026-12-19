/**
 * 花罗的花样。
 *
 * 花罗的花部和地部只在每个四梭循环的第 3 梭不同（花部绕左邻、地部绕右邻），
 * 所以花样只能逐根绞经、每四梭定一格。每个花样是一张网格：
 * 一行是一个四梭循环（沿经线方向），一个字符是一根绞经（沿纬线方向），`#` 为花部。
 *
 * 一格在布面上约为“4 梭 × 1 根绞经”，沿经线方向比沿纬线方向长得多（约 3.4 : 1），
 * 设计时已经按这个比例把图形压扁。所有花样都是示意，不对应具体文物。
 *
 * 前六种是几何纹样，按 11 根绞经设计，三维画面里的织机正好放得下。
 * 卷草、祥云、雷纹要画出卷曲的线条，11 根不够，按 33 根绞经设计：
 * 竖线画 3 根绞经宽、横线画 1 行（4 梭）高，两者在布面上差不多一样粗。
 * 它们比三维画面里的织机宽，画面里只看得见中间 11 根；“织成的布”按整个宽度织。
 */

/** 内置花样的标识符，第一个是默认花样。 */
export const MOTIF_IDS = [
  'ling',
  'bei',
  'sheng',
  'gui',
  'hui',
  'sanhua',
  'juancao',
  'yun',
  'lei',
] as const;

/** 内置花样的标识符。 */
export type MotifId = (typeof MOTIF_IDS)[number];

/** 默认花样。 */
export const DEFAULT_MOTIF: MotifId = 'ling';

/** 织机的绞经数，也是几何纹样和自己画的花样的网格宽度；绞经数与网格宽度不同时居中裁切或补地。 */
export const MOTIF_WIDTH = 11;

/** 花样最宽多少根绞经（含放大）：再宽，“织成的布”里一根纱就不到一个像素了。 */
export const MOTIF_MAX_WIDTH = 33;

/** 自己画的花样最多几行（几个四梭循环）。 */
export const CUSTOM_MAX_ROWS = 16;

/**
 * 自己画的花样，写成一串字：`x` 后面每行三位十六进制数，
 * 11 位从高到低依次是第 0–10 根绞经，1 为花部。例如 `x020` 是只有中间一格花部的一行。
 * 这样整个花样能写进地址栏，复制网址就能分享。
 */
export type CustomMotif = `x${string}`;

/** 花样：内置花样的标识符，或自己画的花样。 */
export type Motif = MotifId | CustomMotif;

const CUSTOM_RE = /^x(?:[0-7][0-9a-f]{2})+$/;

/** 这串字是不是一个合法的自己画的花样（行数 1 到 CUSTOM_MAX_ROWS）。 */
export function isCustomMotif(m: string | null | undefined): m is CustomMotif {
  return typeof m === 'string' && CUSTOM_RE.test(m) && (m.length - 1) / 3 <= CUSTOM_MAX_ROWS;
}

/**
 * 把网格写成一串字：`grid[c][k]` 为第 c 个四梭循环里第 k 根绞经是否在花部。
 * 每行按 MOTIF_WIDTH 根绞经取，多出的忽略、不足的算地部；行数须在 1 到 CUSTOM_MAX_ROWS 之间。
 */
export function encodeMotif(grid: readonly (readonly boolean[])[]): CustomMotif {
  if (grid.length < 1 || grid.length > CUSTOM_MAX_ROWS)
    throw new Error(`花样的行数须在 1 到 ${CUSTOM_MAX_ROWS} 之间`);
  const rows = grid.map((row) => {
    let v = 0;
    for (let k = 0; k < MOTIF_WIDTH; k++) if (row[k] === true) v |= 1 << (MOTIF_WIDTH - 1 - k);
    return v.toString(16).padStart(3, '0');
  });
  return `x${rows.join('')}`;
}

/** 把一串字读回网格；不合法时返回 null。 */
export function decodeMotif(code: string): boolean[][] | null {
  if (!isCustomMotif(code)) return null;
  const out: boolean[][] = [];
  for (let i = 1; i < code.length; i += 3) {
    const v = parseInt(code.slice(i, i + 3), 16);
    out.push(Array.from({ length: MOTIF_WIDTH }, (_, k) => (v >> (MOTIF_WIDTH - 1 - k)) % 2 === 1));
  }
  return out;
}

const GRIDS: Record<MotifId, readonly string[]> = {
  // 菱纹：一个菱形，之后留一个循环的素地。
  ling: [
    '.....#.....', //
    '...#####...',
    '.#########.',
    '...#####...',
    '.....#.....',
    '...........',
  ],
  // 杯纹：中间一个菱形，两侧各连一个小菱形，形似耳杯。
  bei: [
    '.....#.....', //
    '.#.#####.#.',
    '###########',
    '.#.#####.#.',
    '.....#.....',
    '...........',
  ],
  // 方胜：两个菱形并排相叠。
  sheng: [
    '...#...#...', //
    '..###.###..',
    '###########',
    '..###.###..',
    '...#...#...',
    '...........',
  ],
  // 龟背：六边形的框。
  gui: [
    '...#####...', //
    '.##.....##.',
    '.#.......#.',
    '.##.....##.',
    '...#####...',
    '...........',
  ],
  // 回纹：方框里套方框。循环比画面长，播放时会从布面上依次走过。
  hui: [
    '.#########.', //
    '.#.......#.',
    '.#.#####.#.',
    '.#.#...#.#.',
    '.#.#####.#.',
    '.#.......#.',
    '.#########.',
    '...........',
  ],
  // 散花：小花错开排列，一排两朵、一排一朵，首尾相接。
  sanhua: [
    '..#.....#..', //
    '.###...###.',
    '..#.....#..',
    '.....#.....',
    '....###....',
    '.....#.....',
  ],
  // 卷草：一根左右摆动的茎沿经线方向延伸，每个弯里卷出一个叶芽，左右交替。
  juancao: [
    '................###..............',
    '........###.......####...........',
    '.....###............###..........',
    '....##....#######....###.........',
    '....###........##....###.........',
    '.......########.....###..........',
    '..................####...........',
    '................###..............',
    '..............###................',
    '...........####..................',
    '..........###.....########.......',
    '.........###....##........###....',
    '.........###....#######....##....',
    '..........###............###.....',
    '...........####.......###........',
    '..............###................',
  ],
  // 祥云：一个大卷作云头，旁边一个小卷，底下拖一条云尾；两朵错开排列。
  yun: [
    '.................................',
    '...#############.................',
    '.###...........###...............',
    '.###...######..###...............',
    '.###..###.....####...######......',
    '.###...########.....###..###.....',
    '.###.....................###.....',
    '...#######################.......',
    '.............######..............',
    '....................######.......',
    '.................................',
    '.................................',
    '...................#############.',
    '#................###...........##',
    '#................###...######..##',
    '#...######.......###..###.....###',
    '...###..###......###...########..',
    '........###......###.............',
    '#########..........##############',
    '##...........................####',
    '...######........................',
    '.................................',
  ],
  // 雷纹：方折的回旋线，两个一组相背而卷；隔一排错开半个。
  lei: [
    '###############...###############',
    '###...............###.........###',
    '###...#########...#########...###',
    '###.........###...............###',
    '###############...###############',
    '.................................',
    '...##############################',
    '...###.........######............',
    '...#########...######...#########',
    '...............######.........###',
    '...##############################',
    '.................................',
  ],
};

/** 花样可以放大的倍数：一格改用 scale 根绞经 × scale 个四梭循环。1 是原大。 */
export const MOTIF_SCALES = [1, 2, 3] as const;

/** 花样的放大倍数。 */
export type MotifScale = (typeof MOTIF_SCALES)[number];

type Grid = boolean[][];

/** 网格上的取值，上下左右都按循环接回去（花样在布面上是重复的）。 */
function at(g: Grid, y: number, x: number): boolean {
  const row = g[((y % g.length) + g.length) % g.length] as boolean[];
  return row[((x % row.length) + row.length) % row.length] as boolean;
}

/**
 * 放大一倍：像素画常用的 Scale2x（EPX）。每格变成 2×2，
 * 斜边处按上下左右的邻格补角，菱形的斜边变成细一倍的台阶，不会变成一块块大方格。
 */
function scale2x(g: Grid): Grid {
  const out: Grid = Array.from({ length: g.length * 2 }, () => []);
  g.forEach((row, y) => {
    row.forEach((e, x) => {
      const b = at(g, y - 1, x);
      const d = at(g, y, x - 1);
      const f = at(g, y, x + 1);
      const h = at(g, y + 1, x);
      const r0 = out[2 * y] as boolean[];
      const r1 = out[2 * y + 1] as boolean[];
      r0.push(d === b && b !== f && d !== h ? d : e, b === f && b !== d && f !== h ? f : e);
      r1.push(d === h && d !== b && h !== f ? d : e, h === f && d !== h && b !== f ? f : e);
    });
  });
  return out;
}

/** 放大两倍：Scale3x，规则同上，每格变成 3×3。 */
function scale3x(g: Grid): Grid {
  const out: Grid = Array.from({ length: g.length * 3 }, () => []);
  g.forEach((row, y) => {
    row.forEach((e, x) => {
      const a = at(g, y - 1, x - 1);
      const b = at(g, y - 1, x);
      const c = at(g, y - 1, x + 1);
      const d = at(g, y, x - 1);
      const f = at(g, y, x + 1);
      const gg = at(g, y + 1, x - 1);
      const h = at(g, y + 1, x);
      const i = at(g, y + 1, x + 1);
      const db = d === b && b !== f && d !== h;
      const bf = b === f && b !== d && f !== h;
      const dh = d === h && d !== b && h !== f;
      const hf = h === f && d !== h && b !== f;
      const cells = [
        db ? d : e,
        (db && e !== c) || (bf && e !== a) ? b : e,
        bf ? f : e,
        (db && e !== gg) || (dh && e !== a) ? d : e,
        e,
        (bf && e !== i) || (hf && e !== c) ? f : e,
        dh ? d : e,
        (dh && e !== i) || (hf && e !== gg) ? h : e,
        hf ? f : e,
      ];
      for (let k = 0; k < 3; k++)
        (out[3 * y + k] as boolean[]).push(...cells.slice(k * 3, k * 3 + 3));
    });
  });
  return out;
}

const scaled = new Map<string, Grid>();
/** 缓存上限：自己画的时候每改一笔就是一个新花样，旧的不必都留着。 */
const CACHE_MAX = 64;

/** 花样原大的网格。认不出的花样退回默认花样。 */
function baseGrid(id: Motif): Grid {
  if (isCustomMotif(id)) return decodeMotif(id) ?? baseGrid(DEFAULT_MOTIF);
  const rows = (GRIDS as Record<string, readonly string[] | undefined>)[id] ?? GRIDS[DEFAULT_MOTIF];
  return rows.map((row) => Array.from(row, (ch) => ch === '#'));
}

/** 整张花样网格（未裁切）：宽为花样原宽 × scale，高为原行数 × scale。 */
export function motifGrid(id: Motif, scale: MotifScale = 1): Grid {
  const key = `${id}.${scale}`;
  let g = scaled.get(key);
  if (!g) {
    const base = baseGrid(id);
    g = scale === 1 ? base : scale === 2 ? scale2x(base) : scale3x(base);
    if (scaled.size >= CACHE_MAX) scaled.clear();
    scaled.set(key, g);
  }
  return g;
}

/** 花样（放大后）的宽度：一个横向循环要多少根绞经。 */
export function motifWidth(id: Motif, scale: MotifScale = 1): number {
  return motifGrid(id, scale)[0]?.length ?? 0;
}

/** 这个花样可以用的放大倍数：放大后不超过 MOTIF_MAX_WIDTH 根绞经（原大总是可以）。 */
export function motifScales(id: Motif): MotifScale[] {
  const base = motifWidth(id, 1);
  return MOTIF_SCALES.filter((s) => s === 1 || base * s <= MOTIF_MAX_WIDTH);
}

/**
 * 花样网格：`cells[c][k]` 为第 c 个四梭循环里第 k 根绞经是否在花部。
 * 绞经数与网格宽度不同时，网格居中放置，多出的部分裁掉，不足的补地。
 * 放大后网格比织机宽，三维画面里就只剩中间一段；“织成的布”按整个网格宽度建模。
 */
export function motifCells(
  id: Motif,
  doupCount: number = MOTIF_WIDTH,
  scale: MotifScale = 1,
): boolean[][] {
  const grid = motifGrid(id, scale);
  const width = motifWidth(id, scale);
  const offset = Math.floor((width - doupCount) / 2);
  return grid.map((row) => Array.from({ length: doupCount }, (_, k) => row[k + offset] === true));
}

/**
 * 花样在这台织机上是不是左右相接：织机放得下整个花样时，最后一根绞经的右邻就是
 * 下一个循环的第 0 根（“织成的布”正是这样横向铺开的），判断“右邻是不是花部”要绕回去看。
 * 织机比花样窄、只取了中间一段时，两头不相接。
 */
export function motifWraps(id: Motif, doupCount: number, scale: MotifScale = 1): boolean {
  return doupCount >= motifWidth(id, scale);
}
