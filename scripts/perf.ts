/**
 * 性能测量：对每种组织连续播放几秒，读出页面自己统计的帧率和每帧耗时。
 *
 *   npm run build && npm run perf
 *   npm run perf -- --quick   桌面抽查二经绞纱和织金罗
 *
 * 注意：这里用的是无头 Chromium + SwiftShader（软件光栅化），没有 GPU。
 * “提交”只统计 renderer.render 的调用时间，不能推算 GPU 耗时。模型和网格都在 CPU 上计算，
 * 配合 CDP 的 CPU 降速可以粗略估计中端手机上的开销。
 */
import { preview } from 'vite';
import type { Page } from '@playwright/test';
import type { LuoDebug } from '../src/ui/app';
import { chromium } from '@playwright/test';

const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}/`;
const quick = process.argv.includes('--quick');
const WEAVES = [
  'sha',
  'heng3',
  'heng5',
  'zhi',
  'san',
  'si',
  'hua',
  'ping',
  'jiao',
  'jin',
  'zhuang',
] as const;
const SECONDS = 5;

interface Profile {
  name: string;
  width: number;
  height: number;
  scale: number;
  throttle: number;
}

const PROFILES: Profile[] = [
  { name: '桌面 1280×800', width: 1280, height: 800, scale: 1, throttle: 1 },
  { name: '手机 390×844 @2x，CPU 降速 4×', width: 390, height: 844, scale: 2, throttle: 4 },
];

interface Row {
  weave: string;
  fps: number;
  fpsMin: number;
  times: ReturnType<LuoDebug['timings']>;
  triangles: number;
  calls: number;
}

/** 用同一个页面测暂停、换组织、离屏、调整布样光照和返回画面。 */
async function interactions(page: Page): Promise<void> {
  await page.evaluate(async () => {
    window.__luo!.seek(0, 'shed', 0);
    // 先让定位触发的最后一次重绘提交，再开始计算暂停时间。
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await page.waitForTimeout(1100);
  const paused = await page.evaluate(() => window.__luo!.fps());
  const switched = await page.evaluate(async () => {
    const start = performance.now();
    await new Promise<void>((resolve) => {
      window.addEventListener(
        'hashchange',
        () => requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        { once: true },
      );
      location.hash = '#sha-all';
    });
    return performance.now() - start;
  });
  await page.keyboard.press('Space');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.cloth__canvas');
    return canvas?.dataset.renderer && !document.querySelector('#cloth[aria-busy]');
  });
  const light = page.locator('.cloth__range[max="355"]');
  await light.fill('90');
  await page.waitForFunction(() => !document.querySelector('#cloth[aria-busy]'));
  const hidden = await page.evaluate(() => ({
    fps: window.__luo!.fps(),
    ms: window.__luo!.timings().clothMs,
    renderer: document.querySelector<HTMLCanvasElement>('.cloth__canvas')?.dataset.renderer,
  }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => window.__luo!.fps() > 0);
  await page.waitForTimeout(1100);
  const resumed = await page.evaluate(() => window.__luo!.fps());
  console.log(
    `暂停 ${paused} fps，切到二经绞纱 ${switched.toFixed(1)} ms，离屏 ${hidden.fps} fps，布样调光（${hidden.renderer}）${hidden.ms.toFixed(1)} ms，返回后 ${resumed} fps`,
  );
}

async function main(): Promise<void> {
  const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true } });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  try {
    const browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    });
    try {
      for (const p of quick ? PROFILES.slice(0, 1) : PROFILES) {
        const context = await browser.newContext({
          viewport: { width: p.width, height: p.height },
          deviceScaleFactor: p.scale,
        });
        await context.addInitScript(() => {
          try {
            localStorage.setItem('luo.tour', '1');
            localStorage.setItem('luo.speed', '1');
            localStorage.setItem('luo.clothLook', 'fabric');
            localStorage.setItem('luo.clothRelax', '0');
          } catch {
            // 忽略
          }
        });
        const page = await context.newPage();
        if (p.throttle > 1) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.throttle });
        }
        const rows: Row[] = [];
        for (const slug of quick ? ['sha', 'jin'] : WEAVES) {
          // 不同的查询参数让每种组织独立启动，避免先在旧页面切换再重复加载。
          await page.goto(`${BASE}?perf=${slug}#${slug}-all`);
          await page.waitForFunction(() => window.__luo?.webgl === true);
          const mode = await page.evaluate(() => window.__luo?.state().mode);
          if (mode !== 'play') await page.keyboard.press('Space');
          await page.waitForFunction(() => window.__luo!.timings().frames >= 4);
          await page.waitForTimeout(1500);
          const start = await page.evaluate(() => {
            window.__luo!.resetMetrics();
            return performance.now();
          });
          const samples: number[] = [];
          for (let i = 0; i < SECONDS; i++) {
            await page.waitForTimeout(1000);
            samples.push(await page.evaluate(() => window.__luo?.fps() ?? 0));
          }
          const m = await page.evaluate(() => ({
            end: performance.now(),
            times: window.__luo!.timings(),
            stats: window.__luo!.stats(),
          }));
          rows.push({
            weave: slug,
            // 软件渲染很慢时每秒轮询会漏帧。用实际提交总数除以墙钟时间。
            fps: (m.times.frames * 1000) / (m.end - start),
            fpsMin: Math.min(...samples),
            times: m.times,
            triangles: m.stats.triangles,
            calls: m.stats.calls,
          });
        }
        console.log(`\n### ${p.name}\n`);
        console.log(
          '| 组织 | 平均帧率 | 最低帧率 | 模型 ms | 网格 ms | 提交 ms | 标签 ms | 帧间隔 P50 / P95 ms | 三角形 | 绘制调用 |',
        );
        console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
        for (const r of rows) {
          const t = r.times;
          console.log(
            `| ${r.weave} | ${r.fps.toFixed(1)} | ${r.fpsMin} | ${t.modelMs.toFixed(2)} | ${t.meshMs.toFixed(2)} | ${t.drawMs.toFixed(2)} | ${t.labelMs.toFixed(2)} | ${t.frameP50.toFixed(1)} / ${t.frameP95.toFixed(1)} | ${r.triangles} | ${r.calls} |`,
          );
        }
        await interactions(page);
        await context.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
