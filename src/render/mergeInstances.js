import * as THREE from "three";

const SIZES = { position: 3, normal: 3, uv: 2, color: 3, glow: 1 };

/** InstancedMesh（SOLID の形）の一覧を、置いた場所ごと 1 つの形へ書きこむ。回転は上から見た向き（と拡大）だけ。駅を作り直すたびに呼ぶので、図形の写しは作らない。 */
export function mergeInstances(meshes) {
  let vertices = 0, indices = 0;
  for (const { geometry: g, count } of meshes) {
    vertices += g.attributes.position.count * count;
    indices += (g.index?.count ?? g.attributes.position.count) * count;
  }
  const out = Object.fromEntries(Object.entries(SIZES).map(([k, n]) => [k, new Float32Array(vertices * n)])), index = new Uint32Array(indices);
  let v = 0, at = 0;
  for (const { geometry: g, count, instanceMatrix } of meshes) {
    const n = g.attributes.position.count, p = g.attributes.position.array, q = g.attributes.normal.array, M = instanceMatrix.array;
    for (let i = 0; i < count; i++) {
      const o = i * 16;
      for (const [src, dst, move] of [[p, out.position, 1], [q, out.normal, 0]]) {
        for (let k = 0; k < n * 3; k += 3) {
          const x = src[k], y = src[k + 1], z = src[k + 2], d = v * 3 + k;
          dst[d] = M[o] * x + M[o + 4] * y + M[o + 8] * z + M[o + 12] * move;
          dst[d + 1] = M[o + 1] * x + M[o + 5] * y + M[o + 9] * z + M[o + 13] * move;
          dst[d + 2] = M[o + 2] * x + M[o + 6] * y + M[o + 10] * z + M[o + 14] * move;
        }
      }
      for (const k of ["uv", "color", "glow"]) out[k].set(g.attributes[k].array, v * SIZES[k]);
      if (g.index) { const a = g.index.array; for (let k = 0; k < a.length; k++) index[at++] = a[k] + v; } else for (let k = 0; k < n; k++) index[at++] = v + k;
      v += n;
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, n] of Object.entries(SIZES)) g.setAttribute(k, new THREE.BufferAttribute(out[k], n));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}
