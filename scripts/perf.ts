/**
 * 性能测量：对每种组织连续播放几秒，读出页面自己统计的帧率和每帧耗时。
 *
 *   npm run build && npm run perf
 *
 * 注意：这里用的是无头 Chromium + SwiftShader（软件光栅化），没有 GPU。
 * “绘制”一栏因此远慢于真机；“计算”一栏（模型计算 + 改写顶点）只用 CPU，
 * 配合 CDP 的 CPU 降速可以粗略估计中端手机上的开销。
 */
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const PORT = 4174;
const BASE = `http://localhost:${PORT}/`;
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
  cpu: number;
  draw: number;
  triangles: number;
  calls: number;
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) return;
    } catch {
      // 还没起来
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('预览服务器没有启动，先运行 npm run build');
}

async function main(): Promise<void> {
  // 直接用 node 启动 vite，结束时才能把它一起关掉（经 npx 会留下孤儿进程）。
  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'],
    { stdio: 'ignore' },
  );
  try {
    await waitForServer();
    const browser = await chromium.launch({
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    });
    for (const p of PROFILES) {
      const context = await browser.newContext({
        viewport: { width: p.width, height: p.height },
        deviceScaleFactor: p.scale,
      });
      await context.addInitScript(() => {
        try {
          localStorage.setItem('luo.tour', '1');
          localStorage.setItem('luo.speed', '1');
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
      for (const slug of WEAVES) {
        await page.goto(`${BASE}#${slug}-all`);
        await page.reload();
        await page.waitForFunction(() => window.__luo?.webgl === true);
        const mode = await page.evaluate(() => window.__luo?.state().mode);
        if (mode !== 'play') await page.keyboard.press('Space');
        await page.waitForTimeout(1500);
        const samples: number[] = [];
        for (let i = 0; i < SECONDS; i++) {
          await page.waitForTimeout(1000);
          samples.push(await page.evaluate(() => window.__luo?.fps() ?? 0));
        }
        const m = await page.evaluate(() => ({
          cpu: window.__luo?.cpuMs() ?? 0,
          draw: window.__luo?.drawMs() ?? 0,
          stats: window.__luo?.stats() ?? { triangles: 0, calls: 0 },
        }));
        rows.push({
          weave: slug,
          fps: samples.reduce((s, v) => s + v, 0) / samples.length,
          fpsMin: Math.min(...samples),
          cpu: m.cpu,
          draw: m.draw,
          triangles: m.stats.triangles,
          calls: m.stats.calls,
        });
      }
      await context.close();
      console.log(`\n### ${p.name}\n`);
      console.log('| 组织 | 平均帧率 | 最低帧率 | 计算 ms/帧 | 绘制 ms/帧 | 三角形 | 绘制调用 |');
      console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
      for (const r of rows) {
        console.log(
          `| ${r.weave} | ${r.fps.toFixed(1)} | ${r.fpsMin} | ${r.cpu.toFixed(2)} | ${r.draw.toFixed(2)} | ${r.triangles} | ${r.calls} |`,
        );
      }
    }
    await browser.close();
  } finally {
    server.kill();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
