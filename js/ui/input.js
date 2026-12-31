import * as THREE from "three";

const TAP_MOVE = 12;

/** キャンバス上のポインター操作。タップか、ドラッグか、2本指かを見分ける。 */
export class PointerInput {
  constructor(canvas, camera, { hover, tap, leave }) {
    this.canvas = canvas;
    this.camera = camera;
    this.ray = new THREE.Raycaster();
    this.active = new Map();
    this.multi = false;

    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      this.active.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: false });
      if (this.active.size > 1) { this.multi = true; leave(); return; }
      this.multi = false;
      hover(this.aim(e));
    });
    canvas.addEventListener("pointermove", (e) => {
      const a = this.active.get(e.pointerId);
      if (a && Math.hypot(e.clientX - a.x, e.clientY - a.y) > TAP_MOVE) a.moved = true;
      if (!this.multi && (a || e.pointerType === "mouse")) hover(this.aim(e));
    });
    canvas.addEventListener("pointerup", (e) => {
      const a = this.active.get(e.pointerId);
      this.active.delete(e.pointerId);
      if (a && !a.moved && !this.multi) tap(this.aim(e));
    });
    canvas.addEventListener("pointercancel", (e) => { this.active.delete(e.pointerId); leave(); });
    canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") leave(); });
  }

  aim(e) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    return this.ray;
  }
}

const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0)), hit = new THREE.Vector3();

/** 光線と、高さ y の水平面との交点。 */
export function hitLevel(ray, y) {
  plane.constant = -y;
  return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, z: hit.z } : null;
}
