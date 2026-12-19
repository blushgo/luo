/**
 * 生成 docs/screenshots/ 下的截图总览。
 *
 *   npm run build && npm run shots
 *
 * - overview-desktop.jpg / overview-mobile.jpg：把 tests/e2e/baselines 里的 110 张
 *   视觉回归基线（11 种组织 × 5 个视角）拼成两张总览图；
 * - page-*.png：整页截图（桌面浅色、桌面深色、手机）。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { zhCN } from '../src/content/zh-CN';
import { WEAVE_IDS } from '../src/core';
import { VIEW_IDS } from '../src/render/camera';

const PORT = 4175;
const BASE = `http://localhost:${PORT}/`;
const OUT = 'docs/screenshots';
const GL = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
];

function sheet(project: 'desktop' | 'mobile', cell: number): string {
  const head = VIEW_IDS.map((v) => `<th>${zhCN.views[v]}</th>`).join('');
  const rows = WEAVE_IDS.map((w) => {
    const cells = VIEW_IDS.map((v) => {
      const png = readFileSync(`tests/e2e/baselines/${project}/${w}-${v}.png`).toString('base64');
      return `<td><img src="data:image/png;base64,${png}"></td>`;
    }).join('');
    return `<tr><th>${zhCN.weaves[w].name}</th>${cells}</tr>`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:12px;background:#fff;color:#16232b;font:13px/1.4 sans-serif}
    table{border-collapse:separate;border-spacing:6px}
    th{font-weight:600;text-align:center;white-space:nowrap}
    tr>th:first-child{text-align:right;padding-right:4px}
    img{display:block;width:${cell}px;border:1px solid #c9d2d6;border-radius:4px}
  </style><table><tr><th></th>${head}</tr>${rows}</table>`;
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {
      // 还没起来
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('预览服务器没有启动，先运行 npm run build');
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'],
    { stdio: 'ignore' },
  );
  const browser = await chromium.launch({ args: GL });
  try {
    await waitForServer();

    for (const [project, cell] of [
      ['desktop', 300],
      ['mobile', 200],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width: 400, height: 300 },
        deviceScaleFactor: 2,
      });
      await page.setContent(sheet(project, cell));
      const table = page.locator('table');
      const box = await table.boundingBox();
      await page.setViewportSize({
        width: Math.ceil((box?.width ?? 0) + 24),
        height: Math.ceil((box?.height ?? 0) + 24),
      });
      await page.screenshot({ path: `${OUT}/overview-${project}.jpg`, quality: 82, type: 'jpeg' });
      await page.close();
    }

    const pages = [
      { name: 'page-desktop-light', w: 1280, h: 800, dark: false, hash: 'sha-all', pick: 0 },
      { name: 'page-desktop-dark', w: 1280, h: 800, dark: true, hash: 'si-heald', pick: 2 },
      { name: 'page-mobile-light', w: 390, h: 844, dark: false, hash: 'hua-top', pick: 50 },
    ];
    for (const p of pages) {
      const context = await browser.newContext({
        viewport: { width: p.w, height: p.h },
        deviceScaleFactor: 2,
        colorScheme: p.dark ? 'dark' : 'light',
        reducedMotion: 'reduce',
        hasTouch: p.w < 600,
        isMobile: p.w < 600,
      });
      await context.addInitScript(() => {
        try {
          localStorage.setItem('luo.tour', '1');
        } catch {
          // 忽略
        }
      });
      const page = await context.newPage();
      await page.goto(`${BASE}#${p.hash}`);
      await page.waitForFunction(() => window.__luo?.webgl === true);
      await page.evaluate((pick) => window.__luo?.seek(pick, 'shed', 1), p.pick);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/${p.name}.png`, fullPage: true });
      await context.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
