/**
 * 全部界面文案集中在这里。界面代码不出现硬编码字符串；
 * 增加语言时照 {@link Content} 的结构再写一份即可。
 */
import type { Content, PartKey, StageFacts, StageKey, ViewKey } from './types';

/** 把几个名字连成"甲、乙和丙"。 */
const list = (names: string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join('、')}和${names[names.length - 1] ?? ''}`;

const doupNames = (f: StageFacts, a: boolean, b: boolean): string => {
  if (!f.twoDoupHealds) return '绞综';
  return list([...(a ? ['绞综甲'] : []), ...(b ? ['绞综乙'] : [])]);
};

/** 第二行说明：此刻哪片综在动、为什么。 */
const explain: Record<StageKey, (f: StageFacts) => string> = {
  twist: (f) => {
    const pull = f.pullA || f.pullB;
    const release = f.releaseA || f.releaseB;
    const each = f.individual ? '（每根综丝各自动作）' : '';
    const stay = f.stay ? '其余绞经留在原处。' : '';
    if (pull && release) {
      return `${doupNames(f, f.releaseA, f.releaseB)}放松线环，让该回原位的绞经滑回去；${doupNames(f, f.pullA, f.pullB)}收紧线环，把该换边的绞经从地经底下拽过去${each}。${stay}`;
    }
    if (pull) {
      const where =
        f.pullA && f.pullB
          ? '一部分拽向左邻地经外侧，一部分拽向右邻地经外侧'
          : f.twoDoupHealds
            ? `拽到${f.pullA ? '左' : '右'}邻地经的外侧`
            : '拽到地经的另一侧';
      return `${doupNames(f, f.pullA, f.pullB)}稍稍上提、收紧线环，把绞经从地经底下${where}${each}；松经杆前移，让出多绕的这段经线。${stay}`;
    }
    return `${doupNames(f, f.releaseA, f.releaseB)}落下、放松线环，绞经从地经底下滑回原位${each}；松经杆后退，把经线重新绷紧。${stay}`;
  },
  shed: (f) => {
    const parts: string[] = [];
    if (f.liftDoupA || f.liftDoupB) {
      parts.push(
        `${doupNames(f, f.liftDoupA, f.liftDoupB)}上提，线环带着绞经在地经的另一侧升起，这是绞转梭口`,
      );
    }
    if (f.liftBack) parts.push('后综上提，绞经在原位升起，这是普通梭口');
    if (f.liftGround) parts.push('地综上提，把这一梭该在上层的地经提起来');
    const slide = f.crossing ? '绞口先顺着经线滑到织口；' : '';
    return `${slide}${parts.join('；')}。`;
  },
  insert: () => '综片停住不动，撑着梭口；梭子带着纬线穿过去，落进对面的梭箱。',
  beat: (f) =>
    f.sword
      ? '综片仍撑着梭口，打纬刀插进去，把新纬推到织口——这种罗的经线左右交错，穿不了筘，只能用刀。'
      : '综片仍撑着梭口，筘向前摆，把新纬推到织口。',
  takeup: (f) =>
    `${f.sword ? '抽出打纬刀，' : ''}提起的综片落回综平，卷布辊把织好的一段卷走；新纬把绞口锁在布里，孔眼就定住了。`,
};

const stageNames: Record<StageKey, string> = {
  twist: '绞转',
  shed: '开口',
  insert: '投纬',
  beat: '打纬',
  takeup: '卷取并综平',
};

const viewNames: Record<ViewKey, string> = {
  all: '总览',
  fell: '织口特写',
  heald: '综片特写',
  side: '侧看梭口',
  top: '俯视布面',
};

const weaves: Content['weaves'] = {
  gauze: {
    name: '二经绞纱',
    intro: '一根绞经配一根地经，每织一梭绞转一次。这是最简单的绞纱组织，布面满是均匀的小孔。',
    watch:
      '盯住一根红色绞经：这一梭它在地经的一侧压住纬线，下一梭就从地经底下换到另一侧。两根经线像拧麻花一样把每根纬线夹住，纬线挤不到一起，孔就留下来了。',
    mechanism:
      '绞综和后综一梭一换。绞综提，线环把绞经拽到地经另一侧再提起来（绞转梭口）；后综提，绞经在原位升起（普通梭口）。地综始终不提，地经一直在下层。',
  },
  hengluo3: {
    name: '横罗·三梭',
    intro: '织三梭平纹才绞转一次，孔眼排成一道道横向的纹路。',
    watch:
      '看布面：连续三根纬线之间，绞经和地经只是一上一下地交织，那是平纹；到下一根纬线之前，绞经才从地经底下换边。换边的地方纬线被撑开，连成一道横向的孔路。',
    mechanism:
      '换边只发生在每三梭的头一梭。之后两梭绞经留在原地，线环一直把它扣在那一侧，靠地综与绞综（或后综）轮流上提织出平纹。',
  },
  hengluo5: {
    name: '横罗·五梭',
    intro: '织五梭平纹才绞转一次，横向孔路之间的平纹更宽，布身更密实。',
    watch:
      '和三梭横罗对比着看：两道孔路之间隔着五根纬线的平纹。平纹的梭数越多，孔路越稀，布越厚实。',
    mechanism:
      '换边只发生在每五梭的头一梭。其余四梭绞经不换边，只由地综与绞综（或后综）轮流上提，织出平纹。',
  },
  zhiluo: {
    name: '直罗',
    intro: '只有一部分经线在绞，其余照常织平纹，孔眼顺着经向排成竖条。',
    watch:
      '每三组经线里只有一组带红色绞经，它每一梭都换边，留下一列竖向的孔；旁边两组的两根经线都是地经的颜色，一上一下织平纹，是结实的布身。',
    mechanism:
      '绞的那一组照旧由绞综和后综一梭一换。平纹组里一根经线穿在后综上，另一根穿在第二片地综上，两片综轮流上提就是平纹。几片综各管各的，织出竖条。',
  },
  sanjing: {
    name: '三经绞罗',
    intro: '一根绞经绕两根地经，绞口更宽，孔眼更大。',
    watch:
      '红色绞经每次换边，都要从两根并排的地经底下钻过去。这两根地经始终一起动，可以把它们当成一根粗地经来看。',
    mechanism:
      '机构和二经绞纱一样，只是线环更长，要从两根地经底下兜过去；绞经绕的路更远，松经杆让出的经线也更多。',
  },
  sijing: {
    name: '四经绞素罗',
    intro:
      '地经和绞经一根隔一根，绞经轮流与左、右两侧的地经相绞，四梭一个循环，孔眼连成网状，也叫链式罗。',
    watch:
      '盯住一根绞经：第一梭绕到左邻地经的外侧，第二梭回原位，第三梭绕到右邻地经的外侧，第四梭再回原位。相邻的绞经这样环环相扣，整幅布像一张网。',
    mechanism:
      '要两套绞综：甲管向左绞，乙管向右绞，每根绞经同时套着两个线环。经线左右交错，穿不了筘，所以改用打纬刀打纬。',
  },
  hualuo: {
    name: '花罗',
    intro:
      '四经绞作地，二经绞起花：花部的绞经只和一侧的地经相绞，孔眼变得整齐，在网状的地上显出花纹。',
    watch:
      '切到“俯视布面”：布面下垫着的浅色衬底标出了菱形花部。花部里的绞经第三梭仍旧绕向左边，只和一侧的地经相绞；衬底之外是四经绞的网状地。这个菱形只是示意，不是某件文物的复原。',
    mechanism:
      '每根绞经都要单独决定这一梭往哪边绞，综不再整片升降，而是每根综丝各自提起。花纹左边缘外侧的那根绞经，这一梭留在原位，免得和花部的绞经抢同一根地经。',
  },
};

const parts: Record<PartKey, { name: string; body: string }> = {
  roller: {
    name: '卷布辊',
    body: '织好的布卷在这根辊上。每打完一梭纬，它转过一点，把新织的一段卷走，织口就始终停在同一个位置。',
  },
  fell: {
    name: '织口',
    body: '布和还没织的经线交界的那条线。新纬被打到这里，成为布的一部分；绞口也是滑到这里才被纬线锁住。',
  },
  reed: {
    name: '筘',
    body: '一排竖着的筘齿，经线从齿缝里穿过。它把经线按固定的间距排开，投完纬后向前一摆，把新纬推到织口。同一组的绞经和地经穿在同一个齿缝里，绞经才有地方换边。',
  },
  sword: {
    name: '打纬刀',
    body: '一把前薄后厚的木刀。四经绞罗的绞经要越过左右两边的地经，没法给经线分筘齿，就把刀插进梭口，用刀刃把新纬推到织口，再抽出来。',
  },
  doupA: {
    name: '绞综',
    body: '绞综立在地经的另一侧，只会上下动。它顶端伸出一个线环（半综），从地经底下兜过去套住绞经；绞综一提，绞经就被拽到这一侧再升起来。有甲、乙两套时，甲管向左绞。',
  },
  doupB: {
    name: '绞综乙',
    body: '第二套绞综，立在右邻地经的外侧，管向右绞。四经绞罗的绞经要轮流和左、右两边的地经相绞，所以要甲、乙两套绞综，各出一个线环套住同一根绞经。',
  },
  loop: {
    name: '线环（半综）',
    body: '从绞综顶端引出的一个软线环，从地经底下穿过去，套在绞经上。绞综不提时它是松的，绞经可以自由升降；绞综一提，它就把绞经从地经底下拽过来。',
  },
  groundHeald: {
    name: '地综',
    body: '地经穿在地综的综眼里。地综上提，地经升到上层；在只织绞转的组织里，它可以一直不动。',
  },
  backHeald: {
    name: '后综',
    body: '绞经先穿过后综的综眼，再往前被线环套住。后综所在的位置就是绞经的“原位”：后综一提，绞经就在原位升起，形成普通梭口。',
  },
  backBeam: {
    name: '地经后梁',
    body: '地经从经轴出来，先绕过这根梁，再水平地进入综片。它的位置固定，地经的张力比较恒定。',
  },
  easer: {
    name: '松经杆',
    body: '绞经绕过的一根活动杆。绞经被拽到地经另一侧时，要走的路变长了，松经杆就往前让一点，免得把绞经绷断；绞经回到原位时它再退回去。',
  },
  shuttle: {
    name: '梭子',
    body: '梭子里装着纬线。梭口打开后，它从一侧的梭箱穿到另一侧，把一根纬线留在上下两层经线之间。',
  },
  weft: {
    name: '纬线',
    body: '横向的线，由梭子一根一根织进去。在罗里，纬线被绞在一起的经线夹住，彼此靠不拢，中间就空出了孔。',
  },
  groundWarp: {
    name: '地经',
    body: '基本不左右挪动的经线。绞经每次换边都从它的底下钻过去，所以在布面上，地经总是压在绞经的上面。',
  },
  doupWarp: {
    name: '绞经',
    body: '会换边的经线，图里画得粗一些，还带一圈深色斜纹。它在布面上压住纬线，在两根纬线之间从地经底下钻到另一侧，就这样把纬线一根根绞住。',
  },
};

export const zhCN: Content = {
  lang: 'zh-CN',
  title: '罗的织造',
  subtitle: '看一根绞经怎样从地经底下钻过去，又被纬线锁成一个个孔。',
  docTitle: (weave) => `${weave} · 罗的织造`,
  skipToControls: '跳到操作区',
  legend: {
    label: '图例（点开看说明）',
    ground: '地经',
    doup: '绞经',
    weft: '纬线',
  },
  hint: {
    mouse: '拖动旋转 · 滚轮缩放 · 双击复位',
    touch: '单指旋转 · 双指缩放 · 双击复位',
  },
  viewport: {
    label: '织机三维画面',
    fullscreen: '全屏',
    exitFullscreen: '退出全屏',
    close: '关闭',
    describe: (weave, caption, detail, view) =>
      `三维画面：一台正在织${weave}的织机，当前视角为${view}。${caption}。${detail}`,
  },
  stages: stageNames,
  stepsLabel: '一梭的五个阶段',
  stepSkipped: '本梭跳过',
  caption: (pick, stage) => `第 ${pick} 梭 · ${stageNames[stage]}`,
  explain,
  transport: {
    label: '播放控制',
    play: '播放',
    pause: '暂停',
    next: '下一步',
    prev: '上一步',
    speed: '速度',
    speedValue: (v) => `${v.toFixed(1)}×`,
  },
  weaveLabel: '组织',
  weaves,
  viewLabel: '视角',
  views: viewNames,
  toggles: {
    labels: '部件标签',
    highlight: '高亮一组',
  },
  theme: {
    toLight: '切换到浅色',
    toDark: '切换到深色',
  },
  cards: {
    watch: '看什么',
    mechanism: '机构怎么动',
  },
  parts,
  pairedDoupName: '绞综甲',
  tour: {
    label: '上手引导',
    steps: [
      {
        title: '拖动画面转一转',
        body: '按住三维画面拖动，可以从任何角度看这台织机；滚轮或双指可以放大。',
      },
      {
        title: '点“下一步”',
        body: '每点一次，织机走完一个阶段就停下，方便你一步步看清综片怎么动。',
      },
      {
        title: '切到“综片特写”',
        body: '在“视角”里选“综片特写”，凑近看线环怎样把绞经从地经底下拽过去。',
      },
    ],
    progress: (i, n) => `${i} / ${n}`,
    next: '下一条',
    done: '知道了',
    skip: '跳过引导',
  },
  fallback: {
    title: '这里本来是一台会动的三维织机',
    noWebgl:
      '你的浏览器或设备没有开启 WebGL，三维画面无法显示。下面是同一台织机的静态示意图；阶段说明和各种组织的介绍仍然可以照常阅读。',
    lost: '三维画面被系统中断了（多半是显存紧张）。正在尝试恢复；如果一直没有恢复，请刷新页面。',
    diagramAlt: (weave) => `${weave}的织机示意图：从卷布辊到综片的经线走向`,
  },
  about: {
    title: '关于这个模型',
    lead: '这是一个讲原理的几何模型，不是某一台古代织机的复原。为了让人看清线的走向，做了下面这些简化。',
    simplifications: [
      '只有几何，没有物理。经纬线是按规则画出来的中心线，没有计算张力、摩擦和弹性。',
      '线画得很粗、很稀，经线只有十几到二十几根；真实的罗要细密得多。',
      '梭口统一画成“上开口”：不动的经线留在布面的高度，被提起的经线越靠后提得越高。真实织机的开口方式因机型而异。',
      '综平时线环仍把绞经扣在换过去的那一侧，放松和拽紧单独放在下一梭开头的“绞转”阶段演示；真实织造里这些动作是连贯甚至重叠的。',
      '三经绞罗的两根地经按“始终一起动”处理。',
      '四经绞罗的资料有限。模型只依据这几点推演：每组两根绞经、两根地经，四梭一个循环，用两套绞综，绞经交替与左、右相邻的地经相绞。开口的细节可能与古代织机不同。',
      '花罗只表现“四经绞作地、二经绞起花”的原理。菱形花纹是示意，不对应具体文物；逐根控制综丝的画法也只是示意，不代表历史上的提花装置。',
      '机架、踏板和提综的连杆都省略了，卷布和送经也只是示意。',
    ],
    heritageTitle: '相关的非物质文化遗产',
    heritage:
      '杭罗织造技艺为国家级非物质文化遗产项目，并于 2009 年随“中国传统桑蚕丝织技艺”列入联合国教科文组织人类非物质文化遗产代表作名录；吴罗织造技艺（四经绞罗织造技艺）为江苏省级非物质文化遗产项目。',
    referencesTitle: '参考资料',
    references: [
      {
        text: '陈维稷主编：《中国纺织科学技术史（古代部分）》，北京：科学出版社，1984 年。',
      },
      {
        text: 'Irene Emery, The Primary Structures of Fabrics: An Illustrated Classification. Washington, D.C.: The Textile Museum, 1966.',
      },
      {
        text: 'Dorothy K. Burnham, Warp and Weft: A Textile Terminology. Toronto: Royal Ontario Museum, 1980.',
      },
      {
        text: 'UNESCO, “Sericulture and silk craftsmanship of China”，人类非物质文化遗产代表作名录，2009 年列入。',
        url: 'https://ich.unesco.org/en/RL/sericulture-and-silk-craftsmanship-of-china-00197',
      },
    ],
    shortcutsTitle: '键盘操作',
    shortcuts: '空格：播放或暂停；→：下一步；←：上一步；数字键 1–7：切换组织。',
  },
};
