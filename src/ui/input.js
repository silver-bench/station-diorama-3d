import * as THREE from "three";

const TAP_MOVE = 12;
const AFTER_MULTI = 150; // 2本指をはなした直後（ミリ秒）の指は、置く・消すに使わない
const LONG_PRESS = 1200; // これより長くおさえた指は、タップにしない（持ったままの手が、ふれているだけのことが多い）
const at = (e) => ({ x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse" });

/**
 * キャンバス上のポインター操作。タップか、ドラッグか、2本指かを見分ける。
 * press（押した）→ drag（動かしている間）→ drop（はなした）。動かさずにはなしたら tap。
 * at は { x, y, touch }。leave は、画面の外へ出たときと、2本指や中断で取りやめるとき。
 */
export class PointerInput {
  constructor(canvas, camera, { hover, press, drag, drop, tap, leave }) {
    this.canvas = canvas;
    this.camera = camera;
    this.ray = new THREE.Raycaster();
    this.active = new Map();
    this.multi = false;
    this.multiAt = -1e9; // 2本指を、さいごに はなした時刻

    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      this.active.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: false, at: e.timeStamp });
      if (this.active.size > 1 || (e.pointerType !== "mouse" && e.timeStamp - this.multiAt < AFTER_MULTI)) { this.multi = true; leave(); return; }
      this.multi = false;
      press(this.aim(e));
    });
    canvas.addEventListener("pointermove", (e) => {
      const a = this.active.get(e.pointerId);
      if (a && Math.hypot(e.clientX - a.x, e.clientY - a.y) > TAP_MOVE) a.moved = true;
      if (this.multi) return;
      if (a?.moved) drag(this.aim(e), at(e));
      else if (a || e.pointerType === "mouse") hover(this.aim(e));
    });
    canvas.addEventListener("pointerup", (e) => {
      const a = this.active.get(e.pointerId);
      this.active.delete(e.pointerId);
      if (this.multi) this.multiAt = e.timeStamp;
      if (!a || this.multi) return;
      if (!a.moved && e.pointerType !== "mouse" && e.timeStamp - a.at > LONG_PRESS) return leave();
      (a.moved ? drop : tap)(this.aim(e), at(e));
    });
    // 指をはなすと、少しおくれて「クリック」も来る。タップで問題が開くと、それが選択肢を押してしまうので、出さない。
    canvas.addEventListener("touchend", (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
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
