import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SOLID, bake } from "./materials.js";

const Q = new THREE.Quaternion(), EU = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1);

/** 基本図形を 1 つの形へまとめる。不透明なものは全部で 1 つ（SOLID）、半透明の材質ごとに 1 つになる。描画回数を減らすため。 */
export class ShapeBuilder {
  constructor() { this.groups = new Map(); }

  add(material, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    geometry.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q.setFromEuler(EU.set(rx, ry, rz)), ONE));
    if (!material.isMaterial) {
      bake(geometry, material);
      material = SOLID;
    }
    if (!this.groups.has(material)) this.groups.set(material, []);
    this.groups.get(material).push(geometry);
    return this;
  }

  /** (x, y, z) は箱の底面の中心。 */
  box(m, w, h, d, x = 0, y = 0, z = 0) { return this.add(m, new THREE.BoxGeometry(w, h, d), x, y + h / 2, z); }

  cyl(m, r, h, x = 0, y = 0, z = 0, seg = 12) { return this.add(m, new THREE.CylinderGeometry(r, r, h, seg), x, y + h / 2, z); }

  /** 2 点を結ぶ棒。 */
  bar(m, r, a, b, seg = 8) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const g = new THREE.CylinderGeometry(r, r, dir.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    const c = va.add(vb).multiplyScalar(0.5);
    return this.add(m, g, c.x, c.y, c.z);
  }

  /** 正面 (+Z) を向いた板。 */
  panel(m, w, h, x, y, z, ry = 0) { return this.add(m, new THREE.PlaneGeometry(w, h), x, y, z, 0, ry, 0); }

  build() {
    return [...this.groups].map(([material, list]) => ({ geometry: list.length > 1 ? mergeGeometries(list) : list[0], material }));
  }
}

export function toGroup(pieces) {
  const g = new THREE.Group();
  for (const { geometry, material } of pieces) g.add(new THREE.Mesh(geometry, material));
  return g;
}
