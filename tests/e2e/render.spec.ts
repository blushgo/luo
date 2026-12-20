import { expect, test } from '@playwright/test';
import {
  clothPixels,
  clothReady,
  expectLabelsApart,
  open,
  paintSpeed,
  prime,
  seek,
  settle,
  state,
} from './helpers';

declare global {
  interface Window {
    clothLoss: {
      // 降级后应用会放掉旧画布。测试要持有它，才能触发并观察原生恢复事件。
      canvas?: HTMLCanvasElement;
      ext?: WEBGL_lose_context;
      cells: number;
      frames: number;
      lost: boolean;
      restored: boolean;
    };
  }
}

for (const during of ['空闲', '拖光', '收紧']) {
  test(`布样在${during}时失去上下文，停止请求显卡数据并用 CPU 完成最新选择`, async ({ page }) => {
    await prime(page, { tour: '1', clothLook: 'fabric', clothRelax: '0' });
    if (during === '收紧') await paintSpeed(page, true);
    await page.addInitScript((settling) => {
      const log: Window['clothLoss'] = (window.clothLoss = {
        cells: 0,
        frames: 0,
        lost: false,
        restored: false,
      });
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        const gl = (original as (...args: unknown[]) => unknown).call(
          this,
          type,
          ...rest,
        ) as WebGL2RenderingContext | null;
        if (gl && type === 'webgl2' && this.classList.contains('cloth__gl')) {
          log.canvas = this;
          const ext = gl.getExtension('WEBGL_lose_context');
          if (ext) log.ext = ext;
          this.addEventListener('webglcontextlost', () => {
            log.lost = true;
          });
          this.addEventListener('webglcontextrestored', () => {
            log.restored = true;
          });
        }
        return gl;
      } as typeof original;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        this: Worker,
        msg: { kind?: string },
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        const kind = msg?.kind;
        if (kind === 'cell' || kind === 'run') log.cells++;
        if (kind === 'frame' && ++log.frames === 1 && settling) log.ext?.loseContext();
        if (Array.isArray(options)) post.call(this, msg, { transfer: options });
        else post.call(this, msg, options);
      };
    }, during === '收紧');
    await open(page, '#sha-all');
    await seek(page, 0, 'shed', 0);
    // 这里只验证任务切换，用较小的布样也能覆盖硬件丢失和 CPU 重新绘制。
    await page.addStyleTag({ content: '.cloth__canvas { max-width: 200px }' });
    await clothReady(page);
    const card = page.locator('#cloth');
    const canvas = card.locator('.cloth__canvas');
    await expect(canvas).toHaveAttribute('data-renderer', 'gpu');
    const before = await page.evaluate(() => window.clothLoss.cells);
    if (during === '收紧') {
      await card.getByRole('button', { name: '受力后', exact: true }).click();
    } else {
      await page.evaluate((dragging) => {
        if (dragging) {
          const light = document.querySelector<HTMLInputElement>('.cloth__range[max="355"]')!;
          light.value = '90';
          light.dispatchEvent(new Event('input'));
        }
        window.clothLoss.ext!.loseContext();
      }, during === '拖光');
    }
    await page.waitForFunction(() => window.clothLoss.lost, undefined, { timeout: 15000 });
    if (during === '拖光') await card.locator('.cloth__range[max="355"]').dispatchEvent('change');
    await card.getByRole('button', { name: '远看', exact: true }).click();
    await page.evaluate(() => window.clothLoss.ext!.restoreContext());
    await page.waitForFunction(() => window.clothLoss.restored, undefined, { timeout: 15000 });
    await clothReady(page);
    await expect(canvas).toHaveAttribute('data-renderer', 'cpu');
    await expect(canvas).toHaveAttribute('aria-label', /远看/);
    const far = await clothPixels(page);
    await card.getByRole('button', { name: '近看', exact: true }).click();
    await clothReady(page);
    expect((await clothPixels(page)).sum).not.toBe(far.sum);
    expect(await page.evaluate(() => window.clothLoss.cells)).toBe(
      before + (during === '收紧' ? 1 : 0),
    );
    await expect(card).not.toHaveAttribute('aria-busy', 'true');
  });
}

test('暂停时也能按 Tab 选中挤不下的部件，打开说明后可返回原标签', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await prime(page);
  await open(page, '#sha-all');
  await seek(page, 0, 'twist', 0.5);
  const names = await page.locator('.tag.is-crowded').allTextContents();
  expect(names.length).toBeGreaterThan(0);
  const before = await state(page);
  await page.locator('.tag').first().focus();
  const tags = await page.locator('.tag').count();
  for (let i = 0; i < tags && names.length; i++) {
    await page.keyboard.press('Tab');
    const focused = page.locator('.tag:focus');
    if (!(await focused.count())) break;
    const index = names.indexOf(await focused.innerText());
    if (index < 0) continue;
    const tag = page.locator('.tag').filter({ hasText: names.splice(index, 1)[0]! });
    await expect(tag).toHaveCSS('opacity', '1');
    await expectLabelsApart(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tag).toBeFocused();
  }
  expect(names).toEqual([]);
  expect(await state(page)).toEqual(before);
});

test('主画面离屏暂停计时，回来按原播放选择继续，手动暂停后读数归零', async ({ page }) => {
  await prime(page);
  await open(page);
  await page.waitForFunction(() => window.__luo?.fps());
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(
    () => document.querySelector('#viewport')!.getBoundingClientRect().bottom < 0,
  );
  await page.waitForFunction(() => window.__luo?.fps() === 0);
  const stopped = await state(page);
  expect(stopped.mode).toBe('play');
  await settle(page);
  expect(await state(page)).toEqual(stopped);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction((t) => window.__luo?.state().progress !== t, stopped.progress);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__luo?.fps() === 0);
  expect((await state(page)).mode).toBe('pause');
});

test('缩放后切换画幅和全屏保留手动构图，减少动效时双击立即回到预设', async ({ page, viewport }) => {
  if (!viewport) throw new Error('没有视口');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await prime(page);
  await open(page, '#jin-all');
  const canvas = page.locator('.viewport__canvas');
  const position = () => page.evaluate(() => window.__luo!.camera());
  const home = await position();
  await canvas.dispatchEvent('wheel', { deltaY: -120 });
  const moved = await position();
  expect(moved).not.toEqual(home);
  await page.setViewportSize({ width: viewport.height, height: viewport.width });
  await settle(page);
  await page.setViewportSize(viewport);
  await settle(page);
  await page.locator('.viewport__fs').click();
  await settle(page);
  await page.locator('.viewport__fs').click();
  await settle(page);
  const returned = await position();
  returned.forEach((value, i) => expect(value).toBeCloseTo(moved[i]!, 6));
  await canvas.dispatchEvent('dblclick');
  expect(await position()).toEqual(home);
  await expectLabelsApart(page);
  await page.evaluate(() => {
    location.hash = '#sha-all';
  });
  await settle(page);
  await expectLabelsApart(page);
});
