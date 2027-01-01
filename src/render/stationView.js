import * as THREE from "three";
import { footprint, footprintCells, placementCenter, rotToRadians } from "../core/world/grid.js";
import { pickBubbles } from "./bubblePick.js";
import { BADGE_SIZE, createBadge, createCoinText } from "./bubbles.js";
import { COLORS, mat, setFaded } from "./materials.js";
import { createPersonMesh } from "./people.js";
import { ShapeBuilder, toGroup } from "./shapeBuilder.js";
import { createTrain } from "./trainModel.js";

const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), V = new THREE.Vector3();
const EXTEND = 48; // マップの外へのばす線路の長さ
const POP_TIME = 0.55;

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
  constructor(scene, map, library, sim, config, camera) {
    Object.assign(this, { scene, map, library, sim, config, camera });
    this.grid = map.grid;
    this.levels = new Map();
    for (const level of this.grid.levels) this.levels.set(level, this.group());
    this.verticals = this.group();
    this.actors = this.group();
    this.trains = new Map();
    this.people = new Map();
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
      g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      g.clear();
    }
    this.pickables = [];
    this.gates.clear();
    this.lifts.clear();

    const batches = new Map();
    for (const pl of this.map.placements.values()) {
      const part = this.map.part(pl);
      const vertical = part.behavior === "vertical";
      if (part.slot === "floor" && footprintCells(part, pl.x, pl.z, pl.rot).some((c) => this.map.isOpening(pl.floor, c.x, c.z))) continue;
      const key = `${vertical ? "v" : pl.floor}|${part.id}|${part.size[0]}`;
      if (!batches.has(key)) batches.set(key, { part, layer: vertical ? this.verticals : this.levels.get(pl.floor), list: [] });
      batches.get(key).list.push(pl);
      if (!this.library.fromGlb.has(part.id)) {
        if (part.gate === "ticket") this.addFlaps(part, pl);
        if (part.link === "elevator") this.addLift(part, pl);
      }
    }
    for (const b of batches.values()) this.addBatch(b);
    this.addStructure();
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
      const hit = make(this.edgeHit, mat("#ffffff"));
      hit.visible = false;
      this.pickables.push(hit);
    }
  }

  /** 土台・柱・マップ外の線路。配置データにはなく、見た目のためだけに補う。 */
  addStructure() {
    const { grid, map } = this;
    const base = [], bare = [], pillars = [];
    for (let z = 0; z < grid.depth; z++) for (let x = 0; x < grid.width; x++) {
      const c = grid.center(0, x, z);
      if (map.isFloor(0, x, z)) base.push([c.x, -1, c.z]);
      else if (map.isOpening(0, x, z)) bare.push([c.x, -1, c.z]);
      for (const f of grid.levels) {
        if (f < 1 || !map.isFloor(f, x, z) || map.floorAt(f - 1, x, z) || map.objectAt(f - 1, x, z)) continue;
        const corner = (dx, dz) => !map.isFloor(f, x + dx, z) && !map.isFloor(f, x, z + dz);
        if (corner(-1, -1) || corner(1, -1) || corner(-1, 1) || corner(1, 1) || (x % 4 === 2 && z % 4 === 0)) pillars.push([f, c.x, grid.floorY(f - 1) - 1, c.z]);
      }
    }
    const put = (layer, geo, material, list, shadow) => {
      if (!list.length) return;
      const m = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach((p, i) => m.setMatrixAt(i, M4.makeTranslation(...p)));
      m.receiveShadow = true;
      m.castShadow = shadow;
      layer.add(m);
    };
    const H = this.config.floorHeight;
    this.geo ??= {
      base: new THREE.BoxGeometry(1, 0.8, 1).translate(0, 0.4, 0),
      bare: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      pillar: new THREE.BoxGeometry(0.3, H + 0.8, 0.3).translate(0, (H + 0.8) / 2, 0),
    };
    const ground = this.levels.get(0);
    put(ground, this.geo.base, mat("#aeb7bd"), base, false);
    put(ground, this.geo.bare, mat("#aeb7bd"), bare, false);
    for (const f of grid.levels) put(this.levels.get(f), this.geo.pillar, mat("#d8d2c4"), pillars.filter((p) => p[0] === f).map((p) => p.slice(1)), true);

    if (!this.outerRail) {
      const b = new ShapeBuilder();
      b.box(mat(COLORS.ballast), EXTEND, 0.14, 1.15);
      for (let i = 0; i < EXTEND * 1.5; i++) b.box(mat(COLORS.sleeper), 0.24, 0.08, 0.92, -EXTEND / 2 + 0.33 + i / 1.5, 0.14);
      for (const z of [-0.3, 0.3]) b.box(mat("#d5dde3"), EXTEND, 0.1, 0.07, 0, 0.22, z);
      this.outerRail = b.build();
    }
    for (const t of this.sim.trains.trains) for (const s of [-1, 1]) {
      const g = toGroup(this.outerRail);
      g.position.set(s * (grid.width / 2 + EXTEND / 2), grid.floorY(t.f) - 1, grid.worldZ(t.z));
      this.levels.get(t.f).add(g);
    }
  }

  addFlaps(part, pl) {
    const g = new THREE.Group();
    const c = placementCenter(this.grid, part, pl);
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = rotToRadians(pl.rot);
    this.flapGeo ??= new THREE.BoxGeometry(0.29, 0.34, 0.05).translate(0.145, 0, 0);
    const flaps = [-1, 1].map((s) => {
      const f = new THREE.Mesh(this.flapGeo, mat(COLORS.red));
      f.position.set(s * 0.31, 0.62, 0);
      f.userData.s = s;
      g.add(f);
      return f;
    });
    this.levels.get(pl.floor).add(g);
    this.gates.set(pl.id, { flaps, open: 0 });
  }

  addLift(part, pl) {
    const c = placementCenter(this.grid, part, pl);
    const root = new THREE.Group();
    root.position.set(c.x, 0, c.z);
    root.rotation.y = rotToRadians(pl.rot);
    const b = new ShapeBuilder();
    b.box(mat("#e9d9b8"), 1.7, 0.08, 1.7, 0, -0.06, -0.02).box(mat("#fff3cf", { glow: 0.6 }), 1.7, 0.08, 1.7, 0, 2.45, -0.02);
    b.box(mat("#dfe7ec"), 1.7, 2.4, 0.04, 0, 0, -0.84).bar(mat(COLORS.steelDark), 0.03, [-0.75, 0.9, -0.76], [0.75, 0.9, -0.76]);
    const cabin = toGroup(b.build());
    root.add(cabin);
    this.doorGeo ??= new THREE.BoxGeometry(0.51, 2.2, 0.05).translate(0, 1.1, 0);
    const doors = [];
    for (const f of this.grid.levels) for (const s of [-1, 1]) {
      const d = new THREE.Mesh(this.doorGeo, mat("#dce4ea"));
      d.position.set(s * 0.26, this.grid.floorY(f), 0.9);
      d.userData = { f, s };
      root.add(d);
      doors.push(d);
    }
    this.verticals.add(root);
    this.lifts.set(pl.id, { cabin, doors });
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
      for (const f of g.flaps) f.rotation.y = (f.userData.s > 0 ? Math.PI : 0) + f.userData.s * g.open * 1.45;
    }
    for (const [pid, l] of this.lifts) {
      const car = this.sim.elevators.cars.get(pid);
      if (!car) continue;
      l.cabin.position.y = car.y;
      for (const d of l.doors) {
        const open = car.phase === "open" && d.userData.f === car.floor ? car.door : 0;
        d.position.x = d.userData.s * (0.26 + open * 0.44);
      }
    }
    this.updatePopups(dt);
    this.updatePops(dt);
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
      ring.position.set((x0 + x1 - this.grid.width) / 2, this.grid.floorY(placed[0].floor) + 0.08, (z0 + z1 - this.grid.depth) / 2);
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
    for (const p of this.sim.passengers.list) {
      live.add(p.id);
      let v = this.people.get(p.id);
      if (!v) {
        v = { mesh: createPersonMesh(p.type, p.look), bubble: null, kind: null, happy: 0, p };
        v.mesh.rotation.order = "YXZ";
        this.actors.add(v.mesh);
        this.people.set(p.id, v);
      }
      const e = this.eye?.pos; // 目線カメラのすぐ前の人は、画面をふさぐので隠す
      const shown = this.isShown(p.pos.y) && !(e && Math.hypot(p.pos.x - e.x, p.pos.y - e.y, p.pos.z - e.z) < 0.9);
      const swing = p.moving && p.type !== "wheel" ? Math.sin(time * 9 + p.id) : 0;
      v.mesh.visible = shown;
      v.mesh.position.set(p.pos.x, p.pos.y + Math.abs(swing) * 0.05, p.pos.z);
      v.mesh.rotation.y = p.heading;
      v.mesh.rotation.z = swing * 0.07;
      v.mesh.scale.setScalar(Math.max(0.01, p.scale));

      v.happy = Math.max(0, v.happy - dt);
      v.want = shown ? (v.happy > 0 ? "thanks" : p.bubble) : null;
    }
    for (const [id, v] of this.people) {
      if (live.has(id)) continue;
      this.actors.remove(v.mesh);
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

  showThanks(p) {
    const v = this.people.get(p.id);
    if (v) v.happy = 2.2;
  }

  popup(text, pos) {
    if (!this.isShown(pos.y) || this.popups.length > 24) return;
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

const GOOD = new THREE.Color("#2dff8a"), BAD = new THREE.Color("#ff3b30");

/** 置く前の半透明プレビュー。足元の光る枠は、緑が置けるマス、赤が置けないマス。 */
export class PlacementPreview {
  constructor(scene, map, library) {
    Object.assign(this, { map, library });
    this.root = new THREE.Group();
    this.root.visible = false;
    // 広い範囲でも描画回数が増えないよう、マスの枠は 1 回でまとめて描く。
    const plates = (geometry, order) => {
      const material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.InstancedMesh(geometry, material, map.grid.width * map.grid.depth);
      m.renderOrder = order;
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    };
    this.fill = plates(new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2), 10);
    this.edge = plates(frameGeometry(0.1), 11);
    // 正面（+Z）を示す三角
    const tri = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-0.32, 0, 0.06, 0, 0, 0.5, 0.32, 0, 0.06], 3));
    this.arrow = new THREE.Mesh(tri, new THREE.MeshBasicMaterial({ color: "#ff8a1f", side: THREE.DoubleSide, depthTest: false, transparent: true }));
    this.arrow.renderOrder = 12;
    this.pivot = new THREE.Group(); // 向きに合わせて回る部分
    this.pivot.add(this.arrow);
    this.models = new THREE.Group();
    this.ghosts = new THREE.Group();
    this.ghostSets = new Map();
    this.root.add(this.models, this.ghosts, this.pivot);
    scene.add(this.root);
    this.key = null;
  }

  /** 枠の高さ。線路だけは下がった位置に出す。 */
  plateY(part, level) { return this.map.grid.floorY(level) + (part.behavior === "rail" ? part.yOffset + 0.3 : 0.04); }

  setPlates(cells, y) {
    const { grid } = this.map;
    for (const m of [this.fill, this.edge]) {
      m.count = cells.length;
      for (let i = 0; i < m.count; i++) {
        m.setMatrixAt(i, M4.makeTranslation(grid.worldX(cells[i].x), y, grid.worldZ(cells[i].z)));
        m.setColorAt(i, cells[i].ok ? GOOD : BAD);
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
    this.pivot.position.set(c.x, y, c.z);
    this.pivot.rotation.y = rotToRadians(pl.rot);
    this.arrow.position.z = part.size[1] / 2;
    this.arrow.visible = part.rotations.length > 1;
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
    const good = plan.cells.filter((c) => c.ok);
    for (const [id, set] of this.ghostSets) {
      set.visible = id === part.id;
      if (!set.visible) continue;
      for (const m of set.children) {
        m.count = good.length;
        good.forEach(({ x, z }, i) => {
          const c = placementCenter(this.map.grid, unit, { x, z, rot: plan.rot, floor: plan.floor });
          m.setMatrixAt(i, M4.makeRotationY(rotToRadians(plan.rot)).setPosition(c.x, c.y, c.z));
        });
        m.instanceMatrix.needsUpdate = true;
      }
    }
    this.ghosts.visible = true;
    this.models.visible = this.arrow.visible = false;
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
  }

  hide() { this.root.visible = false; }
}
