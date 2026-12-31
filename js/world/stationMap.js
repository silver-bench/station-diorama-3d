import { DIRS, footprintCells } from "./grid.js";

/**
 * 駅の配置データ。正は placements だけで、検索用の表は変更のたびに作り直す。
 * 1マスは 床 (floor)・物 (object)・端 (edge) の 3 つの枠を持つ。
 */
export class StationMap {
  constructor(grid, catalog) {
    this.grid = grid;
    this.catalog = catalog;
    this.placements = new Map();
    this.nextId = 1;
    this.version = 0;
    this.rebuild();
  }

  part(pl) { return this.catalog.get(pl.part); }

  // ---- 読み書き ----

  loadPreset(preset) {
    this.placements.clear();
    for (const r of preset.fill) {
      const [sx, sz] = r.step ?? [1, 1];
      for (let z = r.z[0]; z <= r.z[1]; z += sz) {
        for (let x = r.x[0]; x <= r.x[1]; x += sx) this.insert(r.part, r.floor, x, z, r.rot ?? 0, 0);
      }
    }
    this.rebuild();
  }

  loadPlacements(rows) {
    this.placements.clear();
    for (const [part, floor, x, z, rot, paid] of rows) {
      const def = this.catalog.get(part);
      // カタログから消えたパーツや範囲外のデータは捨てる。
      if (!def || !this.grid.hasFloor(floor) || ![0, 1, 2, 3].includes(rot)) continue;
      if (!footprintCells(def, x, z, rot).every((c) => this.grid.inBounds(c.x, c.z))) continue;
      this.insert(part, floor, x, z, rot, Number(paid) || 0);
    }
    this.rebuild();
  }

  serialize() {
    return [...this.placements.values()].map((p) => [p.part, p.floor, p.x, p.z, p.rot, p.paid]);
  }

  insert(part, floor, x, z, rot, paid) {
    const pl = { id: this.nextId++, part, floor, x, z, rot, paid };
    this.placements.set(pl.id, pl);
    return pl;
  }

  // ---- 検索用の表 ----

  rebuild() {
    const n = this.grid.cellCount;
    this.floorSlot = new Array(n).fill(null);
    this.objectSlot = new Array(n).fill(null);
    this.edges = new Map();
    this.edgeMask = new Uint8Array(n); // マスごとの、てすりでふさがれた向き（ビット）
    for (const pl of this.placements.values()) {
      const part = this.part(pl);
      if (part.slot === "edge") {
        this.edges.set(this.edgeKey(pl.floor, pl.x, pl.z, pl.rot), pl);
        const nx = pl.x + DIRS[pl.rot].dx, nz = pl.z + DIRS[pl.rot].dz;
        this.edgeMask[this.grid.index(pl.floor, pl.x, pl.z)] |= 1 << pl.rot;
        if (this.grid.inBounds(nx, nz)) this.edgeMask[this.grid.index(pl.floor, nx, nz)] |= 1 << ((pl.rot + 2) % 4);
        continue;
      }
      const slot = part.slot === "floor" ? this.floorSlot : this.objectSlot;
      for (const f of this.spanOf(part, pl.floor)) {
        for (const c of footprintCells(part, pl.x, pl.z, pl.rot)) slot[this.grid.index(f, c.x, c.z)] = pl;
      }
    }
    this.version++;
  }

  edgeKey(f, x, z, dir) { return `${f},${x},${z},${dir}`; }

  /** パーツが占める階の一覧。階段とエレベーターだけが複数階になる。 */
  spanOf(part, floor) {
    if (part.span === "all") return this.grid.levels;
    return Array.from({ length: part.span ?? 1 }, (_, i) => floor + i);
  }

  /** 編集中の階を、パーツを置ける階に直す（例：2F で階段を選んだら 1F から置く）。 */
  normalizeFloor(part, floor) {
    if (part.span === "all") return this.grid.base;
    return Math.max(this.grid.base, Math.min(floor, this.grid.top - (part.span ?? 1) + 1));
  }

  floorAt(f, x, z) { return this.valid(f, x, z) ? this.floorSlot[this.grid.index(f, x, z)] : null; }
  objectAt(f, x, z) { return this.valid(f, x, z) ? this.objectSlot[this.grid.index(f, x, z)] : null; }
  valid(f, x, z) { return this.grid.hasFloor(f) && this.grid.inBounds(x, z); }

  isFloor(f, x, z) {
    const pl = this.floorAt(f, x, z);
    return !!pl && this.part(pl).behavior === "walkable";
  }

  /** 階段・エレベーターで床がくり抜かれているマスか。 */
  isOpening(f, x, z) {
    const pl = this.objectAt(f, x, z);
    return !!pl && this.part(pl).behavior === "vertical";
  }

  isWalkable(f, x, z) {
    if (!this.isFloor(f, x, z)) return false;
    const obj = this.objectAt(f, x, z);
    return !obj || this.part(obj).gate === "exit";
  }

  /** マスの辺がてすりでふさがれているか。隣のマスに置いたてすりも数える。 */
  isEdgeBlocked(f, x, z, dir) { return (this.edgeMask[this.grid.index(f, x, z)] & (1 << dir)) !== 0; }

  // ---- 配置と削除 ----

  /** 置けるか調べる。{ ok, reason, replaces } を返す。 */
  check(partId, floor, x, z, rot) {
    const part = this.catalog.get(partId);
    const no = (reason) => ({ ok: false, reason, replaces: [] });
    if (part.floors && !part.floors.includes(floor)) return no("wrongFloor");
    const cells = footprintCells(part, x, z, rot);
    if (!cells.every((c) => this.grid.inBounds(c.x, c.z))) return no("outside");
    const span = this.spanOf(part, floor);
    if (!span.every((f) => this.grid.hasFloor(f))) return no("wrongFloor");
    const replaces = new Set();

    for (const f of span) {
      for (const c of cells) {
        const base = this.floorAt(f, c.x, c.z);
        const obj = this.objectAt(f, c.x, c.z);
        if (part.slot === "edge") {
          if (!this.isFloor(f, c.x, c.z)) return no("needFloor");
          if (this.isOpening(f, c.x, c.z)) return no("opening");
          if (this.isEdgeBlocked(f, c.x, c.z, rot)) return no("occupied");
        } else if (part.slot === "floor") {
          if (this.isOpening(f, c.x, c.z)) return no("opening");
          if (base) {
            if (part.behavior !== "walkable") return no("floorInWay");
            if (this.part(base).behavior !== "walkable") return no("railInWay");
            if (base.part === partId && base.rot === rot) return no("same");
            replaces.add(base);
          }
        } else {
          if (obj) return no("occupied");
          if (part.behavior === "vertical") {
            if (base && this.part(base).behavior === "rail") return no("railInWay");
          } else if (!this.isFloor(f, c.x, c.z)) return no("needFloor");
        }
      }
    }
    return { ok: true, reason: null, replaces: [...replaces] };
  }

  add(partId, floor, x, z, rot, paid) {
    const res = this.check(partId, floor, x, z, rot);
    if (!res.ok) return null;
    for (const old of res.replaces) this.placements.delete(old.id);
    const pl = this.insert(partId, floor, x, z, rot, paid);
    this.rebuild();
    return pl;
  }

  /** 消せない理由。消せるなら null。 */
  removeBlocker(pl) {
    const part = this.part(pl);
    if (part.behavior !== "walkable") return null;
    for (const c of footprintCells(part, pl.x, pl.z, pl.rot)) {
      if (this.objectAt(pl.floor, c.x, c.z) && !this.isOpening(pl.floor, c.x, c.z)) return "hasObject";
      if (DIRS.some((_, dir) => this.edges.has(this.edgeKey(pl.floor, c.x, c.z, dir)))) return "hasObject";
    }
    return null;
  }

  remove(id) {
    if (!this.placements.delete(id)) return false;
    this.rebuild();
    return true;
  }

  byBehavior(behavior) {
    return [...this.placements.values()].filter((p) => this.part(p).behavior === behavior);
  }
}
