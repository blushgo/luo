import { describe, expect, it } from 'vitest';
import {
  WEAVES,
  WEAVE_IDS,
  buildLoom,
  buildSwatch,
  encodeMotif,
  inFigure,
  rowOffset,
  swatchTile,
} from '../../src/core';
import type { LoomModel, Swatch, WeaveId } from '../../src/core';
import { DYE_BAND, DYE_COLORS, DYE_IDS, DYE_PATTERNS, dyeOf } from '../../src/render/dyes';
import type { Dye } from '../../src/render/dyes';
import { PALETTE } from '../../src/render/palette';
import {
  FIGURE,
  SILK,
  drapeHeight,
  drapeSlope,
  lightVector,
  rasterizeGeometry,
  rasterizeSwatch,
  shadeSwatch,
  yarnColor,
} from '../../src/render/swatch2d';
import type { FabricLook, SwatchStyle } from '../../src/render/swatch2d';
import { renderSwatchRequest } from '../../src/render/swatchjob';

const models = new Map<WeaveId, LoomModel>();
function model(id: WeaveId): LoomModel {
  let m = models.get(id);
  if (!m) {
    m = buildLoom(WEAVES[id]());
    models.set(id, m);
  }
  return m;
}

/** 横向一个循环的宽度：组距之和（直罗三组一循环，组距不等）。 */
const TILE: Record<WeaveId, number> = {
  gauze: 6,
  hengluo3: 6,
  hengluo5: 6,
  zhiluo: 5.04,
  sanjing: 6.3,
  sijing: 5.12,
  hualuo: 7.04,
  pinghua: 7.04,
  jiaohua: 7.92,
  zhijin: 6.75,
  zhuanghua: 6.75,
};

/** 布网式排列的组织右边多一根收边的地经，铺开时不重复它。 */
const NET = new Set<WeaveId>(['sijing', 'hualuo', 'pinghua', 'jiaohua']);

function points(s: Swatch, kind: string): Float32Array[] {
  return s.yarns.filter((y) => y.kind === kind).map((y) => y.points);
}

describe('布样：横向循环', () => {
  it.each(WEAVE_IDS)('%s 的循环宽度与保留的经线', (id) => {
    const m = model(id);
    const tile = swatchTile(m);
    expect(tile.width).toBeCloseTo(TILE[id], 6);
    expect(tile.ends.length).toBe(m.ends.length - (NET.has(id) ? 1 : 0));
    // 保留的经线落在一个循环宽度里。
    const xs = tile.ends.map((i) => m.ends[i]?.x ?? NaN);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(tile.width);
  });
});

describe('布样：几何', () => {
  const W = 14;
  const L = 10;

  it.each(WEAVE_IDS)('%s：坐标都是有限数，经纬都有，经线贯穿整块布样', (id) => {
    const s = buildSwatch(model(id), W, L);
    expect(s.width).toBe(W);
    expect(s.length).toBe(L);
    for (const y of s.yarns) {
      expect(y.points.length % 3).toBe(0);
      expect(y.points.length).toBeGreaterThanOrEqual(6);
      for (const v of y.points) expect(Number.isFinite(v)).toBe(true);
      expect(y.radius).toBeGreaterThan(0);
    }
    for (const kind of ['ground', 'doup', 'weft'])
      expect(points(s, kind).length).toBeGreaterThan(0);
    for (const p of [...points(s, 'ground'), ...points(s, 'doup')]) {
      expect(p[2]).toBe(0);
      expect(p[p.length - 1]).toBeGreaterThan(L);
      // z 单调不减（经线一路往后织）。
      for (let i = 5; i < p.length; i += 3) {
        expect(p[i] as number).toBeGreaterThanOrEqual((p[i - 3] as number) - 1e-6);
      }
    }
    // 经线覆盖整个宽度：两侧都伸出边界。
    const xs = [...points(s, 'ground'), ...points(s, 'doup')].map((p) => p[0] as number);
    expect(Math.min(...xs)).toBeLessThan(0.5);
    expect(Math.max(...xs)).toBeGreaterThan(W - 0.5);
    // 高度在合理范围内。
    for (const y of s.yarns) {
      for (let i = 1; i < y.points.length; i += 3) {
        expect(Math.abs(y.points[i] as number)).toBeLessThan(0.2);
      }
    }
  });

  it.each(WEAVE_IDS)('%s：横向每隔一个循环宽度重复一次', (id) => {
    const s = buildSwatch(model(id), W, L);
    const warps = s.yarns.filter((y) => y.kind !== 'weft');
    const byX = new Map(warps.map((y) => [Math.round((y.points[0] as number) * 1e4), y]));
    let pairs = 0;
    for (const a of warps) {
      const b = byX.get(Math.round(((a.points[0] as number) + s.tile) * 1e4));
      if (!b) continue;
      pairs++;
      expect(b.kind).toBe(a.kind);
      expect(b.points.length).toBe(a.points.length);
      for (let i = 0; i < a.points.length; i += 3) {
        expect((b.points[i] as number) - (a.points[i] as number)).toBeCloseTo(s.tile, 4);
        expect(b.points[i + 1]).toBeCloseTo(a.points[i + 1] as number, 5);
        expect(b.points[i + 2]).toBeCloseTo(a.points[i + 2] as number, 5);
      }
    }
    // 至少有一整个循环的经线找到了下一个循环里的对应经线。
    expect(pairs).toBeGreaterThanOrEqual(swatchTile(model(id)).ends.length);
  });

  it.each(WEAVE_IDS)('%s：纬线横贯布样，梭序与模型一致', (id) => {
    const m = model(id);
    const s = buildSwatch(m, W, L);
    for (const y of s.yarns.filter((v) => v.kind === 'weft' && v.stream !== 'patch')) {
      const p = y.points;
      expect(p[0]).toBeLessThanOrEqual(0);
      expect(p[p.length - 3]).toBeGreaterThanOrEqual(W);
      // 一段纬线在同一个 z 上。
      for (let i = 2; i < p.length; i += 3) expect(p[i]).toBe(p[2]);
    }
    // 每种纱都出现，颜色与模型一致。
    for (const st of m.streams) {
      expect(s.yarns.some((y) => y.stream === st.kind && y.color === st.color)).toBe(true);
    }
  });

  it('妆花罗：挖梭的彩纬只在各自的花块里', () => {
    const m = model('zhuanghua');
    const s = buildSwatch(m, W, L);
    const patches = s.yarns.filter((y) => y.stream === 'patch');
    expect(patches.length).toBeGreaterThan(0);
    // 一个循环里的花块范围（相对循环），按颜色分。
    const spans = new Map<string, [number, number][]>();
    for (const segs of m.segs) {
      for (const g of segs) {
        const st = m.streams[g.stream];
        if (st?.kind !== 'patch') continue;
        const list = spans.get(st.color) ?? [];
        list.push([m.weftX[g.i0] as number, m.weftX[g.i1] as number]);
        spans.set(st.color, list);
      }
    }
    // 布样把模型平移了“整数个循环 + 一个固定偏移”，所以每段彩纬减去某块花块左端后，
    // 对循环宽度取余都应当是同一个偏移。
    const mod = (v: number) => ((v % s.tile) + s.tile) % s.tile;
    let offset: number | null = null;
    for (const y of patches) {
      const a = y.points[0] as number;
      const b = y.points[y.points.length - 3] as number;
      const candidates = (spans.get(y.color ?? '') ?? [])
        .filter(([x0, x1]) => Math.abs(b - a - (x1 - x0)) < 1e-4)
        .map(([x0]) => mod(a - x0));
      expect(candidates.length, `${y.color} ${a}–${b}`).toBeGreaterThan(0);
      if (offset === null) offset = candidates[0] as number;
      const o = offset;
      expect(
        candidates.some((c) => Math.min(Math.abs(c - o), s.tile - Math.abs(c - o)) < 1e-4),
        `${y.color} ${a}–${b}`,
      ).toBe(true);
    }
  });

  it('同样的输入得到同样的布样', () => {
    const a = buildSwatch(model('hualuo'), W, L);
    const b = buildSwatch(buildLoom(WEAVES.hualuo()), W, L);
    expect(b.yarns.length).toBe(a.yarns.length);
    a.yarns.forEach((y, i) =>
      expect(Array.from(b.yarns[i]?.points ?? [])).toEqual(Array.from(y.points)),
    );
  });
});

describe('布样：画法', () => {
  it('本色：经纬与地纬都是丝色，附加纬保留颜色；分色与三维画面一致', () => {
    const s = buildSwatch(model('zhuanghua'), 8, 6);
    for (const y of s.yarns) {
      const natural = yarnColor(y, 'natural');
      const coded = yarnColor(y, 'coded');
      if (y.kind === 'weft' && y.stream !== 'ground') {
        expect(natural).toBe(PALETTE.wefts[y.color ?? 'plain']);
      } else {
        expect(natural).toBe(SILK);
      }
      if (y.kind === 'ground') expect(coded).toBe(PALETTE.ground);
      if (y.kind === 'doup') expect(coded).toBe(PALETTE.doup);
      if (y.kind === 'weft') expect(coded).toBe(PALETTE.wefts[y.color ?? 'plain']);
    }
  });

  const style = { scale: 20, thickness: 2.6, colors: 'natural' as const, backing: 0x2a2622 };

  it.each(WEAVE_IDS)('%s：画出来既有纱也有孔，像素不透明', (id) => {
    const s = buildSwatch(model(id), 8, 6);
    const data = rasterizeSwatch(s, 160, 120, style);
    expect(data.length).toBe(160 * 120 * 4);
    let backing = 0;
    let yarn = 0;
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i + 3]).toBe(255);
      if (data[i] === 0x2a && data[i + 1] === 0x26 && data[i + 2] === 0x22) backing++;
      else yarn++;
    }
    // 罗总有孔，纱也要占去大半。
    expect(backing).toBeGreaterThan(0);
    expect(yarn / (backing + yarn)).toBeGreaterThan(0.5);
  });

  it('上面的纱盖住下面的：经纬交叉处只看见最高的那根', () => {
    // 两根纱十字交叉，一根在上（y = +0.05），一根在下（y = −0.05）。
    const yarn = (kind: 'ground' | 'weft', pts: number[]) => ({
      kind,
      color: kind === 'weft' ? ('plain' as const) : null,
      stream: kind === 'weft' ? ('ground' as const) : null,
      lane: 0,
      radius: 0.04,
      points: Float32Array.from(pts),
    });
    const swatch: Swatch = {
      width: 2,
      length: 2,
      tile: 2,
      yarns: [
        yarn('ground', [1, 0.05, -0.5, 1, 0.05, 2.5]),
        yarn('weft', [-0.5, -0.05, 1, 2.5, -0.05, 1]),
      ],
      figure: null,
    };
    const data = rasterizeSwatch(swatch, 40, 40, { ...style, colors: 'coded' });
    const at = (x: number, y: number): [number, number, number] => {
      const o = (y * 40 + x) * 4;
      return [data[o] as number, data[o + 1] as number, data[o + 2] as number];
    };
    // 正中是经（蓝），蓝大于红。
    const [r, , b] = at(20, 20);
    expect(b).toBeGreaterThan(r);
    // 离开交叉处的纬线是金色，红大于蓝。
    const [r2, , b2] = at(5, 20);
    expect(r2).toBeGreaterThan(b2);
  });

  it('取样数为 2 时尺寸不变，结果确定', () => {
    const s = buildSwatch(model('gauze'), 6, 4.5);
    const a = rasterizeSwatch(s, 90, 68, { ...style, samples: 2 });
    const b = rasterizeSwatch(s, 90, 68, { ...style, samples: 2 });
    expect(a.length).toBe(90 * 68 * 4);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('后台线程的一次请求：从组织名到像素', () => {
    const res = renderSwatchRequest({
      id: 7,
      weave: 'hualuo',
      motif: 'gui',
      scale: 1,
      width: 8,
      length: 6,
      pxWidth: 80,
      pxHeight: 60,
      style,
    });
    expect(res.id).toBe(7);
    expect(res.data.length).toBe(80 * 60 * 4);
  });
});

describe('布样：标出花部', () => {
  const style = { scale: 20, thickness: 2.6, colors: 'natural' as const, backing: 0x2a2622 };
  // 左右、上下都不对称的花样：哪个方向弄反了都查得出来。
  const grid = ['##.........', '...........', '.....###...'].map((r) =>
    [...r].map((ch) => ch === '#'),
  );
  const code = encodeMotif(grid);

  it('没有花地之分的组织没有花部；有花样的组织给出分格', () => {
    for (const id of WEAVE_IDS) {
      const s = buildSwatch(model(id), 8, 6);
      expect(s.figure === null, id).toBe(model(id).weave.motif === undefined);
    }
  });

  it.each(['hualuo', 'pinghua', 'jiaohua'] as const)(
    '%s：每根绞经、每一梭所在的位置，查到的就是花样里那一格；横向、纵向都循环',
    (id) => {
      const m = buildLoom(WEAVES[id](code, 1, 11));
      const tile = swatchTile(m).width;
      const s = buildSwatch(m, tile * 2.5, rowOffset(m, m.period * 2 + 3));
      const f = s.figure;
      expect(f).not.toBeNull();
      if (!f) return;
      expect(f.pitch).toBeCloseTo(tile / 11, 9);
      // 每根绞经在布样里的 x：绞转时它左右摆，取整根纱的平均位置；按从左到右排。
      const doupX = s.yarns
        .filter((y) => y.kind === 'doup')
        .map(
          (y) =>
            y.points.reduce((sum, v, i) => (i % 3 === 0 ? sum + v : sum), 0) /
            (y.points.length / 3),
        )
        .filter((x) => x >= 0 && x <= s.width)
        .sort((a, b) => a - b);
      expect(doupX.length).toBeGreaterThanOrEqual(22);
      // 花罗、罗地平纹花的花纹区就是画的那几行，方向没有反。
      if (id !== 'jiaohua') expect(m.weave.motif?.filter((_, r) => r % 4 === 0)).toEqual(grid);
      for (let r = 0; r < m.period * 2; r++) {
        const z = rowOffset(m, r);
        doupX.forEach((x, n) => {
          // 以组织自己的花纹区为准（平纹地绞花的花样从另一行起头）。
          const want = m.weave.motif?.[r % m.period]?.[n % 11] === true;
          expect(inFigure(f, x, z), `第 ${r} 梭第 ${n} 根`).toBe(want);
        });
      }
    },
  );

  it('只给花部的纱换颜色：花部偏橙红，地部和孔眼与本色一模一样', () => {
    const m = buildLoom(WEAVES.pinghua(code, 1, 11));
    const s = buildSwatch(m, swatchTile(m).width, rowOffset(m, m.period));
    const f = s.figure;
    if (!f) throw new Error('应当有花部');
    const [w, h] = [220, Math.round((220 * s.length) / s.width)];
    const st = { ...style, scale: w / s.width };
    const plain = rasterizeSwatch(s, w, h, { ...st, colors: 'natural' });
    const marked = rasterizeSwatch(s, w, h, { ...st, colors: 'figure' });
    let changed = 0;
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const o = (py * w + px) * 4;
        const same = [0, 1, 2].every((i) => plain[o + i] === marked[o + i]);
        const backing = [0, 1, 2].every(
          (i) => plain[o + i] === ((style.backing >> (16 - 8 * i)) & 0xff),
        );
        if (inFigure(f, (px + 0.5) / st.scale, (py + 0.5) / st.scale) && !backing) {
          // 花部的纱：红比蓝多得多（丝色的红蓝相近）。
          expect(same).toBe(false);
          expect((marked[o] as number) - (marked[o + 2] as number)).toBeGreaterThan(
            (plain[o] as number) - (plain[o + 2] as number),
          );
          changed++;
        } else {
          expect(same).toBe(true);
        }
      }
    }
    expect(changed).toBeGreaterThan(w * h * 0.03);
    expect(FIGURE).not.toBe(SILK);
  });

  it('没有花样的组织选了“标出花部”，画出来和本色相同', () => {
    const s = buildSwatch(model('sijing'), 6, 4.5);
    const a = rasterizeSwatch(s, 90, 68, { ...style, colors: 'natural' });
    const b = rasterizeSwatch(s, 90, 68, { ...style, colors: 'figure' });
    expect(Array.from(b)).toEqual(Array.from(a));
  });
});

describe('布样：像真布的画法', () => {
  const BACKING = 0x56657a;
  const look = { sheen: 0.22, shadow: 0.5, lift: 0.25, uneven: 1 };
  const base = { scale: 24, thickness: 1.7, colors: 'natural' as const, backing: BACKING };
  const [w, h] = [192, 144];
  const isBacking = (d: Uint8ClampedArray, o: number): boolean =>
    d[o] === 0x56 && d[o + 1] === 0x65 && d[o + 2] === 0x7a;
  const holes = (d: Uint8ClampedArray): number => {
    let n = 0;
    for (let o = 0; o < d.length; o += 4) if (isBacking(d, o)) n++;
    return n / (d.length / 4);
  };

  it('同样的输入得到同样的图（不匀是定死的伪随机，不是每次都变）', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const a = rasterizeSwatch(s, w, h, { ...base, fabric: look });
    const b = rasterizeSwatch(s, w, h, { ...base, fabric: look });
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it.each(WEAVE_IDS)('%s：纱画细了，露出的衬底比“看结构”多', (id) => {
    const s = buildSwatch(model(id), 8, 6);
    const flat = { sheen: 0, shadow: 0, lift: 0.25, uneven: 0 };
    const thick = rasterizeSwatch(s, w, h, { ...base, thickness: 2.6 });
    const thin = rasterizeSwatch(s, w, h, { ...base, fabric: flat });
    expect(holes(thin)).toBeGreaterThan(holes(thick) + 0.05);
    // 细归细，纱还是占了画面的一部分。
    expect(holes(thin)).toBeLessThan(0.8);
  });

  it('影子只落在衬底上：纱不变，衬底只会变暗，而且确实有地方变暗了', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const off = rasterizeSwatch(s, w, h, { ...base, fabric: { ...look, uneven: 0, shadow: 0 } });
    const on = rasterizeSwatch(s, w, h, { ...base, fabric: { ...look, uneven: 0 } });
    let darker = 0;
    let open = 0;
    for (let o = 0; o < off.length; o += 4) {
      if (isBacking(off, o)) {
        open++;
        for (let i = 0; i < 3; i++)
          expect(on[o + i] as number).toBeLessThanOrEqual(off[o + i] as number);
        if ((on[o] as number) < (off[o] as number) - 8) darker++;
      } else {
        for (let i = 0; i < 3; i++) expect(on[o + i]).toBe(off[o + i]);
      }
    }
    expect(open).toBeGreaterThan(0);
    expect(darker / open).toBeGreaterThan(0.3);
    // 影子最深也只遮掉一半。
    let min = 255;
    for (let o = 0; o < off.length; o += 4)
      if (isBacking(off, o)) min = Math.min(min, on[o] as number);
    expect(min).toBeGreaterThanOrEqual(Math.floor(0x56 * 0.5) - 1);
  });

  it('丝光只让纱变亮，不动衬底；金线亮得比丝纱多', () => {
    const s = buildSwatch(model('zhijin'), 8, 6);
    const plain = { ...look, uneven: 0, shadow: 0, sheen: 0 };
    const off = rasterizeSwatch(s, w, h, { ...base, fabric: plain });
    const on = rasterizeSwatch(s, w, h, { ...base, fabric: { ...plain, sheen: 0.22 } });
    let gold = 0;
    let silk = 0;
    for (let o = 0; o < off.length; o += 4) {
      // 金线的亮带大半带着金属自己的颜色，所以三个分量加起来比。
      let gain = 0;
      for (let i = 0; i < 3; i++) {
        expect(on[o + i] as number).toBeGreaterThanOrEqual(off[o + i] as number);
        gain += (on[o + i] as number) - (off[o + i] as number);
      }
      if (isBacking(off, o)) expect(gain).toBe(0);
      // 金线：红比蓝多得多；丝纱红蓝相近。
      else if ((off[o] as number) - (off[o + 2] as number) > 80) gold = Math.max(gold, gain);
      else silk = Math.max(silk, gain);
    }
    expect(silk).toBeGreaterThan(30);
    expect(gold).toBeGreaterThan(silk * 1.5);
  });

  it('金线的亮带不跟着丝的光泽一起加强：光泽调高了，金线也不会成一片白', () => {
    const s = buildSwatch(model('zhijin'), 8, 6);
    const plain = { ...look, uneven: 0, shadow: 0 };
    const low = rasterizeSwatch(s, w, h, { ...base, fabric: plain });
    const high = rasterizeSwatch(s, w, h, { ...base, fabric: { ...plain, sheen: 0.6 } });
    let gold = 0;
    for (let o = 0; o < low.length; o += 4) {
      if ((low[o] as number) - (low[o + 2] as number) <= 80) continue;
      gold++;
      for (let i = 0; i < 3; i++) expect(high[o + i]).toBe(low[o + i]);
      // 蓝的分量始终比红的少得多：还是金色。
      expect((high[o] as number) - (high[o + 2] as number)).toBeGreaterThan(60);
    }
    expect(gold).toBeGreaterThan(100);
  });

  it('不匀：每根纱粗细、位置、深浅有出入，画面也有很缓的明暗起伏，但幅度都小', () => {
    const s = buildSwatch(model('gauze'), 8, 6);
    const even = rasterizeSwatch(s, w, h, { ...base, fabric: { ...look, shadow: 0, uneven: 0 } });
    const rough = rasterizeSwatch(s, w, h, { ...base, fabric: { ...look, shadow: 0 } });
    expect(Array.from(rough)).not.toEqual(Array.from(even));
    // 露出的衬底多少差不了几个百分点；整幅的平均亮度也差不多。
    // （不匀时衬底也跟着明暗起伏，按“蓝比红多、亮度差不出一成”来认。）
    const open = (d: Uint8ClampedArray): number => {
      let n = 0;
      for (let o = 0; o < d.length; o += 4) {
        const [r, , bl] = [d[o] as number, d[o + 1] as number, d[o + 2] as number];
        if (bl > r * 1.3 && Math.abs(r - 0x56) < 0x56 * 0.1) n++;
      }
      return n / (d.length / 4);
    };
    expect(open(even)).toBeCloseTo(holes(even), 6);
    expect(Math.abs(open(even) - open(rough))).toBeLessThan(0.06);
    const mean = (d: Uint8ClampedArray) => d.reduce((sum, v) => sum + v, 0) / d.length;
    expect(Math.abs(mean(even) - mean(rough)) / mean(even)).toBeLessThan(0.05);
  });

  it('不给 fabric 就是原来的结构示意：多出的选项不影响它', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const a = rasterizeSwatch(s, w, h, { ...base, thickness: 2.6, backing: 0x2a2622 });
    const b = rasterizeSwatch(s, w, h, {
      ...base,
      thickness: 2.6,
      backing: 0x2a2622,
      samples: 1,
    });
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});

describe('布样：几何和上色分两遍', () => {
  const BACKING = 0x56657a;
  const look: FabricLook = { sheen: 0.6, shadow: 0.5, lift: 0.25, uneven: 1 };
  const base: SwatchStyle = { scale: 24, thickness: 1.7, colors: 'natural', backing: BACKING };
  const [w, h] = [192, 144];
  const left = { azimuth: 180, elevation: 35 };
  const above = { azimuth: 270, elevation: 35 };

  it.each([
    ['结构示意', { ...base, thickness: 2.6, backing: 0x2a2622 }],
    ['像真布', { ...base, fabric: look }],
    ['像真布，多取样', { ...base, samples: 3, fabric: { ...look, filaments: 9, drape: 0.7 } }],
  ] as const)('%s：分两遍画和一次画完全相同', (_, style) => {
    const s = buildSwatch(model('hualuo'), 8, 6);
    const buf = rasterizeGeometry(s, w, h, style);
    expect(Array.from(shadeSwatch(s, buf, style))).toEqual(
      Array.from(rasterizeSwatch(s, w, h, style)),
    );
  });

  it('第一遍的结果可以反复用：换过光、换过颜色再换回来，图和原来一样', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const full = { ...look, filaments: 9, translucency: 0.6, drape: 0.7 };
    const a = { ...base, fabric: { ...full, light: left } };
    const b = { ...base, fabric: { ...full, light: above } };
    const dyed: SwatchStyle = {
      ...a,
      colors: 'dyed',
      dye: { warp: 'indigo', weft: 'red', pattern: 'plain' },
    };
    const buf = rasterizeGeometry(s, w, h, a);
    const first = Array.from(shadeSwatch(s, buf, a));
    expect(Array.from(shadeSwatch(s, buf, b))).not.toEqual(first);
    expect(Array.from(shadeSwatch(s, buf, dyed))).not.toEqual(first);
    expect(Array.from(shadeSwatch(s, buf, a))).toEqual(first);
    // 和另起一份几何画出来的也一样。
    expect(Array.from(rasterizeSwatch(s, w, h, a))).toEqual(first);
  });

  it('第一遍记下的量：衬底处没有纱，有纱处法线是单位向量，底下那根不是它自己', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const buf = rasterizeGeometry(s, w, h, { ...base, samples: 2 });
    expect(buf.seg.length).toBe(w * 2 * h * 2);
    let yarn = 0;
    let stacked = 0;
    for (let k = 0; k < buf.seg.length; k++) {
      const seg = buf.seg[k] as number;
      if (seg < 0) {
        expect(buf.under[k]).toBe(0xffff);
        continue;
      }
      yarn++;
      const nx = (buf.nx[k] as number) / 32767;
      const ny = (buf.ny[k] as number) / 32767;
      expect(nx * nx + ny * ny).toBeLessThanOrEqual(1.0001);
      expect(Math.abs((buf.across[k] as number) / 32767)).toBeLessThanOrEqual(1);
      const top = buf.segYarn[seg] as number;
      expect(top).toBeLessThan(s.yarns.length);
      const under = buf.under[k] as number;
      if (under !== 0xffff) {
        stacked++;
        expect(under).not.toBe(top);
        expect(under).toBeLessThan(s.yarns.length);
      }
    }
    expect(yarn).toBeGreaterThan(buf.seg.length * 0.2);
    // 经纬交叠的地方底下还有一根。
    expect(stacked).toBeGreaterThan(yarn * 0.05);
    // 节点上的方向是单位向量。
    for (let q = 0; q < buf.nodeDir.length; q += 3)
      expect(
        Math.hypot(
          buf.nodeDir[q] as number,
          buf.nodeDir[q + 1] as number,
          buf.nodeDir[q + 2] as number,
        ),
      ).toBeCloseTo(1, 4);
  });

  it('草稿：隔几个像素算一个，一小块一个颜色；整幅的明暗和照常画差不多', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const style = { ...base, samples: 2, fabric: { ...look, filaments: 9 } };
    const buf = rasterizeGeometry(s, w, h, style);
    const fine = shadeSwatch(s, buf, style);
    const draft = shadeSwatch(s, buf, style, { step: 4 });
    expect(draft.length).toBe(fine.length);
    for (let by = 0; by < h; by += 4) {
      for (let bx = 0; bx < w; bx += 4) {
        const o = (by * w + bx) * 4;
        for (let y = by; y < by + 4; y++)
          for (let x = bx; x < bx + 4; x++)
            for (let i = 0; i < 4; i++) expect(draft[(y * w + x) * 4 + i]).toBe(draft[o + i]);
      }
    }
    const mean = (d: Uint8ClampedArray) => d.reduce((sum, v) => sum + v, 0) / d.length;
    expect(Math.abs(mean(draft) - mean(fine)) / mean(fine)).toBeLessThan(0.05);
    // step 为 1 就是照常画。
    expect(Array.from(shadeSwatch(s, buf, style, { step: 1 }))).toEqual(Array.from(fine));
  });

  it('后台任务：只换光、只换颜色时沿用上一次的几何，结果和从头算的一样', () => {
    const req = {
      id: 1,
      weave: 'sijing' as const,
      motif: null,
      scale: 1 as const,
      width: 8,
      length: 6,
      pxWidth: 96,
      pxHeight: 72,
      style: { ...base, scale: 12, fabric: { ...look, filaments: 9, light: left } },
    };
    const other = {
      ...req,
      style: { ...req.style, fabric: { ...req.style.fabric, light: above } },
    };
    const a = renderSwatchRequest(req);
    const b = renderSwatchRequest(other);
    expect(Array.from(b.data)).not.toEqual(Array.from(a.data));
    // 换回来；中间隔一次别的几何，再回来还是一样。
    expect(Array.from(renderSwatchRequest(req).data)).toEqual(Array.from(a.data));
    renderSwatchRequest({ ...req, weave: 'gauze' });
    expect(Array.from(renderSwatchRequest(other).data)).toEqual(Array.from(b.data));
    const draft = renderSwatchRequest({ ...req, step: 3 });
    expect([draft.pxWidth, draft.pxHeight, draft.data.length]).toEqual([96, 72, 96 * 72 * 4]);
    expect(Array.from(draft.data)).not.toEqual(Array.from(a.data));
  });
});

describe('布样：光、分丝、透光、起伏', () => {
  const BACKING = 0x56657a;
  const flat: FabricLook = { sheen: 0.6, shadow: 0, lift: 0.25, uneven: 0 };
  const base: SwatchStyle = { scale: 24, thickness: 1.7, colors: 'natural', backing: BACKING };
  const [w, h] = [192, 144];
  const isBacking = (d: Uint8ClampedArray, o: number): boolean =>
    d[o] === 0x56 && d[o + 1] === 0x65 && d[o + 2] === 0x7a;
  const light = (azimuth: number, elevation = 35) => ({ azimuth, elevation });
  /** 一根横着的纱（纬纱），在布样正中。 */
  const bar: Swatch = {
    width: 8,
    length: 6,
    tile: 8,
    yarns: [
      {
        kind: 'weft',
        color: 'plain',
        stream: 'ground',
        lane: 0,
        radius: 0.12,
        points: new Float32Array([-1, 0, 3, 3, 0, 3, 9, 0, 3]),
      },
    ],
    figure: null,
  };

  it('光的方向：方位角 0 在右、90 在下，仰角 90 正对着布面；都是单位向量', () => {
    const near = (v: number[], to: number[]) =>
      v.forEach((x, i) => expect(x).toBeCloseTo(to[i] as number, 6));
    near(lightVector(light(0, 90)), [0, 0, 1]);
    const [x0, y0, z0] = lightVector(light(0, 30));
    expect(x0).toBeGreaterThan(0.8);
    expect(y0).toBeCloseTo(0, 6);
    expect(z0).toBeCloseTo(0.5, 6);
    const [x1, y1] = lightVector(light(90, 30));
    expect(x1).toBeCloseTo(0, 6);
    expect(y1).toBeGreaterThan(0.8);
    for (const az of [0, 45, 130, 230, 359])
      for (const el of [25, 45, 80])
        expect(Math.hypot(...lightVector(light(az, el)))).toBeCloseTo(1, 9);
    // 仰角太低时不再往下压：贴着布面照，影子会拖到无穷远。
    expect(lightVector(light(0, 0))[2]).toBeGreaterThan(0.05);
  });

  it('不指定光，就是从左上方斜着照下来（方位 230、仰角 45 左右）', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const look = { ...flat, shadow: 0.5 };
    const a = rasterizeSwatch(s, w, h, { ...base, fabric: look });
    const b = rasterizeSwatch(s, w, h, { ...base, fabric: { ...look, light: light(230, 45) } });
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += Math.abs((a[i] as number) - (b[i] as number));
    expect(diff / a.length).toBeLessThan(1.5);
  });

  it.each(['gauze', 'hengluo3', 'sijing'] as const)(
    '%s：丝顺着纱反光——光从左边来经线亮，光从上边来纬线亮',
    (id) => {
      const s = buildSwatch(model(id), 8, 6);
      const style = { ...base, fabric: flat };
      const buf = rasterizeGeometry(s, w, h, style);
      const dull = shadeSwatch(s, buf, { ...base, fabric: { ...flat, sheen: 0 } });
      // 加上丝光后，经纱、纬纱各自平均亮了多少。
      const gain = (az: number): { warp: number; weft: number } => {
        const lit = { ...flat, light: light(az) };
        const on = shadeSwatch(s, buf, { ...base, fabric: lit });
        const off = shadeSwatch(s, buf, { ...base, fabric: { ...lit, sheen: 0 } });
        const sum = { warp: 0, weft: 0 };
        const n = { warp: 0, weft: 0 };
        for (let k = 0; k < buf.seg.length; k++) {
          const seg = buf.seg[k] as number;
          if (seg < 0) continue;
          const kind = s.yarns[buf.segYarn[seg] as number]?.kind === 'weft' ? 'weft' : 'warp';
          sum[kind] += (on[k * 4 + 1] as number) - (off[k * 4 + 1] as number);
          n[kind]++;
        }
        return { warp: sum.warp / n.warp, weft: sum.weft / n.weft };
      };
      const fromLeft = gain(180);
      const fromAbove = gain(270);
      expect(fromLeft.warp).toBeGreaterThan(fromLeft.weft * 1.5);
      expect(fromAbove.weft).toBeGreaterThan(fromAbove.warp * 1.5);
      // 光在左边和在右边，对平铺的布是一回事（差别只来自纱的起伏）。
      const fromRight = gain(0);
      expect(fromRight.warp).toBeGreaterThan(fromRight.weft * 1.5);
      expect(dull.length).toBe(w * h * 4);
    },
  );

  it('影子落在背光的一侧：光从上边来，影子在纱的下边；光越低，影子拖得越远', () => {
    const look = { ...flat, sheen: 0, shadow: 0.5 };
    // 纱的上边、下边各一条衬底有多暗（纱在 y = 3，即第 72 行前后）。
    const dark = (az: number, el: number): { above: number; below: number; reach: number } => {
      const d = rasterizeSwatch(bar, w, h, { ...base, fabric: { ...look, light: light(az, el) } });
      const row = (y: number) => 0x56 - (d[(y * w + 96) * 4] as number);
      let above = 0;
      let below = 0;
      for (let y = 40; y < 62; y++) above += row(y);
      for (let y = 82; y < 104; y++) below += row(y);
      // 影子最远伸到下面第几行。
      let reach = 0;
      for (let y = 82; y < h; y++) if (row(y) > 4) reach = y;
      return { above, below, reach };
    };
    const fromAbove = dark(270, 45);
    expect(fromAbove.below).toBeGreaterThan(fromAbove.above * 3 + 20);
    const fromBelow = dark(90, 45);
    expect(fromBelow.above).toBeGreaterThan(fromBelow.below * 3 + 20);
    expect(dark(270, 25).reach).toBeGreaterThan(fromAbove.reach + 3);
  });

  it('分丝：亮带碎成一丝一丝的，另有一层带纱的颜色；衬底不动，金线不分丝', () => {
    const s = buildSwatch(model('zhijin'), 8, 6);
    const dyed: SwatchStyle = {
      ...base,
      scale: 40,
      colors: 'dyed',
      dye: { warp: 'red', weft: 'red', pattern: 'plain' },
    };
    const [bw, bh] = [320, 240];
    const buf = rasterizeGeometry(s, bw, bh, dyed);
    const lit = { ...flat, light: light(200, 40) };
    const whole = shadeSwatch(s, buf, { ...dyed, fabric: lit });
    const split = shadeSwatch(s, buf, { ...dyed, fabric: { ...lit, filaments: 9 } });
    const off = shadeSwatch(s, buf, { ...dyed, fabric: { ...lit, filaments: 9, sheen: 0 } });
    expect(Array.from(shadeSwatch(s, buf, { ...dyed, fabric: { ...lit, filaments: 9 } }))).toEqual(
      Array.from(split),
    );
    let changed = 0;
    let red = 0;
    let white = 0;
    for (let k = 0; k < buf.seg.length; k++) {
      const o = k * 4;
      const seg = buf.seg[k] as number;
      if (seg < 0) {
        expect(isBacking(split, o)).toBe(true);
        continue;
      }
      const yarn = s.yarns[buf.segYarn[seg] as number];
      if (yarn?.color === 'gold') {
        for (let i = 0; i < 3; i++) expect(split[o + i]).toBe(whole[o + i]);
        continue;
      }
      if (split[o] !== whole[o]) changed++;
      // 高光给红纱加的光：红的分量加得比蓝的多，就是带了纱的颜色。
      const dr = (split[o] as number) - (off[o] as number);
      const db = (split[o + 2] as number) - (off[o + 2] as number);
      expect(dr).toBeGreaterThanOrEqual(0);
      expect(db).toBeGreaterThanOrEqual(0);
      if (dr > db + 12) red++;
      if (db > 40) white++;
    }
    expect(changed).toBeGreaterThan(1000);
    // 两层都有：带颜色的那层铺得宽，白的那层只在一小部分地方。
    expect(red).toBeGreaterThan(500);
    expect(white).toBeGreaterThan(20);
    expect(red).toBeGreaterThan(white);
  });

  it('透光：只动纱的边缘（透出底下的颜色），衬底和金线不动', () => {
    const s = buildSwatch(model('zhijin'), 8, 6);
    const style = { ...base, scale: 40 };
    const [bw, bh] = [320, 240];
    const buf = rasterizeGeometry(s, bw, bh, style);
    const off = shadeSwatch(s, buf, { ...style, fabric: flat });
    const on = shadeSwatch(s, buf, { ...style, fabric: { ...flat, translucency: 0.6 } });
    let edge = 0;
    let n = 0;
    let all = 0;
    let yarn = 0;
    for (let k = 0; k < buf.seg.length; k++) {
      const o = k * 4;
      const seg = buf.seg[k] as number;
      const same = [0, 1, 2].every((i) => on[o + i] === off[o + i]);
      if (seg < 0 || s.yarns[buf.segYarn[seg] as number]?.color === 'gold') {
        expect(same).toBe(true);
        continue;
      }
      const across = Math.abs((buf.across[k] as number) / 32767);
      all += across;
      yarn++;
      if (same) continue;
      edge += across;
      n++;
    }
    expect(n).toBeGreaterThan(1000);
    // 变了的点偏在纱的两边。
    expect(edge / n).toBeGreaterThan(all / yarn + 0.1);
  });

  it('透光：光穿过纱带上纱的颜色，红纱的影子偏红', () => {
    const red: SwatchStyle = {
      ...base,
      backing: 0x6e6b66,
      colors: 'dyed',
      dye: { warp: 'red', weft: 'red', pattern: 'plain' },
    };
    const look = { ...flat, sheen: 0, shadow: 0.5 };
    const s = buildSwatch(model('sijing'), 8, 6);
    const buf = rasterizeGeometry(s, w, h, red);
    const plain = shadeSwatch(s, buf, { ...red, fabric: look });
    const tinted = shadeSwatch(s, buf, { ...red, fabric: { ...look, translucency: 0.6 } });
    let shaded = 0;
    for (let k = 0; k < buf.seg.length; k++) {
      if ((buf.seg[k] as number) >= 0) continue;
      const o = k * 4;
      // 不透光：影子不偏色（衬底三个分量按同一个比例变暗）。
      const ratio = (d: Uint8ClampedArray) => (d[o] as number) / 0x6e - (d[o + 2] as number) / 0x66;
      expect(Math.abs(ratio(plain))).toBeLessThan(0.03);
      // 透光：只会比不透光亮，红的分量亮回来得最多。
      for (let i = 0; i < 3; i++)
        expect(tinted[o + i] as number).toBeGreaterThanOrEqual(plain[o + i] as number);
      if ((plain[o] as number) < 0x6e - 12) {
        shaded++;
        expect(ratio(tinted)).toBeGreaterThan(0.02);
      }
    }
    expect(shaded).toBeGreaterThan(200);
  });

  it('起伏：高度不超过给的幅度，坡度就是高度的变化率；幅度为 0 时布是平的', () => {
    const eps = 1e-4;
    let top = 0;
    let steep = 0;
    for (let x = 0; x < 60; x += 1.7) {
      for (let y = 0; y < 45; y += 1.3) {
        const z = drapeHeight(x, y, 0.7);
        expect(Math.abs(z)).toBeLessThanOrEqual(0.7);
        top = Math.max(top, Math.abs(z));
        const [gx, gy] = drapeSlope(x, y, 0.7);
        expect(gx).toBeCloseTo(
          (drapeHeight(x + eps, y, 0.7) - drapeHeight(x - eps, y, 0.7)) / (2 * eps),
          4,
        );
        expect(gy).toBeCloseTo(
          (drapeHeight(x, y + eps, 0.7) - drapeHeight(x, y - eps, 0.7)) / (2 * eps),
          4,
        );
        steep = Math.max(steep, Math.hypot(gx, gy));
        expect(drapeHeight(x, y, 0)).toBeCloseTo(0, 12);
      }
    }
    // 起伏确实有，但是缓的：坡度不到 30 度。
    expect(top).toBeGreaterThan(0.4);
    expect(steep).toBeGreaterThan(0.1);
    expect(steep).toBeLessThan(0.55);
  });

  it('起伏：布面各处朝向不同，亮的地方跟着变；衬底上没有影子时不动', () => {
    const s = buildSwatch(model('sijing'), 30, 22.5);
    const style = { ...base, scale: 8, samples: 2 };
    const [bw, bh] = [240, 180];
    const buf = rasterizeGeometry(s, bw, bh, style);
    const level = shadeSwatch(s, buf, { ...style, fabric: flat });
    expect(Array.from(shadeSwatch(s, buf, { ...style, fabric: { ...flat, drape: 0 } }))).toEqual(
      Array.from(level),
    );
    const draped = shadeSwatch(s, buf, { ...style, fabric: { ...flat, drape: 0.7 } });
    // 按 30 像素见方的块看平均亮度：平摊时各块差不多，起伏后各块差得多。
    const spread = (d: Uint8ClampedArray): number => {
      const means: number[] = [];
      for (let by = 0; by < bh; by += 30) {
        for (let bx = 0; bx < bw; bx += 30) {
          let sum = 0;
          for (let y = by; y < by + 30; y++)
            for (let x = bx; x < bx + 30; x++) sum += d[(y * bw + x) * 4 + 1] as number;
          means.push(sum / 900);
        }
      }
      return Math.max(...means) - Math.min(...means);
    };
    expect(spread(draped)).toBeGreaterThan(spread(level) * 2 + 3);
    let backing = 0;
    for (let o = 0; o < level.length; o += 4) {
      if (!isBacking(level, o)) continue;
      backing++;
      expect(isBacking(draped, o)).toBe(true);
    }
    expect(backing).toBeGreaterThan(100);
  });
});

describe('布样：纱的编号（色织按它排条格）', () => {
  const meanX = (p: Float32Array): number => {
    let sum = 0;
    for (let i = 0; i < p.length; i += 3) sum += p[i] as number;
    return sum / (p.length / 3);
  };

  it.each(WEAVE_IDS)('%s：经纱按绞组从左到右连着编号，跨循环不断不重', (id) => {
    const m = model(id);
    const s = buildSwatch(m, 30, 6);
    const centers = new Map<number, number[]>();
    for (const y of s.yarns) {
      if (y.kind === 'weft') continue;
      expect(Number.isInteger(y.lane)).toBe(true);
      centers.set(y.lane, [...(centers.get(y.lane) ?? []), meanX(y.points)]);
    }
    const lanes = [...centers.keys()].sort((a, b) => a - b);
    // 编号是一段连续的整数，铺了不止一个循环。
    expect(lanes).toEqual(lanes.map((_, i) => (lanes[0] as number) + i));
    expect(lanes.length).toBeGreaterThan(m.weave.groups.length);
    // 每组的中心从左到右递增。
    const mid = lanes.map((l) => {
      const xs = centers.get(l) ?? [];
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    });
    for (let i = 1; i < mid.length; i++) expect(mid[i]).toBeGreaterThan(mid[i - 1] as number);
    // 中间的组都是完整的：一根（或两根）绞经带着它的地经。
    const full = centers.get(lanes[Math.floor(lanes.length / 2)] as number) ?? [];
    expect(full.length).toBeGreaterThanOrEqual(2);
  });

  it.each(WEAVE_IDS)('%s：纬纱按梭编号，越往下越大', (id) => {
    const s = buildSwatch(model(id), 8, 8);
    const wefts = s.yarns.filter((y) => y.kind === 'weft');
    const zOf = new Map<number, number>();
    for (const y of wefts) {
      const z = y.points[2] as number;
      // 同一梭的纱（挖梭的几段）在同一个 z。
      if (zOf.has(y.lane)) expect(zOf.get(y.lane)).toBeCloseTo(z, 6);
      zOf.set(y.lane, z);
    }
    const lanes = [...zOf.keys()].sort((a, b) => a - b);
    expect(lanes[0]).toBe(0);
    expect(lanes).toEqual(lanes.map((_, i) => i));
    for (let i = 1; i < lanes.length; i++)
      expect(zOf.get(i) as number).toBeGreaterThan(zOf.get(i - 1) as number);
  });
});

describe('布样：色织', () => {
  const dye = (warp: Dye['warp'], weft: Dye['weft'], pattern: Dye['pattern'] = 'plain'): Dye => ({
    warp,
    weft,
    pattern,
  });
  const warpYarn = (lane: number) => ({ kind: 'doup' as const, lane });
  const weftYarn = (lane: number) => ({ kind: 'weft' as const, lane });
  const BLUE = DYE_COLORS.indigo;
  const WHITE = DYE_COLORS.white;

  it('色表：本白就是没染的丝色，各色互不相同', () => {
    expect(DYE_COLORS.white).toBe(SILK);
    expect(new Set(DYE_IDS.map((id) => DYE_COLORS[id])).size).toBe(DYE_IDS.length);
    expect(DYE_PATTERNS).toEqual(['plain', 'warp', 'weft', 'check']);
  });

  it('素：经线一色、纬线一色，和排在第几无关', () => {
    for (const lane of [-13, -1, 0, 5, 6, 40]) {
      expect(dyeOf(warpYarn(lane), dye('indigo', 'white'))).toBe(BLUE);
      expect(dyeOf({ kind: 'ground', lane }, dye('indigo', 'white'))).toBe(BLUE);
      expect(dyeOf(weftYarn(lane), dye('indigo', 'white'))).toBe(WHITE);
    }
  });

  it('经条：经线每隔几组换成纬线的颜色，纬线不变；负的编号也接得上', () => {
    const d = dye('indigo', 'white', 'warp');
    for (let lane = -3 * DYE_BAND; lane < 4 * DYE_BAND; lane++) {
      const band = Math.floor(lane / DYE_BAND);
      const odd = ((band % 2) + 2) % 2 === 1;
      expect(dyeOf(warpYarn(lane), d), `经 ${lane}`).toBe(odd ? WHITE : BLUE);
      expect(dyeOf(weftYarn(lane), d), `纬 ${lane}`).toBe(WHITE);
    }
  });

  it('纬条：纬线每隔几梭换成经线的颜色，经线不变', () => {
    const d = dye('indigo', 'white', 'weft');
    for (let lane = 0; lane < 4 * DYE_BAND; lane++) {
      const odd = Math.floor(lane / DYE_BAND) % 2 === 1;
      expect(dyeOf(weftYarn(lane), d)).toBe(odd ? BLUE : WHITE);
      expect(dyeOf(warpYarn(lane), d)).toBe(BLUE);
    }
  });

  it('格子：经线、纬线都相间', () => {
    const d = dye('red', 'green', 'check');
    expect(dyeOf(warpYarn(0), d)).toBe(DYE_COLORS.red);
    expect(dyeOf(warpYarn(DYE_BAND), d)).toBe(DYE_COLORS.green);
    expect(dyeOf(weftYarn(0), d)).toBe(DYE_COLORS.green);
    expect(dyeOf(weftYarn(DYE_BAND), d)).toBe(DYE_COLORS.red);
  });

  it('经纬同色时，排成条格也还是一色', () => {
    for (const pattern of DYE_PATTERNS)
      for (const lane of [0, DYE_BAND, 2 * DYE_BAND]) {
        expect(dyeOf(warpYarn(lane), dye('purple', 'purple', pattern))).toBe(DYE_COLORS.purple);
        expect(dyeOf(weftYarn(lane), dye('purple', 'purple', pattern))).toBe(DYE_COLORS.purple);
      }
  });

  it.each(['zhijin', 'zhuanghua'] as const)('%s：附加纬不染，保留金线、彩纬的颜色', (id) => {
    const s = buildSwatch(model(id), 8, 6);
    const d = dye('indigo', 'red', 'check');
    let extra = 0;
    for (const y of s.yarns) {
      const c = yarnColor(y, 'dyed', d);
      if (y.kind === 'weft' && y.stream !== 'ground') {
        extra++;
        expect(c).toBe(PALETTE.wefts[y.color ?? 'plain']);
      } else {
        expect([DYE_COLORS.indigo, DYE_COLORS.red]).toContain(c);
      }
    }
    expect(extra).toBeGreaterThan(0);
  });

  it('没给配色时，色织按本色画', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    for (const y of s.yarns) expect(yarnColor(y, 'dyed')).toBe(yarnColor(y, 'natural'));
  });

  const style = { scale: 20, thickness: 2.6, backing: 0x2a2622 };
  const [w, h] = [160, 120];

  it.each(['gauze', 'sijing', 'zhijin'] as const)(
    '%s：经纬都用本白，和本色画出来一模一样',
    (id) => {
      const s = buildSwatch(model(id), 8, 6);
      const natural = rasterizeSwatch(s, w, h, { ...style, colors: 'natural' });
      for (const pattern of DYE_PATTERNS) {
        const dyed = rasterizeSwatch(s, w, h, {
          ...style,
          colors: 'dyed',
          dye: dye('white', 'white', pattern),
        });
        expect(Array.from(dyed)).toEqual(Array.from(natural));
      }
    },
  );

  it.each(WEAVE_IDS)('%s：染色只改颜色，纱和孔的位置不变；靛蓝的经线画出蓝色', (id) => {
    const s = buildSwatch(model(id), 8, 6);
    const natural = rasterizeSwatch(s, w, h, { ...style, colors: 'natural' });
    const dyed = rasterizeSwatch(s, w, h, {
      ...style,
      colors: 'dyed',
      dye: dye('indigo', 'white'),
    });
    const hole = (d: Uint8ClampedArray, o: number): boolean =>
      d[o] === 0x2a && d[o + 1] === 0x26 && d[o + 2] === 0x22;
    const blue = (d: Uint8ClampedArray, o: number): boolean =>
      (d[o + 2] as number) > (d[o] as number) + 30;
    // 本色时只有妆花罗的彩纬可能带蓝；染过以后蓝的像素多出一大块。
    let was = 0;
    let now = 0;
    for (let o = 0; o < dyed.length; o += 4) {
      expect(hole(dyed, o)).toBe(hole(natural, o));
      if (blue(natural, o)) was++;
      if (blue(dyed, o)) now++;
    }
    if (id !== 'zhuanghua') expect(was).toBe(0);
    expect((now - was) / (w * h)).toBeGreaterThan(0.1);
  });

  it('经条：远看时一条蓝、一条白，横着数过去两色交替', () => {
    const s = buildSwatch(model('gauze'), 30, 6);
    const d = dye('indigo', 'white', 'warp');
    // 每个绞组取经线的颜色，按组的编号排开：每 DYE_BAND 组换一次。
    const byLane = new Map<number, number>();
    for (const y of s.yarns) if (y.kind !== 'weft') byLane.set(y.lane, yarnColor(y, 'dyed', d));
    const lanes = [...byLane.keys()].sort((a, b) => a - b);
    let changes = 0;
    for (let i = 1; i < lanes.length; i++) {
      const [a, b] = [lanes[i - 1] as number, lanes[i] as number];
      if (byLane.get(a) !== byLane.get(b)) {
        changes++;
        expect(((b % DYE_BAND) + DYE_BAND) % DYE_BAND).toBe(0);
      }
    }
    expect(changes).toBeGreaterThanOrEqual(2);
    // 同一组里的绞经、地经同色。
    for (const y of s.yarns)
      if (y.kind !== 'weft') expect(yarnColor(y, 'dyed', d)).toBe(byLane.get(y.lane));
  });

  it('像真布的画法下色织也是定死的：同样的输入得到同样的图，而且确实染上了颜色', () => {
    const s = buildSwatch(model('sijing'), 8, 6);
    const st = {
      scale: 24,
      thickness: 1.7,
      colors: 'dyed' as const,
      backing: 0x6e6b66,
      fabric: { sheen: 0.22, shadow: 0.5, lift: 0.25, uneven: 1 },
      dye: dye('red', 'white', 'check'),
    };
    const a = rasterizeSwatch(s, 192, 144, st);
    const b = rasterizeSwatch(s, 192, 144, st);
    expect(Array.from(a)).toEqual(Array.from(b));
    let red = 0;
    for (let o = 0; o < a.length; o += 4) if ((a[o] as number) > (a[o + 2] as number) + 60) red++;
    expect(red / (192 * 144)).toBeGreaterThan(0.1);
  });
});
