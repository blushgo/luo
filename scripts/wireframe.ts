/**
 * 生成线框图：`npm run wireframe`，输出到 out/wireframe/。
 * 用来在没有 three.js 的情况下目检 core 模型。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WEAVES, buildLoom, computeFrame } from '../src/core';
import type { LoomState, WeaveId } from '../src/core';
import { renderWireframe } from '../src/render/diagram';

const outDir = join(process.cwd(), 'out', 'wireframe');
mkdirSync(outDir, { recursive: true });

const NAMES: Record<WeaveId, string> = {
  gauze: '二经绞纱',
  hengluo3: '横罗·三梭',
  hengluo5: '横罗·五梭',
  zhiluo: '直罗',
  sanjing: '三经绞罗',
  sijing: '四经绞素罗',
  hualuo: '花罗',
  pinghua: '罗地平纹花',
  jiaohua: '平纹地绞花',
  zhijin: '织金罗',
  zhuanghua: '妆花罗',
};

interface Shot {
  weave: WeaveId;
  name: string;
  state: LoomState;
  caption: string;
}

const shots: Shot[] = [
  {
    weave: 'gauze',
    name: 'gauze-crossed',
    state: { pick: 0, stage: 'insert', progress: 0.55 },
    caption: '第 1 梭 · 投纬（绞转梭口：绞综提起）',
  },
  {
    weave: 'gauze',
    name: 'gauze-open',
    state: { pick: 1, stage: 'insert', progress: 0.55 },
    caption: '第 2 梭 · 投纬（普通梭口：后综提起）',
  },
  {
    weave: 'gauze',
    name: 'gauze-twist',
    state: { pick: 2, stage: 'twist', progress: 0.6 },
    caption: '第 3 梭 · 绞转进行中（线环拽绞经）',
  },
  {
    weave: 'hengluo3',
    name: 'hengluo3-crossed',
    state: { pick: 0, stage: 'beat', progress: 0.5 },
    caption: '第 1 梭 · 打纬',
  },
  {
    weave: 'hengluo3',
    name: 'hengluo3-ground',
    state: { pick: 1, stage: 'insert', progress: 0.5 },
    caption: '第 2 梭 · 投纬（地综提起，绞经在下）',
  },
  {
    weave: 'hengluo5',
    name: 'hengluo5-open',
    state: { pick: 5, stage: 'insert', progress: 0.5 },
    caption: '第 6 梭 · 投纬（后综提起）',
  },
  {
    weave: 'zhiluo',
    name: 'zhiluo',
    state: { pick: 0, stage: 'insert', progress: 0.5 },
    caption: '第 1 梭 · 投纬',
  },
  {
    weave: 'sanjing',
    name: 'sanjing',
    state: { pick: 0, stage: 'insert', progress: 0.5 },
    caption: '第 1 梭 · 投纬',
  },
  {
    weave: 'sijing',
    name: 'sijing',
    state: { pick: 2, stage: 'insert', progress: 0.5 },
    caption: '第 3 梭 · 投纬（乙组绞综提起）',
  },
  {
    weave: 'hualuo',
    name: 'hualuo',
    state: { pick: 2, stage: 'insert', progress: 0.5 },
    caption: '第 3 梭 · 投纬',
  },
];

const html: string[] = [
  '<!doctype html><meta charset="utf-8"><title>线框图</title>',
  '<style>body{margin:16px;font-family:sans-serif;background:#fff;color:#16232b}h2{margin:28px 0 8px;font-size:18px}.row{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start}svg{border:1px solid #c9d2d6;border-radius:6px}</style>',
];
for (const shot of shots) {
  const model = buildLoom(WEAVES[shot.weave]());
  const frame = computeFrame(model, shot.state);
  const title = `${NAMES[shot.weave]} — ${shot.caption}`;
  const xc = (model.ends[4]?.x ?? 0) + 0.3;
  const views = {
    iso: renderWireframe(model, frame, { view: 'iso', width: 1000, title: `${title} · 轴测` }),
    side: renderWireframe(model, frame, {
      view: 'side',
      width: 1000,
      title: `${title} · 侧视（只画中间两组）`,
      clip: { xMin: xc - 0.95, xMax: xc + 0.55 },
    }),
    top: renderWireframe(model, frame, {
      view: 'top',
      width: 560,
      title: `${title} · 俯视布面`,
      parts: false,
      clip:
        shot.weave === 'hualuo'
          ? { zMin: -15, zMax: 0.7 }
          : { xMin: xc - 1.6, xMax: xc + 1.3, zMin: -3.4, zMax: 0.7 },
    }),
  };
  html.push(`<h2>${title}</h2><div class="row">`);
  for (const [view, svg] of Object.entries(views)) {
    writeFileSync(join(outDir, `${shot.name}-${view}.svg`), svg);
    html.push(svg);
  }
  html.push('</div>');
}
writeFileSync(join(outDir, 'index.html'), html.join('\n'));
console.log(`已写入 ${outDir}`);
