// Bake soft contact shading onto the static machine. Each sample renders an
// orthographic depth map, shared by all the vertices and all the mechanisms.
const size = 1024;
const scale = size / 6;
const samples = 48;
function raster(depth, p, indices) {
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3;
    const x0 = p[a],
      y0 = p[a + 1],
      z0 = p[a + 2];
    const dx = p[b] - x0,
      dy = p[b + 1] - y0;
    const ex = p[c] - x0,
      ey = p[c + 1] - y0;
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 0.001) continue;
    const x1 = Math.ceil(x0 + Math.min(0, dx, ex)),
      x2 = x0 + Math.max(0, dx, ex);
    const y1 = Math.ceil(y0 + Math.min(0, dy, ey)),
      y2 = y0 + Math.max(0, dy, ey);
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) {
        const u = ((x - x0) * ey - (y - y0) * ex) / det;
        const v = ((y - y0) * dx - (x - x0) * dy) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const d = z0 + u * (p[b + 2] - z0) + v * (p[c + 2] - z0);
        const idx = y * size + x;
        if (d > depth[idx]) depth[idx] = d;
      }
    }
  }
}

export function shade(doc, scene, buffer) {
  const batches = [];
  for (const node of scene.listChildren()) {
    const [dx, dy, dz] = node.getTranslation();
    for (const prim of node.getMesh().listPrimitives()) {
      const positions = prim.getAttribute('POSITION').getArray().slice();
      for (let i = 0; i < positions.length; i += 3) {
        positions[i] += dx;
        positions[i + 1] += dy - 1.6;
        positions[i + 2] += dz;
      }
      batches.push({
        prim,
        positions,
        n: prim.getAttribute('NORMAL').getArray(),
        indices: prim.getIndices().getArray(),
        p: new Float32Array(positions.length),
        shadow: new Float32Array(positions.length / 3),
      });
    }
  }
  const depth = new Float32Array(size * size);
  for (let k = 0; k < samples; k++) {
    depth.fill(-Infinity);
    // Equal-area Fibonacci sphere.
    const h = (2 * k + 1) / samples - 1,
      t = k * Math.PI * (3 - Math.sqrt(5));
    const r = Math.sqrt(1 - h * h),
      c = Math.cos(t),
      s = Math.sin(t);
    for (const { positions: v, p, indices } of batches) {
      for (let i = 0; i < v.length; i += 3) {
        const x = v[i],
          y = v[i + 1],
          z = v[i + 2],
          along = x * c + z * s;
        p[i] = size / 2 + scale * (z * c - x * s);
        p[i + 1] = size / 2 + scale * (y * r - along * h);
        p[i + 2] = r * along + h * y;
      }
      raster(depth, p, indices);
    }
    for (const { n, p, shadow } of batches) {
      for (let i = 0; i < n.length; i += 3) {
        const dot = r * (n[i] * c + n[i + 2] * s) + n[i + 1] * h;
        if (dot <= 0) continue;
        const d = depth[Math.round(p[i + 1]) * size + Math.round(p[i])] - p[i + 2];
        if (d > 0.006 / dot) shadow[i / 3] += dot / (1 + d * 1.7);
      }
    }
  }
  for (const { prim, shadow } of batches) {
    const colors = new Uint8Array(shadow.length * 4).fill(255);
    shadow.forEach((v, i) => {
      const light = Math.round(255 * Math.max(0.34, 1 - (0.72 * v * 4) / samples));
      colors.fill(light, i * 4, i * 4 + 3);
    });
    prim.setAttribute(
      'COLOR_0',
      doc.createAccessor().setType('VEC4').setArray(colors).setNormalized(true).setBuffer(buffer),
    );
  }
}
