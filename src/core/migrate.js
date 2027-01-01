// 古いセーブ（線路が幅1マス）の駅を、線路が幅3マスの駅に直す。
//
// 電車が走る線路は、次の順に試す。ホームや部品に電車がめりこまないことと、電車が来つづけることを守る。
//   1. 空いている側へ広げる（ホームのない側）
//   2. 両側がふさがっていれば、線路から先の駅を 2マスずらして、すき間を作る（2Fは床をのばしてつなぐ）
//   3. ずらす場所もなければ、じゃまなものがいちばん少ない側を片づけて、払ったコインを返す
// 電車の走らない線路は 1 だけを試し、広げられなければ片づけて返金する。
import { Catalog } from "./world/catalog.js";
import { footprintCells } from "./world/grid.js";
import { StationMap } from "./world/stationMap.js";

/** 線路の幅が1マスだったころのカタログ。 */
const legacyCatalog = (catalog) => new Catalog({ parts: catalog.parts.map((p) => (p.behavior === "rail" ? { ...p, size: [p.size[0], 1] } : p)) });

/** 古い行を読み、いまの広さまで広げてから、線路を太くする。grid は古いセーブの広さにしておく。{ rows, refund } を返す。 */
export function migrateRails(grid, catalog, rows, area) {
  const old = new StationMap(grid, legacyCatalog(catalog));
  old.loadPlacements(rows); // こわれた行は、ここで捨てる
  old.expandTo(area); // 先に広げると、ずらす場所が増える
  return new Widener(old, catalog).run();
}

class Widener {
  constructor(old, catalog) {
    this.grid = old.grid;
    this.catalog = catalog;
    this.width = catalog.parts.find((p) => p.behavior === "rail").size[1];
    this.grow = this.width - 1;
    this.refund = 0;
    this.items = [...old.placements.values()].map((pl) => ({ ...pl, wide: false }));
    const routes = old.railRows().map(({ f, z }) => ({ f, axis: "z", at: z, route: true }));
    const isRoute = (it) => routes.some((r) => r.f === it.floor && it.rot % 2 === 0 && it.z === r.at);
    this.groups = routes.map((r) => ({ ...r, items: this.rails().filter((it) => it.floor === r.f && it.rot % 2 === 0 && it.z === r.at) }));
    this.loose = this.rails().filter((it) => !isRoute(it)).map((it) => ({ f: it.floor, axis: it.rot % 2 ? "x" : "z", items: [it] }));
  }

  run() {
    const blocked = this.groups.filter((g) => !this.widen(g));
    for (const g of blocked) if (!this.widen(g) && !this.makeRoom(g)) this.clearSide(g);
    for (const g of this.loose) {
      if (this.items.includes(g.items[0]) && !this.widen(g)) this.drop(g.items[0]);
    }
    return {
      rows: this.items.map((p) => [p.part, p.floor, p.x, p.z, p.rot, p.paid, ...(p.len ? [p.len] : [])]),
      refund: this.refund,
    };
  }

  part(it) { return this.catalog.sized(it.part, it.len); }
  rails() { return this.items.filter((it) => this.part(it).behavior === "rail"); }

  cells(it) {
    const part = this.part(it);
    return footprintCells(part.behavior === "rail" && !it.wide ? { size: [part.size[0], 1] } : part, it.x, it.z, it.rot);
  }

  floorsOf(it) {
    const { span } = this.part(it);
    return span === "all" ? this.grid.levels : Array.from({ length: span ?? 1 }, (_, i) => it.floor + i);
  }

  /** f 階のマスごとの、そこにあるもの（てすりは除く）。 */
  occupancy(f) {
    const map = new Map();
    for (const it of this.items) {
      if (this.part(it).slot === "edge" || !this.floorsOf(it).includes(f)) continue;
      for (const c of this.cells(it)) {
        const k = `${c.x},${c.z}`;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(it);
      }
    }
    return map;
  }

  /** 線路の端の行を top にしたとき、いまの線路のほかに使うマス。マップの外に出るなら null。 */
  laneCells(g, top) {
    const limit = g.axis === "z" ? this.grid.depth : this.grid.width;
    if (top < 0 || top + this.width > limit) return null;
    const at = g.items[0][g.axis], out = [];
    for (const it of g.items) for (const c of this.cells(it)) {
      for (let v = top; v < top + this.width; v++) if (v !== at) out.push({ ...c, [g.axis]: v });
    }
    return out;
  }

  /** 広げられる位置。まん中、上、下の順。 */
  tops(g) {
    const at = g.items[0][g.axis];
    return [at - this.grow / 2, at - this.grow, at].filter((top) => this.laneCells(g, top));
  }

  /** その位置にしたとき、電車に乗れる「ホームの はし」の数。 */
  boarding(g, top, occ, gone = new Set()) {
    let n = 0;
    for (const it of g.items) for (const c of this.cells(it)) {
      for (const v of [top - 1, top + this.width]) {
        const list = occ.get(g.axis === "z" ? `${c.x},${v}` : `${v},${c.z}`) ?? [];
        if (list.some((o) => this.part(o).boarding && !gone.has(o))) n++;
      }
    }
    return n;
  }

  place(g, top) {
    for (const it of g.items) { it[g.axis] = top; it.wide = true; }
    return true;
  }

  /** 1. 空いているところへ広げる。ホームにつく側を選ぶ。 */
  widen(g) {
    const occ = this.occupancy(g.f);
    const free = this.tops(g).filter((top) => this.laneCells(g, top).every((c) => !occ.has(`${c.x},${c.z}`)))
      .map((top) => ({ top, n: this.boarding(g, top, occ) })).sort((a, b) => b.n - a.n);
    return free.length > 0 && this.place(g, free[0].top);
  }

  /** 2. 線路のとなりに行を足す。足した分だけ、線路より手前（または奥）の駅を全部の階でずらす。 */
  makeRoom(g) {
    const { grow } = this, at = g.items[0].z;
    const end = (it) => Math.max(...this.cells(it).map((c) => c.z));
    const canDown = Math.max(...this.items.map(end)) + grow < this.grid.depth;
    const canUp = Math.min(...this.items.map((it) => it.z)) >= grow;
    if (!canDown && !canUp) return false;
    const split = (edge) => this.items.filter((it) => it.z <= edge && end(it) > edge).length; // さかい目をまたぐ物
    const down = canDown && (!canUp || split(at) <= split(at - 1));
    // 2F の床とてすりは、あいたすき間にも同じものを足してつなぐ。
    const bridge = this.items.filter((it) => it.z === at && it.floor !== g.f
      && (this.part(it).behavior === "walkable" || (this.part(it).slot === "edge" && it.rot % 2 === 1)));
    for (const it of this.items) {
      if (down ? it.z > at : end(it) < at) it.z += down ? grow : -grow;
    }
    for (const it of bridge) for (let i = 1; i <= grow; i++) this.items.push({ ...it, z: down ? at + i : at - i, paid: 0 });
    return this.place(g, down ? at : at - grow);
  }

  /** 3. じゃまなものを片づける。ほかの電車の線路はこわさず、乗れるホームが残り、片づける数が少ない側を選ぶ。 */
  clearSide(g) {
    const occ = this.occupancy(g.f), routeItems = new Set(this.groups.flatMap((o) => o.items));
    const plans = this.tops(g).map((top) => {
      const gone = new Set(this.laneCells(g, top).flatMap((c) => occ.get(`${c.x},${c.z}`) ?? []));
      return { top, gone, n: this.boarding(g, top, occ, gone) };
    }).filter(({ gone }) => ![...gone].some((it) => routeItems.has(it)));
    plans.sort((a, b) => (b.n > 0) - (a.n > 0) || a.gone.size - b.gone.size);
    const [best] = plans;
    if (!best) return g.items.forEach((it) => this.drop(it));
    for (const it of best.gone) this.drop(it);
    this.place(g, best.top);
  }

  /** 片づけて返金する。床なら、そこに立っていた てすりも一緒に片づける。 */
  drop(it) {
    this.items = this.items.filter((o) => o !== it);
    this.refund += it.paid;
    if (this.part(it).behavior !== "walkable") return;
    for (const o of this.items.filter((o) => this.part(o).slot === "edge" && o.floor === it.floor && o.x === it.x && o.z === it.z)) this.drop(o);
  }
}
