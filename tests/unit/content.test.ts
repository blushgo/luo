import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headingChars } from '../../src/content/headings';
import type { StageFacts } from '../../src/content/types';
import { zhCN } from '../../src/content/zh-CN';
import {
  MOTIF_IDS,
  MOTIF_SCALES,
  STAGES,
  WEAVE_IDS,
  WEAVE_MOTIFS,
  motifScales,
} from '../../src/core';
import { VIEW_IDS } from '../../src/render/camera';
import { DYE_IDS, DYE_PATTERNS } from '../../src/render/dyes';
import { PART_IDS } from '../../src/render/scene';
import {
  DEFAULT_ROUTE,
  WEAVE_SLUGS,
  formatRoute,
  motifOf,
  parseRoute,
  scaleOf,
} from '../../src/ui/route';

/** 把文案对象里所有的字符串收集起来（函数不调用）。 */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

const FACTS: StageFacts = {
  pullA: true,
  pullB: false,
  releaseA: false,
  releaseB: true,
  stay: false,
  liftDoupA: true,
  liftDoupB: false,
  liftBack: false,
  liftGround: false,
  crossing: true,
  twoDoupHealds: false,
  individual: false,
  sword: false,
  weft: 'ground',
};

describe('文案', () => {
  it('每种组织都有名称、简介、“看什么”和“机构怎么动”', () => {
    for (const id of WEAVE_IDS) {
      const w = zhCN.weaves[id];
      for (const text of [w.name, w.intro, w.watch, w.mechanism]) {
        expect(text.trim().length, id).toBeGreaterThan(0);
      }
    }
  });

  it('每种花样都有名称和一句描述，描述不涉及文物和年代', () => {
    for (const id of MOTIF_IDS) {
      const m = zhCN.motifs[id];
      expect(m.name.trim().length, id).toBeGreaterThan(0);
      expect(m.desc.trim().length, id).toBeGreaterThan(0);
      expect(m.desc, id).not.toMatch(/\d{3,4}|出土|墓|朝|代表/);
    }
    expect(zhCN.motifPreview('杯纹', null)).toContain('杯纹');
    expect(zhCN.motifPreview('杯纹', 11)).toContain('11 根绞经');
    expect(zhCN.motifScales).toEqual({ 1: '原大', 2: '2 倍', 3: '3 倍' });
    const note = zhCN.motifScaleNote(2, 22, 48, 11);
    for (const part of ['22 根绞经', '48 梭', '中间 11 根', '示意']) expect(note).toContain(part);
    expect(zhCN.motifWithScale('龟背', 1)).toBe('龟背');
    expect(zhCN.motifWithScale('龟背', 3)).toBe('龟背，放大 3 倍');
    // 能换花样的组织，其简介不应写死某一种花样。
    for (const id of Object.keys(WEAVE_MOTIFS) as (keyof typeof WEAVE_MOTIFS)[]) {
      expect(zhCN.weaves[id].watch).toContain('花样');
      expect(zhCN.motifNote[id], id).toContain('示意');
    }
  });

  it('每个部件都有名称和两三句说明', () => {
    for (const id of PART_IDS) {
      const p = zhCN.parts[id];
      expect(p.name.trim().length, id).toBeGreaterThan(0);
      const sentences = p.body.split('。').filter((s) => s.trim() !== '');
      expect(sentences.length, id).toBeGreaterThanOrEqual(2);
      expect(sentences.length, id).toBeLessThanOrEqual(4);
    }
  });

  it('每个视角、每个阶段都有名称，阶段说明能生成一句话', () => {
    for (const v of VIEW_IDS) expect(zhCN.views[v].trim().length).toBeGreaterThan(0);
    for (const s of STAGES) {
      expect(zhCN.stages[s].trim().length).toBeGreaterThan(0);
      expect(zhCN.caption(3, s)).toContain('3');
      for (const variant of [
        FACTS,
        { ...FACTS, twoDoupHealds: true, sword: true, pullB: true },
        { ...FACTS, twoDoupHealds: true, sword: true, individual: true, stay: true },
        { ...FACTS, crossing: false, pullA: false, releaseB: false, liftBack: true },
        { ...FACTS, crossing: false, individual: true, weft: 'through' as const },
        { ...FACTS, crossing: false, individual: true, weft: 'patch' as const },
      ]) {
        expect(zhCN.explain[s](variant).trim().length, s).toBeGreaterThan(4);
      }
    }
  });

  it('“织成的布”写明是示意：不计受力变形、粗细疏密放大；图的文字替代带上组织和花样', () => {
    const c = zhCN.cloth;
    expect(c.note).toContain('示意');
    expect(c.note).toContain('不计纱线受力和变形');
    expect(c.note).toContain('不是真实罗的尺寸');
    for (const id of WEAVE_IDS) {
      const name = zhCN.weaves[id].name;
      expect(c.figure(name, null, false, false, null, false)).toContain(name);
      expect(c.figure(name, null, true, false, null, false)).not.toBe(
        c.figure(name, null, false, false, null, false),
      );
    }
    expect(c.figure('花罗', '龟背', true, false, null, false)).toContain('龟背');
    const all = [
      c.figure('花罗', '龟背', true, false, null, false),
      c.figure('纱', null, false, false, null, false),
      c.figure('花罗', '龟背', true, true, null, false),
    ].join('\n');
    for (const word of ['唯一', '最早', '真实效果']) expect(all).not.toContain(word);
  });

  it('色织：色名、排法和代码里的一一对应；说明写清是示意色；文字替代带上配色', () => {
    const c = zhCN.cloth;
    expect(c.colors.dyed).toBe('色织');
    expect(Object.keys(c.dye.names).sort()).toEqual([...DYE_IDS].sort());
    expect(Object.keys(c.dye.patterns).sort()).toEqual([...DYE_PATTERNS].sort());
    const names = DYE_IDS.map((id) => c.dye.names[id]);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n.trim().length).toBeGreaterThan(0);
    for (const part of ['示意色', '不对应具体的染料', '附加纬保留原来的颜色'])
      expect(c.dye.note).toContain(part);
    for (const word of ['唯一', '最早', '传统配色']) expect(c.dye.note).not.toContain(word);
    // 配色的描述：经纬不同色时写出两色和排法；同色时不提条格。
    const texts = DYE_PATTERNS.map((p) => c.dye.describe('靛蓝', '本白', p));
    expect(new Set(texts).size).toBe(DYE_PATTERNS.length);
    for (const text of texts) {
      expect(text).toContain('经线靛蓝');
      expect(text).toContain('纬线本白');
    }
    const same = DYE_PATTERNS.map((p) => c.dye.describe('紫', '紫', p));
    expect(new Set(same).size).toBe(1);
    expect(same[0]).toContain('紫');
    const plain = c.figure('纱', null, false, false, null, false);
    const dyed = c.figure('纱', null, false, false, texts[0] as string, false);
    expect(plain).not.toContain('色织');
    expect(dyed).toContain('色织');
    expect(dyed).toContain(texts[0]);
    // 像真布时衬底的颜色跟着变。
    expect(c.figure('纱', null, false, true, null, false)).toContain('蓝灰色');
    expect(c.figure('纱', null, false, true, texts[0] as string, false)).not.toContain('蓝灰色');
    expect(c.figure('纱', null, false, true, texts[0] as string, false)).toContain('灰色的衬底');
  });

  it('“像真布”也写明是示意：凭观感调的，走法仍是理想几何，不计受力变形；文字替代说明画法不同', () => {
    const c = zhCN.cloth;
    expect(c.looks).toEqual({ diagram: '看结构', fabric: '像真布' });
    for (const part of ['示意', '凭观感调的']) expect(c.fabricNote).toContain(part);
    // 纱线的位置两种说法各有说明：理想走法写明没有算受力；受力后写明是简化的模拟、设定值不是量出来的。
    expect(c.relax).toEqual({ off: '理想走法', on: '受力后' });
    for (const part of ['理想的几何', '没有算受力和变形', '都会不一样'])
      expect(c.relaxNote.off).toContain(part);
    for (const part of ['简化的模拟', '不算摩擦', '设定值', '不是量出来的', '都会不一样'])
      expect(c.relaxNote.on).toContain(part);
    // 光：两个滑块有名字，八个方位各有说法，说明里写明起伏、光泽、透光都是近似的画法。
    expect(c.light.azimuth).not.toBe(c.light.elevation);
    expect(new Set(c.light.directions).size).toBe(8);
    for (const d of c.light.directions) expect(d).toMatch(/^从.+照来$/);
    expect(c.light.directions[5]).toContain('左上');
    expect(c.light.degrees(45)).toContain('45');
    for (const part of ['滑块', '按住拖', '闪色', '不是算出来的褶皱', '近似'])
      expect(c.light.note).toContain(part);
    for (const part of ['细丝', '起伏', '透一点光', '影子']) expect(c.fabricNote).toContain(part);
    expect(c.figure('四经绞素罗', null, false, true, null, true)).toContain('受力后');
    expect(c.figure('四经绞素罗', null, false, true, null, false)).not.toContain('受力后');
    expect(zhCN.about.simplifications[0]).toContain('动画只有几何，没有物理');
    expect(zhCN.about.simplifications[0]).toContain('简化的受力松弛');
    for (const far of [false, true]) {
      const plain = c.figure('四经绞素罗', null, far, false, null, false);
      const fabric = c.figure('四经绞素罗', null, far, true, null, false);
      expect(fabric).not.toBe(plain);
      expect(fabric).toContain('示意图');
      expect(fabric).toContain('接近真布');
      expect(plain).toContain('深色处是孔');
      expect(fabric).not.toContain('深色处是孔');
    }
  });

  it('松紧：两个滑块有名字，每一档有说法；说明写明是模型里的设定、不对应量得出的张力；文字替代带上松紧', () => {
    const c = zhCN.cloth;
    const t = c.tension;
    expect(t.warp).toBe('经线松紧');
    expect(t.weft).toBe('纬线松紧');
    expect(t.level(0)).toBe('适中');
    expect(new Set([-4, -3, -2, -1, 0, 1, 2, 3, 4].map((n) => t.level(n))).size).toBe(9);
    for (const n of [1, 2, 3, 4]) {
      expect(t.level(n)).toContain('紧');
      expect(t.level(n)).toContain(String(n));
      expect(t.level(-n)).toContain('松');
      expect(t.level(-n)).toContain(String(n));
      expect(t.level(-n)).not.toContain('-');
    }
    expect(t.describe(0, 0)).toBeNull();
    expect(t.describe(2, -3)).toBe(`经线${t.level(2)}、纬线${t.level(-3)}`);
    expect(t.describe(0, 1)).toContain('经线适中');
    for (const part of [
      '模型',
      '设定',
      '不对应',
      '量得出的张力',
      '减少动效',
      '一步步收紧',
      '计算一步步逼近平衡的中间结果',
      '不是真实的布绷紧时的运动',
    ])
      expect(t.note).toContain(part);
    expect(c.settling).toContain('收紧');
    expect(c.settling).not.toBe(c.loading);
    const plain = c.figure('横罗·三梭', null, false, true, null, true, null);
    const tuned = c.figure('横罗·三梭', null, false, true, null, true, t.describe(4, -4));
    expect(c.figure('横罗·三梭', null, false, true, null, true)).toBe(plain);
    expect(tuned).not.toBe(plain);
    expect(tuned).toContain('经线紧 4 档、纬线松 4 档');
    // 不受力时不提松紧。
    expect(c.figure('横罗·三梭', null, false, true, null, false, t.describe(4, -4))).not.toContain(
      '档',
    );
  });

  it('不出现无法核实的绝对化说法', () => {
    const all = strings(zhCN).join('\n');
    for (const word of ['唯一', '最早', '最古老', '最先', '第一个', '绝无仅有', '失传']) {
      expect(all, word).not.toContain(word);
    }
  });

  it('“关于这个模型”里写明四经绞罗资料有限、新增花样是示意，非遗信息只有约定的那一句', () => {
    const about = zhCN.about;
    expect(about.simplifications.some((s) => s.includes('四经绞罗的资料有限'))).toBe(true);
    for (const name of ['罗地平纹花', '平纹地绞花', '织金罗', '妆花罗']) {
      expect(about.simplifications.some((s) => s.includes(name) && s.includes('示意'))).toBe(true);
    }
    expect(about.heritage).toContain('杭罗织造技艺为国家级');
    expect(about.heritage).toContain('2009');
    expect(about.heritage).toContain('吴罗织造技艺（四经绞罗织造技艺）为江苏省级');
    // 除了这一句里的 2009，其他文案里不出现年份。
    const others = strings({ ...zhCN, about: { ...about, heritage: '', references: [] } });
    expect(others.join('\n')).not.toMatch(/\d{3,4}\s*年/);
  });

  it('标题用到的字都在自托管的字体子集里', () => {
    const subset = readFileSync(
      new URL('../../src/assets/fonts/noto-serif-sc-700-subset.txt', import.meta.url),
      'utf8',
    );
    const missing = [...headingChars(zhCN)].filter((c) => !subset.includes(c));
    expect(missing, '运行 npm run font 重新生成子集').toEqual([]);
  });
});

describe('地址栏状态', () => {
  it('每种组织 × 每个视角都能写出再读回', () => {
    const seen = new Set<string>();
    for (const weave of WEAVE_IDS) {
      for (const view of VIEW_IDS) {
        const hash = formatRoute({ weave, view });
        expect(parseRoute(hash)).toEqual({ weave, view });
        seen.add(hash);
      }
    }
    expect(seen.size).toBe(WEAVE_IDS.length * VIEW_IDS.length);
    expect(formatRoute({ weave: 'sijing', view: 'heald' })).toBe('#si-heald');
  });

  it('每种花样 × 每个视角都能写出再读回；默认花样不写进地址', () => {
    const seen = new Set<string>();
    for (const weave of WEAVE_IDS) {
      const options = WEAVE_MOTIFS[weave] ?? [];
      for (const [i, motif] of options.entries()) {
        for (const view of VIEW_IDS) {
          const hash = formatRoute({ weave, view, motif });
          const back = parseRoute(hash);
          expect(motifOf(back)).toBe(motif);
          expect(back).toEqual(i === 0 ? { weave, view } : { weave, view, motif });
          seen.add(hash);
        }
      }
    }
    const combos = Object.values(WEAVE_MOTIFS).reduce((sum, ids) => sum + ids.length, 0);
    expect(combos).toBe(3 * MOTIF_IDS.length);
    expect(seen.size).toBe(combos * VIEW_IDS.length);
    expect(formatRoute({ weave: 'hualuo', view: 'top', motif: 'bei' })).toBe('#hua.bei-top');
    expect(formatRoute({ weave: 'hualuo', view: 'top', motif: 'ling' })).toBe('#hua-top');
  });

  it('花样大小 × 花样 × 视角都能写出再读回；原大不写，放大时花样总写出来', () => {
    const seen = new Set<string>();
    for (const weave of WEAVE_IDS) {
      for (const motif of WEAVE_MOTIFS[weave] ?? []) {
        for (const scale of motifScales(motif)) {
          for (const view of VIEW_IDS) {
            const back = parseRoute(formatRoute({ weave, view, motif, scale }));
            expect(motifOf(back)).toBe(motif);
            expect(scaleOf(back)).toBe(scale);
            seen.add(formatRoute({ weave, view, motif, scale }));
          }
        }
      }
    }
    // 六种几何纹样各三种大小，卷草、祥云、雷纹只有原大。
    expect(seen.size).toBe(3 * (6 * MOTIF_SCALES.length + 3) * VIEW_IDS.length);
    expect(formatRoute({ weave: 'hualuo', view: 'top', scale: 2 })).toBe('#hua.ling.2-top');
    expect(formatRoute({ weave: 'hualuo', view: 'top', motif: 'gui', scale: 3 })).toBe(
      '#hua.gui.3-top',
    );
    expect(formatRoute({ weave: 'hualuo', view: 'top', motif: 'gui', scale: 1 })).toBe(
      '#hua.gui-top',
    );
    expect(parseRoute('#hua.ling.2-top')).toEqual({ weave: 'hualuo', view: 'top', scale: 2 });
    // 认不出的倍数、少了花样、不能换花样的组织：都按原大。
    expect(parseRoute('#hua.bei.4-top')).toEqual({ weave: 'hualuo', view: 'top', motif: 'bei' });
    expect(parseRoute('#hua.bei.1-top')).toEqual({ weave: 'hualuo', view: 'top', motif: 'bei' });
    expect(parseRoute('#hua.2-top')).toEqual({ weave: 'hualuo', view: 'top' });
    expect(parseRoute('#sha.ling.2-top')).toEqual({ weave: 'gauze', view: 'top' });
    expect(scaleOf({ weave: 'gauze', view: 'top', scale: 2 })).toBeNull();
    expect(scaleOf({ weave: 'jiaohua', view: 'top' })).toBe(1);
    expect(formatRoute({ weave: 'gauze', view: 'top', scale: 2 })).toBe('#sha-top');
    // 本身就宽的花样不能放大：地址里写了倍数也不认，写出来时不带倍数。
    expect(parseRoute('#hua.yun.2-top')).toEqual({ weave: 'hualuo', view: 'top', motif: 'yun' });
    expect(scaleOf({ weave: 'pinghua', view: 'top', motif: 'juancao', scale: 3 })).toBe(1);
    expect(formatRoute({ weave: 'jiaohua', view: 'top', motif: 'lei', scale: 2 })).toBe(
      '#jiao.lei-top',
    );
  });

  it('花样只对能换花样的组织有效，认不出的花样退回默认', () => {
    expect(parseRoute('#hua.hui-fell')).toEqual({ weave: 'hualuo', view: 'fell', motif: 'hui' });
    expect(parseRoute('#hua.nope-fell')).toEqual({ weave: 'hualuo', view: 'fell' });
    expect(parseRoute('#hua.ling-fell')).toEqual({ weave: 'hualuo', view: 'fell' });
    expect(parseRoute('#sha.bei-top')).toEqual({ weave: 'gauze', view: 'top' });
    expect(parseRoute('#jiao.gui-top')).toEqual({ weave: 'jiaohua', view: 'top', motif: 'gui' });
    expect(motifOf({ weave: 'gauze', view: 'top', motif: 'bei' })).toBeNull();
    expect(motifOf({ weave: 'hualuo', view: 'top' })).toBe('ling');
    expect(formatRoute({ weave: 'gauze', view: 'top', motif: 'bei' })).toBe('#sha-top');
  });

  it('认不出的 hash 退回默认值，只认出一半时保留那一半', () => {
    expect(parseRoute('')).toEqual(DEFAULT_ROUTE);
    expect(parseRoute('#nonsense')).toEqual(DEFAULT_ROUTE);
    expect(parseRoute('#hua-nowhere')).toEqual({ weave: 'hualuo', view: DEFAULT_ROUTE.view });
    expect(parseRoute('#xx-top')).toEqual({ weave: DEFAULT_ROUTE.weave, view: 'top' });
  });

  it('短名互不相同', () => {
    const slugs = Object.values(WEAVE_SLUGS);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
