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
    /** いま使える、いちばん上の階。昇進で変わるので、Simulation が登録する。 */
    this.openTop = () => grid.freeTop;
    this.rebuild();
  }

  part(pl) { return this.catalog.sized(pl.part, pl.len); }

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

  /**
   * セーブの行を読み込む。壊れた行、重なる行、置けない行（最上階をこえる階段など）は捨てる。
   * 置けるかどうかは編集中と同じ check() で調べるため、床 → てすり → そのほか の順に置いてから、元の順に並べ直す。
   */
  loadPlacements(rows) {
    this.placements.clear();
    this.rebuild();
    const layer = { floor: 0, edge: 1 };
    const found = (Array.isArray(rows) ? rows : [])
      .map((row) => this.parseRow(row))
      .filter(Boolean)
      .map((row, order) => ({ ...row, order, layer: layer[this.catalog.get(row.part).slot] ?? 2 }))
      .sort((a, b) => a.layer - b.layer || a.order - b.order);
    const kept = [];
    for (const r of found) {
      const res = this.check(r.part, r.floor, r.x, r.z, r.rot, r.len);
      if (!res.ok || res.replaces.length) continue;
      const pl = this.insert(r.part, r.floor, r.x, r.z, r.rot, r.paid, r.len);
      this.occupy(pl);
      kept.push({ order: r.order, pl });
    }
    this.placements = new Map(kept.sort((a, b) => a.order - b.order).map(({ pl }) => [pl.id, pl]));
    this.rebuild();
  }

  /** 1行の形を調べる。読めなければ null。 */
  parseRow(row) {
    if (!Array.isArray(row)) return null;
    const [part, floor, x, z, rot, paid, len] = row;
    if (!this.catalog.get(part) || ![floor, x, z].every(Number.isInteger) || ![0, 1, 2, 3].includes(rot)) return null;
    if (!this.grid.hasFloor(floor)) return null;
    // 長さ（7番目）は、短く置いた線路にだけ付く。
    const def = this.catalog.get(part);
    if (len !== undefined && !(def.behavior === "rail" && Number.isInteger(len) && len >= 1 && len < def.size[0])) return null;
    return { part: def.id, floor, x, z, rot, len, paid: Number.isFinite(paid) && paid > 0 ? Math.floor(paid) : 0 };
  }

  serialize() {
    return [...this.placements.values()].map((p) => [p.part, p.floor, p.x, p.z, p.rot, p.paid, ...(p.len ? [p.len] : [])]);
  }

  insert(part, floor, x, z, rot, paid, len) {
    const pl = { id: this.nextId++, part: this.catalog.get(part).id, floor, x, z, rot, paid, ...(len ? { len } : {}) };
    this.placements.set(pl.id, pl);
    return pl;
  }

  // ---- 広さ ----

  /** 線路の代表（4系統とも同じ大きさ）と、中心の行から線路の端の行までのマス数（幅3マスなら 1）。 */
  get rail() { return this.catalog.rails[0]; }
  get railHalf() { return (this.rail.size[1] - 1) / 2; }

  /** 横向きの線路の、中心の行。 */
  railCenter(pl) { return pl.z + this.railHalf; }

  /** 端から端まで横向きの線路がつながったところ [{ f, z, line }]。z は中心の行、line は線路の id。電車はここを走る。 */
  railRows() { return this.fullRows().filter((r) => r.line); }

  /** 端から端までつながっているが、ちがう路線の線路がまざっていて電車が来ないところ。 */
  mixedRows() { return this.fullRows().filter((r) => !r.line); }

  /**
   * もうすこしで電車が走れる線路。横向きの線路があるのに、端から端までつながっていないところ。上の階を先に、あと少しのものを先に返す。
   * { f, z（中心の行）, line, cells（足りないマスの x）, marks（とぎれている端のマスの x）, turned（足りないマスに、たて向きの線路があるか） }
   */
  brokenRows() {
    const { grid } = this, lanes = new Map(), out = [];
    for (const pl of this.byBehavior("rail")) {
      if (pl.rot % 2) continue;
      const k = `${pl.floor},${pl.z}`;
      if (!lanes.has(k)) lanes.set(k, { f: pl.floor, z: pl.z, line: pl.part, has: new Set() });
      for (let i = 0; i < this.part(pl).size[0]; i++) lanes.get(k).has.add(pl.x + i);
    }
    for (const { f, z, line, has } of lanes.values()) {
      const cells = Array.from({ length: grid.width }, (_, x) => x).filter((x) => !has.has(x));
      if (!cells.length) continue;
      const marks = cells.filter((x) => !cells.includes(x - 1) || !cells.includes(x + 1));
      const turned = cells.some((x) => [0, 1, 2].some((d) => { const pl = this.floorAt(f, x, z + d); return !!pl && this.part(pl).behavior === "rail" && pl.rot % 2 === 1; }));
      out.push({ f, z: z + this.railHalf, line, cells, marks, turned });
    }
    return out.sort((a, b) => b.f - a.f || a.cells.length - b.cells.length);
  }

  fullRows() {
    const { grid } = this, rows = [];
    for (const f of grid.levels) {
      for (let z = 0; z < grid.depth; z++) {
        const lines = new Set();
        let full = true;
        for (let x = 0; x < grid.width && full; x++) {
          const pl = this.floorAt(f, x, z);
          // たて向きの線路と、1マスでもずれてつながった線路は走れない。
          full = !!pl && this.part(pl).behavior === "rail" && pl.rot % 2 === 0 && pl.z === z;
          if (full) lines.add(pl.part);
        }
        if (full) rows.push({ f, z: z + this.railHalf, line: lines.size === 1 ? [...lines][0] : null });
      }
    }
    return rows;
  }

  /**
   * マップを広げる。せまくはしない。広がったら true。
   * 電車が走っていた行は、新しい端まで線路をただでのばす（のばさないと、昇進したとたんに電車が来なくなる）。
   */
  expandTo({ width, depth }) {
    const { grid } = this, old = grid.width;
    if (width <= grid.width && depth <= grid.depth) return false;
    const rows = this.railRows();
    grid.resize({ width: Math.max(width, grid.width), depth: Math.max(depth, grid.depth) });
    const { rail } = this;
    for (const { f, z, line } of rows) {
      const cells = Array.from({ length: grid.width - old }, (_, i) => ({ x: old + i, z: z - this.railHalf }));
      for (const s of this.railSegments(cells, 0, rail.size[0])) this.insert(line, f, s.x, s.z, 0, 0, s.len === rail.size[0] ? undefined : s.len);
    }
    this.rebuild();
    return true;
  }

  // ---- 検索用の表 ----

  rebuild() {
    const n = this.grid.cellCount;
    this.floorSlot = new Array(n).fill(null);
    this.objectSlot = new Array(n).fill(null);
    this.edges = new Map();
    this.edgeMask = new Uint8Array(n); // マスごとの、てすりでふさがれた向き（ビット）
    for (const pl of this.placements.values()) this.occupy(pl);
    this.version++;
  }

  /** 1つのパーツを検索用の表に書きこむ。 */
  occupy(pl) {
    const part = this.part(pl);
    if (part.slot === "edge") {
      this.edges.set(this.edgeKey(pl.floor, pl.x, pl.z, pl.rot), pl);
      const nx = pl.x + DIRS[pl.rot].dx, nz = pl.z + DIRS[pl.rot].dz;
      this.edgeMask[this.grid.index(pl.floor, pl.x, pl.z)] |= 1 << pl.rot;
      if (this.grid.inBounds(nx, nz)) this.edgeMask[this.grid.index(pl.floor, nx, nz)] |= 1 << ((pl.rot + 2) % 4);
      return;
    }
    const slot = part.slot === "floor" ? this.floorSlot : this.objectSlot;
    for (const f of this.spanOf(part, pl.floor)) {
      for (const c of footprintCells(part, pl.x, pl.z, pl.rot)) slot[this.grid.index(f, c.x, c.z)] = pl;
    }
  }

  edgeKey(f, x, z, dir) { return `${f},${x},${z},${dir}`; }

  /** パーツが占める階の一覧。階段とエレベーターだけが複数階になる。 */
  spanOf(part, floor) {
    if (part.span === "all") return this.grid.levels;
    return Array.from({ length: part.span ?? 1 }, (_, i) => floor + i);
  }

  /** 編集中の階を、パーツを置ける階に直す（例：いちばん上の階で階段を選んだら、1つ下の階から置く）。 */
  normalizeFloor(part, floor) {
    if (part.span === "all") return this.grid.base;
    return Math.max(this.grid.base, Math.min(floor, Math.max(this.openTop(), floor) - (part.span ?? 1) + 1));
  }

  /** 何かが置いてある、いちばん上の階。 */
  get usedTop() { return Math.max(this.grid.base, ...[...this.placements.values()].map((pl) => pl.floor)); }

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
  check(partId, floor, x, z, rot, len) {
    const part = this.catalog.sized(partId, len);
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
            if (base.part === part.id && base.rot === rot) return no("same");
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

  /**
   * 線路を置く列を、つなぎやすい位置にそろえる。(x, z) は左上のマス。
   * すぐ近くに同じ向きの線路があればその列に、マップのふちで幅がはみ出すときは内側に寄せる。
   */
  railLane(floor, x, z, rot) {
    const w = this.rail.size[1], axis = rot % 2 ? "x" : "z", at = { x, z };
    const limit = rot % 2 ? this.grid.width : this.grid.depth, center = at[axis] + this.railHalf;
    if (center < 0 || center >= limit) return at;
    at[axis] = Math.max(0, Math.min(limit - w, at[axis]));
    let best = w;
    const from = at[axis];
    for (const pl of this.byBehavior("rail")) {
      const d = Math.abs(pl[axis] - from);
      if (pl.floor === floor && pl.rot % 2 === rot % 2 && d < best) { best = d; at[axis] = pl[axis]; }
    }
    return at;
  }

  /**
   * 「ホームの はし」の点字ブロックを向ける、となりの線路の向き。線路がなければ null。
   * 線路の長い辺のほう（電車のドアが来る側）を先に選ぶ。両側にあれば、いまの向き rot のほう。
   */
  edgeRot(floor, x, z, rot) {
    const dirs = DIRS.map((d, dir) => ({ dir, rail: this.floorAt(floor, x + d.dx, z + d.dz) })).filter(({ rail }) => rail && this.part(rail).behavior === "rail");
    const long = dirs.filter(({ dir, rail }) => dir % 2 === rail.rot % 2);
    const list = long.length ? long : dirs;
    return (list.find((d) => d.dir === rot) ?? list[0])?.dir ?? null;
  }

  /** 線路の 1 マス分の長さ（幅は3マス）に何があるか。{ cells, reason } で、reason が null なら置ける。 */
  railSlice(floor, x, z, rot) {
    const cells = footprintCells(this.catalog.sized(this.rail.id, 1), x, z, rot);
    if (!cells.every((c) => this.grid.inBounds(c.x, c.z))) return { cells, reason: "outside" };
    if (cells.some((c) => this.isOpening(floor, c.x, c.z))) return { cells, reason: "opening" };
    const bases = cells.map((c) => this.floorAt(floor, c.x, c.z)).filter(Boolean);
    if (bases.some((b) => this.part(b).behavior !== "rail")) return { cells, reason: "floorInWay" };
    return { cells, reason: bases.length ? "railFull" : null };
  }

  /**
   * 実際の置き方を決める。{ ok, reason, replaces, cells, segments } を返す。
   * cells はこれから新しく使うマス、segments は add() する区切り（線路以外は1つ）。
   * 線路は、マップの外と、もう線路があるところをとばして、空いているところにだけ置く。
   */
  plan(partId, floor, x, z, rot) {
    const part = this.catalog.get(partId);
    const all = footprintCells(part, x, z, rot);
    if (part.behavior !== "rail") {
      const res = this.check(partId, floor, x, z, rot);
      return { ...res, cells: all, segments: res.ok ? [{ x, z }] : [] };
    }
    const no = (reason) => ({ ok: false, reason, replaces: [], cells: all, segments: [] });
    if ((part.floors && !part.floors.includes(floor)) || !this.grid.hasFloor(floor)) return no("wrongFloor");
    const slices = Array.from({ length: part.size[0] }, (_, i) => (rot % 2 ? { x, z: z + i } : { x: x + i, z }))
      .map((at) => ({ ...at, ...this.railSlice(floor, at.x, at.z, rot) }));
    const blocked = slices.find((s) => ["opening", "floorInWay"].includes(s.reason));
    if (blocked) return no(blocked.reason);
    const free = slices.filter((s) => !s.reason);
    if (!free.length) return no(slices.some((s) => s.reason === "railFull") ? "railFull" : "outside");
    return { ok: true, reason: null, replaces: [], cells: free.flatMap((s) => s.cells), segments: this.railSegments(free, rot, part.size[0]) };
  }

  /** 1 列に並んだ線路（1マスごとの左上の位置）を、続いているところごとに、長さ max までの区切りに分ける。 */
  railSegments(cells, rot, max) {
    const axis = rot % 2 ? "z" : "x";
    const segments = [];
    for (const c of [...cells].sort((a, b) => a[axis] - b[axis])) {
      const last = segments.at(-1);
      if (last && last[axis] + last.len === c[axis] && last.len < max) last.len++;
      else segments.push({ x: c.x, z: c.z, len: 1 });
    }
    return segments;
  }

  /**
   * まとめて消して、まとめて置く。検索用の表の作り直しは 1 回で済ませる。置けるかは先に調べておく。
   * items は新しい行か、前に消した配置そのもの（id を保って元に戻す）。
   */
  change(removed, items) {
    for (const old of removed) this.placements.delete(old.id);
    const added = items.map((it) => {
      if (!it.id) return this.insert(it.part, it.floor, it.x, it.z, it.rot, it.paid, it.len);
      this.placements.set(it.id, it);
      return it;
    });
    this.rebuild();
    return added;
  }

  add(partId, floor, x, z, rot, paid, len) {
    const res = this.check(partId, floor, x, z, rot, len);
    if (!res.ok) return null;
    for (const old of res.replaces) this.placements.delete(old.id);
    const full = this.catalog.get(partId).size[0];
    const pl = this.insert(partId, floor, x, z, rot, paid, len === full ? undefined : len);
    this.rebuild();
    return pl;
  }

  /** 四角の中のマスに少しでもかかっているもの（床・物・てすり）。 */
  within(floor, x0, z0, x1, z1) {
    const found = new Set();
    for (let z = Math.max(0, z0); z <= Math.min(this.grid.depth - 1, z1); z++) {
      for (let x = Math.max(0, x0); x <= Math.min(this.grid.width - 1, x1); x++) {
        found.add(this.objectAt(floor, x, z)).add(this.floorAt(floor, x, z));
        for (let dir = 0; dir < DIRS.length; dir++) found.add(this.edges.get(this.edgeKey(floor, x, z, dir)));
      }
    }
    return [...found].filter(Boolean);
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
