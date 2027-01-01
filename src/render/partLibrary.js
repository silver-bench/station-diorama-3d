import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buildProcedural } from "./proceduralParts.js";
import { toGroup } from "./shapeBuilder.js";

/** パーツ id から見た目（{ geometry, material } の配列）を引く。GLB がだめなら仮モデルを使う。 */
export class PartLibrary {
  constructor(catalog, config) {
    this.catalog = catalog;
    this.ctx = { floorHeight: config.floorHeight, floors: config.floors };
    this.base = new Map();
    this.full = new Map();
    this.fromGlb = new Set();
  }

  async load() {
    const loader = new GLTFLoader();
    await Promise.all(this.catalog.parts.map(async (part) => {
      if (part.model) {
        try {
          const gltf = await loader.loadAsync(part.model);
          const pieces = flatten(gltf.scene);
          if (!pieces.length) throw new Error("メッシュがありません");
          this.base.set(part.id, pieces);
          this.full.set(part.id, pieces);
          this.fromGlb.add(part.id);
          return;
        } catch (e) {
          console.warn(`${part.id}: ${part.model} を読めないので仮モデルを使います`, e);
        }
      }
      this.base.set(part.id, buildProcedural(part, { ...this.ctx, full: false }));
      this.full.set(part.id, buildProcedural(part, { ...this.ctx, full: true }));
    }));
  }

  pieces(part) { return this.lookup(this.base, part, false); }
  model(part) { return toGroup(this.lookup(this.full, part, true)); }

  /** 短くした線路などは、使うときに作る。 */
  lookup(map, part, full) {
    if (!part.variant) return map.get(part.id);
    const key = `${part.id}@${part.variant}`;
    if (!map.has(key)) {
      const scale = part.variant / this.catalog.get(part.id).size[0];
      map.set(key, this.fromGlb.has(part.id)
        ? map.get(part.id).map(({ geometry, material }) => ({ geometry: geometry.clone().scale(scale, 1, 1), material }))
        : buildProcedural(part, { ...this.ctx, full }));
    }
    return map.get(key);
  }

  /** ビルドメニュー用のアイコンを、ゲームと同じレンダラーで描く。 */
  makeIcons(renderer, size = 176) {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight("#ffffff", "#b8c4cc", 2.2));
    const sun = new THREE.DirectionalLight("#ffffff", 2.2);
    sun.position.set(3, 6, 5);
    scene.add(sun);
    const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
    const icons = new Map();
    const ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x000000, 0);
    for (const part of this.catalog.parts) {
      const m = this.model(part);
      scene.add(m);
      const ball = new THREE.Box3().setFromObject(m).getBoundingSphere(new THREE.Sphere());
      const d = (ball.radius / Math.sin(THREE.MathUtils.degToRad(14))) * 0.92;
      cam.position.copy(ball.center).addScaledVector(new THREE.Vector3(0.62, 0.55, 1).normalize(), d);
      cam.lookAt(ball.center);
      renderer.clear();
      renderer.render(scene, cam);
      const c = document.createElement("canvas");
      c.width = c.height = size;
      c.getContext("2d").drawImage(renderer.domElement, 0, 0, size, size);
      icons.set(part.id, c.toDataURL("image/png"));
      scene.remove(m);
    }
    renderer.setPixelRatio(ratio);
    return icons;
  }
}

function flatten(root) {
  root.updateMatrixWorld(true);
  const out = [];
  root.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh) out.push({ geometry: o.geometry.clone().applyMatrix4(o.matrixWorld), material: o.material });
  });
  return out;
}
