import * as THREE from "three";
import { DIRS, footprint, footprintCells, placementCenter, rotToRadians } from "../core/world/grid.js";
import { pickBubbles } from "./bubblePick.js";
import { BADGE_SIZE, createBadge, createCoinText } from "./bubbles.js";
import { COLORS, SOLID, canvasTexture, mat, setFaded } from "./materials.js";
import { Crowd, personLook } from "./people.js";
import { buildOutside } from "./outsideView.js";
import { RAIL } from "./proceduralParts.js";
import { ShapeBuilder } from "./shapeBuilder.js";
import { createTrain } from "./trainModel.js";

const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), V = new THREE.Vector3();
const EXTEND = 48; // マップの外へのばす線路の長さ
const POP_TIME = 0.55;
const POPUP_MAX = 8;
const WHITE = new THREE.Color("#ffffff"), ERASE = new THREE.Color("#ff2a1f");
const EULER = new THREE.Euler(0, 0, 0, "YXZ");

/** 1 つの形だけの部品を作る。 */
const shape = (draw) => {
  const b = new ShapeBuilder();
  draw(b);
  return b.build()[0].geometry;
};

/** 1マス分の四角い枠。width は線の太さ。 */
function frameGeometry(width) {
  const r = Math.SQRT2 / 2;
  return new THREE.RingGeometry((0.5 - width) * Math.SQRT2, r, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);
}

/** camera に写る位置なら、画面上の位置（画面の高さが 2）。写らなければ null。 */
function screenPoint(camera, { x, y, z }) {
  V.set(x, y, z).project(camera);
  return Math.abs(V.x) < 1 && Math.abs(V.y) < 1 && V.z < 1 ? { sx: V.x * camera.aspect, sy: V.y } : null;
}

/** 駅データとシミュレーションの状態を Three.js の表示に写す。状態は変更しない。 */
export class StationView {
  constructor(scene, map, library, sim, config, camera, world) {
    Object.assign(this, { scene, map, library, sim, config, camera, world });
    this.grid = map.grid;
    this.levels = new Map();
    for (const level of this.grid.levels) this.levels.set(level, this.group());
    this.verticals = this.group();
    this.actors = this.group();
    this.trains = new Map();
    this.people = new Map();
    this.crowd = new Crowd(this.actors, config.passenger.max);
    this.marked = new Set(); // 一括削除で赤くしているパーツの id
    this.gates = new Map();
    this.lifts = new Map();
    this.popups = [];
    this.bounces = new Map(); // 配置の id → はずみ始めてからの秒数
    this.rings = [];
    this.view = "all";
    this.eye = null;
    this.bubbleScale = 1;
    this.rebuild();
  }

  group() {
    const g = new THREE.Group();
    this.scene.add(g);
    return g;
  }

  // ---- 建物 ----

  rebuild() {
    for (const g of [...this.levels.values(), this.verticals]) {
      g.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        if (o.userData.own) o.geometry.dispose();
      });
      g.clear();
    }
    this.marked = new Set();
    this.pickables = [];
    this.gates.clear();
    this.lifts.clear();

    const batches = new Map(), flaps = [], lifts = [];
    for (const pl of this.map.placements.values()) {
      const part = this.map.part(pl);
      const vertical = part.behavior === "vertical";
      if (part.slot === "floor" && footprintCells(part, pl.x, pl.z, pl.rot).some((c) => this.map.isOpening(pl.floor, c.x, c.z))) continue;
      const key = `${vertical ? "v" : pl.floor}|${part.id}|${part.size[0]}`;
      if (!batches.has(key)) batches.set(key, { part, layer: vertical ? this.verticals : this.levels.get(pl.floor), list: [] });
      batches.get(key).list.push(pl);
      if (!this.library.fromGlb.has(part.id)) {
        if (part.gate === "ticket") flaps.push(pl);
        if (part.link === "elevator") lifts.push(pl);
      }
    }
    for (const b of batches.values()) this.addBatch(b);
    this.addFlaps(flaps);
    this.addLifts(lifts);
    this.addStructure();
    this.addLights();
    this.cabins = buildOutside(this.sim.outside, { ground: this.levels.get(0), deck: this.levels.get(1), tall: this.verticals });
    for (const c of this.cabins) c.y = 0;
    this.world.setArea(this.sim.progress.nextArea, this.sim.outside.rows, this.sim.outside);
    this.applyView();
  }

  matrixOf(part, pl, scale = 1) {
    const c = placementCenter(this.grid, part, pl);
    return M4.compose(V.set(c.x, c.y, c.z), QT.setFromAxisAngle(UP, rotToRadians(pl.rot)), S.setScalar(scale));
  }

  addBatch({ part, layer, list }) {
    const make = (geometry, material) => {
      const m = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((pl, i) => m.setMatrixAt(i, this.matrixOf(part, pl)));
      m.userData.pids = list.map((pl) => pl.id);
      for (let i = 0; i < list.length; i++) m.setColorAt(i, WHITE); // 一括削除で赤くするため
      layer.add(m);
      return m;
    };
    for (const { geometry, material } of this.library.pieces(part)) {
      const m = make(geometry, material);
      m.castShadow = part.slot !== "floor" && !material.transparent;
      m.receiveShadow = true;
      this.pickables.push(m);
    }
    if (part.slot === "edge") {
      // 細いてすりもタップしやすいように、見えない当たり判定を足す。
      this.edgeHit ??= new THREE.BoxGeometry(0.96, 1.1, 0.22).translate(0, 0.6, 0.4);
      const hit = make(this.edgeHit, SOLID);
      hit.visible = false;
      this.pickables.push(hit);
    }
  }

  /** 土台・柱・マップ外の線路。配置データにはなく、見た目のためだけに補う。 */
  addStructure() {
    const { grid, map } = this;
    const base = [], pillars = [];
    for (let z = 0; z < grid.depth; z++) for (let x = 0; x < grid.width; x++) {
      const c = grid.center(0, x, z);
      if (map.isFloor(0, x, z)) base.push([c.x, c.z, 0.8]);
      else if (map.isOpening(0, x, z)) base.push([c.x, c.z, 1]);
      for (const f of grid.levels) {
        if (f < 1 || !map.isFloor(f, x, z) || map.floorAt(f - 1, x, z) || map.objectAt(f - 1, x, z) || (f === 1 && this.sim.outside.paved.has(`${x},${z}`))) continue;
        const corner = (dx, dz) => !map.isFloor(f, x + dx, z) && !map.isFloor(f, x, z + dz);
        if (corner(-1, -1) || corner(1, -1) || corner(-1, 1) || corner(1, 1) || (x % 4 === 2 && z % 4 === 0)) pillars.push([f, c.x, c.z]);
      }
    }
    const H = this.config.floorHeight;
    this.geo ??= {
      base: shape((b) => b.box(mat("#aeb7bd"), 1, 1, 1)),
      pillar: shape((b) => b.box(mat("#d8d2c4"), 0.3, H + 0.8, 0.3)),
      rail: shape((b) => {
        b.box(mat(COLORS.ballast), EXTEND, 0.14, RAIL.width);
        for (let i = 0; i < EXTEND * 1.5; i++) b.box(mat(COLORS.sleeper), 0.26, 0.08, RAIL.sleeper, -EXTEND / 2 + 0.33 + i / 1.5, 0.14);
        for (const z of [-RAIL.gauge, RAIL.gauge]) b.box(mat("#d5dde3"), EXTEND, 0.1, 0.09, 0, 0.22, z);
      }),
    };
    this.addInstances(this.levels.get(0), this.geo.base, base, ([x, z, h]) => M4.makeScale(1, h, 1).setPosition(x, -1, z));
    for (const f of grid.levels) {
      this.addInstances(this.levels.get(f), this.geo.pillar, pillars.filter((p) => p[0] === f), ([, x, z]) => M4.makeTranslation(x, grid.floorY(f - 1) - 1, z), true);
      const ends = this.sim.trains.trains.filter((t) => t.f === f).flatMap((t) => [-grid.originX - EXTEND / 2, grid.width - grid.originX + EXTEND / 2].map((x) => [x, t.z]));
      this.addInstances(this.levels.get(f), this.geo.rail, ends, ([x, z]) => M4.makeTranslation(x, grid.floorY(f) - 1, grid.worldZ(z)));
    }
  }

  /** 同じ形を 1 回でまとめて描く。list が空なら何もしない。 */
  addInstances(layer, geometry, list, matrix, shadow = false) {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geometry, SOLID, list.length);
    list.forEach((o, i) => m.setMatrixAt(i, matrix(o)));
    m.receiveShadow = true;
    m.castShadow = shadow;
    layer.add(m);
    return m;
  }

  /**
   * ホーム灯と、夜に床を照らす光。どちらも見た目だけで、配置データにはない。
   * 光は本物の光源ではなく、床のマスの形に切った明るい絵を重ねる。光源を増やすと iPad で重くなるため。
   */
  addLights() {
    const { grid, map } = this;
    this.lampGeo ??= shape((b) => {
      b.cyl(mat(COLORS.steelDark), 0.045, 2.9, 0, 0, 0).box(mat(COLORS.steelDark), 0.1, 0.07, 0.75, 0, 2.86, 0.3);
      b.box(mat("#fff0c4", { glow: -1 }), 0.2, 0.09, 0.62, 0, 2.77, 0.34);
    });
    this.poolMaterial ??= new THREE.MeshBasicMaterial({
      map: canvasTexture(128, 128, (g) => {
        const r = g.createRadialGradient(64, 64, 0, 64, 64, 63);
        r.addColorStop(0, "rgb(255,196,112)"); r.addColorStop(0.45, "rgb(140,92,42)"); r.addColorStop(1, "rgb(0,0,0)");
        g.fillStyle = r; g.fillRect(0, 0, 128, 128);
      }),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    this.pools = [];
    for (const f of grid.levels) {
      const lamps = [], pools = [];
      for (const pl of map.placements.values()) {
        const part = map.part(pl);
        if (pl.floor !== f && part.link !== "elevator") continue;
        const c = placementCenter(grid, part, pl), { dx, dz } = DIRS[pl.rot];
        if (part.boarding && (dz ? pl.x : pl.z) % 5 === 2 && !map.objectAt(f, pl.x, pl.z) && map.isWalkable(f, pl.x, pl.z)) {
          lamps.push({ x: c.x - dx * 0.44, z: c.z - dz * 0.44, rot: pl.rot });
          pools.push({ x: c.x, z: c.z, r: 3.4 });
        } else if (part.gate) pools.push({ x: c.x, z: c.z, r: 3.2 });
        else if (part.behavior === "shop" || part.link === "elevator") {
          const [w, d] = footprint(part, pl.rot);
          pools.push({ x: c.x + dx * (w / 2 + 0.3), z: c.z + dz * (d / 2 + 0.3), r: part.link ? 2.6 : 2.3 });
        }
      }
      const layer = this.levels.get(f);
      this.addInstances(layer, this.lampGeo, lamps, (l) => M4.makeRotationY(rotToRadians(l.rot)).setPosition(l.x, grid.floorY(f), l.z));
      const geometry = this.poolGeometry(f, pools);
      if (!geometry) continue;
      const m = new THREE.Mesh(geometry, this.poolMaterial);
      m.userData = { own: true, noFade: true, level: f };
      m.renderOrder = 1;
      layer.add(m);
      this.pools.push(m);
    }
  }

  /** 光の円を、人の歩く床のマスだけに切りぬく。線路や空中にはみ出さない。 */
  poolGeometry(f, pools) {
    const { grid, map } = this, pos = [], uv = [], index = [];
    const y = grid.floorY(f) + 0.03;
    for (const { x, z, r } of pools) {
      const a = grid.cellAt(x - r, z - r), b = grid.cellAt(x + r, z + r);
      for (let cz = a.z; cz <= b.z; cz++) for (let cx = a.x; cx <= b.x; cx++) {
        if (!map.isFloor(f, cx, cz) || map.isOpening(f, cx, cz)) continue;
        const n = pos.length / 3, wx = grid.worldX(cx), wz = grid.worldZ(cz);
        for (const [dx, dz] of [[-0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0.5, -0.5]]) {
          pos.push(wx + dx, y, wz + dz);
          uv.push(0.5 + (wx + dx - x) / (2 * r), 0.5 + (wz + dz - z) / (2 * r));
        }
        index.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
    }
    if (!index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  }

  /** 改札の赤いバー。階ごとに 1 回で描く。 */
  addFlaps(list) {
    this.flapGeo ??= shape((b) => b.box(mat(COLORS.red), 0.29, 0.34, 0.05, 0.145, -0.17, 0));
    for (const f of this.grid.levels) {
      const here = list.filter((pl) => pl.floor === f);
      const mesh = this.addInstances(this.levels.get(f), this.flapGeo, here.flatMap((pl) => [pl, pl]), () => M4.identity());
      here.forEach((pl, i) => {
        const base = new THREE.Matrix4().copy(this.matrixOf(this.map.part(pl), pl));
        this.gates.set(pl.id, { mesh, i: i * 2, base, open: 0 });
        this.setFlaps(this.gates.get(pl.id));
      });
      mesh?.computeBoundingSphere();
    }
  }

  setFlaps({ mesh, i, base, open }) {
    [-1, 1].forEach((s, k) => {
      M4.makeRotationY((s > 0 ? Math.PI : 0) + s * open * 1.45).setPosition(s * 0.31, 0.62, 0);
      mesh.setMatrixAt(i + k, M4.premultiply(base));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** エレベーターのかごとドア。全部のエレベーターを、かご 1 回・ドア 1 回で描く。 */
  addLifts(list) {
    this.cabinGeo ??= shape((b) => {
      b.box(mat("#e9d9b8"), 1.7, 0.08, 1.7, 0, -0.06, -0.02).box(mat("#fff3cf", { glow: 0.6 }), 1.7, 0.08, 1.7, 0, 2.45, -0.02);
      b.box(mat("#dfe7ec"), 1.7, 2.4, 0.04, 0, 0, -0.84).bar(mat(COLORS.steelDark), 0.03, [-0.75, 0.9, -0.76], [0.75, 0.9, -0.76]);
    });
    this.doorGeo ??= shape((b) => b.box(mat("#dce4ea"), 0.51, 2.2, 0.05));
    const leaves = this.grid.levels.flatMap((f) => [-1, 1].map((s) => ({ f, s })));
    const cabins = this.addInstances(this.verticals, this.cabinGeo, list, () => M4.identity());
    const doors = this.addInstances(this.verticals, this.doorGeo, list.flatMap(() => leaves), () => M4.identity());
    for (const m of [cabins, doors]) if (m) m.frustumCulled = false; // かごが動くため
    list.forEach((pl, i) => {
      const base = new THREE.Matrix4().copy(this.matrixOf(this.map.part(pl), pl));
      base.elements[13] = 0; // 高さは、かごとドアの側で足す
      this.lifts.set(pl.id, { cabins, doors, i, leaves, base });
    });
  }

  setLift({ cabins, doors, i, leaves, base }, car) {
    cabins.setMatrixAt(i, M4.makeTranslation(0, car.y, 0).premultiply(base));
    leaves.forEach(({ f, s }, k) => {
      const open = car.phase === "open" && f === car.floor ? car.door : 0;
      doors.setMatrixAt(i * leaves.length + k, M4.makeTranslation(s * (0.26 + open * 0.44), this.grid.floorY(f), 0.9).premultiply(base));
    });
    cabins.instanceMatrix.needsUpdate = doors.instanceMatrix.needsUpdate = true;
  }

  /** 一括削除で消えるパーツを赤くする。空なら元の色に戻す。 */
  highlight(ids = new Set()) {
    if (!ids.size && !this.marked.size) return;
    for (const m of this.pickables) {
      let changed = false;
      m.userData.pids.forEach((id, i) => {
        if (ids.has(id) === this.marked.has(id)) return;
        m.setColorAt(i, ids.has(id) ? ERASE : WHITE);
        changed = true;
      });
      if (changed) m.instanceColor.needsUpdate = true;
    }
    this.marked = ids;
  }

  // ---- 階の切り替え ----

  /** view: "all" または階の level。下の階は半透明、上の階は非表示になる。 */
  setView(view) {
    this.view = view;
    this.applyView();
  }

  applyView() {
    for (const [level, g] of this.levels) {
      g.visible = this.view === "all" || level <= this.view;
      setFaded(g, this.view !== "all" && level < this.view);
    }
    for (const [t, v] of this.trains) this.applyTrainView(t, v);
  }

  applyTrainView(t, v) { setFaded(v.root, this.view !== "all" && t.f < this.view); }

  /** 消すモード用。見えていて編集できるパーツだけを返す。 */
  pick(raycaster) {
    const targets = this.pickables.filter((m) => m.parent === this.verticals || this.view === "all" || m.parent === this.levels.get(this.view));
    const hit = raycaster.intersectObjects(targets, false)[0];
    return hit ? this.map.placements.get(hit.object.userData.pids[hit.instanceId]) ?? null : null;
  }

  // ---- 毎フレーム ----

  update(dt, time) {
    this.updateTrains();
    this.updatePeople(dt, time);
    for (const [pid, g] of this.gates) {
      const busy = this.sim.passengers.gates.get(pid)?.busy;
      g.open += ((busy ? 1 : 0) - g.open) * Math.min(1, dt * 12);
      if (Math.abs((busy ? 1 : 0) - g.open) > 0.001) this.setFlaps(g);
    }
    for (const [pid, l] of this.lifts) {
      const car = this.sim.elevators.cars.get(pid);
      if (car) this.setLift(l, car);
    }
    this.updateCabins(dt);
    const { night } = this.world;
    for (const m of this.pools) m.visible = night > 0 && (this.view === "all" || m.userData.level === this.view);
    this.poolMaterial.opacity = night * 0.85;
    this.updatePopups(dt);
    this.updatePops(dt);
  }

  /** 街側のエレベーターのかご。乗っている人の高さに合わせる。だれもいなければ 1F へもどる。 */
  updateCabins(dt) {
    for (const c of this.cabins) {
      const rider = this.sim.passengers.list.find((p) => p.way && Math.abs(p.pos.x - c.x) < 0.7 && Math.abs(p.pos.z - c.z) < 0.7);
      const to = rider?.pos.y ?? 0;
      c.y += rider ? to - c.y : Math.max(-dt * 2, Math.min(dt * 2, to - c.y));
      c.mesh.setMatrixAt(c.i, M4.makeTranslation(0, c.y, 0).premultiply(c.base));
      c.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** 置けた瞬間の演出。パーツがぽんと弾み、置いた範囲のまわりに光の枠が広がる。 */
  pop(placed) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const pl of placed) {
      this.bounces.set(pl.id, 0);
      const [w, d] = footprint(this.map.part(pl), pl.rot);
      x0 = Math.min(x0, pl.x); x1 = Math.max(x1, pl.x + w);
      z0 = Math.min(z0, pl.z); z1 = Math.max(z1, pl.z + d);
    }
    if (placed.length) {
      const ring = new THREE.Mesh(this.ringGeo ??= frameGeometry(0.1), new THREE.MeshBasicMaterial({ color: "#fff36b", transparent: true, depthTest: false, depthWrite: false }));
      ring.renderOrder = 12;
      ring.position.set((x0 + x1) / 2 - this.grid.originX, this.grid.floorY(placed[0].floor) + 0.08, (z0 + z1) / 2 - this.grid.originZ);
      this.actors.add(ring);
      this.rings.push({ ring, w: x1 - x0, d: z1 - z0, t: 0 });
    }
  }

  updatePops(dt) {
    if (this.bounces.size) {
      for (const [id, t] of this.bounces) this.bounces.set(id, Math.min(t + dt, POP_TIME));
      for (const m of this.pickables) {
        m.userData.pids.forEach((id, i) => {
          const pl = this.bounces.has(id) && this.map.placements.get(id);
          if (!pl) return;
          const k = this.bounces.get(id) / POP_TIME;
          const scale = k === 1 ? 1 : 1 + Math.sin(k * Math.PI * 2.5) * (1 - k) * 0.35;
          m.setMatrixAt(i, this.matrixOf(this.map.part(pl), pl, scale));
          m.instanceMatrix.needsUpdate = true;
          m.boundingSphere = null;
        });
      }
      for (const [id, t] of this.bounces) if (t >= POP_TIME) this.bounces.delete(id);
    }
    this.rings = this.rings.filter((o) => {
      o.t += dt;
      const k = Math.min(1, o.t / 0.7);
      o.ring.scale.set(o.w + k * 0.7 * Math.min(o.w, 2), 1, o.d + k * 0.7 * Math.min(o.d, 2));
      o.ring.material.opacity = 1 - k;
      if (k < 1) return true;
      this.actors.remove(o.ring);
      o.ring.material.dispose();
      return false;
    });
  }

  updateTrains() {
    const live = new Set(this.sim.trains.trains);
    for (const [t, v] of this.trains) if (!live.has(t)) { this.actors.remove(v.root); this.trains.delete(t); }
    for (const t of live) {
      if (!this.trains.has(t)) {
        const v = createTrain(this.config.train);
        this.actors.add(v.root);
        this.trains.set(t, v);
        this.applyTrainView(t, v);
      }
      const v = this.trains.get(t);
      v.root.visible = t.phase !== "away" && (this.view === "all" || t.f <= this.view);
      v.root.position.set(t.x, this.grid.floorY(t.f), this.grid.worldZ(t.z));
      v.setDoors(t.doorOpen, new Set(t.doors.map((d) => d.side)));
    }
  }

  /** 階段の途中の人は、上下どちらの階の表示でも見える。 */
  isShown(y) {
    if (this.view === "all") return true;
    const y0 = this.grid.floorY(this.view);
    return y > y0 - 3 && y < y0 + 3;
  }

  updatePeople(dt, time) {
    const live = new Set();
    this.crowd.begin();
    for (const p of this.sim.passengers.list) {
      live.add(p.id);
      let v = this.people.get(p.id);
      if (!v) {
        v = { look: personLook(p.type, p.look), bubble: null, kind: null, happy: 0, p };
        this.people.set(p.id, v);
      }
      const e = this.eye?.pos; // 目線カメラのすぐ前の人は、画面をふさぐので隠す
      const shown = this.isShown(p.pos.y) && !(e && Math.hypot(p.pos.x - e.x, p.pos.y - e.y, p.pos.z - e.z) < 0.9);
      const swing = p.moving && p.type !== "wheel" ? Math.sin(time * 9 + p.id) : 0;
      if (shown) {
        V.set(p.pos.x, p.pos.y + Math.abs(swing) * 0.05, p.pos.z);
        this.crowd.add(v.look, M4.compose(V, QT.setFromEuler(EULER.set(0, p.heading, swing * 0.07)), S.setScalar(Math.max(0.01, p.scale))));
      }

      v.happy = Math.max(0, v.happy - dt);
      // 「❗」は、ほかの階を見ているときも出す。見のがさないように。
      v.want = p.quest && p !== this.eye ? "quest" : shown ? (v.happy > 0 ? "thanks" : p.bubble) : null;
    }
    this.crowd.end();
    for (const [id, v] of this.people) {
      if (live.has(id)) continue;
      if (v.bubble) this.actors.remove(v.bubble);
      this.people.delete(id);
    }
    this.updateBadges();
  }

  /** お悩みのバッジ。駅をかくさないよう、画面に出す数をしぼる。 */
  updateBadges() {
    const list = [];
    for (const [id, v] of this.people) {
      const at = v.want && screenPoint(this.camera, v.p.pos);
      if (at) list.push({ id, kind: v.want, on: !!v.bubble, ...at });
    }
    const size = (BADGE_SIZE * this.bubbleScale) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const picked = pickBubbles(list, { size });
    for (const [id, v] of this.people) {
      const kind = picked.has(id) ? v.want : null;
      if (kind !== v.kind) {
        if (v.bubble) this.actors.remove(v.bubble);
        v.bubble = kind ? createBadge(kind, this.bubbleScale) : null;
        if (v.bubble) this.actors.add(v.bubble);
        v.kind = kind;
      }
      if (v.bubble) v.bubble.position.set(v.p.pos.x, v.p.pos.y + 1.7, v.p.pos.z);
    }
  }

  /** 画面の (x, y) の近くに出ている「❗」のお客さん。指で押しやすいよう、少し広めに見る。 */
  questAt(x, y) {
    let best = null, near = Infinity;
    for (const v of this.people.values()) {
      if (v.kind !== "quest" || !v.p.quest) continue;
      V.copy(v.bubble.position).project(this.camera);
      if (V.z > 1) continue;
      // スプライトの原点は下のはしなので、半分だけ上がまん中になる。
      const size = (v.bubble.scale.y / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / 2) * innerHeight;
      const d = Math.hypot(((V.x + 1) / 2) * innerWidth - x, ((1 - V.y) / 2) * innerHeight - size / 2 - y);
      if (d < Math.max(30, size * 0.65) && d < near) { near = d; best = v.p; }
    }
    return best;
  }

  showThanks(p) {
    const v = this.people.get(p.id);
    if (v) v.happy = 2.2;
  }

  popup(text, pos) {
    if (!this.isShown(pos.y) || this.popups.length >= POPUP_MAX) return;
    const s = createCoinText(text, this.bubbleScale);
    s.position.set(pos.x, pos.y + 1.9, pos.z);
    s.material = s.material.clone(); // 1 つずつ薄くするため
    this.actors.add(s);
    this.popups.push({ s, t: 0 });
  }

  updatePopups(dt) {
    this.popups = this.popups.filter((o) => {
      o.t += dt;
      o.s.position.y += dt * 1.1;
      o.s.material.opacity = Math.min(1, (1.3 - o.t) * 2);
      if (o.t < 1.3) return true;
      this.actors.remove(o.s);
      o.s.material.dispose();
      return false;
    });
  }
}

const ARROW_LENGTH = 1.15;
/** 正面（+Z）を指す、白いふちどりの太い矢印。根もとが原点。濃い色と白を、1つの形にまとめる。 */
function arrowGeometry() {
  const outline = (g) => [[-0.15 - g, -g], [0.15 + g, -g], [0.15 + g, 0.55 - g], [0.42 + g * 2, 0.55 - g], [0, ARROW_LENGTH + g * 1.6], [-0.42 - g * 2, 0.55 - g], [-0.15 - g, 0.55 - g]];
  const pos = [], color = [], c = new THREE.Color();
  for (const [grow, hex] of [[0.08, "#ffffff"], [0, "#ff6a00"]]) {
    const pts = outline(grow).map(([x, z]) => new THREE.Vector2(x, z));
    c.set(hex);
    for (const tri of THREE.ShapeUtils.triangulateShape(pts, [])) for (const i of tri) { pos.push(pts[i].x, 0, pts[i].y); color.push(c.r, c.g, c.b); }
  }
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)).setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
}

const GOOD = new THREE.Color("#2dff8a"), BAD = new THREE.Color("#ff3b30"), KEEP = new THREE.Color("#4ab4ff"), EMPTY = new THREE.Color("#ffffff");

/** 置く前の半透明プレビュー。足元の光る枠は、緑が置けるマス、赤が置けないマス・消えるマス、青が守られるマス。 */
export class PlacementPreview {
  constructor(scene, map, library, maxArea) {
    Object.assign(this, { map, library });
    this.root = new THREE.Group();
    this.root.visible = false;
    // 広い範囲でも描画回数が増えないよう、マスの枠は 1 回でまとめて描く。
    const plates = (geometry, order) => {
      const material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.InstancedMesh(geometry, material, maxArea.width * maxArea.depth);
      m.renderOrder = order;
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    };
    this.fill = plates(new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2), 10);
    this.edge = plates(frameGeometry(0.1), 11);
    // 正面（お客さんが立つ側、ホームの はし なら点字ブロックの側）を指す矢印。一括配置では、置けるマスの数だけ 1 回で描く。
    this.arrow = new THREE.InstancedMesh(arrowGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, fog: false }), maxArea.width * maxArea.depth);
    this.arrow.renderOrder = 12;
    this.arrow.frustumCulled = false;
    this.arrows = []; // { x, y, z, rot, from, scale }。from は中心から根もとまで
    this.models = new THREE.Group();
    this.ghosts = new THREE.Group();
    this.ghostSets = new Map();
    this.root.add(this.models, this.ghosts, this.arrow);
    scene.add(this.root);
    this.key = null;
  }

  /** 枠の高さ。線路だけは下がった位置に出す。 */
  plateY(part, level) { return this.map.grid.floorY(level) + (part.behavior === "rail" ? part.yOffset + 0.3 : 0.04); }

  setArrows(list) {
    this.arrows = list;
    this.arrow.count = list.length;
    this.arrow.visible = list.length > 0;
    this.moveArrows(0);
  }

  /** 矢印を前後にゆらす。k は 0〜1。 */
  moveArrows(k) {
    this.arrows.forEach(({ x, y, z, rot, from, scale }, i) => {
      const { dx, dz } = DIRS[rot], d = from + k * 0.18 * scale;
      this.arrow.setMatrixAt(i, M4.compose(V.set(x + dx * d, y, z + dz * d), QT.setFromAxisAngle(UP, rotToRadians(rot)), S.setScalar(scale)));
    });
    this.arrow.instanceMatrix.needsUpdate = true;
  }

  setPlates(cells, y) {
    const { grid } = this.map;
    for (const m of [this.fill, this.edge]) {
      m.count = cells.length;
      for (let i = 0; i < m.count; i++) {
        m.setMatrixAt(i, M4.makeTranslation(grid.worldX(cells[i].x), y, grid.worldZ(cells[i].z)));
        m.setColorAt(i, cells[i].color ?? (cells[i].ok ? GOOD : BAD));
      }
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /**
   * 1 個分。pl は左上のマス、plan は Builder の計画。level は見ている階で、足元の枠はそこに出す。
   * 短くなる線路は、実際に置かれる部分だけの形を見せる。
   */
  show(part, pl, plan, level = pl.floor) {
    const { grid, catalog } = this.map;
    const c = placementCenter(grid, part, pl);
    const pieces = plan.items[0]?.len
      ? plan.items.map((s) => ({ part: catalog.sized(part.id, s.len), at: { ...pl, x: s.x, z: s.z } }))
      : [{ part, at: pl }];
    const key = pieces.map((p) => `${p.part.id}@${p.part.size[0]}`).join(",");
    if (this.key !== key) {
      this.models.clear();
      for (const p of pieces) {
        const model = this.library.model(p.part);
        setFaded(model, true, 0.65);
        this.models.add(model);
      }
      this.key = key;
    }
    pieces.forEach((p, i) => {
      const at = placementCenter(grid, p.part, p.at);
      this.models.children[i].position.set(at.x, at.y, at.z);
      this.models.children[i].rotation.y = rotToRadians(pl.rot);
    });
    this.models.visible = true;
    this.ghosts.visible = false;

    const y = this.plateY(part, level);
    this.setPlates(plan.cells, y);
    // 1マスの床は足もとから、物は正面のふちから矢印を出す。
    this.setArrows(part.facing === "front" ? [{ x: c.x, y: y + 0.02, z: c.z, rot: pl.rot, from: part.slot === "object" ? part.size[1] / 2 + 0.05 : -0.1, scale: 1.25 }] : []);
    this.root.visible = true;
  }

  /** ドラッグで選んだ範囲。置けるマスには、半透明の形も出す。 */
  showStroke(part, plan, level) {
    this.setPlates(plan.cells, this.plateY(part, level));
    const unit = part.behavior === "rail" ? this.map.catalog.sized(part.id, 1) : part;
    if (!this.ghostSets.has(part.id)) {
      const set = new THREE.Group();
      for (const { geometry, material } of this.library.pieces(unit)) {
        const m = new THREE.InstancedMesh(geometry, material, this.fill.instanceMatrix.count);
        m.frustumCulled = false;
        set.add(m);
      }
      setFaded(set, true, 0.65);
      this.ghosts.add(set);
      this.ghostSets.set(part.id, set);
    }
    const good = plan.units;
    for (const [id, set] of this.ghostSets) {
      set.visible = id === part.id;
      if (!set.visible) continue;
      for (const m of set.children) {
        m.count = good.length;
        good.forEach(({ x, z, rot = plan.rot }, i) => {
          const c = placementCenter(this.map.grid, unit, { x, z, rot, floor: plan.floor });
          m.setMatrixAt(i, M4.makeRotationY(rotToRadians(rot)).setPosition(c.x, c.y, c.z));
        });
        m.instanceMatrix.needsUpdate = true;
      }
    }
    const y = this.plateY(part, level) + 0.02;
    this.setArrows(part.facing === "front" ? good.map(({ x, z, rot = plan.rot }) => ({ x: this.map.grid.worldX(x), y, z: this.map.grid.worldZ(z), rot, from: -0.35, scale: 0.6 })) : []);
    this.ghosts.visible = true;
    this.models.visible = false;
    this.root.visible = true;
  }

  /** 一括削除の範囲。消えるものがあるマスは赤、守られる線路は青、何もないマスは白。パーツ自体は StationView が赤くする。 */
  showErase(plan) {
    const { map } = this;
    const mark = new Map();
    const paint = (list, color) => {
      for (const pl of list) for (const c of footprintCells(map.part(pl), pl.x, pl.z, pl.rot)) mark.set(`${c.x},${c.z}`, { ...c, color });
    };
    for (const c of plan.cells) mark.set(`${c.x},${c.z}`, { ...c, color: EMPTY });
    paint(plan.targets, BAD);
    paint(plan.kept, KEEP);
    this.setPlates([...mark.values()], map.grid.floorY(plan.floor) + 0.04);
    this.models.visible = this.ghosts.visible = this.arrow.visible = false;
    this.root.visible = true;
  }

  /** 消すモードで、選んでいるパーツの足元を赤くする。 */
  mark(part, pl) {
    this.setPlates(footprintCells(part, pl.x, pl.z, pl.rot), this.plateY(part, pl.floor));
    this.models.visible = this.ghosts.visible = this.arrow.visible = false;
    this.root.visible = true;
  }

  /** 足元の枠をゆっくり光らせる。 */
  update(time) {
    const k = 0.5 + 0.5 * Math.sin(time * 5);
    this.fill.material.opacity = 0.22 + k * 0.22;
    this.edge.material.opacity = 0.65 + k * 0.35;
    if (this.root.visible && this.arrow.visible) this.moveArrows(k);
  }

  hide() { this.root.visible = false; }
}
