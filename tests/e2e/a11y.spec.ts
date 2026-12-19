import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { open, prime, seek } from './helpers';

/** axe 自动检查：不允许出现 serious / critical 级别的问题（含 WCAG AA 对比度）。 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const scheme of ['light', 'dark'] as const) {
  test(`axe：${scheme === 'light' ? '浅色' : '深色'}主题没有严重的无障碍问题`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await prime(page);
    await open(page, '#si-all');
    await seek(page, 2, 'shed', 1);
    // 打开一个部件说明，让弹层也被检查到。
    await page.locator('.tag', { hasText: '织口' }).click();
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(
      bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
    ).toEqual([]);
  });
}

test('axe：引导气泡和降级页也没有严重问题', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect(page.getByRole('dialog', { name: '上手引导' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => v.id)).toEqual([]);
});

test('axe：自己画花样的格子和按钮也没有严重问题', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await prime(page);
  await open(page, '#hua.x0f83062023060f8000-top');
  await expect(page.getByRole('grid')).toBeVisible();
  await page.getByRole('gridcell', { name: '第 1 格，第 1 根绞经', exact: true }).focus();
  const results = await new AxeBuilder({ page }).withTags(TAGS).include('.motif').analyze();
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual(
    [],
  );
});

test('axe：色织的配色按钮也没有严重问题（浅色、深色）', async ({ page }) => {
  await prime(page, { tour: '1', clothColors: 'dyed', clothStripes: 'check' });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await open(page, '#si-top');
    await expect(page.getByRole('group', { name: '经线' })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(TAGS).include('#cloth').analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(
      bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
      scheme,
    ).toEqual([]);
  }
});

test('axe：像真布的光源滑块也没有严重问题（浅色、深色）', async ({ page }) => {
  await prime(page, { tour: '1', clothLook: 'fabric' });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await open(page, '#si-top');
    await expect(page.getByRole('slider', { name: '光的方向' })).toBeVisible();
    await expect(page.getByRole('slider', { name: '光的高低' })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(TAGS).include('#cloth').analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(
      bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
      scheme,
    ).toEqual([]);
  }
});

test('语义：阶段说明是 aria-live，分段按钮有 aria-pressed，画布有文字替代', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await prime(page);
  await open(page, '#hua-top');
  await expect(page.locator('.caption')).toHaveAttribute('aria-live', 'polite');
  expect(await page.locator('.seg__btn:not([aria-pressed])').count()).toBe(0);
  const canvas = page.locator('.viewport__canvas');
  await expect(canvas).toHaveAttribute('role', 'img');
  // 织成的布也是一张有文字替代的图。
  await expect(page.locator('.cloth__canvas')).toHaveAttribute('role', 'img');
  await expect(page.locator('.cloth__canvas')).toHaveAttribute('aria-label', /花罗（菱纹）织成后/);
  const descId = await canvas.getAttribute('aria-describedby');
  const desc = page.locator(`#${descId ?? ''}`);
  await expect(desc).toContainText('花罗');
  await expect(desc).toContainText('第 1 梭');
  await expect(desc).toContainText('俯视布面');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
});

test('触摸目标不小于 40px', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // 打开色织，让配色按钮也在检查之列。
  await prime(page, { tour: '1', clothColors: 'dyed' });
  // 打开“自己画”，让花样按钮和画花样的工具按钮也在检查之列。
  await open(page, '#hua.x0f83062023060f8000-top');
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, input, a[href]')) {
      if (el.closest('[hidden]') || el.classList.contains('skip')) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none') continue;
      const r = el.getBoundingClientRect();
      const coarse = matchMedia('(pointer: coarse)').matches;
      // 画面上的标签视觉上只有 24px 高；触屏上用伪元素把可点区域上下各撑开 8px。
      const grow =
        el.matches('.tag') && coarse ? -2 * parseFloat(getComputedStyle(el, '::after').top) : 0;
      const h = r.height + grow;
      // 鼠标指针下，画面里的标签和图例可以紧凑一些。
      const min = el.matches('.tag, .legend__item') && !coarse ? 24 : 40;
      if (h < min - 0.5)
        out.push(
          `${el.textContent?.trim() || el.getAttribute('aria-label') || el.id}: ${h.toFixed(0)}px`,
        );
    }
    return out;
  });
  expect(small).toEqual([]);
  await expect(page.getByRole('group', { name: '纬线' }).getByRole('button')).toHaveCount(6);
  // 像真布时多出来的两个滑块也够高。
  await page.locator('#cloth').getByRole('button', { name: '像真布', exact: true }).click();
  for (const name of ['光的方向', '光的高低']) {
    const box = await page.getByRole('slider', { name }).boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(39.5);
  }
});
