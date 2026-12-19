import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headingChars } from '../../src/content/headings';
import type { StageFacts } from '../../src/content/types';
import { zhCN } from '../../src/content/zh-CN';
import { STAGES, WEAVE_IDS } from '../../src/core';
import { VIEW_IDS } from '../../src/render/camera';
import { PART_IDS } from '../../src/render/scene';
import { DEFAULT_ROUTE, WEAVE_SLUGS, formatRoute, parseRoute } from '../../src/ui/route';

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
