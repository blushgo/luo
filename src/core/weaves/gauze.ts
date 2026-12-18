import type { WeaveDef } from '../types';
import { cell, pairedLayout, uniformPicks } from './layout';

/**
 * 二经绞纱：一根绞经配一根地经，每一梭都换边。
 * 绞经始终压在纬线上，地经始终在纬线下，靠两梭之间的绞口把纬线锁住。
 */
export function gauze(groupCount = 8): WeaveDef {
  const layout = pairedLayout(groupCount, 0.75);
  return {
    id: 'gauze',
    ...layout,
    picks: uniformPicks([cell(-1, true), cell(0, true)], groupCount),
    beater: 'reed',
    clothLength: 6,
  };
}
