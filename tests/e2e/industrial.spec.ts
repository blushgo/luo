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

test('转动时画布尺寸轻微变化，调整绘图缓冲的同一帧必须画出整机', async ({ page }) => {
  await page.goto('/?mode=industrial');
  const canvas = page.locator('.machine__canvas');
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
  await settle(page);

  const coverage = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.machine__canvas')!;
    const sample = document.createElement('canvas');
    sample.width = sample.height = 32;
    const ctx = sample.getContext('2d', { willReadFrequently: true })!;
    const counts: number[] = [];
    // 在浏览器合成前读取这一帧。只等下一帧再截图会漏掉短暂的空白。
    const observer = new MutationObserver(() => {
      ctx.clearRect(0, 0, 32, 32);
      ctx.drawImage(canvas, 0, 0, 32, 32);
      const pixels = ctx.getImageData(0, 0, 32, 32).data;
      let count = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 128) count++;
      counts.push(count);
    });
    observer.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
    const h = canvas.clientHeight;
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    for (let i = 0; i < 6; i++) {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      canvas.style.height = h + (i % 2 === 0 ? 1 : 0) + 'px';
      await frame();
      await frame();
    }
    observer.disconnect();
    return counts;
  });
  expect(coverage).toHaveLength(6);
  expect(Math.min(...coverage)).toBeGreaterThan(20);
});
