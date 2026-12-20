import { expect, test } from '@playwright/test';
import {
  VIEWS,
  WEAVES,
  clothReady,
  expectLabelsApart,
  noClothGpu,
  open,
  prime,
  seek,
} from './helpers';
import type { Stage } from './helpers';

/**
 * 视觉回归：11 种组织 × 5 个视角，再加花罗、罗地平纹花、平纹地绞花各自另外 8 种花样的俯视布面，
 * 以及“织成的布”（每种组织近看，起花的五种再加远看，一张分色），放大花样的三张、自己画的三张、
 * 宽花样（卷草、祥云、雷纹）的五张、像真布的十一张、色织的八张；桌面与手机各一套基线（共 252 张）。
 * 画面固定在一个确定的状态上，所以截图可复现。
 * 更新基线：`npm run e2e:update`，更新后要逐张看过再提交。
 */

/**
 * 每种组织截图时停在哪一梭：选一梭正在绞转的。花罗、罗地平纹花、平纹地绞花取花纹中间绞转的一梭；
 * 织金罗取花纹最宽处的一梭金线，妆花罗取同时织三块叶子的一梭彩纬。
 */
const PICK: Record<string, number> = {
  gauze: 0,
  hengluo3: 0,
  hengluo5: 0,
  zhiluo: 0,
  sanjing: 0,
  sijing: 2,
  hualuo: 50,
  pinghua: 34,
  jiaohua: 33,
  zhijin: 53,
  zhuanghua: 57,
};

/** 每个视角截图时停在哪个阶段：看梭口的停在开口末尾，看布面的停在打纬途中。 */
const MOMENT: Record<string, [Stage, number]> = {
  all: ['insert', 0.5],
  fell: ['beat', 0.6],
  heald: ['shed', 1],
  side: ['insert', 0.5],
  top: ['beat', 0.6],
};

test.use({ reducedMotion: 'reduce' });

for (const weave of WEAVES) {
  for (const view of VIEWS) {
    test(`${weave.name} · ${view.name}`, async ({ page }) => {
      await prime(page);
      await open(page, `#${weave.slug}-${view.id}`);
      const [stage, progress] = MOMENT[view.id] ?? ['shed', 1];
      await seek(page, PICK[weave.id] ?? 0, stage, progress);
      await page.evaluate(() => document.fonts.ready);
      await expectLabelsApart(page);
      // 页面不能横向溢出。
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await expect(page.locator('#viewport')).toHaveScreenshot(`${weave.id}-${view.id}.png`);
    });
  }
}

/** 能换花样的组织和它们的地址栏短名。 */
const MOTIF_WEAVES = [
  { id: 'hualuo', slug: 'hua', name: '花罗' },
  { id: 'pinghua', slug: 'ping', name: '罗地平纹花' },
  { id: 'jiaohua', slug: 'jiao', name: '平纹地绞花' },
] as const;

/** 其余花样：只看俯视布面，同时检查花样小图。 */
const MOTIFS = [
  { id: 'bei', name: '杯纹' },
  { id: 'sheng', name: '方胜' },
  { id: 'gui', name: '龟背' },
  { id: 'hui', name: '回纹' },
  { id: 'sanhua', name: '散花' },
  { id: 'juancao', name: '卷草' },
  { id: 'yun', name: '祥云' },
  { id: 'lei', name: '雷纹' },
] as const;

for (const weave of MOTIF_WEAVES) {
  for (const motif of MOTIFS) {
    test(`${weave.name} · ${motif.name} · 俯视布面`, async ({ page }) => {
      await prime(page);
      await open(page, `#${weave.slug}.${motif.id}-top`);
      await seek(page, PICK[weave.id] ?? 0, 'beat', 0.6);
      await page.evaluate(() => document.fonts.ready);
      await expectLabelsApart(page);
      await expect(
        page.getByRole('img', { name: `${motif.name}花样的一个循环，深色格是花部` }),
      ).toBeVisible();
      await expect(page.locator('#viewport')).toHaveScreenshot(`${weave.id}-${motif.id}-top.png`);
    });
  }
}

/** “织成的布”：起花的组织再看一张远看，四经绞素罗再看一张分色。 */
const CLOTH_FAR = new Set(['hualuo', 'pinghua', 'jiaohua', 'zhijin', 'zhuanghua']);

for (const weave of WEAVES) {
  const cases: { zoom: string; colors: string; file: string }[] = [
    { zoom: 'near', colors: 'natural', file: `cloth-${weave.id}.png` },
  ];
  if (CLOTH_FAR.has(weave.id))
    cases.push({ zoom: 'far', colors: 'natural', file: `cloth-${weave.id}-far.png` });
  if (weave.id === 'sijing')
    cases.push({ zoom: 'near', colors: 'coded', file: `cloth-${weave.id}-coded.png` });
  for (const c of cases) {
    test(`${weave.name} · 织成的布 · ${c.file}`, async ({ page }) => {
      await prime(page, { tour: '1', clothZoom: c.zoom, clothColors: c.colors });
      await open(page, `#${weave.slug}-top`);
      await page.evaluate(() => document.fonts.ready);
      await clothReady(page);
      await expect(page.locator('#cloth')).toHaveScreenshot(c.file);
    });
  }
}

/** 放大的花样：三维画面里的一段，和织成的布远看。 */
test('花罗 · 龟背 3 倍 · 俯视布面', async ({ page }) => {
  await prime(page);
  await open(page, '#hua.gui.3-top');
  // 停在六边形下沿横穿画面那几梭：放大后三维画面只看得见中间一段。
  await seek(page, 58, 'beat', 0.6);
  await page.evaluate(() => document.fonts.ready);
  await expectLabelsApart(page);
  await expect(page.locator('#viewport')).toHaveScreenshot('hualuo-gui3-top.png');
});

for (const [slug, id, file] of [
  ['ping.sanhua.2', 'pinghua', 'cloth-pinghua-sanhua2-far.png'],
  ['jiao.sheng.3', 'jiaohua', 'cloth-jiaohua-sheng3-far.png'],
] as const) {
  test(`${id} · 放大花样 · 织成的布 · ${file}`, async ({ page }) => {
    await prime(page, { tour: '1', clothZoom: 'far', clothColors: 'natural' });
    await open(page, `#${slug}-top`);
    await page.evaluate(() => document.fonts.ready);
    await clothReady(page);
    await expect(page.locator('#cloth')).toHaveScreenshot(file);
  });
}

/**
 * 卷草、祥云、雷纹（33 根绞经宽）：花样那一栏（小图框出看得见的一段，倍数选不了），
 * 一张本色远看，三张标出花部的远看（三种组织各配一种纹样）。
 */
test('罗地平纹花 · 祥云 · 花样一栏', async ({ page }) => {
  await prime(page);
  await open(page, '#ping.yun-top');
  await page.evaluate(() => document.fonts.ready);
  const field = page.locator('.motif');
  await field.scrollIntoViewIfNeeded();
  await expect(field).toHaveScreenshot('motif-wide.png');
});

for (const [slug, colors, file] of [
  ['jiao.yun', 'natural', 'cloth-jiaohua-yun-far.png'],
  ['ping.yun', 'figure', 'cloth-pinghua-yun-far-figure.png'],
  ['hua.juancao', 'figure', 'cloth-hualuo-juancao-far-figure.png'],
  ['jiao.lei', 'figure', 'cloth-jiaohua-lei-far-figure.png'],
] as const) {
  test(`宽花样 · 织成的布 · ${file}`, async ({ page }) => {
    await prime(page, { tour: '1', clothZoom: 'far', clothColors: colors });
    await open(page, `#${slug}-top`);
    await page.evaluate(() => document.fonts.ready);
    await clothReady(page);
    await expect(page.locator('#cloth')).toHaveScreenshot(file);
  });
}

/**
 * 像真布的画法（纱线按受力后的位置；用显卡画）：素罗近看、起花远看、金线、宽花样各一张；
 * 再加一张不算受力的、一张把光挪到右下方压低了的；两张是用不了显卡时逐像素画的（素罗、金线）；
 * 最后两张把松紧调到两头：经线最紧纬线最松，和经线最松纬线最紧。截的都是纱收紧停下来之后的样子。
 */
for (const [slug, zoom, file] of [
  ['si', 'near', 'fabric-sijing.png'],
  ['si', 'near', 'fabric-sijing-ideal.png'],
  ['si', 'far', 'fabric-sijing-far-lowlight.png'],
  ['heng3', 'near', 'fabric-hengluo3.png'],
  ['ping', 'far', 'fabric-pinghua-far.png'],
  ['jin', 'near', 'fabric-zhijin.png'],
  ['hua.juancao', 'far', 'fabric-hualuo-juancao-far.png'],
  ['si', 'near', 'fabric-sijing-cpu.png'],
  ['jin', 'near', 'fabric-zhijin-cpu.png'],
  ['heng3', 'near', 'fabric-hengluo3-warp-taut.png'],
  ['heng3', 'near', 'fabric-hengluo3-weft-taut.png'],
] as const) {
  test(`像真布 · 织成的布 · ${file}`, async ({ page }) => {
    const cpu = file.includes('-cpu');
    if (cpu) await noClothGpu(page);
    await prime(page, {
      tour: '1',
      clothLook: 'fabric',
      clothZoom: zoom,
      clothRelax: file.includes('ideal') ? '0' : '1',
      ...(file.includes('lowlight') ? { clothLightAz: '40', clothLightEl: '30' } : {}),
      ...(file.includes('warp-taut') ? { clothTenseWarp: '4', clothTenseWeft: '-4' } : {}),
      ...(file.includes('weft-taut') ? { clothTenseWarp: '-4', clothTenseWeft: '4' } : {}),
    });
    await open(page, `#${slug}-top`);
    await page.evaluate(() => document.fonts.ready);
    await clothReady(page);
    await expect(page.locator('#cloth').getByRole('img')).toHaveAttribute(
      'data-renderer',
      cpu ? 'cpu' : 'gpu',
    );
    await expect(page.locator('#cloth')).toHaveScreenshot(file);
  });
}

/**
 * 色织：看结构的素色和格子、像真布的素色（经纬异色）和经条、织金罗（金线不染）各一张；
 * 再加同一块经蓝纬红的横罗，光从左边来和从上边来各一张（闪色）。
 */
for (const [slug, look, zoom, warp, weft, stripes, file] of [
  ['sha', 'diagram', 'near', 'indigo', 'white', 'plain', 'dyed-gauze.png'],
  ['sha', 'diagram', 'far', 'indigo', 'white', 'check', 'dyed-gauze-check-far.png'],
  ['si', 'fabric', 'near', 'indigo', 'white', 'plain', 'dyed-fabric-sijing.png'],
  ['zhi', 'fabric', 'far', 'red', 'apricot', 'warp', 'dyed-fabric-zhiluo-warp-far.png'],
  ['jin', 'fabric', 'near', 'purple', 'purple', 'plain', 'dyed-fabric-zhijin.png'],
  ['hua.juancao', 'fabric', 'far', 'green', 'apricot', 'plain', 'dyed-fabric-hualuo-far.png'],
  ['heng3', 'fabric', 'far', 'indigo', 'red', 'plain', 'dyed-fabric-hengluo3-light-left.png'],
  ['heng3', 'fabric', 'far', 'indigo', 'red', 'plain', 'dyed-fabric-hengluo3-light-above.png'],
] as const) {
  test(`色织 · 织成的布 · ${file}`, async ({ page }) => {
    await prime(page, {
      tour: '1',
      clothLook: look,
      clothZoom: zoom,
      clothColors: 'dyed',
      clothWarp: warp,
      clothWeft: weft,
      clothStripes: stripes,
      ...(file.includes('light-left') ? { clothLightAz: '180', clothLightEl: '35' } : {}),
      ...(file.includes('light-above') ? { clothLightAz: '270', clothLightEl: '35' } : {}),
    });
    await open(page, `#${slug}-top`);
    await page.evaluate(() => document.fonts.ready);
    await clothReady(page);
    await expect(page.locator('#cloth')).toHaveScreenshot(file);
  });
}

/** 自己画的花样（一个粗的叉）：画花样的格子，和罗地平纹花织成的布远看。 */
const DRAWN = 'x60330618c0d80700d818c306';

test('花罗 · 自己画 · 画花样的格子', async ({ page }) => {
  await prime(page);
  await open(page, `#hua.${DRAWN}-top`);
  await page.evaluate(() => document.fonts.ready);
  const field = page.locator('.motif');
  await field.scrollIntoViewIfNeeded();
  await expect(field).toHaveScreenshot('motif-editor.png');
});

test('花罗 · 自己画 · 最长的花样（手机上要挪着看）', async ({ page }) => {
  await prime(page);
  await open(page, `#hua.${DRAWN}${DRAWN.slice(1)}-top`);
  await page.evaluate(() => document.fonts.ready);
  const editor = page.locator('.editor');
  await editor.scrollIntoViewIfNeeded();
  await expect(editor).toHaveScreenshot('motif-editor-long.png');
});

test('罗地平纹花 · 自己画 · 织成的布 · cloth-pinghua-drawn-far.png', async ({ page }) => {
  await prime(page, { tour: '1', clothZoom: 'far', clothColors: 'natural' });
  await open(page, `#ping.${DRAWN}-top`);
  await page.evaluate(() => document.fonts.ready);
  await clothReady(page);
  await expect(page.locator('#cloth')).toHaveScreenshot('cloth-pinghua-drawn-far.png');
});
