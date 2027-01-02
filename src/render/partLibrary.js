import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buildProcedural } from "./proceduralParts.js";
import { toGroup } from "./shapeBuilder.js";
import { CAST, drawCast } from "./cast.js";
import { ShapeBuilder } from "./shapeBuilder.js";
import { createTrain } from "./trainModel.js";

/** パーツ id から見た目（{ geometry, material } の配列）を引く。GLB がだめなら仮モデルを使う。 */
export class PartLibrary {
  constructor(catalog, config) {
    this.catalog = catalog;
    this.ctx = { floorHeight: config.floorHeight, floors: config.floors.filter((f) => !f.unlock) };
    this.allFloors = config.floors;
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

  /** top の階までのびるエレベーター。ふだんは 2F まで、3F の床につながると 3F まで。 */
  lift(part, top) {
    if (this.fromGlb.has(part.id)) return this.pieces(part);
    const key = `${part.id}^${top}`;
    if (!this.base.has(key)) this.base.set(key, buildProcedural(part, { ...this.ctx, floors: this.allFloors.slice(0, top + 1), full: false }));
    return this.base.get(key);
  }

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
  makeIcons(renderer) {
    return renderIcons(renderer, this.catalog.parts.map((part) => [part.id, () => this.model(part)]));
  }

  /** 登場人物の顔の絵。駅に立つ人形と同じ形を、胸から上だけ写す。 */
  makeCastIcons(renderer) {
    return renderIcons(renderer, CAST.map((id) => [id, () => toGroup(drawCast(new ShapeBuilder(), id, { same: true }).build())]), { w: 160, h: 160, dir: [0.22, 0.1, 1], zoom: 1, aim: new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 0.42) });
  }

  /** 「でんしゃを かえる」用の、車両の絵。 */
  makeTrainIcons(renderer, trains) {
    return renderIcons(renderer, trains.map((t) => [t.id, () => createTrain(t).root]), { w: 320, h: 150, dir: [1.25, 0.5, 1.5], zoom: 0.62 });
  }
}

/** list は [id, 形を作る関数]。aim は、写すところ（なければ全体）。id → 画像（data URL）の表を返す。 */
function renderIcons(renderer, list, { w = 176, h = 176, dir = [0.62, 0.55, 1], zoom = 0.92, aim = null } = {}) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#ffffff", "#b8c4cc", 2.2));
  const sun = new THREE.DirectionalLight("#ffffff", 2.2);
  sun.position.set(3, 6, 5);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(28, w / h, 0.1, 200);
  const icons = new Map();
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x000000, 0);
  for (const [id, make] of list) {
    const m = make();
    scene.add(m);
    const ball = aim ?? new THREE.Box3().setFromObject(m).getBoundingSphere(new THREE.Sphere());
    const d = (ball.radius / Math.sin(THREE.MathUtils.degToRad(14))) * zoom;
    cam.position.copy(ball.center).addScaledVector(new THREE.Vector3(...dir).normalize(), d);
    cam.lookAt(ball.center);
    renderer.clear();
    renderer.render(scene, cam);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").drawImage(renderer.domElement, 0, 0, w, h);
    icons.set(id, c.toDataURL("image/png"));
    scene.remove(m);
  }
  renderer.setPixelRatio(ratio);
  return icons;
}

function flatten(root) {
  root.updateMatrixWorld(true);
  const out = [];
  root.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh) out.push({ geometry: o.geometry.clone().applyMatrix4(o.matrixWorld), material: o.material });
  });
  return out;
}
