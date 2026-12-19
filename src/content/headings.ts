import type { Content } from './types';

/**
 * 页面上用衬线标题字体显示的全部文字。
 * 自托管的 Noto Serif SC 只保留这些字（见 scripts/subset-font.ts）；
 * 这里之外的字会回退到系统宋体。
 */
export function headingText(t: Content): string {
  const stages = Object.keys(t.stages) as (keyof Content['stages'])[];
  return [
    t.title,
    t.cards.watch,
    t.cards.mechanism,
    t.cloth.title,
    t.about.title,
    t.fallback.title,
    ...stages.map((s) => t.caption(1234567890, s)),
  ].join('');
}

/** 去重、排序后的字符表。 */
export function headingChars(t: Content): string {
  return [...new Set(headingText(t))]
    .filter((c) => c.trim() !== '')
    .sort()
    .join('');
}
