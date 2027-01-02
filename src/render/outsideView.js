import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rotToRadians } from "../core/world/grid.js";
import { drawCast } from "./cast.js";
import { wheelchairMat } from "./proceduralParts.js";
import { COLORS as C, SOLID, mat, textureMat } from "./materials.js";
import { ShapeBuilder } from "./shapeBuilder.js";

// 駅と街のつなぎ目の見た目。場所は core/world/outside.js が決める。
// 部品はどれも「底面中心が原点、正面（街側）が +Z」で作り、場所へ運ぶ。GLB に差し替えるときも同じ約束（CONTEXT.md の外界接続ソケット規格）。

const deckMat = () => textureMat("deck", 64, 64, (g) => {
  g.fillStyle = "#b7aa98"; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? "#dccfbb" : "#d4c6b1"; g.fillRect(1, i * 16 + 1, 62, 14); }
});

// ---- 部品（底面中心が原点、正面が +Z） ----

/** 外階段。幅 2m、長さ run、高さ H。奥（-Z）が上で、手前（+Z）におりる。 */
function outerStairs(b, H, run) {
  const n = 16, step = run / n, rise = H / n, half = run / 2;
  for (let i = 0; i < n; i++) {
    const top = (i + 1) * rise, h = Math.min(top + 0.02, 0.55), z = half - (i + 0.5) * step;
    b.box(mat(i % 2 ? "#e6dccb" : "#dbcfbc"), 1.84, h, step, 0, top - h, z);
    b.box(mat("#d99a52"), 1.84, 0.012, 0.06, 0, top, z + step / 2 - 0.03);
  }
  const len = Math.hypot(run, H), tilt = Math.atan2(H, run);
  for (const x of [-0.95, 0.95]) {
    b.add(mat("#f6f1e6"), new THREE.BoxGeometry(0.1, 0.42, len), x, H / 2 - 0.02, 0, tilt);
    b.bar(mat(C.wood), 0.05, [x, 1.0, half], [x, H + 1, -half], 6).bar(mat(C.steel), 0.025, [x, 0.6, half], [x, H + 0.6, -half], 5);
    b.bar(mat("#ffe9b0", { glow: -1 }), 0.028, [x * 0.985, 0.93, half], [x * 0.985, H + 0.93, -half]);
    for (let i = 0; i <= 6; i++) { const t = i / 6; b.cyl(mat(C.steel), 0.035, 1.0, x, H * t, half - run * t, 8); }
  }
  // 柱は地面（-1m）まで。歩道の上に立つときは、下が歩道にかくれる。
  const z = -run * 0.08, top = ((half - z) / run) * H - 0.3;
  for (const x of [-0.7, 0.7]) b.box(mat("#d8d2c4"), 0.22, top + 1, 0.22, x, -1, z);
}

/** 街側のエレベーターの塔。上の階の入口は -Z、1F の出口は +Z。かごは別に描く。 */
function outerLift(b, H, size) {
  const s = size / 2 - 0.12, top = H + 2.9, glass = mat(C.glass, { opacity: 0.32 });
  b.box(mat("#b9b2a6"), size - 0.1, 1, size - 0.1, 0, -1, 0);
  for (const x of [-s, s]) for (const z of [-s, s]) b.box(mat(C.green), 0.14, top, 0.14, x, 0, z);
  b.box(mat("#f6f1e6"), size + 0.1, 0.2, size + 0.1, 0, top, 0).box(mat("#fff3cf", { glow: 0.5 }), size - 0.5, 0.04, size - 0.5, 0, top - 0.05, 0);
  for (const x of [-s, s]) b.box(glass, 0.03, top, s * 2, x, 0, 0);
  b.box(glass, s * 2, top - 2.5, 0.03, 0, 2.5, s).box(glass, s * 2, H - 0.3, 0.03, 0, 0, -s);
  for (const [y, z, ry] of [[0, s, 0], [H, -s, Math.PI]]) {
    b.box(mat("#f6f1e6"), s * 2, 0.55, 0.12, 0, y + 2.15, z);
    b.panel(wheelchairMat(), 0.5, 0.5, 0, y + 2.42, z + Math.sign(z) * 0.07, ry);
  }
  b.box(mat(C.steelDark), s * 2, 0.1, 0.16, 0, H - 0.1, -s);
}

/** 1F の出入口の前の ひさし（2×2m）。奥（-Z）が出入口。 */
function canopy(b) {
  b.box(mat("#b9684a"), 2.5, 0.12, 2.1, 0, 3.08, 0.02).box(mat("#f6f1e6"), 2.3, 0.1, 1.95, 0, 2.99, 0.02);
  b.box(mat("#fff3cf", { glow: -1 }), 1.5, 0.04, 0.3, 0, 2.95, 0);
  for (const x of [-1.02, 1.02]) b.box(mat(C.green), 0.12, 2.99, 0.12, x, 0, 0.88);
}

function cabin(b) {
  b.box(mat("#e9d9b8"), 1.5, 0.08, 1.5, 0, -0.06, 0);
  for (const x of [-0.72, 0.72]) b.bar(mat(C.steelDark), 0.03, [x, 0.9, -0.6], [x, 0.9, 0.6]).box(mat("#d9d3c6"), 0.04, 0.95, 1.5, x, 0, 0);
}

/** 部品を組み立てて、材質ごとに 1 つの形にまとめる。 */
class Kit {
  constructor() { this.groups = new Map(); }

  put(draw, { x, y, z }, rot = 0) {
    const b = new ShapeBuilder(), m = new THREE.Matrix4().makeRotationY(rotToRadians(rot)).setPosition(x, y, z);
    draw(b);
    for (const { geometry, material } of b.build()) {
      if (!this.groups.has(material)) this.groups.set(material, []);
      this.groups.get(material).push(geometry.applyMatrix4(m));
    }
  }

  addTo(layer) {
    for (const [material, list] of this.groups) {
      const m = new THREE.Mesh(mergeGeometries(list), material);
      m.userData.own = true;
      m.castShadow = !material.transparent;
      m.receiveShadow = true;
      layer.add(m);
      for (const g of list) g.dispose();
    }
  }
}

/**
 * デッキ・外階段・エレベーター・1F の出入口のひさしを作る（地面は groundView.js）。ground / deck / tall は、それぞれを入れる表示の層。
 * people は、1F に立つ登場人物 { id, x, y, z, ry }（stationView.js の castSpots）。
 * エレベーターのかごの一覧（{ x, z, y, mesh, i }）を返す。
 */
export function buildOutside(outside, { ground, deck, tall }, people = []) {
  const { grid, cfg } = outside, H = grid.floorHeight;
  const low = new Kit(), high = new Kit(), down = new Kit();

  if (outside.deck.size) {
    high.put((b) => {
      for (const { f, x, z } of outside.deck.values()) {
        const X = grid.worldX(x), Z = grid.worldZ(z), y = grid.floorY(f);
        b.box(mat("#cfc6b6"), 1, 0.3, 1, X, y - 0.31, Z).add(deckMat(), new THREE.PlaneGeometry(1, 1), X, y + 0.002, Z, -Math.PI / 2);
      }
      for (const { f, x, z } of outside.pillars()) {
        const foot = grid.inBounds(x, z) ? -1 : 0, top = grid.floorY(f) - 0.3;
        b.box(mat("#d8d2c4"), 0.3, top - foot, 0.3, grid.worldX(x), foot, grid.worldZ(z));
      }
    }, { x: 0, y: 0, z: 0 });
    for (const { f, x, z, dir } of outside.railings()) {
      high.put((b) => {
        b.box(mat("#f6f1e6"), 1, 0.46, 0.08, 0, -0.34, 0.47);
        b.box(mat(C.steelDark), 0.07, 1.0, 0.07, -0.46, 0, 0.45).box(mat(C.wood), 1, 0.07, 0.11, 0, 0.99, 0.45);
        b.box(mat(C.glass, { opacity: 0.32 }), 0.9, 0.74, 0.025, 0.03, 0.14, 0.45);
        b.box(mat("#ffe9b0", { glow: -1 }), 0.96, 0.04, 0.04, 0, 0.94, 0.45);
      }, { x: grid.worldX(x), y: grid.floorY(f), z: grid.worldZ(z) }, dir);
    }
  }
  const lifts = [];
  for (const d of outside.descents) {
    const at = outside.centerOf(d.rect);
    if (d.kind === "stairs") down.put((b) => outerStairs(b, H * d.f, cfg.stairsRun), at, d.dir);
    else { down.put((b) => outerLift(b, H * d.f, cfg.liftSize), at, d.dir); lifts.push({ ...at, rot: d.dir }); }
  }
  for (const a of outside.approaches.values()) {
    if (a.kind !== "ground") continue;
    low.put(canopy, outside.centerOf(a.start), a.dir);
  }
  for (const p of people) low.put((b) => drawCast(b, p.id, p), { x: 0, y: 0, z: 0 });
  low.addTo(ground);
  high.addTo(deck);
  down.addTo(tall);
  if (!lifts.length) return [];
  const b = new ShapeBuilder();
  cabin(b);
  const mesh = new THREE.InstancedMesh(b.build()[0].geometry, SOLID, lifts.length);
  mesh.userData.own = true;
  mesh.frustumCulled = false; // かごが動くため
  tall.add(mesh);
  return lifts.map((l, i) => ({ ...l, mesh, i, base: new THREE.Matrix4().makeRotationY(rotToRadians(l.rot)).setPosition(l.x, 0, l.z) }));
}
