import '../styles/industrial.css';
import { INDUSTRIAL_VIEWS } from '../render/camera';
import type { IndustrialView } from '../render/camera';
import { IndustrialScene } from '../render/industrial';
import { industrialText as t } from '../content/zh-CN';
import { h, icon } from './dom';

export function showIndustrial(root: HTMLElement, modelUrl: string) {
  document.title = t.title;
  const canvas = h('canvas', {
    class: 'machine__canvas',
    tabindex: '0',
    role: 'img',
    'aria-label': t.alt,
    'aria-describedby': 'motion-hint',
  });
  const status = h('p', { role: 'status', class: 'machine__status' }, t.loading);
  const heading = h('h1', {}, t.title);
  const title = h('div', { class: 'machine__title' }, h('span', {}, t.model), heading);
  const description = h(
    'p',
    { class: 'machine__description', 'aria-live': 'polite' },
    t.views.whole[1],
  );
  const hint = h('p', { class: 'machine__hint', id: 'motion-hint' }, t.hint);
  const url = new URL(location.href);
  url.searchParams.delete('mode');
  url.searchParams.delete('measure');
  const back = h('a', { class: 'machine__exit', href: url.href }, icon('back'), t.back);
  const download = h(
    'a',
    {
      class: 'machine__download',
      href: modelUrl,
      download: 'luo-jacquard.glb',
      'aria-label': t.download,
      title: t.download,
    },
    icon('download'),
    h('span', {}, 'GLB'),
  );
  const nav = h('div', { class: 'machine__views', role: 'group', 'aria-label': t.viewLabel });
  const buttons = new Map<IndustrialView, HTMLButtonElement>();
  let current: IndustrialView = 'whole';
  let scene: IndustrialScene;
  function select(id: IndustrialView) {
    current = id;
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === id));
    description.textContent = t.views[id][1];
    scene.focus(id);
  }
  for (const id of INDUSTRIAL_VIEWS) {
    const b = h(
      'button',
      { type: 'button', 'aria-pressed': String(id === current), onClick: () => select(id) },
      t.views[id][0],
    );
    buttons.set(id, b);
    nav.append(b);
  }
  const controls = h('div', { class: 'machine__tools', role: 'group', 'aria-label': t.tools });
  for (const [name, label, factor] of [
    ['plus', t.plus, 0.8],
    ['minus', t.minus, 1.25],
    ['reset', t.reset, 1],
  ] as const) {
    controls.append(
      h(
        'button',
        {
          type: 'button',
          title: label,
          'aria-label': label,
          onClick: () => (factor === 1 ? select(current) : scene.move(0, 0, factor)),
        },
        icon(name),
      ),
    );
  }
  canvas.addEventListener('keydown', (event) => {
    const k = event.key;
    if (
      !scene ||
      !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', '+', '=', '-', 'Home'].includes(k)
    )
      return;
    event.preventDefault();
    if (k === 'Home') return select(current);
    scene.move(
      k === 'ArrowRight' ? -28 : k === 'ArrowLeft' ? 28 : 0,
      k === 'ArrowDown' ? 24 : k === 'ArrowUp' ? -24 : 0,
      k === '-' ? 1.25 : k === '+' || k === '=' ? 0.8 : 1,
    );
  });
  const standalone = modelUrl.startsWith('blob:');
  const header = h(
    'header',
    {},
    title,
    h('div', { class: 'machine__actions' }, download, standalone ? null : back),
  );
  root.replaceChildren(
    h(
      'main',
      { class: 'machine' },
      canvas,
      header,
      status,
      controls,
      h('footer', {}, description, nav, hint),
    ),
  );
  function fail() {
    status.hidden = false;
    status.textContent = t.error;
    nav.hidden = true;
    controls.hidden = true;
    hint.hidden = true;
    description.hidden = true;
  }
  try {
    scene = new IndustrialScene(canvas, (lost) => {
      status.hidden = !lost;
      status.textContent = lost ? t.lost : '';
    });
    void scene
      .load(modelUrl)
      .then(() => {
        status.hidden = true;
      })
      .catch(fail);
  } catch {
    fail();
  }
}
