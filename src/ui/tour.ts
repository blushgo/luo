import type { Content } from '../content/types';
import { h } from './dom';

export type TourEvent = 'rotate' | 'next' | 'heald';
const EVENTS: TourEvent[] = ['rotate', 'next', 'heald'];

/**
 * 首次访问的三步引导。非模态：不抢焦点、不挡操作，
 * 用户照着做了就自动进到下一条，也可以随时跳过。
 */
export class Tour {
  private readonly bubble: HTMLElement;
  private readonly title = h('strong', { class: 'tour__title' });
  private readonly body = h('p', { class: 'tour__body' });
  private readonly count = h('span', { class: 'tour__count' });
  private readonly nextBtn: HTMLButtonElement;
  private step = -1;
  private target: HTMLElement | null = null;

  constructor(
    private readonly content: Content,
    private readonly host: HTMLElement,
    private readonly targets: [HTMLElement, HTMLElement, HTMLElement],
    private readonly onEnd: () => void,
  ) {
    this.nextBtn = h('button', {
      class: 'btn btn--primary',
      type: 'button',
      onClick: () => this.go(this.step + 1, true),
    });
    this.bubble = h(
      'div',
      { class: 'tour', role: 'dialog', 'aria-label': content.tour.label, hidden: true },
      h('div', { class: 'tour__head' }, this.title, this.count),
      this.body,
      h(
        'div',
        { class: 'tour__actions' },
        h(
          'button',
          { class: 'btn btn--quiet', type: 'button', onClick: () => this.end() },
          content.tour.skip,
        ),
        this.nextBtn,
      ),
    );
    this.host.append(this.bubble);
    window.addEventListener('resize', this.place);
  }

  get active(): boolean {
    return this.step >= 0;
  }

  start(): void {
    this.go(0, false);
  }

  /** 用户做了某个动作；如果正是当前这一步要求的，就前进。 */
  notify(event: TourEvent): void {
    if (this.step >= 0 && EVENTS[this.step] === event) this.go(this.step + 1, false);
  }

  private go(step: number, scroll: boolean): void {
    this.target?.classList.remove('tour-target');
    const info = this.content.tour.steps[step];
    const target = this.targets[step];
    if (!info || !target) {
      this.end();
      return;
    }
    this.step = step;
    this.target = target;
    this.title.textContent = info.title;
    this.body.textContent = info.body;
    this.count.textContent = this.content.tour.progress(step + 1, this.targets.length);
    this.nextBtn.textContent =
      step === this.targets.length - 1 ? this.content.tour.done : this.content.tour.next;
    this.bubble.hidden = false;
    this.bubble.dataset.step = String(step);
    if (step > 0) {
      target.classList.add('tour-target');
      if (scroll) target.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
    this.place();
  }

  /** 第一步贴在画面底部；后两步贴在目标按钮旁边。 */
  private readonly place = (): void => {
    if (this.step < 0 || !this.target) return;
    const host = this.host.getBoundingClientRect();
    const t = this.target.getBoundingClientRect();
    const w = this.bubble.offsetWidth;
    const hgt = this.bubble.offsetHeight;
    let left = t.left + t.width / 2 - w / 2 - host.left;
    left = Math.max(8, Math.min(left, host.width - w - 8));
    let top: number;
    if (this.step === 0) top = t.bottom - host.top - hgt - 14;
    else if (t.top - host.top > hgt + 16) top = t.top - host.top - hgt - 12;
    else top = t.bottom - host.top + 12;
    this.bubble.style.left = `${left}px`;
    this.bubble.style.top = `${top}px`;
  };

  private end(): void {
    if (this.step < 0 && this.bubble.hidden) return;
    this.step = -1;
    this.target?.classList.remove('tour-target');
    this.target = null;
    this.bubble.hidden = true;
    window.removeEventListener('resize', this.place);
    this.onEnd();
  }
}
