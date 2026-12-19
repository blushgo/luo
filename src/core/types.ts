/**
 * 织造模型的公共类型。
 *
 * 坐标系（右手系）：
 * - x：纬向，观察者站在卷布辊一侧面向织机时，右手方向为正；
 * - y：竖直向上；
 * - z：经向，织口在 z = 0，布面朝 -z（卷布辊），综片与后梁在 +z。
 *
 * 长度单位是模型内部单位，没有物理含义；线径相对纱距被故意放大，方便看清交织。
 */

/**
 * 绞经在某一梭所处的横向位置。
 * - `0`：原位，即它在后综里穿的位置；
 * - `-1`：被绞综从地经下方拽到左邻地经的左侧；
 * - `1`：被绞综从地经下方拽到右邻地经的右侧。
 */
export type Pos = -1 | 0 | 1;

/** 一梭里一组经线的状态，是整个模型的最小数据单元。 */
export interface PickCell {
  /** 这一梭绞经在布面上的横向位置，见 {@link Pos}。 */
  pos: Pos;
  /**
   * 这一梭谁在梭口上层：`true` 绞经在上（压住纬线）、本组地经在下；
   * `false` 本组地经被地综提起在上、绞经留在下层。
   */
  dUp: boolean;
}

/** 经线种类：地经只上下开口，绞经还会被线环拽着换边。 */
export type EndKind = 'ground' | 'doup';

/** 一根经线（"头"）在穿综、穿筘时的布局。 */
export interface EndDef {
  /** 地经还是绞经。 */
  kind: EndKind;
  /** 属于哪一组（{@link WeaveDef.groups} 的下标）。同组经线共用一格 {@link PickCell}。 */
  group: number;
  /** 原位的纬向坐标：地经一直在这里；绞经 pos = 0 时在这里。 */
  x: number;
  /**
   * 只织平纹、从不绞转的"绞经"（直罗里的平纹组）。机构上它仍穿在后综里，
   * 但显示时用地经的颜色和粗细。
   */
  plain?: boolean;
}

/** 一组经线：一根绞经，加上它"自己的"地经，以及它能绕过的邻居地经。 */
export interface GroupDef {
  /** 绞经在 {@link WeaveDef.ends} 中的下标。 */
  doup: number;
  /** 本组地经的下标。dUp = false 时被地综提起的就是它们。 */
  grounds: number[];
  /**
   * pos = -1 时绞经要从下方绕过的地经（下标）。留空表示这组没有左绞综。
   * 三经绞罗里这里有两根。
   */
  wrapLeft: number[];
  /** pos = 1 时绞经要从下方绕过的地经（下标）。留空表示这组没有右绞综。 */
  wrapRight: number[];
}

/**
 * 纬纱的颜色（色名，不是具体色值；色值由渲染层决定）。
 * `plain` 是地纬的默认颜色；`linen` 是加纬显花时地纬用的素色，好把附加纬衬出来；
 * 其余用于附加纬（显花纬）。
 */
export type WeftColor = 'plain' | 'linen' | 'gold' | 'rose' | 'jade';

/** 挖梭附加纬在一梭里的一段：只在 [x0, x1] 之间来回。 */
export interface SuppSpan {
  /** 这一段的左端 x。 */
  x0: number;
  /** 这一段的右端 x。 */
  x1: number;
  /** 这一段用哪种颜色的纬纱。 */
  color: WeftColor;
}

/**
 * 一梭附加纬（显花纬）。它不参与绞合：这一梭绞经不换边，
 * 每根经线在它上面还是下面由 `over` 逐根指定，所以能织出任意花纹。
 *
 * - `through` 通梭：一把单独的梭子从布边投到布边（织金）。
 *   `over` 为 true 的经线压在它上面；花纹以外全部为 true，附加纬就沉在布背。
 * - `patch` 挖梭：每块花用一个小纬管，只在自己的 `spans` 里来回（妆花），
 *   各块花因此可以用不同颜色。`spans` 以外的经线保持上一梭的位置，好像这一梭不存在。
 */
export type SuppPick =
  | { mode: 'through'; color: WeftColor; over: boolean[] }
  | { mode: 'patch'; spans: SuppSpan[]; over: boolean[] };

/** 打纬工具：筘（经线从筘齿间穿过）或打纬刀（绞经要跨过地经、无法穿筘时用）。 */
export type BeaterKind = 'reed' | 'sword';

/**
 * 一种组织的完整数据描述：布局 + 每梭每组的 pos 与 dUp。
 * 织机（综片数量与位置、线环、筘或刀）全部由它推导，渲染层不认识具体组织。
 */
export interface WeaveDef {
  /** 稳定的标识符，用于 URL 和文案索引。 */
  id: string;
  /** 所有经线，按 x 从左到右排列。 */
  ends: EndDef[];
  /** 经线分组。 */
  groups: GroupDef[];
  /**
   * 一个纬向循环：`picks[r][g]` 是循环内第 r 梭、第 g 组的状态。
   * 循环首尾相接，第 -1 梭等于最后一梭。
   */
  picks: PickCell[][];
  /** 用筘还是打纬刀。 */
  beater: BeaterKind;
  /** 织口到卷布辊之间露出的布面长度。 */
  clothLength: number;
  /**
   * 花纹区（可选），形状与 {@link picks} 相同：`motif[r][g]` 为 true 表示这一梭这一组属于花部。
   * 它不影响经纬线的走向（走向只由 picks 决定），只用来在布面下垫一块浅色衬底，
   * 帮人看出花纹的轮廓。
   */
  motif?: boolean[][];
  /**
   * 附加纬（可选），长度与 {@link picks} 相同：`supp[r]` 不为 null 表示第 r 梭投的是附加纬，
   * 这时 `picks[r]` 只用到 pos（必须与前后两梭相同），dUp 不起作用。
   */
  supp?: (SuppPick | null)[];
  /** 地纬的颜色，默认 `plain`。 */
  weftColor?: WeftColor;
}

/**
 * 一梭的五个阶段，依次是：
 * - `twist` 绞转：绞综升降，线环把绞经从地经下方拽过去或放回来（本梭不换边则跳过）；
 * - `shed` 开口：相应的综提起，形成梭口，绞口滑到织口；
 * - `insert` 投纬：梭子带着纬线穿过梭口；
 * - `beat` 打纬：筘或打纬刀把新纬推到织口；
 * - `takeup` 卷取并综平：布面卷走一梭的距离，综回到平位。
 */
export type Stage = 'twist' | 'shed' | 'insert' | 'beat' | 'takeup';

/**
 * 织机在某一时刻的完整状态。模型是确定性的：
 * 同一个 {@link WeaveDef} 加同一个 LoomState，得到完全相同的坐标。
 */
export interface LoomState {
  /** 正在织第几梭（从 0 起；开场时 0 之前的梭已经织好）。 */
  pick: number;
  /** 这一梭进行到哪个阶段。 */
  stage: Stage;
  /** 阶段内进度，0 到 1。 */
  progress: number;
}

/** 综丝种类：地综、后综、左绞综（甲）、右绞综（乙）。 */
export type HealdKind = 'ground' | 'back' | 'doupA' | 'doupB';

/** 一根综丝。它的 x、z 永远不变——综只上下运动。 */
export interface HealdWire {
  /** 综丝种类。 */
  kind: HealdKind;
  /** 它管的那根经线（{@link WeaveDef.ends} 下标）。 */
  end: number;
  /** 所在综片（{@link LoomModel.shafts} 下标）。 */
  shaft: number;
  /** 固定的纬向位置。绞综立在被绕地经的外侧。 */
  x: number;
  /** 固定的经向位置。 */
  z: number;
}

/** 一片综（或一排独立提升的综丝）。 */
export interface Shaft {
  /** 综片种类。 */
  kind: HealdKind;
  /** 固定的经向位置。 */
  z: number;
  /** 属于这片综的综丝下标。 */
  wires: number[];
  /**
   * `true` 表示这一排综丝各自独立升降（花罗：每根绞经走哪边由花纹决定），
   * 没有把它们连成一片的综框。
   */
  individual: boolean;
}

/** 布面上某根经线从第 r 梭到第 r+1 梭之间怎么走。 */
export interface Transition {
  /** 第 r 梭处的 x。 */
  x0: number;
  /** 第 r+1 梭处的 x。 */
  x1: number;
  /** 第 r 梭处的 y（在纬线上方为正）。 */
  y0: number;
  /** 第 r+1 梭处的 y。 */
  y1: number;
  /**
   * 两梭之间的中段：`0` 直接过渡；`1` 绞经下压并横向换位（绞口）；
   * `2` 地经上抬，让绞经从它下方穿过。
   */
  mid: 0 | 1 | 2;
}

/** 模型里每根经线推导出的静态信息。 */
export interface EndModel {
  /** 地经还是绞经。 */
  kind: EndKind;
  /** 所属组。 */
  group: number;
  /** 原位 x。 */
  x: number;
  /** 线半径（绞经略粗，红蓝之外多一层区分）。 */
  radius: number;
  /** 是否按地经外观显示（直罗的平纹组）。 */
  plain: boolean;
  /** 绞经三个横向位置的 x：下标 0、1、2 对应 pos = -1、0、1。地经三者相同。 */
  slots: [number, number, number];
  /**
   * 中心线采样点的 z。最后三个点依次是：综眼、后梁（地经）或松经杆（绞经）、经轴。
   * 除松经杆那一点会前后移动外都是固定的。
   */
  stationZ: Float32Array;
  /** 综眼（地综或后综）所在的 z。 */
  zEye: number;
  /** 综眼对应的综丝下标。 */
  wireEye: number;
  /** 左绞综的 z；没有则为 NaN。 */
  zA: number;
  /** 右绞综的 z；没有则为 NaN。 */
  zB: number;
  /** 左绞综综丝下标；没有则为 -1。 */
  wireA: number;
  /** 右绞综综丝下标；没有则为 -1。 */
  wireB: number;
  /** 在左绞综平面上的采样点下标；没有则为 -1。 */
  stationA: number;
  /** 在右绞综平面上的采样点下标；没有则为 -1。 */
  stationB: number;
  /** 综眼处的采样点下标。 */
  stationEye: number;
}

/** 半综线环的静态信息。 */
export interface LoopModel {
  /** 套住的绞经（经线下标）。 */
  end: number;
  /** 属于左绞综（-1）还是右绞综（1）。 */
  side: -1 | 1;
  /** 伸出线环的那根绞综综丝。 */
  wire: number;
  /**
   * 线环可能要从下方绕过的地经（经线下标），从绞综一侧向外排列。
   * 绞经被别的综带到更远处时，线环要依次从这些地经下面穿过去。
   */
  under: number[];
}

/**
 * 由 {@link WeaveDef} 推导出的织机：部件位置、综片分配、采样方案。
 * 只含静态数据；每一帧的坐标由 `computeFrame` 给出。
 */
export interface LoomModel {
  /** 源组织。 */
  weave: WeaveDef;
  /** 纬向循环的梭数。 */
  period: number;
  /** 每根经线的静态信息。 */
  ends: EndModel[];
  /** 所有综丝。 */
  wires: HealdWire[];
  /** 所有综片，按 z 从前到后。 */
  shafts: Shaft[];
  /** 所有线环。 */
  loops: LoopModel[];
  /** 织口前后共用的密集采样点个数（每根经线的前 nFront 个点）。 */
  nFront: number;
  /** `gapBefore[r]`：循环内第 r-1 梭与第 r 梭之间的纬距。有绞口的地方更宽，形成孔眼。 */
  gapBefore: number[];
  /** `cum[r]`：循环内第 0 梭到第 r 梭的累计距离。 */
  cum: number[];
  /** 一个循环的总长度。 */
  periodLength: number;
  /** `twistRow[r]`：第 r 梭开始前是否有绞经换边（有才需要"绞转"阶段）。 */
  twistRow: boolean[];
  /** `trans[r][e]`：经线 e 从第 r 梭到第 r+1 梭的走法。 */
  trans: Transition[][];
  /** 纬线采样点的 x（从左到右）。 */
  weftX: Float32Array;
  /** `weftWave[r][i]`：第 r 梭纬线在第 i 个采样点处的屈曲高度。 */
  weftWave: Float32Array[];
  /** 最左、最右经线位置（含绞经的各个横向位置）。 */
  xMin: number;
  xMax: number;
  /** 筘齿的 x（用打纬刀时为空）。 */
  dents: number[];
  /** 采样起点的 z：卷布辊顶点再往外 `rollerWrap`，这一段布在渲染时贴着辊面弯下去。 */
  zStart: number;
  /** 地经经轴上退绕点的 [y, z]。 */
  groundBeam: [number, number];
  /** 绞经经轴上退绕点的 [y, z]。 */
  doupBeam: [number, number];
  /** 各部件沿经向的位置。 */
  z: {
    /** 卷布辊顶点（平直布面的末端）。 */
    roller: number;
    /** 梭道。 */
    shuttle: number;
    /** 筘或打纬刀退到最后的位置。 */
    beaterRest: number;
    /** 地经后梁。 */
    backBeam: number;
    /** 松经杆的静止位置。 */
    easerRest: number;
  };
  /** 梭子飞行的高度。 */
  shuttleY: number;
  /** `lift[r][e]`：第 r 梭开口时经线 e 是否被提起（压在这一梭纬线的上面）。 */
  lift: boolean[][];
  /** 所有纬纱，第 0 种是地纬。 */
  streams: WeftStream[];
  /** `segs[r]`：第 r 梭的各段纬纱。 */
  segs: WeftSeg[][];
  /** 一梭里最多有几段纬纱。 */
  maxSegs: number;
  /** 用梭子投的纬纱（地纬和通梭附加纬），每种一把梭子；值为 {@link streams} 下标。 */
  shuttles: number[];
  /** `prevOf[s][r]`：从第 r 梭往前数，第几梭之前最近一次投了第 s 种纬纱（≥ 1；没有为 0）。 */
  prevOf: number[][];
  /** `nextOf[s][r]`：从第 r 梭往后数，第几梭之后下一次投第 s 种纬纱（≥ 1；没有为 0）。 */
  nextOf: number[][];
}

/** 一种纬纱：地纬，或某种颜色的附加纬。 */
export interface WeftStream {
  /** 地纬、通梭附加纬还是挖梭附加纬。 */
  kind: 'ground' | 'through' | 'patch';
  /** 纱的颜色。 */
  color: WeftColor;
}

/** 一梭里的一段纬纱。地纬和通梭附加纬每梭一段，挖梭附加纬每块花一段。 */
export interface WeftSeg {
  /** 哪种纬纱（{@link LoomModel.streams} 下标）。 */
  stream: number;
  /** 占用的纬线采样点范围 [i0, i1]（{@link LoomModel.weftX} 下标，含两端）。 */
  i0: number;
  i1: number;
  /** 投纬方向：1 从左到右，-1 从右到左。 */
  dir: 1 | -1;
  /** 同一根纱的上一段在几梭之前；0 表示这一段是新起的头，没有布边回弯。 */
  back: number;
  /** 回弯点（上一段的出口）在哪个纬线采样点；新起的头就是本段的入口。 */
  turn: number;
}

/** 一条折线：xyz 依次排列。 */
export type Polyline = Float32Array;

/** 梭子的位姿。 */
export interface ShuttlePose {
  x: number;
  y: number;
  z: number;
  /** 这一梭的飞行方向：1 从左到右，-1 从右到左。 */
  dir: 1 | -1;
}

/** 某一时刻全部可动几何的快照。 */
export interface Frame {
  /** 每根经线的中心线（长度 = 采样点数 × 3）。 */
  warps: Polyline[];
  /** 当前可见的纬线条数（`wefts` 的前 weftCount 条有效）。 */
  weftCount: number;
  /**
   * 纬线中心线池。每条的第一个点是与上一梭梭尾相连的布边回弯点，其后从入口侧排到出口侧。
   * 除了布里的纬线，还包括正在投入的一梭，以及一根"待投"的纬线：
   * 它的采样点都收在梭子处，表示从布边连到梭子的那段纱。
   */
  wefts: Polyline[];
  /** `weftRow[i]`：第 i 条纬线是第几梭。 */
  weftRow: number[];
  /**
   * `weftKey[i]`：第 i 条纬线的身份（梭号 × 段数上限 + 段号），跨帧不变，
   * 用来对应同一段纱。"待投"的纱与它将要成为的那一段同号。
   */
  weftKey: number[];
  /** `weftStream[i]`：第 i 条纬线是哪种纬纱（{@link LoomModel.streams} 下标）。 */
  weftStream: number[];
  /** `weftPoints[i]`：第 i 条纬线的有效点数（含开头的回弯点）。 */
  weftPoints: number[];
  /** `weftState[i]`：0 已织进布里，1 正在投入或打纬，2 待投（收在梭子处）。 */
  weftState: number[];
  /**
   * 每个线环的中心线：绞综顶端 → 途中各地经下方的拐点 → 绞经，每段等分。
   * 顶点个数固定（见 {@link LoopModel.under}）。
   */
  loops: Polyline[];
  /** 每根综丝的高度：地综、后综是综眼高度，绞综是顶端（线环出口）高度。 */
  wireY: Float32Array;
  /** 筘或打纬刀当前的 z。 */
  beaterZ: number;
  /** 打纬刀沿纬向插入梭口的程度，0 在外、1 完全插入；用筘时恒为 1。 */
  beaterIn: number;
  /** 松经杆当前的 z（前移 = 变小）。 */
  easerZ: number;
  /** 第一把梭子（地纬梭）的位姿，等于 `shuttles[0]`。 */
  shuttle: ShuttlePose;
  /** 每把梭子的位姿，与 {@link LoomModel.shuttles} 一一对应。 */
  shuttles: ShuttlePose[];
  /**
   * 挖梭用的小纬管：每个占 4 个数 x、y、z、大小（0 表示不显示），
   * 与第 r 梭的各段纬纱一一对应（不是挖梭的段大小为 0）。
   */
  bobbins: Float32Array;
  /** `bobbinStream[k]`：第 k 个小纬管装的纬纱。 */
  bobbinStream: number[];
  /** 布面累计卷取的长度（用于转动卷布辊）。 */
  advance: number;
}

/** 一梭里各机件做了什么，用来生成阶段说明。 */
export interface PickInfo {
  /** 绞转阶段：甲、乙两组绞综各自是上提拽线（pull）还是下降放线（release）。 */
  twist: { pullA: boolean; releaseA: boolean; pullB: boolean; releaseB: boolean };
  /** 开口阶段哪些综提起。 */
  lift: { doupA: boolean; doupB: boolean; back: boolean; ground: boolean };
  /** 这一梭有没有绞经留在原位不绞（花罗的花纹边缘）。 */
  stay: boolean;
  /** 梭子方向：1 从左到右，-1 从右到左。 */
  dir: 1 | -1;
  /** 这一梭投的是地纬、通梭附加纬还是挖梭附加纬。 */
  weft: 'ground' | 'through' | 'patch';
}
