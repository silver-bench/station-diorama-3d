import * as THREE from "three";
import { rotToRadians } from "../core/world/grid.js";

import { Marks, markList } from "./marks.js";

const PX = 224;

/**
 * 「いまの むき」のミニ3D。えらんでいるパーツを、いまのカメラと同じ方角から見て、小さな画面に描く。
 * ゲームと同じレンダラーのすみを借りて描き、2D の canvas へ写す。向きやカメラが動いたときだけ描き直す。
 */
export class FacingGuide {
  constructor(renderer, library, canvas) {
    Object.assign(this, { renderer, library, canvas });
    canvas.width = canvas.height = PX;
    this.ctx = canvas.getContext("2d");
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#b8c4cc", 2.3));
    const sun = new THREE.DirectionalLight("#ffffff", 2);
    sun.position.set(-4, 8, 6);
    this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
    this.turn = new THREE.Group();
    this.scene.add(this.turn);
    this.base = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#d9efe2" }));
    this.scene.add(this.base);
    this.models = new Map();
    this.materials = new Map();
    this.angle = null; // いま見えている、パーツの回転（ラジアン）
  }

  /** ゲーム画面とは光がちがうので、材質は写しを使う（同じものを使うと、毎回シェーダーを組み直して重くなる）。 */
  copyOf(m) {
    if (!this.materials.has(m)) {
      const c = m.clone();
      c.onBeforeCompile = (s) => { m.onBeforeCompile(s); if (s.uniforms.uNight) s.uniforms.uNight = { value: 0 }; };
      this.materials.set(m, c);
    }
    return this.materials.get(m);
  }

  setPart(part) {
    if (this.part === part) return;
    this.part = part;
    this.turn.clear();
    if (!part) return;
    if (!this.models.has(part.id)) {
      const g = this.library.model(part);
      g.traverse((o) => { if (o.isMesh) o.material = this.copyOf(o.material); });
      const ball = new THREE.Box3().setFromObject(g).getBoundingSphere(new THREE.Sphere());
      if (part.yOffset) { g.position.y = -ball.center.y; ball.center.y = 0; }
      if (part.mark) new Marks(g, 8).set(part.mark, markList(part, { x: 0, y: 0.03 + (part.slot === "floor" ? 0.2 : 0), z: 0, rot: 0 }));
      this.models.set(part.id, { g, ball });
    }
    const { g, ball } = this.models.get(part.id), front = part.mark === "feet" || part.mark === "edge" ? 0.35 : 0;
    g.position.z = -front;
    this.turn.add(g);
    this.look = { y: Math.min(ball.center.y, 2.6), r: ball.radius + front * 0.7 };
    this.base.position.y = part.slot === "floor" ? -0.25 : -0.01;
    this.base.scale.setScalar(Math.min(this.look.r * 1.05, Math.max(...part.size) / 2 + 1));
    this.shown = null;
  }

  /** rot の向きへ、近いほうの回り方で なめらかに回す。view は CameraRig.view。 */
  update(rot, { yaw, tilt }, dt) {
    if (!this.part) return;
    const to = rotToRadians(rot);
    this.angle ??= to;
    const diff = Math.atan2(Math.sin(to - this.angle), Math.cos(to - this.angle));
    this.angle += Math.abs(diff) < 0.002 ? diff : diff * Math.min(1, dt * 10);
    const lean = THREE.MathUtils.clamp(tilt, 0.55, 1.05), key = `${this.angle.toFixed(3)}|${yaw.toFixed(3)}|${lean.toFixed(3)}`;
    if (key === this.shown) return;
    this.shown = key;
    this.turn.rotation.y = this.angle;
    const { y, r } = this.look, d = (r / Math.sin(THREE.MathUtils.degToRad(13))) * 1.04;
    this.camera.position.set(Math.sin(yaw) * Math.sin(lean) * d, y + Math.cos(lean) * d, Math.cos(yaw) * Math.sin(lean) * d);
    this.camera.lookAt(0, y, 0);
    this.draw();
  }

  draw() {
    const { renderer } = this, ratio = renderer.getPixelRatio(), size = PX / ratio, h = renderer.domElement.height;
    const sky = renderer.getClearAlpha();
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, size, size);
    renderer.setScissor(0, 0, size, size);
    renderer.setClearAlpha(0);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.ctx.clearRect(0, 0, PX, PX);
    this.ctx.drawImage(renderer.domElement, 0, h - PX, PX, PX, 0, 0, PX, PX);
    renderer.setScissorTest(false);
    renderer.setClearAlpha(sky);
    renderer.setViewport(0, 0, renderer.domElement.width / ratio, h / ratio);
  }
}
