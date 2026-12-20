import { describe, expect, it, vi } from 'vitest';
import { Mesh, Raycaster, Triangle, Vector3 } from 'three';
import type * as Three from 'three';
import type { BufferAttribute, InstancedMesh, Scene } from 'three';
import { WEAVES, buildLoom, computeFrame, createFrame, initialState } from '../../src/core';
import { TubeBatch } from '../../src/render/tubes';
import type { TubeSpec } from '../../src/render/tubes';
import { createWeftPools, updateWefts } from '../../src/render/wefts';
import { samplesPerAxis } from '../../src/render/sampling';
import { LoomScene } from '../../src/render/scene';
import { RenderMetrics } from '../../src/ui/metrics';

// 只替换提交给显卡的部分。矩阵、包围球、射线和资源释放仍使用 Three.js。
const instances = new Set<InstancedMesh>();
const parts = new Set<string>();
vi.mock('three', async (load) => {
  const three = await load<typeof Three>();
  return {
    ...three,
    WebGLRenderer: class {
      setClearColor() {}
      render(scene: Scene) {
        scene.updateMatrixWorld();
        scene.traverse((o) => {
          if (o.userData.part) parts.add(o.userData.part);
          if (o instanceof three.InstancedMesh) {
            instances.add(o);
            if (!o.boundingSphere) o.computeBoundingSphere();
          }
        });
      }
      dispose() {}
    },
  };
});

const spec: TubeSpec = { points: 2, radius: 0.05, color: [1, 1, 1] };

describe('纱线管网格', () => {
  it.each([5, 6])('%i 边截面侧壁和端盖都朝外，正面射线命中近侧', (radial) => {
    const batch = new TubeBatch([spec], radial, [0, 1, 0]);
    batch.setLine(0, [0, 0, 0, 0, 0, 1], 2);
    batch.commit();
    const { geometry } = batch;
    const index = geometry.getIndex();
    if (!index) throw new Error('缺少管面索引');
    const v = (i: number) =>
      new Vector3().fromBufferAttribute(geometry.getAttribute('position'), index.getX(i));
    for (let i = 0; i < index.count; i += 3) {
      const face = Triangle.getNormal(v(i), v(i + 1), v(i + 2), new Vector3());
      if (i < radial * 6) {
        const n = new Vector3().fromBufferAttribute(geometry.getAttribute('normal'), index.getX(i));
        expect(face.dot(n)).toBeGreaterThan(0.8);
      } else {
        expect(face.z).toBeCloseTo(v(i).z === 0 ? -1 : 1);
      }
    }
    const ray = new Raycaster(new Vector3(0, 1, 0.45), new Vector3(0, -1, 0));
    expect(ray.intersectObject(new Mesh(geometry))[0]?.point.y).toBeCloseTo(spec.radius, 6);
    batch.dispose();
  });

  it('连续的同材质经线只画一次，取消高亮后恢复完整索引区间', () => {
    const batch = new TubeBatch(Array<TubeSpec>(6).fill(spec), 6, [0, 1, 0]);
    const { geometry } = batch;
    const line = geometry.getIndex()!.count / 6;
    batch.groupByHighlight(new Set([2, 3]));
    expect(geometry.groups).toEqual(
      [1, 0, 1].map((materialIndex, i) => ({
        start: i * line * 2,
        count: line * 2,
        materialIndex,
      })),
    );
    batch.groupByHighlight(null);
    expect(geometry.groups).toEqual([{ start: 0, count: 6 * line, materialIndex: 0 }]);
    batch.dispose();
  });

  it('空池、缩小和再次填满时，绘制、点选和上传各自只用有效范围', () => {
    const batch = new TubeBatch([spec, spec], 5, [0, 1, 0]);
    const { geometry } = batch;
    const mesh = new Mesh(geometry);
    const ray = new Raycaster(new Vector3(1, 1, 0.45), new Vector3(0, -1, 0));
    batch.setLine(0, [0, 0, 0, 0, 0, 1], 2);
    batch.setLine(1, [1, 0, 0, 1, 0, 1], 2);
    batch.commit(2);
    expect(ray.intersectObject(mesh)).not.toHaveLength(0);
    batch.commit(1);
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    const pos = geometry.getAttribute('position') as BufferAttribute;
    const normal = geometry.getAttribute('normal') as BufferAttribute;
    const color = geometry.getAttribute('color') as BufferAttribute;
    expect(pos.updateRanges).toEqual([{ start: 0, count: 30 }]);
    expect(normal.updateRanges).toEqual(pos.updateRanges);
    batch.setColor(1, [1, 0, 0]);
    expect(color.updateRanges).toEqual([{ start: 30, count: 30 }]);
    const version = pos.version;
    batch.commit(0);
    expect(geometry.drawRange.count).toBe(0);
    expect(pos.version).toBe(version);
    batch.commit(2);
    expect(geometry.drawRange.count).toBe(geometry.getIndex()?.count);
    expect(pos.updateRanges).toHaveLength(0);
    expect(ray.intersectObject(mesh)).not.toHaveLength(0);
    batch.dispose();
  });

  it.each(['gauze', 'zhijin', 'zhuanghua'] as const)('%s 的每个纬线池只提交当前帧的纬段', (id) => {
    const model = buildLoom(WEAVES[id]());
    const pools = createWeftPools(model);
    const scratch = new Float32Array((model.weftX.length + 1) * 3);
    const frame = createFrame(model);
    for (const pick of [0, 2, 53, 57, 0]) {
      computeFrame(model, { pick, stage: 'insert', progress: 0.5 }, frame);
      updateWefts(pools, model, frame, scratch);
      expect(pools.reduce((sum, p) => sum + p.used, 0)).toBe(frame.weftCount);
      for (const { batch, used, kind } of pools) {
        const streams = frame.weftStream.slice(0, frame.weftCount);
        expect(used).toBe(streams.filter((i) => model.streams[i]?.kind === kind).length);
        const count = batch.indexRange.slice(0, used).reduce((sum, [, n]) => sum + n, 0);
        expect(batch.geometry.drawRange.count).toBe(count);
        expect(count).toBeLessThanOrEqual(batch.geometry.getIndex()!.count);
      }
    }
    for (const pool of pools) pool.batch.dispose();
  });
});

it('妆花罗小纬管从零尺寸变为可见后能点选，换组织时各实例网格都释放', () => {
  const loom = new LoomScene(new EventTarget() as HTMLCanvasElement);
  const model = buildLoom(WEAVES.zhuanghua());
  loom.setModel(model);
  const f = computeFrame(model, initialState(model));
  loom.update(f);
  loom.render();
  computeFrame(model, { pick: 2, stage: 'insert', progress: 0.5 }, f);
  loom.update(f);
  loom.render();
  const k = f.bobbinStream.findIndex((s) => s >= 0);
  expect(k).toBeGreaterThanOrEqual(0);
  const center = new Vector3().fromArray(f.bobbins, k * 4);
  const camera = loom.rig.camera;
  camera.position.copy(center).add(new Vector3(0, 0.2, 0.01));
  camera.lookAt(center);
  camera.updateMatrixWorld();
  expect(loom.pick(0.5, 0.5)).toBe('shuttle');
  expect(parts.has('suppWeft')).toBe(true);
  expect(parts.has('weft')).toBe(true);
  expect(instances.size).toBeGreaterThan(0);
  const disposals = [...instances].map((mesh) => vi.spyOn(mesh, 'dispose'));
  loom.setModel(buildLoom(WEAVES.gauze()));
  for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
  instances.clear();
  parts.clear();
  loom.dispose();
});

it('大幅布样按总取样数和纹理边长降低超采样，小幅保留原精度', () => {
  expect(samplesPerAxis(1211, 909, 3)).toBe(2);
  expect(samplesPerAxis(800, 600, 3)).toBe(3);
  expect(samplesPerAxis(800, 600, 3, 1024)).toBe(1);
  expect(samplesPerAxis(900, 675, 1)).toBe(1);
});

it('暂停后帧率读数自然归零，恢复时不把中断算进连续帧间隔', () => {
  const metrics = new RenderMetrics();
  for (const t of [0, 10, 20, 50]) metrics.rendered(t);
  expect(metrics.fps(55)).toBe(4);
  metrics.idle();
  expect(metrics.fps(1060)).toBe(0);
  metrics.rendered(1100);
  expect(metrics.timings()).toMatchObject({ frames: 5, frameP50: 10, frameP95: 30 });
  metrics.suspend();
  expect(metrics.fps(1101)).toBe(0);
  expect(metrics.timings().frames).toBe(5);
});
