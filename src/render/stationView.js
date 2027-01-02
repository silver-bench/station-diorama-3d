import * as THREE from "three";
import { DIRS, footprint, footprintCells, frontCells, placementCenter, rotToRadians } from "../core/world/grid.js";
import { tramPoint } from "../core/world/linePath.js";
import { planYard } from "../core/world/yard.js";
import { planSupports } from "../core/world/supports.js";
import { pickBubbles } from "./bubblePick.js";
import { BADGE_SIZE, createBadge, createCoinText } from "./bubbles.js";
import { COLORS, SOLID, canvasTexture, mat, setFaded } from "./materials.js";
import { Marks, markList } from "./marks.js";
import { drawCast } from "./cast.js";
import { rectCells } from "../core/world/outside.js";
import { MARGIN } from "./frame.js";
import { CLIP } from "./materials.js";
import { mergeInstances } from "./mergeInstances.js";
import { Mesher } from "./mesher.js";
import { Crowd, personLook } from "./people.js";
import { buildOutside } from "./outsideView.js";
import { ShapeBuilder } from "./shapeBuilder.js";
import { TownView } from "./townView.js";
import { TRACKS } from "./tracks.js";
import { createTrain } from "./trainModel.js";

const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), V = new THREE.Vector3();
const EXTEND = MARGIN.side; // マップの外へのばす線路の長さ（木の枠まで）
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
    // 階段は、のぼり口の階ごとの層に入れる（2F → 3F の階段を、1F だけ見るときに隠すため）。エレベーターは、いつも見える。
    this.stairs = new Map();
    for (const level of this.grid.levels) this.stairs.set(level, this.group());
    this.verticals = this.group();
    this.town = new TownView(scene, sim);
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
    for (const g of [...this.levels.values(), ...this.stairs.values(), this.verticals]) {
      g.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        if (o.userData.own) o.geometry.dispose();
      });
      g.clear();
    }
    this.marked = new Set();
    this.pickables = [];
    this.merges = new Map(); // "階|まとめ方" → まとめて 1 回で描くパーツ（addMerged）
    this.gates.clear();
    this.lifts.clear();

    const batches = new Map(), flaps = [], lifts = [];
    for (const pl of this.map.placements.values()) {
      const part = this.map.part(pl);
      const vertical = part.behavior === "vertical";
      if (part.slot === "floor" && footprintCells(part, pl.x, pl.z, pl.rot).some((c) => this.map.isOpening(pl.floor, c.x, c.z))) continue;
      const top = part.link === "elevator" ? this.liftTop(pl, part) : null;
      const key = `${pl.floor}|${part.id}|${part.size[0]}|${top}`;
      if (!batches.has(key)) batches.set(key, { part, top, floor: pl.floor, layer: top !== null ? this.verticals : (vertical ? this.stairs : this.levels).get(pl.floor), list: [] });
      batches.get(key).list.push(pl);
      if (!this.library.fromGlb.has(part.id)) {
        if (part.gate === "ticket" && !part.manual) flaps.push(pl); // 手動改札には、赤いバーがない
        if (part.link === "elevator") lifts.push(pl);
      }
    }
    for (const b of batches.values()) this.addBatch(b);
    this.addMerged();
    this.addFlaps(flaps);
    this.addLifts(lifts);
    const yard = planYard(this.map, this.sim.outside, this.sim.town.plaza), people = this.castSpots(yard);
    this.addStructure(this.addLights(), people);
    this.cabins = buildOutside(this.sim.outside, { ground: this.levels.get(0), deck: this.levels.get(1), tall: this.stairs.get(0) }, people.filter((p) => p.f === 0));
    for (const c of this.cabins) c.y = 0;
    this.world.setArea(this.sim.progress.nextArea, this.sim.outside.rows, this.sim.outside, this.sim.town, yard);
    this.town.refresh();
    this.applyView();
  }

  /**
   * 絵本の登場人物が立つ場所 { id, f, x, y, z, ry }。見た目だけで、おきゃくさんの道も 置ける場所も変えない。
   * そうえきちょうと みならいは駅前の歩道、うめさんは最初の売店のカウンターの中、きりこさんは改札のとなり（手動改札なら、パーツの形に入っている）。
   */
  castSpots(yard) {
    const { grid, map, sim: { outside, town } } = this, out = [], all = [...map.placements.values()], key = (c) => `${c.x},${c.z}`;
    const keep = new Set([...outside.descents.flatMap((d) => rectCells(d.landing).map(key)), ...yard.street.flatMap((s) => [-1, 0, 1].map((k) => key({ x: s.x + k, z: s.z })))]);
    const z = grid.depth + outside.cfg.sidewalk - 1, free = (x) => outside.isSidewalk(x, z) && ![outside.reserved, outside.paved, keep].some((s) => s.has(key({ x, z }))) && !(town.plaza && Math.abs(x + 0.5 - town.plaza.busStop.x) < 5);
    const mid = Math.floor(grid.width / 2), x = Array.from({ length: grid.width - 4 }, (_, i) => i + 2).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)).find((x) => [-1, 0, 1, 2].every((k) => free(x + k)));
    if (x !== undefined) out.push({ id: "socho", f: 0, x: grid.worldX(x), y: 0, z: grid.worldZ(z), ry: 0.35 }, { id: "player", f: 0, x: grid.worldX(x + 1), y: 0, z: grid.worldZ(z), ry: -0.2 });
    const shop = all.find((pl) => pl.part === "kiosk_shop");
    if (shop) {
      const c = placementCenter(grid, map.part(shop), shop), ry = rotToRadians(shop.rot), dx = 0.42, dz = -0.05;
      out.push({ id: "ume", f: shop.floor, x: c.x + Math.cos(ry) * dx + Math.sin(ry) * dz, y: c.y, z: c.z - Math.sin(ry) * dx + Math.cos(ry) * dz, ry });
    }
    const gates = all.filter((pl) => map.part(pl).gate === "ticket");
    if (!gates.some((pl) => map.part(pl).manual)) for (const pl of gates) {
      const part = map.part(pl), cells = footprintCells(part, pl.x, pl.z, pl.rot), side = DIRS[(pl.rot + 1) % 4];
      const at = [1, -1].map((s) => ({ x: cells[0].x + side.dx * s, z: cells[0].z + side.dz * s })).find((c) => map.isFloor(pl.floor, c.x, c.z) && !map.objectAt(pl.floor, c.x, c.z));
      if (!at) continue;
      out.push({ id: "kiriko", f: pl.floor, x: grid.worldX(at.x), y: grid.floorY(pl.floor), z: grid.worldZ(at.z), ry: rotToRadians(pl.rot) });
      break;
    }
    return out;
  }

  /** エレベーターの塔の高さ（いちばん上の階）。ふだんは 2F まで。3F の床につながっているときだけ、3F までのばす。 */
  liftTop(pl, part) {
    const linked = this.grid.levels.filter((f) => frontCells(part, pl).some((c) => this.map.isFloor(f, c.x, c.z)));
    return Math.max(Math.min(1, this.grid.top), ...linked);
  }

  matrixOf(part, pl, scale = 1) {
    const c = placementCenter(this.grid, part, pl);
    return M4.compose(V.set(c.x, c.y, c.z), QT.setFromAxisAngle(UP, rotToRadians(pl.rot)), S.setScalar(scale));
  }

  addBatch({ part, layer, list, floor, top }) {
    const span = [floor, top ?? floor + (part.span ?? 1) - 1];
    const make = (geometry, material) => {
      const m = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((pl, i) => m.setMatrixAt(i, this.matrixOf(part, pl)));
      m.userData.pids = list.map((pl) => pl.id);
      m.userData.span = span;
      for (let i = 0; i < list.length; i++) m.setColorAt(i, WHITE); // 一括削除で赤くするため
      layer.add(m);
      return m;
    };
    for (const { geometry, material } of top === null ? this.library.pieces(part) : this.library.lift(part, top)) {
      const m = make(geometry, material);
      // 小物は影を落とさない（catalog の shadow: false）。影の描画の回数を減らす。
      m.castShadow = part.slot !== "floor" && part.shadow !== false && !material.transparent;
      m.receiveShadow = true;
      this.pickables.push(m);
      if (material === SOLID && part.behavior !== "vertical") {
        const kind = part.slot !== "object" ? "floor" : m.castShadow ? "solid" : "prop", id = `${floor}|${kind}`;
        if (!this.merges.has(id)) this.merges.set(id, { layer, cast: m.castShadow, meshes: [] });
        this.merges.get(id).meshes.push(m);
      }
    }
    if (part.slot === "edge") {
      // 細いてすりもタップしやすいように、見えない当たり判定を足す。
      this.edgeHit ??= new THREE.BoxGeometry(0.96, 1.1, 0.22).translate(0, 0.6, 0.4);
      const hit = make(this.edgeHit, SOLID);
      hit.visible = false;
      this.pickables.push(hit);
    }
  }

  /**
   * 動かないパーツは、階ごとに 3つの形（床・線路・さく / 影のある お店や改札 / 影のない小物）へまとめ、種類がふえても 1 回ずつで描く。
   * もとの種類ごとの形は 見えないまま タップの判定に使い、はずむ間と 赤くする間だけ、入れかえて見せる（syncProps）。
   */
  addMerged() {
    for (const [id, p] of this.merges) {
      if (p.meshes.length < 2) { this.merges.delete(id); continue; }
      p.merged = new THREE.Mesh(mergeInstances(p.meshes), SOLID);
      p.merged.castShadow = p.cast;
      p.merged.receiveShadow = p.merged.userData.own = true;
      p.layer.add(p.merged);
    }
    this.syncProps();
  }

  /** 影のない小物だけの、階 → まとめ。 */
  get props() { return new Map([...this.merges].filter(([id]) => id.endsWith("|prop")).map(([id, p]) => [Number(id.split("|")[0]), p])); }

  syncProps() {
    for (const { merged, meshes } of this.merges.values()) {
      const busy = meshes.some((m) => m.userData.pids.some((id) => this.marked.has(id) || this.bounces.has(id)));
      merged.visible = !busy;
      for (const m of meshes) m.visible = busy;
    }
  }

  /** 土台・柱・高架・ホーム灯・マップ外の線路。配置データにはなく、見た目のためだけに補う。階ごとに 1 つの形にまとめる。 */
  addStructure(lamps, people) {
    const { grid, map, sim } = this, supports = planSupports(map, sim.outside);
    for (const f of grid.levels) {
      const b = new Mesher(), y = grid.floorY(f);
      if (f === 0) this.drawBase(b);
      else this.drawViaduct(b, f);
      const post = mat(f > 1 ? "#c8c2b6" : "#d8d2c4"), w = f > 1 ? 0.42 : 0.3;
      for (const p of supports.posts) if (p.f === f) b.at(p.x - grid.originX, p.y0, p.z - grid.originZ).box(post, w, p.y1 - p.y0, w);
      for (const g of supports.beams) if (g.f === f) {
        b.at(g.x - grid.originX, g.y + 0.02 - g.h, (g.z0 + g.z1) / 2 - grid.originZ).box(post, 0.5, g.h, g.z1 - g.z0, 0, 0, 0, true);
        // 柱のねもとを太くして、線路をまたぐ門の形に見せる
        for (const k of g.knees) b.at(g.x - grid.originX, g.y + 0.02 - g.h, k.z - grid.originZ).box(post, 0.46, 0.3, 1.5, 0, -0.3, k.dir * 0.62, true).box(post, 0.44, 0.34, 0.8, 0, -0.62, k.dir * 0.34, true);
      }
      for (const l of lamps.get(f)) {
        b.at(l.x, y, l.z, rotToRadians(l.rot)).cyl(mat(COLORS.steelDark), 0.045, 2.9, 0, 0, 0, 8).box(mat(COLORS.steelDark), 0.1, 0.07, 0.75, 0, 2.86, 0.3, true);
        b.box(mat("#fff0c4", { glow: -1 }), 0.2, 0.09, 0.62, 0, 2.77, 0.34, true);
      }
      b.at();
      for (const p of people) if (f > 0 && p.f === f) drawCast(b, p.id, p);
      for (const g of map.brokenRows()) if (g.f === f) for (const x of g.marks) this.drawGapMark(b, grid.worldX(x), y, grid.worldZ(g.z));
      for (const r of f ? sim.town.high : sim.town.ground) if (r.f === f) this.drawWires(b, y - 1, grid.worldZ(r.z), f);
      for (const t of sim.trains.trains) {
        if (t.f !== f || sim.town.trams.some((o) => f === 0 && o.z === t.z)) continue; // LRT の外の軌道は townView.js
        for (const x of [-grid.originX - EXTEND / 2, grid.width - grid.originX + EXTEND / 2]) TRACKS[t.line]?.(b.at(x, y - 1, grid.worldZ(t.z)), EXTEND, false);
      }
      if (b.empty) continue;
      const m = new THREE.Mesh(b.build(), SOLID);
      m.userData.own = true;
      m.receiveShadow = true;
      m.castShadow = f > 0;
      this.levels.get(f).add(m);
    }
  }

  /** 架線と架線柱。y は線路の底。柱は、道路と駅の床をさけて立てる。 */
  drawWires(b, y, z, f) {
    const { grid } = this, steel = mat("#8b8f8c"), wire = mat("#6d706d"), x0 = -grid.originX, x1 = x0 + grid.width, W = f ? 1.6 : 1.9;
    b.at((x0 + x1) / 2, y, z).box(wire, grid.width + EXTEND * 2 - 2.6, 0.03, 0.03, 0, 3.78, 0, true).box(wire, grid.width + EXTEND * 2 - 2.6, 0.025, 0.025, 0, 4.15, 0, true);
    for (const at of f ? [1, 7, 13] : [13]) for (const x of [x0 - at, x1 + at]) {
      b.at(x, y, z).box(steel, 0.16, 4.7, 0.16, 0, 0, -W).box(steel, 0.09, 0.09, W + 0.5, 0, 4.3, -W / 2 + 0.25, true).box(steel, 0.06, 0.06, W, 0, 3.85, -W / 2, true);
      b.box(mat("#e7e0d0"), 0.1, 0.18, 0.1, 0, 4.12, 0, true).box(steel, 0.05, 0.3, 0.05, 0, 3.8, 0, true);
    }
  }

  /** 線路がとぎれている端のマスの目印。黄色い枠と、下を指す矢印。駅の形に入れるので、描画の回数は増えない。 */
  drawGapMark(b, x, y, z) {
    const yellow = mat("#ffd400", { glow: 0.75 }), dark = mat("#26282b"), d = this.map.railHalf * 2 + 1;
    b.at(x, y + 0.03, z);
    for (const s of [-1, 1]) b.box(yellow, 0.1, 0.07, d, s * 0.43).box(yellow, 0.94, 0.07, 0.1, 0, 0, s * (d / 2 - 0.06));
    b.cyl(yellow, 0.02, 0.62, 0, 0.75, 0, 4, 0.52).box(yellow, 0.34, 0.66, 0.34, 0, 1.37, 0, true).box(dark, 0.36, 0.1, 0.36, 0, 1.68, 0, true);
  }

  /** 1F の床の下の土台。となり合うマスは、横につないで 1 つの箱にする。 */
  drawBase(b) {
    const { grid, map } = this, m = mat("#b3aa9b");
    const height = (x, z) => (map.isFloor(0, x, z) ? 0.8 : map.isOpening(0, x, z) ? 1 : 0);
    for (let z = 0; z < grid.depth; z++) for (let x = 0; x < grid.width;) {
      const h = height(x, z), from = x;
      do x++; while (x < grid.width && height(x, z) === h);
      if (h) b.at((from + x) / 2 - grid.originX, -1, grid.worldZ(z)).box(m, x - from, h, 1);
    }
  }

  /** 上の階の線路を受ける高架：線路の下の板、ホームのない側の防音壁、マップの外へのびる橋と柱。 */
  drawViaduct(b, f) {
    const { grid, map, sim } = this, y = grid.floorY(f) - 1, slab = mat("#c4beb2"), wall = mat("#dcd6c9"), cap = mat("#aaa498"), face = mat("#cec7ba");
    const WALL = 1.15;
    for (const pl of map.byBehavior("rail")) {
      if (pl.floor !== f) continue;
      const part = map.part(pl), c = placementCenter(grid, part, pl), [w, d] = footprint(part, pl.rot), side = pl.rot % 2;
      b.at(c.x, y - 0.25, c.z).box(slab, w, 0.25, d, 0, 0, 0, true);
      for (let i = 0; i < part.size[0]; i++) for (const s of [-1, 1]) {
        const x = side ? pl.x + (s < 0 ? -1 : 3) : pl.x + i, z = side ? pl.z + i : pl.z + (s < 0 ? -1 : 3);
        const X = grid.worldX(x) - (side ? s * 0.5 : 0), Z = grid.worldZ(z) - (side ? 0 : s * 0.5), open = map.isFloor(f, x, z);
        b.at(X, y - 0.25, Z, side ? Math.PI / 2 : 0);
        if (open) b.box(face, 1, 1.05, 0.06, 0, 0, 0); // ホームの下のかべ
        else if (map.floorAt(f, x, z) === null) b.box(wall, 1, WALL + 0.25, 0.1).box(cap, 1, 0.08, 0.16, 0, WALL + 0.25, 0);
      }
    }
    for (const r of sim.town.high) {
      if (r.f !== f) continue;
      const z = grid.worldZ(r.z);
      for (const x of [-grid.originX - EXTEND / 2, grid.width - grid.originX + EXTEND / 2]) {
        b.at(x, y - 0.55, z).box(slab, EXTEND, 0.55, 3.2, 0, 0, 0, true);
        for (const s of [-1, 1]) b.box(wall, EXTEND, WALL + 0.1, 0.1, 0, 0.5, s * 1.6).box(cap, EXTEND, 0.08, 0.16, 0, WALL + 0.6, s * 1.6);
      }
    }
    // 柱は、同じ x の左右を梁でつなぐ
    const legs = sim.town.legs.filter((l) => l.f === f && l.x > 2 - EXTEND && l.x < grid.width + EXTEND - 2), byX = new Map();
    for (const l of legs) byX.set(`${l.x}|${l.center}`, [...(byX.get(`${l.x}|${l.center}`) ?? []), l]);
    for (const pair of byX.values()) {
      const zs = [pair[0].center - 1.4, pair[0].center + 1.4, ...pair.map((l) => l.z)], a = Math.min(...zs), e = Math.max(...zs), x = pair[0].x - grid.originX;
      b.at(x, y - 1.05, (a + e) / 2 - grid.originZ).box(slab, 0.9, 0.5, e - a + 0.5, 0, 0, 0, true);
      for (const l of pair) b.at(x, -1.06, l.z - grid.originZ).box(slab, 0.62, y - 1.05 + 1.06, 0.62);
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
   * 夜に床を照らす光。ホーム灯を立てる場所も、階ごとに返す。どちらも見た目だけで、配置データにはない。
   * 光は本物の光源ではなく、床のマスの形に切った明るい絵を重ねる。光源を増やすと iPad で重くなるため。
   */
  addLights() {
    const { grid, map } = this;

    this.poolMaterial ??= new THREE.MeshBasicMaterial({
      map: canvasTexture(128, 128, (g) => {
        const r = g.createRadialGradient(64, 64, 0, 64, 64, 63);
        r.addColorStop(0, "rgb(255,196,112)"); r.addColorStop(0.45, "rgb(140,92,42)"); r.addColorStop(1, "rgb(0,0,0)");
        g.fillStyle = r; g.fillRect(0, 0, 128, 128);
      }),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    this.pools = [];
    const found = new Map(); // 階 → ホーム灯の場所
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
      found.set(f, lamps);
      const geometry = this.poolGeometry(f, pools);
      if (!geometry) continue;
      const m = new THREE.Mesh(geometry, this.poolMaterial);
      m.userData = { own: true, noFade: true, level: f };
      m.renderOrder = 1;
      layer.add(m);
      this.pools.push(m);
    }
    return found;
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
      this.lifts.set(pl.id, { cabins, doors, i, leaves, base, top: this.liftTop(pl, this.map.part(pl)) });
    });
  }

  setLift({ cabins, doors, i, leaves, base, top }, car) {
    cabins.setMatrixAt(i, M4.makeTranslation(0, car.y, 0).premultiply(base));
    leaves.forEach(({ f, s }, k) => {
      const open = car.phase === "open" && f === car.floor ? car.door : 0;
      if (f > top) M4.makeScale(0, 0, 0); // 塔がない階のドアは かくす
      else M4.makeTranslation(s * (0.26 + open * 0.44), this.grid.floorY(f), 0.9);
      doors.setMatrixAt(i * leaves.length + k, M4.premultiply(base));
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
    this.syncProps();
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
      const s = this.stairs.get(level);
      s.visible = g.visible;
      setFaded(s, this.view !== "all" && level < this.view - 1);
    }
    for (const [t, v] of this.trains) this.applyTrainView(t, v);
  }

  applyTrainView(t, v) { setFaded(v.root, this.view !== "all" && t.f < this.view); }

  /** 消すモード用。見えていて編集できるパーツだけを返す。階をえらんでいるときは、その階にかかるものだけ。 */
  pick(raycaster) {
    const targets = this.pickables.filter((m) => this.view === "all" || (m.userData.span[0] <= this.view && this.view <= m.userData.span[1]));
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
    this.town.update(night);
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
    this.syncProps();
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
      this.syncProps();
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
      if (this.trains.get(t)?.spec !== t.spec) {
        if (this.trains.has(t)) this.actors.remove(this.trains.get(t).root);
        const made = createTrain(t.spec);
        made.onModel = () => this.applyTrainView(t, made);
        this.actors.add(made.root);
        this.trains.set(t, made);
        this.applyTrainView(t, made);
      }
      const v = this.trains.get(t);
      const at = this.trainPoint(t, 0);
      v.root.visible = this.inBoard(t, at) && (this.view === "all" || t.f <= this.view);
      if (v.bends) this.bendTrain(t, v);
      else {
        v.root.position.set(at.x, at.y, at.z);
        v.root.rotation.y = at.yaw;
      }
      v.setDoors(t.doorOpen, new Set(t.doors.map((d) => d.side)));
    }
  }

  /** 電車が、木の枠の中に少しでも見えているか。 */
  inBoard(t, at = this.trainPoint(t, 0)) {
    const half = (t.spec.cars * t.spec.carLength) / 2 + 3, { x, y, z, w } = CLIP.value;
    return t.phase !== "away" && at.x + half > x && at.x - half < y && at.z + half > z && at.z - half < w;
  }

  /** 編成の中心から off だけ前の、線路の上の位置と向き。LRT は、駅の外で道路へ曲がる。 */
  trainPoint(t, off) {
    const { grid } = this, y = grid.floorY(t.f), tram = this.sim.town.trams.find((o) => t.f === 0 && o.z === t.z);
    if (!tram) return { x: t.x + off, y, z: grid.worldZ(t.z), yaw: 0 };
    const p = tramPoint(t.x + off + grid.originX, { ...tram, width: grid.width, town: this.config.town });
    return { x: p.x - grid.originX, y: y + p.y, z: p.z - grid.originZ, yaw: Math.atan2(-p.dz, p.dx) };
  }

  /** LRT を 1 両ずつ曲げる。車両の前と後ろの 2 点を線路にのせ、その間に車体を置く。 */
  bendTrain(t, v) {
    if (v.at === t.x) return;
    v.at = t.x;
    const half = t.spec.carLength * 0.34;
    v.pose((off) => {
      const a = this.trainPoint(t, off - half), b = this.trainPoint(t, off + half);
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(a.z - b.z, b.x - a.x) };
    });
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

const GOOD = new THREE.Color("#2dff8a"), BAD = new THREE.Color("#ff3b30"), KEEP = new THREE.Color("#4ab4ff"), EMPTY = new THREE.Color("#ffffff");

/** チュートリアルの「ここに おくと いいよ」。おすすめのマスを、黄色くゆっくり光らせる。1回でまとめて描く。 */
export class GuidePlates {
  constructor(scene, grid, max) {
    this.grid = grid;
    const material = new THREE.MeshBasicMaterial({ color: "#ffd400", transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2), material, max);
    this.mesh.renderOrder = 9;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  set(cells) {
    const { grid, mesh } = this;
    mesh.count = Math.min(cells.length, mesh.instanceMatrix.count);
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, M4.makeTranslation(grid.worldX(cells[i].x), grid.floorY(cells[i].f) + 0.07, grid.worldZ(cells[i].z)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = mesh.count > 0;
  }

  update(time) { this.mesh.material.opacity = 0.3 + 0.22 * Math.sin(time * 4); }
}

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
    // 向きのしるし（あしあと・のぼり矢印・点字ブロックなど）。一括配置では、置けるマスの数だけ 1 回で描く。
    this.marks = new Marks(this.root, maxArea.width * maxArea.depth);
    this.models = new THREE.Group();
    this.ghosts = new THREE.Group();
    this.ghostSets = new Map();
    this.root.add(this.models, this.ghosts);
    scene.add(this.root);
    this.key = null;
  }

  /** 枠の高さ。線路だけは下がった位置に出す。 */
  plateY(part, level) { return this.map.grid.floorY(level) + (part.behavior === "rail" ? part.yOffset + 0.3 : 0.04) + this.railLift(part, level); }

  /** 1F の線路は地面より低いので、置く前は、広場の舗装にかくれない高さまで上げて見せる。 */
  railLift(part, level) { return part.behavior === "rail" && level === 0 ? 1 : 0; }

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
      this.models.children[i].position.set(at.x, at.y + this.railLift(part, pl.floor), at.z);
      this.models.children[i].rotation.y = rotToRadians(pl.rot);
    });
    this.models.visible = true;
    this.ghosts.visible = false;

    const y = this.plateY(part, level);
    this.setPlates(plan.cells, y);
    this.marks.set(part.mark, markList(part, { x: c.x, y: grid.floorY(pl.floor) + 0.06, z: c.z, rot: pl.rot }, grid.floorHeight));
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
    const good = plan.units, H = this.map.grid.floorHeight;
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
    this.marks.set(part.mark, good.flatMap(({ x, z, rot = plan.rot }) => markList(part, { x: this.map.grid.worldX(x), y, z: this.map.grid.worldZ(z), rot }, H)));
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
    this.models.visible = this.ghosts.visible = false;
    this.marks.set(null, []);
    this.root.visible = true;
  }

  /** 消すモードで、選んでいるパーツの足元を赤くする。 */
  mark(part, pl) {
    this.setPlates(footprintCells(part, pl.x, pl.z, pl.rot), this.plateY(part, pl.floor));
    this.models.visible = this.ghosts.visible = false;
    this.marks.set(null, []);
    this.root.visible = true;
  }

  /** 足元の枠をゆっくり光らせる。 */
  update(time) {
    const k = 0.5 + 0.5 * Math.sin(time * 5);
    this.fill.material.opacity = 0.22 + k * 0.22;
    this.edge.material.opacity = 0.65 + k * 0.35;
    if (this.root.visible) this.marks.move(k);
  }

  hide() { this.root.visible = false; }
}
