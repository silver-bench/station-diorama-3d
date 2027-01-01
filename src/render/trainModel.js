import * as THREE from "three";
import { mat, textureMat } from "./materials.js";
import { RAIL } from "./proceduralParts.js";
import { ShapeBuilder } from "./shapeBuilder.js";

// 車体の幅は、幅3マスの線路いっぱい。ドアの厚みを足しても、ホームとの間に すき間が残る。
const W = 2.8, BOTTOM = 0.06, HEIGHT = 2.75, DOOR_W = 1.1, DOOR_H = 2.0;

/** 車両のずれ dx を足しながら積む。全車両を 1 つの形にまとめるため。 */
class CarBuilder extends ShapeBuilder {
  dx = 0;
  add(m, geometry, x = 0, ...rest) { return super.add(m, geometry, x + this.dx, ...rest); }
}

const M = new THREE.Matrix4();
let shape = null; // 形はどの電車も同じなので、1 回だけ作る

/** 2 両編成のデフォルメ車両。原点は編成の中心、Y = 0 がホームの床面。車体とドアの 2 回で描く。 */
export function createTrain(config) {
  shape ??= buildTrain(config);
  const root = new THREE.Group();
  const body = new THREE.Mesh(...shape.body);
  const doors = new THREE.InstancedMesh(...shape.door, shape.leaves.length);
  for (const m of [body, doors]) m.castShadow = m.receiveShadow = true;
  root.add(body, doors);
  let last = null;
  const setDoors = (open, sides) => {
    const key = `${open}|${[...sides]}`;
    if (key === last) return;
    last = key;
    shape.leaves.forEach(({ x, y, z, side, h }, i) => doors.setMatrixAt(i, M.makeTranslation(x + (sides.has(side) ? h * open * DOOR_W * 0.46 : 0), y, z)));
    doors.instanceMatrix.needsUpdate = true;
  };
  setDoors(0, new Set());
  return { root, setDoors };
}

function buildTrain({ cars, carLength, doorOffsets }) {
  const b = new CarBuilder();
  const leaves = [];
  const silver = mat("#e3e9ed"), dark = mat("#38434d"), window_ = mat("#7fc4e8", { glow: 0.25 });
  const total = cars * carLength;

  for (let i = 0; i < cars; i++) {
    b.dx = -total / 2 + carLength * (i + 0.5);
    const L = carLength - 0.16;
    b.box(silver, L, HEIGHT, W, 0, BOTTOM, 0);
    b.box(mat("#b9c4cc"), L - 0.2, 0.16, W - 0.36, 0, BOTTOM + HEIGHT, 0);
    b.box(mat("#9fadb7"), 2.2, 0.24, 1.5, 0, BOTTOM + HEIGHT + 0.12, 0);
    b.box(dark, L - 1, 0.34, 1.9, 0, -0.32, 0);
    for (const x of [-L / 2 + 1.1, L / 2 - 1.1]) for (const dx of [-0.45, 0.45]) for (const z of [-RAIL.gauge, RAIL.gauge]) {
      b.add(mat("#59656f"), new THREE.CylinderGeometry(0.26, 0.26, 0.14, 16), x + dx, -0.42, z, Math.PI / 2);
    }
    for (const s of [-1, 1]) {
      const z = s * (W / 2 + 0.005);
      b.box(mat("#ff8a1f"), L, 0.14, 0.02, 0, 0.72, z).box(mat("#1f9d61"), L, 0.14, 0.02, 0, 0.58, z);
      b.box(mat("#1f9d61"), L, 0.14, 0.02, 0, 2.52, z);
      for (const x of [-carLength / 2 + 0.75, 0, carLength / 2 - 0.75]) b.box(window_, x ? 0.72 : 2.3, 0.86, 0.03, x, 1.16, z);
      for (const off of doorOffsets) {
        b.box(mat("#fff1c9", { glow: 0.5 }), DOOR_W, DOOR_H, 0.03, off, BOTTOM + 0.02, z);
        b.box(dark, DOOR_W + 0.1, 0.06, 0.09, off, BOTTOM + DOOR_H + 0.02, z);
      }
    }
    for (const end of [-1, 1]) {
      const outer = (i === 0 && end < 0) || (i === cars - 1 && end > 0);
      const x = end * (L / 2 + 0.01);
      if (!outer) { b.box(dark, 0.2, 2.2, 1.3, x, BOTTOM + 0.05, 0); continue; }
      b.box(mat("#1f9d61"), 0.05, 0.75, W - 0.06, x, BOTTOM + 0.1, 0).box(mat("#ff8a1f"), 0.055, 0.12, W - 0.06, x, 0.9, 0);
      b.box(mat("#25465c", { glow: 0.15 }), 0.05, 1.05, W - 0.3, x, 1.2, 0);
      const lamp = end > 0 ? mat("#fff8d6", { glow: 1 }) : mat("#ff4538", { glow: 0.8 });
      for (const z of [-0.98, 0.98]) b.box(lamp, 0.09, 0.2, 0.36, x, 0.5, z);
      if (end > 0) {
        const sign = textureMat("dest", 256, 64, (g) => {
          g.fillStyle = "#1d2a33"; g.fillRect(0, 0, 256, 64);
          g.fillStyle = "#ffb43a"; g.font = "bold 42px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("うつのみや", 128, 34);
        }, 0.8);
        b.panel(sign, 1.4, 0.35, x + 0.03, 2.5, 0, Math.PI / 2);
      }
    }
    for (const side of [-1, 1]) for (const off of doorOffsets) for (const h of [-1, 1]) {
      leaves.push({ side, h, x: b.dx + off + (h * DOOR_W) / 4, y: BOTTOM + 0.02, z: side * (W / 2 + 0.045) });
    }
  }
  const d = new ShapeBuilder();
  d.box(mat("#cdd6dc"), DOOR_W / 2 - 0.01, DOOR_H, 0.05).box(window_, 0.32, 0.78, 0.06, 0, 1.02, 0);
  const one = ([{ geometry, material }]) => [geometry, material];
  return { body: one(b.build()), door: one(d.build()), leaves };
}
