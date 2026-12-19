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
import { FIGURE, SILK, rasterizeSwatch, yarnColor } from '../../src/render/swatch2d';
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
      const gain = (on[o + 2] as number) - (off[o + 2] as number);
      expect(gain).toBeGreaterThanOrEqual(0);
      if (isBacking(off, o)) expect(gain).toBe(0);
      // 金线：红比蓝多得多；丝纱红蓝相近。
      else if ((off[o] as number) - (off[o + 2] as number) > 80) gold = Math.max(gold, gain);
      else silk = Math.max(silk, gain);
    }
    expect(silk).toBeGreaterThan(10);
    expect(gold).toBeGreaterThan(silk * 1.5);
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
