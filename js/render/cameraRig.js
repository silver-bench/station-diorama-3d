import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const { ROTATE, PAN, DOLLY } = THREE.MOUSE;
const NONE = -1;

/** 神の視点（OrbitControls）と、乗客の目線の 2 つを切り替えるカメラ。 */
export class CameraRig {
  constructor(canvas, grid, eyeHeight) {
    this.canvas = canvas;
    this.grid = grid;
    this.eyeHeight = eyeHeight;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 220);
    const c = (this.controls = new OrbitControls(this.camera, canvas));
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.minDistance = 6;
    c.maxDistance = 62;
    c.maxPolarAngle = 1.45;
    c.zoomSpeed = 0.9;
    this.subject = null;
    this.setMode("look");
  }

  /** 画面の縦横比に合わせて、駅全体が入る位置に戻す。 */
  home() {
    const fit = Math.max(1, 1.35 / this.camera.aspect);
    this.controls.target.set(0.5, 1.2, 0.5);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(-10, 17.5, 21).multiplyScalar(fit));
    this.controls.update();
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
    this.setFov(66);
  }

  leaveEye() {
    if (!this.subject) return;
    this.subject = null;
    this.controls.enabled = true;
    this.camera.position.copy(this.saved.pos);
    this.controls.target.copy(this.saved.target);
    this.setFov(this.saved.fov);
    this.controls.update();
  }

  setFov(fov) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    const p = this.subject;
    if (p) {
      const diff = Math.atan2(Math.sin(p.heading - this.yaw), Math.cos(p.heading - this.yaw));
      this.yaw += diff * Math.min(1, dt * 4);
      this.camera.position.set(p.pos.x, p.pos.y + this.eyeHeight, p.pos.z);
      this.camera.lookAt(p.pos.x + Math.sin(this.yaw), p.pos.y + this.eyeHeight - 0.08, p.pos.z + Math.cos(this.yaw));
      return;
    }
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, -this.grid.width / 2, this.grid.width / 2);
    t.z = THREE.MathUtils.clamp(t.z, -this.grid.depth / 2, this.grid.depth / 2);
    t.y = THREE.MathUtils.clamp(t.y, 0, this.grid.floorY(this.grid.top) + 3);
    this.controls.update();
  }
}
