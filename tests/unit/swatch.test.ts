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
