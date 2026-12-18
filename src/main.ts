/**
 * M1 的临时入口：把 core 模型用线框画出来，方便目检。
 * M2 起由 three.js 场景取代。
 */
import { zhCN } from './content/zh-CN';
import { WEAVES, buildLoom, computeFrame } from './core';
import type { LoomState } from './core';
import { renderWireframe } from './dev/wireframe';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.style.cssText = 'max-width:1040px;margin:0 auto;padding:16px;font-family:sans-serif';
  const h1 = document.createElement('h1');
  h1.textContent = zhCN.title;
  const note = document.createElement('p');
  note.textContent = zhCN.dev.notice;
  app.append(h1, note);

  const state: LoomState = { pick: 0, stage: 'insert', progress: 0.55 };
  for (const [id, make] of Object.entries(WEAVES)) {
    const model = buildLoom(make());
    const frame = computeFrame(model, state);
    const name = zhCN.weaves[id as keyof typeof zhCN.weaves].name;
    const title = `${name} · ${zhCN.stages[state.stage]} · ${zhCN.dev.views.iso}`;
    const holder = document.createElement('div');
    holder.innerHTML = renderWireframe(model, frame, { view: 'iso', width: 1000, title });
    const svg = holder.firstElementChild;
    if (svg instanceof SVGElement) {
      svg.style.cssText = 'width:100%;height:auto;margin-bottom:16px';
      app.append(svg);
    }
  }
}
