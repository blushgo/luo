/**
 * 文案表的结构。所有语言都要实现 {@link Content}；
 * 这里的键与 core / render 里的标识符一一对应，但不直接依赖它们，
 * 这样文案层可以单独翻译、单独检查。
 */

export type StageKey = 'twist' | 'shed' | 'insert' | 'beat' | 'takeup';
export type ViewKey = 'all' | 'fell' | 'heald' | 'side' | 'top';
export type WeaveKey =
  | 'gauze'
  | 'hengluo3'
  | 'hengluo5'
  | 'zhiluo'
  | 'sanjing'
  | 'sijing'
  | 'hualuo'
  | 'pinghua'
  | 'jiaohua'
  | 'zhijin'
  | 'zhuanghua';
/** 花罗可选的花样。 */
export type MotifKey =
  'ling' | 'bei' | 'sheng' | 'gui' | 'hui' | 'sanhua' | 'juancao' | 'yun' | 'lei';
export type ScaleKey = 1 | 2 | 3;
/** 色织可选的纱色，和两色的排法。 */
export type DyeKey = 'white' | 'apricot' | 'red' | 'purple' | 'indigo' | 'green';
export type DyePatternKey = 'plain' | 'warp' | 'weft' | 'check';
/** 组织按钮分成几排：素织、绞纹起花、加纬显花。 */
export type WeaveGroupKey = 'plain' | 'figured' | 'brocade';
/** 附加纬的两种投法：通梭（织金）、挖梭（妆花）。 */
export type SuppKey = 'through' | 'patch';
export type PartKey =
  | 'roller'
  | 'fell'
  | 'reed'
  | 'sword'
  | 'doupA'
  | 'doupB'
  | 'loop'
  | 'groundHeald'
  | 'backHeald'
  | 'backBeam'
  | 'easer'
  | 'shuttle'
  | 'weft'
  | 'groundWarp'
  | 'doupWarp'
  | 'suppWeft';

/** 生成"哪片综在动、为什么"这句话所需的事实，由界面从模型里取出。 */
export interface StageFacts {
  /** 本梭绞转阶段：绞综甲 / 乙是否拽线、是否放线。 */
  pullA: boolean;
  pullB: boolean;
  releaseA: boolean;
  releaseB: boolean;
  /** 有的绞经换边、有的不换。 */
  stay: boolean;
  /** 本梭开口时各片综是否上提。 */
  liftDoupA: boolean;
  liftDoupB: boolean;
  liftBack: boolean;
  liftGround: boolean;
  /** 这一梭之前有绞口要滑到织口。 */
  crossing: boolean;
  /** 这种组织有甲、乙两套绞综。 */
  twoDoupHealds: boolean;
  /** 综丝逐根控制（花罗）。 */
  individual: boolean;
  /** 用打纬刀而不是筘。 */
  sword: boolean;
  /** 这一梭投的是地纬，还是通梭 / 挖梭的附加纬。 */
  weft: 'ground' | SuppKey;
}

export interface Reference {
  /** 作者、书名、出版信息，按原文语言书写。 */
  text: string;
  /** 可公开访问的链接（没有就不写）。 */
  url?: string;
}

export interface Content {
  /** BCP 47 语言标签，写到 <html lang>。 */
  lang: string;
  title: string;
  subtitle: string;
  docTitle: (weave: string) => string;
  skipToControls: string;
  legend: {
    label: string;
    ground: string;
    doup: string;
    weft: string;
    /** 附加纬的图例名：织金罗是金线，妆花罗是彩纬。 */
    supp: Record<SuppKey, string>;
  };
  hint: { mouse: string; touch: string };
  viewport: {
    label: string;
    fullscreen: string;
    exitFullscreen: string;
    close: string;
    describe: (weave: string, caption: string, detail: string, view: string) => string;
  };
  stages: Record<StageKey, string>;
  stepsLabel: string;
  stepSkipped: string;
  /** 第一行："第 N 梭 · 阶段名"。pick 从 1 数起。 */
  caption: (pick: number, stage: StageKey) => string;
  /** 第二行：一句话说明此刻哪片综在动、为什么。 */
  explain: Record<StageKey, (facts: StageFacts) => string>;
  transport: {
    label: string;
    play: string;
    pause: string;
    next: string;
    prev: string;
    speed: string;
    speedValue: (v: number) => string;
  };
  weaveLabel: string;
  weaveGroups: Record<WeaveGroupKey, string>;
  weaves: Record<WeaveKey, { name: string; intro: string; watch: string; mechanism: string }>;
  /** 花样选择（只在能换花样的组织下出现）。 */
  motifLabel: string;
  motifs: Record<MotifKey, { name: string; desc: string }>;
  /** 花样小图下的说明：一格代表什么、深浅两色各是什么组织。按能换花样的组织分别写。 */
  motifNote: Partial<Record<WeaveKey, string>>;
  /** 花样小图的文字替代。visible 为三维画面里看得见的绞经数（花样比织机宽时），否则为 null。 */
  motifPreview: (name: string, visible: number | null) => string;
  /** 花样大小：一格改用几根绞经 × 几个四梭循环。 */
  motifScaleLabel: string;
  motifScales: Record<ScaleKey, string>;
  /** 放大后的说明；scale 为 1 时不显示。doups、picks 是一个花样循环的绞经数和梭数，visible 是三维画面里的绞经数。 */
  motifScaleNote: (scale: ScaleKey, doups: number, picks: number, visible: number) => string;
  /** 花样原大就比三维画面里的织机宽时的说明。 */
  motifWideNote: (doups: number, picks: number, visible: number) => string;
  /** 带上放大倍数的花样名，用在文字替代里。 */
  motifWithScale: (name: string, scale: ScaleKey) => string;
  /** 自己画花样：花样按钮里多一个“自己画”，选中后出现一张可以点、可以拖的格子。 */
  motifCustom: {
    /** 花样按钮上的字。 */
    button: string;
    /** 在句子里的称呼（文字替代、布样说明），会接在“花罗（……）”或“……花样的一个循环”里。 */
    name: string;
    desc: string;
    /** 格子上方的操作说明。 */
    help: string;
    /** 格子整体的名字（读屏用）。 */
    gridLabel: string;
    /** 一格的名字（读屏用），cycle、doup 从 1 数起。 */
    cell: (cycle: number, doup: number) => string;
    clear: string;
    invert: string;
    /** 对称着画：沿绞经方向（格子里的上下）对称。 */
    mirror: string;
    /** 拿某个内置花样重新开始。 */
    restart: (name: string) => string;
    lengthLabel: string;
    /** 循环长度：rows 格，即 rows × 4 梭。 */
    length: (rows: number) => string;
    shorter: string;
    longer: string;
    /** 格子比屏幕宽时，往前、往后挪着看的两个按钮。 */
    panBack: string;
    panOn: string;
    share: string;
  };
  viewLabel: string;
  views: Record<ViewKey, string>;
  toggles: { labels: string; highlight: string };
  theme: { toLight: string; toDark: string };
  cards: { watch: string; mechanism: string };
  /** 织成的布：把动画里的走法铺开成一块布的示意图。 */
  cloth: {
    title: string;
    lead: string;
    /** 画法：看结构（纱画粗，看清怎么绞）或像真布（纱画细，加光泽和影子）。 */
    lookLabel: string;
    looks: { diagram: string; fabric: string };
    zoomLabel: string;
    zoom: { near: string; far: string };
    colorLabel: string;
    colors: { natural: string; dyed: string; coded: string; figure: string };
    /** 色织：经线、纬线各选一种颜色，两色还可以相间排成条、格。 */
    dye: {
      warpLabel: string;
      weftLabel: string;
      patternLabel: string;
      names: Record<DyeKey, string>;
      patterns: Record<DyePatternKey, string>;
      /** 一句话说清配色，用在画布的文字替代里，如“经线靛蓝、纬线本白，两色相间成格子”。 */
      describe: (warp: string, weft: string, pattern: DyePatternKey) => string;
      /** 色织的说明，只在选了色织时显示。 */
      note: string;
    };
    /**
     * 画布的文字替代。motif 为空表示该组织没有花样可换；dye 是色织配色的描述（describe 的结果），
     * 不是色织时为空；relaxed 表示纱线按受力后的位置画，tension 是这时经纬松紧的描述
     * （tension.describe 的结果），都在设定值或不受力时为空。
     */
    figure: (
      weave: string,
      motif: string | null,
      far: boolean,
      fabric: boolean,
      dye: string | null,
      relaxed: boolean,
      tension?: string | null,
    ) => string;
    loading: string;
    /** 纱正从理想走法（或上一组松紧）一步步收紧时的提示。 */
    settling: string;
    /** 画不出来时（后台线程和主线程都失败）的提示。 */
    failed: string;
    note: string;
    /** “标出花部”的说明，只在有花样的组织下显示。 */
    figureNote: string;
    /** “像真布”画法的说明，代替 note。 */
    fabricNote: string;
    /** 像真布时纱线的位置：照动画里的理想走法，还是受力松弛之后的。 */
    relaxLabel: string;
    relax: { off: string; on: string };
    /** 两种位置各自的说明，跟在 fabricNote 后面。 */
    relaxNote: { off: string; on: string };
    /** 受力后经线、纬线各绷得多紧：两个滑块，往松、往紧各几档。 */
    tension: {
      /** 两个滑块的名字。 */
      warp: string;
      weft: string;
      /** 第几档，读屏时念：0 是设定值，负的往松，正的往紧。 */
      level: (n: number) => string;
      /** 一句话说清松紧，用在画布的文字替代里；都在设定值时为空。 */
      describe: (warp: number, weft: number) => string | null;
      /** 松紧的说明，跟在 relaxNote 后面，只在受力后显示。 */
      note: string;
    };
    /** 像真布时的光：可以换方向、抬高压低。 */
    light: {
      /** 两个滑块的名字。 */
      azimuth: string;
      elevation: string;
      /** 光从哪一边来，读屏时念：八个方位，从正右起顺时针（右、右下、下、左下、左、左上、上、右上）。 */
      directions: readonly [string, string, string, string, string, string, string, string];
      /** 光抬多高，读屏时念。 */
      degrees: (n: number) => string;
      /** 光的说明，跟在 relaxNote 后面。 */
      note: string;
    };
  };
  parts: Record<PartKey, { name: string; body: string }>;
  /** 有甲、乙两套绞综时，第一套的名字。 */
  pairedDoupName: string;
  tour: {
    label: string;
    steps: [TourStep, TourStep, TourStep];
    progress: (i: number, n: number) => string;
    next: string;
    done: string;
    skip: string;
  };
  fallback: {
    title: string;
    noWebgl: string;
    lost: string;
    diagramAlt: (weave: string) => string;
  };
  about: {
    title: string;
    lead: string;
    simplifications: string[];
    heritageTitle: string;
    heritage: string;
    referencesTitle: string;
    references: Reference[];
    shortcutsTitle: string;
    shortcuts: string;
  };
}

export interface TourStep {
  title: string;
  body: string;
}
