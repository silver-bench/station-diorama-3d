import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const { ROTATE, PAN, DOLLY } = THREE.MOUSE;
const NONE = -1;
const MAX_DISTANCE = 62;
const NEAR = 0.5, NEAR_EYE = 0.1; // 遠くから見るときは near を大きくして、地面のちらつきを防ぐ

/** 神の視点（OrbitControls）と、乗客の目線の 2 つを切り替えるカメラ。 */
export class CameraRig {
  constructor(canvas, grid, eyeHeight, fog) {
    this.fog = fog;
    this.fogRange = [fog.near, fog.far];
    this.canvas = canvas;
    this.grid = grid;
    this.eyeHeight = eyeHeight;
    this.camera = new THREE.PerspectiveCamera(38, 1, NEAR, 420);
    const c = (this.controls = new OrbitControls(this.camera, canvas));
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.minDistance = 6;
    c.maxDistance = MAX_DISTANCE;
    c.maxPolarAngle = 1.45;
    c.zoomSpeed = 0.9;
    this.subject = null;
    this.peekRight = false; // 次に右へ広がるとき true
    this.setMode("look");
  }

  /** いま使えるマップの範囲（ワールド座標）。 */
  get bounds() {
    const { originX, originZ, width, depth } = this.grid;
    return { x0: -originX, x1: width - originX, z0: -originZ, z1: depth - originZ };
  }

  /** カメラの向き。yaw は見ている方角（0 なら奥 = -Z）、tilt は真上から見たときが 0。「いまの むき」の矢印を、見たままの向きにするため。 */
  get view() {
    const { controls } = this;
    return { yaw: controls.getAzimuthalAngle(), tilt: controls.getPolarAngle() };
  }

  /** 画面の縦横比に合わせて、駅全体が入る位置に戻す。 */
  home() {
    const { x0, x1, z0, z1 } = this.bounds;
    const grow = Math.max(1, (x1 - x0) / (this.grid.originX * 2), (z1 - z0) / (this.grid.originZ * 2)); // 最初の広さの何倍か
    const portrait = this.camera.aspect < 1;
    const offset = new THREE.Vector3(-10, 17.5, 21);
    this.controls.target.set((x0 + x1) / 2 + 0.5, 1.2, (z0 + z1) / 2 + 0.5);
    if (!portrait && this.peekRight) {
      // 右の工事フェンスと看板も見せる。iPad のような正方形に近い画面では、左が切れないように少し引く。
      this.controls.target.x += 2.5;
      offset.multiplyScalar(THREE.MathUtils.clamp(1.6 / this.camera.aspect, 1, 1.2));
    }
    if (portrait) offset.setLength(this.fitDistance(offset.clone().normalize()));
    else {
      // 手前の歩道と外階段の下まで、下のボタンにかくれずに見えるようにする。
      offset.multiplyScalar(Math.max(1, 1.35 / this.camera.aspect) * grow * 1.14);
      this.controls.target.z += 1.2;
    }
    this.controls.maxDistance = Math.max(MAX_DISTANCE, offset.length() * (portrait ? 1 : 1.3));
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  /** dir の向きから見て、マップの四すみ（1F と 2F）が画面に入る、いちばん近い距離。 */
  fitDistance(dir) {
    const { x0, x1, z0, z1 } = this.bounds, { top } = this.grid;
    const corners = [];
    for (const x of [x0, x1]) {
      for (const z of [z0, z1]) for (const y of [0, this.grid.floorY(top)]) corners.push(new THREE.Vector3(x, y, z));
    }
    const camera = this.camera.clone(), v = new THREE.Vector3();
    let near = 10, far = 300;
    for (let i = 0; i < 20; i++) {
      const d = (near + far) / 2;
      camera.position.copy(this.controls.target).addScaledVector(dir, d);
      camera.lookAt(this.controls.target);
      camera.updateMatrixWorld();
      const inside = corners.every((c) => { v.copy(c).project(camera); return Math.abs(v.x) <= 0.96 && Math.abs(v.y) <= 0.96; });
      if (inside) far = d;
      else near = d;
    }
    return far;
  }

  /** みるモード以外では、1本指と左ボタンを配置・削除のために空ける。 */
  setMode(mode) {
    const look = mode === "look";
    this.controls.mouseButtons = { LEFT: look ? ROTATE : NONE, MIDDLE: DOLLY, RIGHT: PAN };
    this.controls.touches = { ONE: look ? THREE.TOUCH.ROTATE : NONE, TWO: THREE.TOUCH.DOLLY_PAN };
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  enterEye(p) {
    if (!this.subject) this.saved = { pos: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.camera.fov };
    this.subject = p;
    this.yaw = p.heading;
    this.controls.enabled = false;
    this.camera.near = NEAR_EYE;
    this.setFov(66);
  }

  leaveEye() {
    if (!this.subject) return;
    this.subject = null;
    this.controls.enabled = true;
    this.camera.position.copy(this.saved.pos);
    this.controls.target.copy(this.saved.target);
    this.camera.near = NEAR;
    this.setFov(this.saved.fov);
    this.controls.update();
  }

  setFov(fov) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    const p = this.subject;
    // 遠くから見るときは、駅がかすまないように霧も遠ざける。
    const back = !p ? Math.max(0, this.camera.position.distanceTo(this.controls.target) - 45) : 0;
    this.fog.near = this.fogRange[0] + back;
    this.fog.far = this.fogRange[1] + back;
    if (p) {
      const diff = Math.atan2(Math.sin(p.heading - this.yaw), Math.cos(p.heading - this.yaw));
      this.yaw += diff * Math.min(1, dt * 4);
      this.camera.position.set(p.pos.x, p.pos.y + this.eyeHeight, p.pos.z);
      this.camera.lookAt(p.pos.x + Math.sin(this.yaw), p.pos.y + this.eyeHeight - 0.08, p.pos.z + Math.cos(this.yaw));
      return;
    }
    const t = this.controls.target;
    const { x0, x1, z0, z1 } = this.bounds;
    t.x = THREE.MathUtils.clamp(t.x, x0, x1);
    t.z = THREE.MathUtils.clamp(t.z, z0, z1);
    t.y = THREE.MathUtils.clamp(t.y, 0, this.grid.floorY(this.grid.top) + 3);
    this.controls.update();
  }
}
