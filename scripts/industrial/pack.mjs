// Batch the static study per mechanism, retaining sensible pivots for its two beams.
import { shade } from './shade.mjs';
import console from 'node:console';
import { readFile, writeFile } from 'node:fs/promises';
import { NodeIO, Accessor, Logger } from '@gltf-transform/core';
import { joinPrimitives, prune, weld, dedup } from '@gltf-transform/functions';
import { validateBytes } from 'gltf-validator';

const report = JSON.parse(await readFile('out/bob/report.json'));
if (!report.ok || Object.values(report.parts).some((p) => !p.watertight) || report.warnings?.length)
  throw Error('Inspect out/bob/report.json before publishing.');
const io = new NodeIO();
const doc = await io.read('out/bob/raw.glb');
doc.setLogger(new Logger(Logger.Verbosity.WARN));
const root = doc.getRoot(),
  scene = root.listScenes()[0],
  buffer = root.listBuffers()[0];
const materialMap = new Map(),
  modules = new Map();
const profile = JSON.parse(await readFile('out/bob/profile.json'));
let length = 0;
const along = profile.map(([y, z], i) => {
  if (i) length += Math.hypot(y - profile[i - 1][0], z - profile[i - 1][1]);
  return length;
});
function coords(p, kind) {
  const pos = p.getAttribute('POSITION');
  const [xmin, ymin] = pos.getMin([]),
    [xmax, ymax] = pos.getMax([]);
  const uv = new Float32Array(pos.getCount() * 2);
  const xyz = [];
  for (let i = 0; i < pos.getCount(); i++) {
    const [x, y, z] = pos.getElement(i, xyz);
    uv[i * 2] = (x - xmin) / (xmax - xmin);
    if (kind === 'cloth') {
      let best = Infinity;
      for (let j = 0; j < profile.length; j++) {
        const delta = (profile[j][0] + z) ** 2 + (profile[j][1] - y) ** 2;
        if (delta < best) {
          best = delta;
          uv[i * 2 + 1] = along[j] / length;
        }
      }
    } else uv[i * 2 + 1] = (ymax - y) / (ymax - ymin);
  }
  p.setAttribute(
    'TEXCOORD_0',
    doc.createAccessor().setType(Accessor.Type.VEC2).setArray(uv).setBuffer(buffer),
  );
}
const maps = ['cloth', 'badge', 'display', 'decal'];
for (const node of scene.listChildren()) {
  const [group, tag, id] = node.getName().split('__');
  const kind = id.split('_')[0];
  const prim = node.getMesh().listPrimitives()[0];
  if (!materialMap.has(kind)) {
    const mat = prim.getMaterial().setName(kind);
    if (maps.includes(kind)) {
      const texture = doc
        .createTexture(kind)
        .setMimeType(kind === 'cloth' ? 'image/jpeg' : 'image/png')
        .setImage(await readFile('out/bob/' + kind));
      mat.setBaseColorTexture(texture);
      if (kind === 'display') mat.setEmissiveTexture(texture).setEmissiveFactor([0.37, 0.37, 0.37]);
    }
    if (kind === 'mint') mat.setEmissiveFactor([0.035, 0.32, 0.21]);
    materialMap.set(kind, mat);
  }
  prim.setMaterial(materialMap.get(kind));
  if (maps.includes(kind)) coords(prim, kind);
  let key = group;
  const pos = prim.getAttribute('POSITION');
  const center = pos.getMin([]).map((a, i) => (a + pos.getMax([])[i]) * 0.5);
  if (group === 'Warp' && ['warpBeam', 'wraps', 'axle', 'flange', 'hub'].includes(tag))
    key = center[1] > 0.8 ? 'GroundBeam' : 'DoupBeam';
  if (group === 'Takeup' && ['fabricCore', 'layers', 'selvage'].includes(tag)) key = 'ClothRoll';
  if (tag === 'brocade') key = 'Silk';
  if (tag === 'rapier' || tag === 'hook' || tag === 'gripper')
    key = center[0] > 0 ? 'RapierRight' : 'RapierLeft';
  if (!modules.has(key)) modules.set(key, new Map());
  const groups = modules.get(key);
  if (!groups.has(kind)) groups.set(kind, []);
  groups.get(kind).push(prim);
  scene.removeChild(node);
}
const pivot = {
  DoupBeam: [0, 0.471, -0.872],
  GroundBeam: [0, 1.009, -1.018],
  ClothRoll: [0, 0.527, 0.763],
};
scene.setName('Luo Jacquard');
for (const [key, mats] of modules) {
  const mesh = doc.createMesh(key);
  const offset = pivot[key] || [0, 0, 0];
  for (const [kind, prims] of mats) {
    const combined = prims.length === 1 ? prims[0].clone() : joinPrimitives(prims);
    combined.setMaterial(materialMap.get(kind));
    const attr = combined.getAttribute('POSITION');
    if (pivot[key]) {
      const a = attr.getArray();
      for (let i = 0; i < a.length; i++) a[i] -= offset[i % 3];
    }
    mesh.addPrimitive(combined);
  }
  scene.addChild(doc.createNode(key).setTranslation(offset).setMesh(mesh));
}
await doc.transform(prune(), weld(), dedup(), prune());
shade(doc, scene, buffer);
const bytes = await io.writeBinary(doc);
const check = await validateBytes(bytes);
console.log(
  check.issues.numErrors,
  'errors',
  check.issues.numWarnings,
  'warnings',
  check.issues.messages.slice(0, 3),
);
if (check.issues.numErrors) throw Error('Invalid GLB');
console.log(
  bytes.length,
  'bytes',
  modules.size,
  'modules',
  check.info.totalTriangleCount,
  'tris',
  check.info.drawCallCount,
  'draws',
);
await writeFile('public/models/luo-jacquard.glb', bytes);
