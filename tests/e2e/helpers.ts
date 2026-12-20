import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const WEAVES = [
  { id: 'gauze', slug: 'sha', name: '二经绞纱' },
  { id: 'hengluo3', slug: 'heng3', name: '横罗·三梭' },
  { id: 'hengluo5', slug: 'heng5', name: '横罗·五梭' },
  { id: 'zhiluo', slug: 'zhi', name: '直罗' },
  { id: 'sanjing', slug: 'san', name: '三经绞罗' },
  { id: 'sijing', slug: 'si', name: '四经绞素罗' },
  { id: 'hualuo', slug: 'hua', name: '花罗' },
  { id: 'pinghua', slug: 'ping', name: '罗地平纹花' },
  { id: 'jiaohua', slug: 'jiao', name: '平纹地绞花' },
  { id: 'zhijin', slug: 'jin', name: '织金罗' },
  { id: 'zhuanghua', slug: 'zhuang', name: '妆花罗' },
] as const;

export const VIEWS = [
  { id: 'all', name: '总览' },
  { id: 'fell', name: '织口特写' },
  { id: 'heald', name: '综片特写' },
  { id: 'side', name: '侧看梭口' },
  { id: 'top', name: '俯视布面' },
] as const;

export type Stage = 'twist' | 'shed' | 'insert' | 'beat' | 'takeup';

interface State {
  pick: number;
  stage: Stage;
  progress: number;
  weave: string;
  motif: string | null;
  scale: number | null;
  view: string;
  mode: 'play' | 'pause' | 'step';
}

/** 预先写好 localStorage：默认跳过引导，免得挡住别的测试。 */
export async function prime(
  page: Page,
  values: Record<string, string> = { tour: '1' },
): Promise<void> {
  await page.addInitScript((v) => {
    try {
      // 只在没有值时写入：这样测试里改过的设置在刷新后还在。
      for (const [k, val] of Object.entries(v)) {
        if (window.localStorage.getItem(`luo.${k}`) === null)
          window.localStorage.setItem(`luo.${k}`, val);
      }
    } catch {
      // 忽略
    }
  }, values);
}

export async function open(page: Page, hash = ''): Promise<void> {
  await page.goto(`/${hash}`);
  await page.waitForFunction(() => window.__luo !== undefined);
  await settle(page);
}

/** 等两帧，让按需渲染和标签定位都完成。 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
}

export async function state(page: Page): Promise<State> {
  return page.evaluate(() => window.__luo?.state() as State);
}

export async function seek(
  page: Page,
  pick: number,
  stage: Stage,
  progress: number,
): Promise<void> {
  await page.evaluate(([p, s, t]) => window.__luo?.seek(p, s, t), [pick, stage, progress] as const);
  await settle(page);
}

/** 可见标签连同触屏扩大的点击区两两不重叠，也不遮挡图例。 */
export async function expectLabelsApart(page: Page): Promise<void> {
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.tag, .legend')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const after = getComputedStyle(el, '::after');
        const dx = parseFloat(after.left) || 0;
        const dy = parseFloat(after.top) || 0;
        return {
          name: el.textContent ?? '',
          x: r.left + dx,
          y: r.top + dy,
          w: r.width - 2 * dx,
          h: r.height - 2 * dy,
        };
      }),
  );
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (!a || !b) continue;
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(overlap, `${a.name} 与 ${b.name} 重叠`).toBe(false);
    }
  }
}

/** 等“织成的布”画完（卡片滚进视野后才开始画）。 */
export async function clothReady(page: Page): Promise<void> {
  await page.locator('#cloth').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const card = document.querySelector('#cloth');
    const canvas = document.querySelector<HTMLCanvasElement>('.cloth__canvas');
    return !!card && !!canvas && !card.hasAttribute('aria-busy') && canvas.width !== 300;
  });
}

/**
 * 让“像真布”用不了显卡（它那张画布建不起 WebGL2），退回逐像素的画法。要在打开页面之前调用。
 * 三维画面不受影响。
 */
export async function noClothGpu(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl2' && this.classList.contains('cloth__gl')) return null;
      return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
}

/** 布样画布上偏橙红的像素占比：“标出花部”时花部的纱是这个颜色，丝色和衬底都不是。 */
export async function clothMarked(page: Page): Promise<number> {
  return page.locator('.cloth__canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d');
    if (!ctx) return 0;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if ((d[i] as number) - (d[i + 2] as number) > 60) n++;
    return n / (d.length / 4);
  });
}

/** 布样画布上三个颜色分量各自的平均值：看布面的颜色偏哪一边用。 */
export async function clothTone(page: Page): Promise<{ r: number; g: number; b: number }> {
  return page.locator('.cloth__canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d');
    if (!ctx) return { r: 0, g: 0, b: 0 };
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4)
      for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + (d[i + k] as number);
    const n = d.length / 4;
    return { r: (sum[0] as number) / n, g: (sum[1] as number) / n, b: (sum[2] as number) / n };
  });
}

/** 布样画布的一个简单指纹：像素和，以及不是衬底色的像素占比。 */
export async function clothPixels(page: Page): Promise<{ sum: number; yarn: number }> {
  return page.locator('.cloth__canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d');
    if (!ctx) return { sum: 0, yarn: 0 };
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    let yarn = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] as number;
      const g = d[i + 1] as number;
      const b = d[i + 2] as number;
      sum = (sum * 31 + r * 3 + g * 5 + b * 7) % 1_000_000_007;
      if (!(r === 0x2a && g === 0x26 && b === 0x22)) yarn++;
    }
    return { sum, yarn: yarn / (d.length / 4) };
  });
}

/** 布样画布某一刻的样子：像素的指纹（与 clothPixels 的 sum 同一种算法）、卡片是否标着“正在画”、状态栏的字。 */
export interface ClothFrame {
  sum: number;
  busy: boolean;
  status: string;
}

/**
 * 开始盯着布样画布：每一帧看一眼，画面、“正在画”或状态栏的字变了就记一笔。
 * 返回的函数停止记录并交回这些记录（第一笔是开始时的样子）。
 */
export async function watchCloth(page: Page): Promise<() => Promise<ClothFrame[]>> {
  await page.evaluate(() => {
    const card = document.querySelector('#cloth') as HTMLElement;
    const canvas = card.querySelector<HTMLCanvasElement>('.cloth__canvas') as HTMLCanvasElement;
    const frames: { sum: number; busy: boolean; status: string }[] = [];
    const watch = { frames, timer: 0 };
    const look = (): void => {
      const d = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 0;
      if (d)
        for (let i = 0; i < d.length; i += 4)
          sum =
            (sum * 31 +
              (d[i] as number) * 3 +
              (d[i + 1] as number) * 5 +
              (d[i + 2] as number) * 7) %
            1_000_000_007;
      const now = {
        sum,
        busy: card.hasAttribute('aria-busy'),
        status: card.querySelector('.cloth__status')?.textContent ?? '',
      };
      const last = frames[frames.length - 1];
      if (!last || last.sum !== now.sum || last.busy !== now.busy || last.status !== now.status)
        frames.push(now);
      watch.timer = requestAnimationFrame(look);
    };
    look();
    (window as unknown as { __clothWatch: typeof watch }).__clothWatch = watch;
  });
  return () =>
    page.evaluate(() => {
      const watch = (window as unknown as { __clothWatch: { frames: ClothFrame[]; timer: number } })
        .__clothWatch;
      cancelAnimationFrame(watch.timer);
      return watch.frames;
    });
}

/**
 * 让页面量出来的“显卡画一帧用了多久”不随机器快慢变：quick 时总是 0（收紧的过程一定演），
 * 否则每量一次都像过了一秒（当作画得很慢，不演过程）。要在打开页面之前调用。
 * 改的只是页面自己的钟（performance.now），后台线程的钟不动。
 */
export async function paintSpeed(page: Page, quick: boolean): Promise<void> {
  await page.addInitScript((q) => {
    let t = 0;
    performance.now = () => (q ? 0 : (t += 1000));
  }, quick);
}
