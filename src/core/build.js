const HISTORY_MAX = 50;

/**
 * 配置・一括配置・削除と、その取り消し（もどす）。
 * 置き方の計画（plan）を先に作り、プレビューと実際の配置で同じものを使う。
 * plan = { ok, reason, partId, floor, rot, cells: [{ x, z, ok, reason }], items: [{ x, z, rot, len, paid }], replaces, cost }
 */
export class Builder {
  constructor({ map, progress }) {
    this.map = map;
    this.progress = progress;
    this.history = [];
  }

  /** n マス（線路以外は n 個）の値段。線路は 1 本分の値段をマスで割り、切り上げる。 */
  price(part, n) { return part.behavior === "rail" ? Math.ceil((part.cost * n) / part.size[0]) : part.cost * n; }

  canPay(cost) { return this.progress.testMode || cost <= this.progress.coins; }

  /** (x, z) を左上にして、1 個置いたらどうなるか。 */
  single(partId, floor, x, z, rot) {
    const part = this.map.catalog.get(partId);
    const res = this.map.plan(partId, floor, x, z, rot);
    const rail = part.behavior === "rail";
    const cost = this.price(part, rail ? res.cells.length : 1);
    const reason = res.reason ?? (this.canPay(cost) ? null : "noCoins");
    return {
      ok: !reason, reason, partId, floor, rot, x, z, cost, replaces: res.replaces,
      cells: res.cells.map((c) => ({ ...c, ok: !reason, reason })),
      items: reason ? [] : this.withPaid(part, res.segments.map((s) => ({ ...s, rot }))),
    };
  }

  /**
   * from から to までなぞったときの一括配置。part.drag が "rect" なら四角、"line" なら長いほうの軸に沿う 1 列。
   * 置けないマスはとばす。コインが足りなければ、from に近いほうから買える分だけ置く。
   */
  stroke(partId, floor, from, to, rot) {
    const { map } = this;
    const part = map.catalog.get(partId);
    const rail = part.behavior === "rail";
    const alongX = Math.abs(to.x - from.x) >= Math.abs(to.z - from.z);
    if (part.drag === "line") {
      to = alongX ? { x: to.x, z: from.z } : { x: from.x, z: to.z };
      // さくは列に沿う向き、線路は列と同じ向きにそろえる。
      if (rail) rot = alongX ? 0 : 1;
      else if ((rot % 2 === 0) !== alongX) rot = alongX ? rot - 1 : rot + 1;
    }
    const replaces = new Set(), cells = [];
    let count = 0;
    for (const z of range(from.z, to.z, map.grid.depth)) {
      for (const x of range(from.x, to.x, map.grid.width)) {
        const res = map.check(partId, floor, x, z, rot, rail ? 1 : undefined);
        const base = map.floorAt(floor, x, z);
        let reason = rail && base && map.part(base).behavior === "rail" ? "railFull" : res.reason;
        if (!reason && !this.canPay(this.price(part, count + 1))) reason = "noCoins";
        if (!reason) {
          count++;
          for (const old of res.replaces) replaces.add(old);
        }
        cells.push({ x, z, ok: !reason, reason });
      }
    }
    const good = cells.filter((c) => c.ok);
    const items = rail ? map.railSegments(good, rot, part.size[0]).map((s) => ({ ...s, rot })) : good.map(({ x, z }) => ({ x, z, rot }));
    return {
      bulk: true, ok: count > 0, reason: count ? null : mostCommon(cells.map((c) => c.reason)) ?? "outside",
      partId, floor, rot, cells, cost: this.price(part, count), replaces: [...replaces],
      items: this.withPaid(part, items),
    };
  }

  /** 消すときの返金のため、払った額を 1 つずつに分ける。合計は cost と同じになる。 */
  withPaid(part, items) {
    let n = 0;
    return items.map((it) => {
      const before = this.price(part, n);
      n += part.behavior === "rail" ? it.len : 1;
      return { ...it, paid: this.progress.testMode ? 0 : this.price(part, n) - before };
    });
  }

  /** plan のとおりに置く。置いたものを返す。 */
  place(plan, refundOf = (pl) => pl.paid) {
    if (!plan.ok) return [];
    const full = this.map.catalog.get(plan.partId).size[0];
    const refund = plan.replaces.reduce((sum, old) => sum + refundOf(old), 0);
    return this.apply(plan.replaces, plan.items.map(({ x, z, rot, paid, len }) => ({
      part: plan.partId, floor: plan.floor, x, z, rot, paid, len: len === full ? undefined : len,
    })), refund - plan.cost);
  }

  /** 消して返金する。消せるかどうかは、呼ぶ側が先に調べる。 */
  erase(pl, refund = pl.paid) { this.apply([pl], [], refund); }

  /**
   * from から to までの四角の中を、まとめて消す計画。{ ok, reason, floor, cells, targets, kept, refund } を返す。
   * isProtected が true のもの（電車の通り道の線路など）は kept に入れて、消さない。
   * 四角にかかる物とてすりも一緒に消えるので、「上に物がある床」は残らない。
   */
  eraseStroke(floor, from, to, { isProtected = () => false, refundOf = (pl) => pl.paid } = {}) {
    const { map } = this;
    const x0 = Math.min(from.x, to.x), x1 = Math.max(from.x, to.x), z0 = Math.min(from.z, to.z), z1 = Math.max(from.z, to.z);
    const targets = [], kept = [];
    for (const pl of map.within(floor, x0, z0, x1, z1)) (isProtected(pl) ? kept : targets).push(pl);
    const cells = [];
    for (const z of range(z0, z1, map.grid.depth)) for (const x of range(x0, x1, map.grid.width)) cells.push({ x, z });
    return {
      ok: targets.length > 0, reason: targets.length ? null : kept.length ? "routeRail" : "nothing",
      floor, cells, targets, kept, refund: targets.reduce((sum, pl) => sum + refundOf(pl), 0),
    };
  }

  /** 計画のとおりにまとめて消す。もどすの 1 回分になる。 */
  eraseAll(plan) { if (plan.ok) this.apply(plan.targets, [], plan.refund); }

  apply(removed, items, coins) {
    const added = this.map.change(removed, items);
    // 検証モードではコインが減らないので、もどすときにも増やさない。
    this.history.push({ added, removed, coins: this.progress.testMode ? Math.max(0, coins) : coins });
    if (this.history.length > HISTORY_MAX) this.history.shift();
    this.progress.adjustCoins(coins);
    return added;
  }

  get canUndo() { return this.history.length > 0; }

  /**
   * 直前の 1 回分（一括配置も 1 回、削除も 1 回）を取り消す。何もなければ null。
   * 新しい順に戻すので、駅はかならずその操作の直前と同じになる。
   */
  undo() {
    const last = this.history.pop();
    if (!last) return null;
    this.map.change(last.added, last.removed);
    this.progress.adjustCoins(-last.coins);
    return last;
  }

  clearHistory() { this.history = []; }
}

/** a から b へ、0〜size-1 の中だけを順に数える。 */
function range(a, b, size) {
  const step = a <= b ? 1 : -1, out = [];
  const lo = Math.max(0, Math.min(a, b)), hi = Math.min(size - 1, Math.max(a, b));
  for (let v = lo; v <= hi; v++) out.push(v);
  return step > 0 ? out : out.reverse();
}

function mostCommon(list) {
  const counts = new Map();
  for (const v of list) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}
