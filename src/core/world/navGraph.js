import { backCells, frontCells, placementCenter } from "./grid.js";

const DIAG = Math.SQRT2;
const STEPS = [
  { dx: 0, dz: 1, dir: 0 }, { dx: 1, dz: 0, dir: 1 }, { dx: 0, dz: -1, dir: 2 }, { dx: -1, dz: 0, dir: 3 },
  { dx: 1, dz: 1, diag: [1, 0] }, { dx: 1, dz: -1, diag: [1, 2] }, { dx: -1, dz: -1, diag: [3, 2] }, { dx: -1, dz: 1, diag: [3, 0] },
];

/**
 * 経路探索。階ごとの 2D グリッドに、離れた 2 マスを直接つなぐ「リンク」を加えて A* を行う。
 *  - stairs / elevator : 下の階の入口マス ⇔ 上の階の出口マス
 *  - gate              : 改札の手前 ⇔ 奥。通ると paid（改札内か）が反転する
 */
export class NavGraph {
  constructor(map) {
    this.map = map;
    this.grid = map.grid;
    /** 混雑などで変わる追加の重み。0 以上であること。 */
    this.penalty = () => 0;
    this.rebuild();
  }

  rebuild() {
    this.links = [];
    this.byCell = new Map();
    for (const pl of this.map.placements.values()) {
      const part = this.map.part(pl);
      if (part.link === "stairs") this.addStairs(part, pl);
      else if (part.link === "elevator") this.addElevator(part, pl);
      else if (part.gate === "ticket") this.addGate(part, pl);
    }
  }

  walkable(c) { return this.map.isWalkable(c.f, c.x, c.z); }

  addLink(link) {
    if (!this.walkable(link.a) || !this.walkable(link.b)) return;
    this.links.push(link);
    for (const [from, to, forward] of [[link.a, link.b, true], [link.b, link.a, false]]) {
      const i = this.grid.index(from.f, from.x, from.z);
      if (!this.byCell.has(i)) this.byCell.set(i, []);
      this.byCell.get(i).push({ link, to, forward });
    }
  }

  /** 作り直したあとも同じリンクが残っているか。階段は列ごとに別のリンクになる。 */
  hasLink(link) {
    const same = (p, q) => p.f === q.f && p.x === q.x && p.z === q.z;
    return this.links.some((l) => l.pid === link.pid && same(l.a, link.a) && same(l.b, link.b));
  }

  addStairs(part, pl) {
    const low = frontCells(part, pl);
    const high = backCells(part, pl);
    const top = pl.floor + part.span - 1;
    const half = part.size[1] / 2;
    const c = placementCenter(this.grid, part, pl);
    low.forEach((cell, i) => {
      const a = { f: pl.floor, ...cell };
      const b = { f: top, ...high[i] };
      const pa = this.grid.center(a.f, a.x, a.z);
      const pb = this.grid.center(b.f, b.x, b.z);
      // 入口マスと出口マスの中心から半マス内側が、階段の下端と上端になる。
      const ux = Math.sign(pb.x - pa.x), uz = Math.sign(pb.z - pa.z);
      const foot = { x: pa.x + ux * 0.5, y: c.y + 0.12, z: pa.z + uz * 0.5 };
      const head = { x: pb.x - ux * 0.5, y: pb.y, z: pb.z - uz * 0.5 };
      this.addLink({ kind: "stairs", pid: pl.id, a, b, points: [pa, foot, head, pb], cost: half * 2 + 6 });
    });
  }

  addElevator(part, pl) {
    const front = frontCells(part, pl);
    const levels = this.map.spanOf(part, pl.floor);
    for (let i = 0; i < levels.length; i++) {
      for (let j = i + 1; j < levels.length; j++) {
        for (const c of front) {
          this.addLink({ kind: "elevator", pid: pl.id, a: { f: levels[i], ...c }, b: { f: levels[j], ...c }, cost: 14 + 3 * (j - i) });
        }
      }
    }
  }

  addGate(part, pl) {
    const a = { f: pl.floor, ...frontCells(part, pl)[0] };
    const b = { f: pl.floor, ...backCells(part, pl)[0] };
    this.addLink({
      kind: "gate", pid: pl.id, a, b, cost: part.size[1] + 1.5,
      points: [this.grid.center(a.f, a.x, a.z), this.grid.center(b.f, b.x, b.z)],
    });
  }

  frontOf(pl) { return frontCells(this.map.part(pl), pl); }

  /** ななめを使わずに歩いて行ける、となりのマス。 */
  neighbors(f, x, z) {
    return STEPS.filter((s) => !s.diag && this.canStep(f, x, z, s)).map((s) => ({ x: x + s.dx, z: z + s.dz }));
  }

  canStep(f, x, z, step) {
    const m = this.map;
    if (!step.diag) return m.isWalkable(f, x + step.dx, z + step.dz) && !m.isEdgeBlocked(f, x, z, step.dir);
    // ななめは、直角の 2 通りの道が両方とも空いているときだけ通れる。
    const [h, v] = step.diag;
    return m.isWalkable(f, x + step.dx, z) && m.isWalkable(f, x, z + step.dz) && m.isWalkable(f, x + step.dx, z + step.dz)
      && !m.isEdgeBlocked(f, x, z, h) && !m.isEdgeBlocked(f, x, z, v)
      && !m.isEdgeBlocked(f, x + step.dx, z, v) && !m.isEdgeBlocked(f, x, z + step.dz, h);
  }

  /**
   * from: { f, x, z, paid } / goals: [{ f, x, z, paid? }]（paid 省略時はどちらでもよい）
   * 戻り値: { cost, goal, steps } または null。steps は出発マスを含まない。
   */
  findPath(from, goals, { noStairs = false } = {}) {
    goals = goals.filter((g) => this.walkable(g));
    if (!goals.length || !this.walkable(from)) return null;
    const n = this.grid.cellCount;
    const id = (f, x, z, paid) => this.grid.index(f, x, z) + (paid ? n : 0);
    const goalMap = new Map();
    for (const g of goals) {
      if (g.paid !== true) goalMap.set(id(g.f, g.x, g.z, false), g);
      if (g.paid !== false) goalMap.set(id(g.f, g.x, g.z, true), g);
    }
    const h = (x, z) => {
      let best = Infinity;
      for (const g of goals) {
        const dx = Math.abs(g.x - x), dz = Math.abs(g.z - z);
        best = Math.min(best, Math.max(dx, dz) + (DIAG - 1) * Math.min(dx, dz));
      }
      return best;
    };

    const dist = new Float64Array(n * 2).fill(Infinity);
    const closed = new Uint8Array(n * 2);
    const prev = new Map();
    const open = new Heap();
    const start = id(from.f, from.x, from.z, from.paid);
    dist[start] = 0;
    open.push(h(from.x, from.z), { id: start, f: from.f, x: from.x, z: from.z, paid: !!from.paid });

    while (open.size) {
      const cur = open.pop();
      if (closed[cur.id]) continue;
      closed[cur.id] = 1;
      if (goalMap.has(cur.id)) return { cost: dist[cur.id], goal: goalMap.get(cur.id), steps: this.trace(prev, cur, start) };

      const relax = (f, x, z, paid, cost, via) => {
        const nid = id(f, x, z, paid);
        const g = dist[cur.id] + cost;
        if (closed[nid] || g >= dist[nid]) return;
        dist[nid] = g;
        const node = { id: nid, f, x, z, paid };
        prev.set(nid, { from: cur, node, via });
        open.push(g + h(x, z), node);
      };
      for (const s of STEPS) {
        if (this.canStep(cur.f, cur.x, cur.z, s)) relax(cur.f, cur.x + s.dx, cur.z + s.dz, cur.paid, s.diag ? DIAG : 1, null);
      }
      for (const hop of this.byCell.get(this.grid.index(cur.f, cur.x, cur.z)) ?? []) {
        if (noStairs && hop.link.kind === "stairs") continue;
        const paid = hop.link.kind === "gate" ? !cur.paid : cur.paid;
        relax(hop.to.f, hop.to.x, hop.to.z, paid, hop.link.cost + this.penalty(hop.link), hop);
      }
    }
    return null;
  }

  trace(prev, end, start) {
    const steps = [];
    let node = end;
    while (node.id !== start) {
      const p = prev.get(node.id);
      steps.push({ f: node.f, x: node.x, z: node.z, paid: node.paid, link: p.via?.link ?? null, forward: p.via?.forward ?? true });
      node = p.from;
    }
    return steps.reverse();
  }

  /** 立っているマスが使えなくなったときの、近くの逃げ場所。 */
  nearestWalkable(c, radius = 4) {
    let best = null, bd = Infinity;
    for (let z = c.z - radius; z <= c.z + radius; z++) {
      for (let x = c.x - radius; x <= c.x + radius; x++) {
        const d = (x - c.x) ** 2 + (z - c.z) ** 2;
        if (d < bd && this.map.isWalkable(c.f, x, z)) { bd = d; best = { f: c.f, x, z }; }
      }
    }
    return best;
  }
}

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }

  push(k, v) {
    const a = this.a;
    let i = a.length;
    a.push({ k, v });
    while (i) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }

  pop() {
    const a = this.a;
    const top = a[0].v;
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}
