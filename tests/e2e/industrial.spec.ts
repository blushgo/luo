import { expect, test } from '@playwright/test';
import { open, prime, settle, state } from './helpers';

test('按需加载整机，切换部件，返回原来的织造视角', async ({ page }) => {
  const models: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.glb')) models.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await prime(page);
  await open(page, '#hua.x0f83062023060f8000-top');
  const original = new URL(page.url()).hash;
  expect(models).toEqual([]);
  await page.getByRole('link', { name: '工业织机' }).click();
  const canvas = page.locator('.machine__canvas');
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
  expect(models).toHaveLength(1);
  await expect(page.getByRole('link', { name: '下载整机 GLB 模型' })).toHaveAttribute(
    'download',
    'luo-jacquard.glb',
  );
  for (const name of ['提花龙头', '绞综', '引纬', '双经轴', '卷取', '整机']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await settle(page);
  }
  await page.getByRole('link', { name: '织造原理' }).click();
  await page.waitForFunction(() => !!window.__luo);
  expect(new URL(page.url()).hash).toBe(original);
  expect(await state(page)).toMatchObject({ weave: 'hualuo', view: 'top' });
});

test('工业织机在窗口缩放和 WebGL 上下文恢复后仍可操作', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?mode=industrial&measure=1');
  const canvas = page.locator('.machine__canvas');
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
  const before = await canvas.getAttribute('width');
  await page.setViewportSize({ width: 732, height: 412 });
  await expect(canvas).not.toHaveAttribute('width', before!);
  const ext = await page.evaluateHandle(() =>
    document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context'),
  );
  await ext.evaluate((e) => e!.loseContext());
  await expect(canvas).toHaveAttribute('data-ready', 'false');
  await ext.evaluate((e) => e!.restoreContext());
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByRole('status')).toBeHidden();
  await canvas.press('ArrowRight');
  await settle(page);
  const metric = JSON.parse((await canvas.getAttribute('data-stats'))!);
  expect(metric.triangles).toBeGreaterThan(10000);
  expect(metric.calls).toBeLessThan(160);
});
