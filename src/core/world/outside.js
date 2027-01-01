// 駅と街をつなぐところ。外周の歩道と、出入口から歩道までの道（デッキ・外階段・エレベーター・1F の舗装）を、配置データから自動で決める。
// 配置データには入れない。駅が変わるたびに作り直すので、じゃまなものが置かれたら、あいている所へつなぎ直す。
import { DIRS, sideCells } from "./grid.js";

const key = (x, z) => `${x},${z}`;
const SIZE = 2; // デッキ・外階段・舗装の幅（出入口の幅と同じ）。道は 2×2 マスのかたまり（左上のマスで表す）を動かして探す
const blockCells = ({ x, z }) => [{ x, z }, { x: x + 1, z }, { x, z: z + 1 }, { x: x + 1, z: z + 1 }];

/** rect の dir 側に、となり合う長さ len の四角。 */
function beside({ x, z, w, d }, dir, len) {
  const { dx, dz } = DIRS[dir];
  if (dx) return { x: dx > 0 ? x + w : x - len, z, w: len, d };
  return { x, z: dz > 0 ? z + d : z - len, w, d: len };
}

export function rectCells({ x, z, w, d }) {
  const out = [];
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) out.push({ x: x + i, z: z + j });
  return out;
}

/**
 * approaches: 出入口の id → {
 *   pid, floor, kind: "deck" | "ground", start（出入口の正面の 2×2）,
 *   path: 2×2 のかたまりの列, stairs / lift: おり口 { dir, block, rect, landing, path } または null, streets: 歩道を歩く先（ground だけ）
 * }
 * マスの番号は駅と同じで、歩道は -3〜-1 と、広さ〜広さ+2。
 */
export class Outside {
  constructor(map, config) {
    this.map = map;
    this.grid = map.grid;
    this.cfg = config.outside;
    this.refresh();
  }

  refresh() {
    const { map } = this;
    this.rows = map.railRows().filter((r) => r.f === 0).map((r) => r.z);
    this.reserved = new Set(); // 外階段とエレベーターが立つマス
    this.paved = new Set(); // 1F の出入口から歩道までの道
    this.deck = new Map(); // デッキを新しく作るマス。もとからある 2F の床は入れない
    this.decked = new Set(); // デッキの道が通るマス（2F の床もふくむ）
    this.descents = [];
    this.approaches = new Map();
    const exits = [...map.placements.values()].filter((pl) => map.part(pl).gate === "exit");
    for (const pl of exits) if (pl.floor === 0) this.add(pl, this.ground(pl));
    // ほかの出入口の正面をふさがないよう、正面のマスを先に空けておき、全部の外階段のあとでエレベーターを立てる。
    const up = exits.filter((pl) => pl.floor === 1);
    this.fronts = new Set(up.flatMap((pl) => blockCells(this.startBlock(pl, pl.rot) ?? { x: NaN, z: NaN })).map((c) => key(c.x, c.z)));
    for (const pl of up) this.add(pl, this.bridge(pl));
    for (const a of this.approaches.values()) if (a.kind === "deck") a.lift = this.descend(a.floor, a.start, "lift", this.cfg.liftSize);
    // 人の歩く先は、全部の階段の場所が決まってから調べる。
    for (const a of this.approaches.values()) if (a.kind === "ground") a.streets = this.streets({ ...a.path.at(-1), w: SIZE, d: SIZE }, [0, 1, 2, 3]);
    for (const d of this.descents) d.streets = this.streets(d.landing, [d.dir, (d.dir + 1) % 4, (d.dir + 3) % 4]);
  }

  add(pl, approach) { if (approach) this.approaches.set(pl.id, { pid: pl.id, floor: pl.floor, ...approach }); }

  // ---- マスの種類 ----

  /** 外周の歩道の帯か（線路が横切るところもふくむ）。 */
  isRing(x, z) {
    const n = this.cfg.sidewalk, { width, depth } = this.grid;
    return x >= -n && z >= -n && x < width + n && z < depth + n && !this.grid.inBounds(x, z);
  }

  /** 線路がマップの外へのびるところ。歩道はここで切れる。 */
  isGap(x, z) { return (x < 0 || x >= this.grid.width) && this.rows.some((r) => Math.abs(z - r) <= this.map.railHalf); }

  isSidewalk(x, z) { return this.isRing(x, z) && !this.isGap(x, z); }

  /** 人と物がなく、外階段などを立てられる（床も線路もない）マスか。 */
  isClear(x, z, top) {
    if (this.reserved.has(key(x, z)) || this.paved.has(key(x, z)) || this.decked.has(key(x, z)) || this.fronts.has(key(x, z))) return false;
    if (!this.grid.inBounds(x, z)) return this.isSidewalk(x, z);
    for (let f = 0; f <= top; f++) if (this.map.floorAt(f, x, z) || this.map.objectAt(f, x, z)) return false;
    return true;
  }

  /** f 階の高さで、道を通せるマスか。もとからある床は、そのまま歩く。 */
  isOpen(f, x, z) {
    if (this.reserved.has(key(x, z))) return false;
    if (!this.grid.inBounds(x, z)) return f > 0 ? this.isRing(x, z) : this.isSidewalk(x, z);
    return !this.map.objectAt(f, x, z) && (!this.map.floorAt(f, x, z) || this.map.isFloor(f, x, z));
  }

  hasFence(f, x, z, dir) {
    const { dx, dz } = DIRS[dir];
    if (this.grid.inBounds(x, z)) return this.map.isEdgeBlocked(f, x, z, dir);
    return this.grid.inBounds(x + dx, z + dz) && this.map.isEdgeBlocked(f, x + dx, z + dz, (dir + 2) % 4);
  }

  blockOpen(f, b) {
    return blockCells(b).every((c) => this.isOpen(f, c.x, c.z))
      && !this.hasFence(f, b.x, b.z, 1) && !this.hasFence(f, b.x, b.z + 1, 1) && !this.hasFence(f, b.x, b.z, 0) && !this.hasFence(f, b.x + 1, b.z, 0);
  }

  // ---- 道をさがす ----

  /** 出入口の dir 側に接する 2×2。さくでふさがれていれば null。 */
  startBlock(pl, dir) {
    const { dx, dz } = DIRS[dir];
    const cells = sideCells(this.map.part(pl), pl, dir);
    if (cells.length < SIZE || cells.some((c) => this.hasFence(pl.floor, c.x - dx, c.z - dz, dir))) return null;
    const b = { x: cells[0].x - (dx < 0 ? 1 : 0), z: cells[0].z - (dz < 0 ? 1 : 0) };
    return this.blockOpen(pl.floor, b) ? b : null;
  }

  /**
   * start から近い順に調べ、goal(block, path) が返す { extra, ... } のうち、道のりと extra の合計がいちばん小さいものを返す。
   * extra は -1 より大きいこと。
   */
  search(f, start, goal) {
    const best = { cost: Infinity };
    const nodes = new Map([[key(start.x, start.z), { ...start, g: 0, prev: null }]]), done = new Set();
    for (;;) {
      let cur = null;
      for (const [k, n] of nodes) if (!done.has(k) && (!cur || n.g < cur.g)) cur = n;
      if (!cur || cur.g - 1 > best.cost) break;
      done.add(key(cur.x, cur.z));
      nodes.delete(key(cur.x, cur.z));
      const path = [];
      for (let n = cur; n; n = n.prev) path.unshift({ x: n.x, z: n.z });
      const found = goal(cur, path);
      if (found && cur.g + found.extra < best.cost) Object.assign(best, { cost: cur.g + found.extra, found, path });
      for (const { dx, dz } of DIRS) {
        const b = { x: cur.x + dx, z: cur.z + dz }, k = key(b.x, b.z);
        if (done.has(k) || !this.blockOpen(f, b)) continue;
        // もとからある床を通りぬける道より、外を回る道を選びやすくする。もうあるデッキは使い回す。
        const cells = blockCells(b);
        const g = cur.g + (f > 0 && cells.every((c) => this.decked.has(key(c.x, c.z))) ? 0.1 : cells.some((c) => this.map.floorAt(f, c.x, c.z)) ? 1.5 : 1);
        if (g < (nodes.get(k)?.g ?? Infinity)) nodes.set(k, { ...b, g, prev: cur });
      }
    }
    return best.found ? best : null;
  }

  /** 正面から、だめなら うら側から試す。 */
  eachSide(pl, find) {
    for (const dir of [pl.rot, (pl.rot + 2) % 4]) {
      const start = this.startBlock(pl, dir), found = start && find(start);
      if (found) return { start, dir, ...found };
    }
    return null;
  }

  /** 1F の出入口：歩道まで、地面の高さの道をのばす。 */
  ground(pl) {
    return this.eachSide(pl, (start) => {
      const r = this.search(0, start, (b) => (blockCells(b).every((c) => this.isSidewalk(c.x, c.z)) ? { extra: 0 } : null));
      if (!r) return null;
      for (const b of r.path) for (const c of blockCells(b)) this.paved.add(key(c.x, c.z));
      return { kind: "ground", path: r.path };
    });
  }

  /** 2F の出入口：デッキをのばし、外階段で歩道におりる。エレベーターは refresh() があとで足す。 */
  bridge(pl) {
    return this.eachSide(pl, (start) => {
      const stairs = this.descend(pl.floor, start, "stairs", this.cfg.stairsRun);
      return stairs && { kind: "deck", path: stairs.path, stairs, lift: null };
    });
  }

  descend(f, start, kind, len) {
    const r = this.search(f, start, (b, path) => {
      const shared = this.descents.find((d) => d.kind === kind && d.block.x === b.x && d.block.z === b.z);
      if (shared) return { extra: 0, shared };
      const used = new Set(path.flatMap(blockCells).map((c) => key(c.x, c.z)));
      let best = null;
      for (let dir = 0; dir < DIRS.length; dir++) {
        const rect = beside({ ...b, w: SIZE, d: SIZE }, dir, len), landing = beside(rect, dir, 1);
        const cells = rectCells(rect), land = rectCells(landing);
        if (!cells.every((c) => this.isClear(c.x, c.z, f) && !used.has(key(c.x, c.z)))) continue;
        if (!land.every((c) => this.isSidewalk(c.x, c.z) && !this.reserved.has(key(c.x, c.z)) && !used.has(key(c.x, c.z)))) continue;
        // 歩道の上におろすのを先に選ぶ。同じなら、おりた先をまっすぐ長く歩けるほう。
        const inside = cells.filter((c) => this.grid.inBounds(c.x, c.z)).length / SIZE;
        const extra = inside * 0.5 - this.run(landing, dir) * 0.05;
        if (!best || extra < best.extra) best = { extra, dir, rect, landing };
      }
      return best;
    });
    if (!r) return null;
    for (const c of r.path.flatMap(blockCells)) {
      this.decked.add(key(c.x, c.z));
      if (!this.map.floorAt(f, c.x, c.z)) this.deck.set(key(c.x, c.z), { f, ...c });
    }
    if (r.found.shared) return { ...r.found.shared, path: r.path };
    const { dir, rect, landing } = r.found;
    const d = { kind, f, dir, rect, landing, block: r.path.at(-1), path: r.path, streets: [] };
    for (const c of rectCells(rect)) this.reserved.add(key(c.x, c.z));
    this.descents.push(d);
    return d;
  }

  // ---- 歩道を歩く先 ----

  /** rect から dir へ、歩道を何マス進めるか。 */
  run(rect, dir) {
    let n = 0, r = rect;
    while (n < this.cfg.street) {
      r = beside(r, dir, 1);
      if (!rectCells(r).every((c) => this.isSidewalk(c.x, c.z) && !this.reserved.has(key(c.x, c.z)))) break;
      n++;
    }
    return n;
  }

  /** 歩道のはしのほうの、人が現れる（消える）場所。短い道しかなければ、いちばん長いもの。どこへも行けなければ、その場。 */
  streets(rect, dirs) {
    const runs = dirs.map((dir) => ({ dir, n: this.run(rect, dir) })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
    const good = runs.filter((r) => r.n >= this.cfg.streetMin);
    return (good.length ? good : runs.slice(0, 1)).map(({ dir, n }) => {
      const c = this.centerOf(rect), { dx, dz } = DIRS[dir], half = (dx ? rect.w : rect.d) / 2;
      return { x: c.x + dx * (half + n - 0.5), y: 0, z: c.z + dz * (half + n - 0.5) };
    });
  }

  centerOf({ x, z, w = SIZE, d = SIZE }, y = 0) { return { x: x + w / 2 - this.grid.originX, y, z: z + d / 2 - this.grid.originZ }; }

  /**
   * 出入口から街までの、人の通り道（出入口の側が先頭）。つながっていなければ null。
   * 階段を使えない人はエレベーターを通る。エレベーターを作る場所がないときは、デッキの先までにする。
   * lane は道の中での横ずれ { x, z }。階段では、進む向きのずれを入れない。
   */
  way(pid, noStairs, lane, random) {
    const a = this.approaches.get(pid);
    if (!a) return null;
    const y = this.grid.floorY(a.floor);
    const shift = (p, sx = 1, sz = 1) => ({ x: p.x + lane.x * sx, y: p.y, z: p.z + lane.z * sz });
    const walk = (path) => path.map((b) => shift(this.centerOf(b, y)));
    const street = (list, from) => (list.length ? [shift(list[Math.floor(random() * list.length)])] : from);
    if (a.kind === "ground") return [...walk(a.path), ...street(a.streets, [])];
    const d = noStairs ? a.lift : a.stairs;
    if (!d) return walk(a.path);
    const { dx, dz } = DIRS[d.dir], land = shift(this.centerOf(d.landing));
    const tail = [land, ...street(this.descents.find((o) => o.rect.x === d.rect.x && o.rect.z === d.rect.z).streets, [])];
    if (d.kind === "lift") {
      const c = this.centerOf(d.rect);
      return [...walk(d.path), { ...c, y }, c, ...tail];
    }
    const c = this.centerOf(d.rect), half = this.cfg.stairsRun / 2, across = [dx ? 0 : 1, dz ? 0 : 1];
    return [...walk(d.path), shift({ x: c.x - dx * half, y, z: c.z - dz * half }, ...across), shift({ x: c.x + dx * half, y: 0, z: c.z + dz * half }, ...across), ...tail];
  }

  /** デッキの柱を立てるマス。線路・ホーム・通り道の上には立てない。 */
  pillars() {
    const out = [], { map, grid } = this;
    for (const { f, x, z } of this.deck.values()) {
      const held = (dx, dz) => this.deck.has(key(x + dx, z + dz)) || map.isFloor(f, x + dx, z + dz);
      const corner = [[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([dx, dz]) => !held(dx, 0) && !held(0, dz));
      if (!corner && !(((x % 4) + 4) % 4 === 2 && ((z % 4) + 4) % 4 === 0)) continue;
      if (this.paved.has(key(x, z)) || (grid.inBounds(x, z) ? map.floorAt(0, x, z) || map.objectAt(0, x, z) : this.isGap(x, z))) continue;
      out.push({ f, x, z });
    }
    return out;
  }

  /** デッキの手すり。{ f, x, z, dir }。人の通る側と、もうさくがある側には付けない。 */
  railings() {
    const out = [], open = new Set();
    for (const d of this.descents) {
      const { dx, dz } = DIRS[d.dir];
      for (const c of blockCells(d.block)) open.add(`${key(c.x + dx, c.z + dz)}|${d.dir}`);
    }
    for (const { pid, start, dir } of this.approaches.values()) {
      if (this.map.placements.get(pid).floor === 0) continue;
      const { dx, dz } = DIRS[dir];
      for (const c of blockCells(start)) open.add(`${key(c.x - dx, c.z - dz)}|${(dir + 2) % 4}`);
    }
    for (const { f, x, z } of this.deck.values()) {
      DIRS.forEach(({ dx, dz }, dir) => {
        if (this.decked.has(key(x + dx, z + dz)) || open.has(`${key(x + dx, z + dz)}|${dir}`) || this.hasFence(f, x, z, dir)) return;
        out.push({ f, x, z, dir });
      });
    }
    return out;
  }

  /** 道の形が変わったかを調べるための文字列。 */
  signature(pid) {
    const a = this.approaches.get(pid);
    const d = (o) => o && [o.dir, o.rect, o.path];
    return a ? JSON.stringify([a.kind, a.path, d(a.stairs), d(a.lift)]) : "";
  }
}
