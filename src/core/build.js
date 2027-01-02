const HISTORY_MAX = 50;
const CREDIT_MAX = 400; // 1種類につき おぼえておく数
/** この数以上を まとめて消すときは、確認する。 */
export const CONFIRM_FROM = 4;

/**
 * 配置・一括配置・削除と、その取り消し（もどす）。
 * 置き方の計画（plan）を先に作り、プレビューと実際の配置で同じものを使う。
 * plan = { ok, reason, partId, floor, rot, cells: [{ x, z, ok, reason }], count, items: [{ x, z, rot, len, paid }], replaces, cost }
 * count は値段の数え方での個数。線路は長さ 1 マス（幅3マス）で 1 と数える。
 */
export class Builder {
  constructor({ map, progress }) {
    this.map = map;
    this.progress = progress;
    this.history = [];
    /** 置けるパーツをしぼるとき（チュートリアル中）の id の集まり。null なら、しぼらない。 */
    this.allowed = null;
  }

  /** 1 個（線路は長さ 1 マス）の値段。 */
  unitPrice(part) { return part.behavior === "rail" ? part.cost / part.size[0] : part.cost; }

  /**
   * 長さ n マスの線路（線路以外は n 個）の値段。線路は 1 本分の値段を長さで割り、切り上げる。
   * 前に安く手に入れて消したパーツがあれば、その数だけは、そのときの値段で置ける（progress.credits）。
   */
  price(part, n) {
    const kept = (this.progress.credits[part.id] ?? []).slice(0, n);
    return Math.max(0, Math.ceil(kept.reduce((a, b) => a + b, 0) + this.unitPrice(part) * (n - kept.length) - 1e-6));
  }

  /** 消したパーツを、もとの値段で置き直せるように おぼえる。いまの値段で買ったものは、全額もどるので おぼえない。 */
  keepCredit(removed) {
    if (this.progress.testMode) return;
    const { credits } = this.progress;
    for (const pl of removed) {
      const part = this.map.catalog.get(pl.part), units = part.behavior === "rail" ? pl.len ?? part.size[0] : 1, paid = pl.paid / units;
      if (paid < this.unitPrice(part) - 1e-6) credits[part.id] = [...(credits[part.id] ?? []), ...Array(units).fill(paid)].sort((a, b) => a - b).slice(0, CREDIT_MAX);
    }
  }

  /** まだ昇進していなくて使えないとき、その理由。使えるなら null。 */
  lockOf(part, floor) {
    if (this.allowed && !this.allowed.has(part.id)) return "tutorialPart";
    const top = floor + (Number.isInteger(part.span) ? part.span - 1 : 0);
    if (!this.progress.canUse(part.unlock)) return "lockedPart";
    if (!this.progress.canUsePart(part)) return "lockedStation";
    return top > this.map.openTop() && this.map.grid.hasFloor(top) ? "lockedFloor" : null;
  }

  canPay(cost) { return this.progress.testMode || cost <= this.progress.coins; }

  /** 「ホームの はし」は線路のほうへ向ける。線路がとなりにない、または自分で回した（manual）なら rot のまま。 */
  autoRot(part, floor, x, z, rot, manual) {
    return part.boarding && !manual ? this.map.edgeRot(floor, x, z, rot) ?? rot : rot;
  }

  /** (x, z) を左上にして、1 個置いたらどうなるか。manual は、プレイヤーが自分で回した向きのとき true。 */
  single(partId, floor, x, z, rot, manual = false) {
    const part = this.map.catalog.get(partId);
    rot = this.autoRot(part, floor, x, z, rot, manual);
    const rail = part.behavior === "rail";
    if (rail) ({ x, z } = this.map.railLane(floor, x, z, rot));
    const res = this.map.plan(partId, floor, x, z, rot);
    const count = rail ? res.segments.reduce((n, s) => n + s.len, 0) : 1;
    const cost = this.price(part, count);
    const reason = this.lockOf(part, floor) ?? res.reason ?? (this.canPay(cost) ? null : "noCoins");
    return {
      ok: !reason, reason, partId, floor, rot, x, z, count, cost, replaces: res.replaces,
      cells: res.cells.map((c) => ({ ...c, ok: !reason, reason })),
      items: reason ? [] : this.withPaid(part, res.segments.map((s) => ({ ...s, rot }))),
    };
  }

  /**
   * from から to までなぞったときの一括配置。part.drag が "rect" なら四角、"line" なら長いほうの軸に沿う 1 列（線路は幅3マスの 1 列）。
   * 置けないマスはとばす。コインが足りなければ、from に近いほうから買える分だけ置く。
   * 「ホームの はし」は、1マスずつ線路のほうへ向ける（manual でなければ）。
   */
  stroke(partId, floor, from, to, rot, manual = false) {
    const { map } = this;
    const part = map.catalog.get(partId);
    if (part.behavior === "rail") return this.railStroke(part, floor, from, to);
    const alongX = Math.abs(to.x - from.x) >= Math.abs(to.z - from.z);
    if (part.drag === "line") {
      to = alongX ? { x: to.x, z: from.z } : { x: from.x, z: to.z };
      // さくは列に沿う向きにそろえる。
      if ((rot % 2 === 0) !== alongX) rot = alongX ? rot - 1 : rot + 1;
    }
    const replaces = new Set(), cells = [], locked = this.lockOf(part, floor);
    let count = 0;
    for (const z of range(from.z, to.z, map.grid.depth)) {
      for (const x of range(from.x, to.x, map.grid.width)) {
        const turn = this.autoRot(part, floor, x, z, rot, manual);
        const res = map.check(partId, floor, x, z, turn);
        let reason = locked ?? res.reason;
        if (!reason && !this.canPay(this.price(part, count + 1))) reason = "noCoins";
        if (!reason) {
          count++;
          for (const old of res.replaces) replaces.add(old);
        }
        cells.push({ x, z, rot: turn, ok: !reason, reason });
      }
    }
    const good = cells.filter((c) => c.ok).map(({ x, z, rot }) => ({ x, z, rot }));
    return this.bulkPlan(part, { floor, rot, cells, count, replaces: [...replaces], units: good, items: good });
  }

  /** 線路の 1 列。なぞった列を中心に、幅3マスの線路を長さ 1 マスずつ調べてつなぐ。 */
  railStroke(part, floor, from, to) {
    const { map } = this, { grid } = map;
    const alongX = Math.abs(to.x - from.x) >= Math.abs(to.z - from.z), rot = alongX ? 0 : 1;
    const lane = map.railLane(floor, from.x - (alongX ? 0 : map.railHalf), from.z - (alongX ? map.railHalf : 0), rot);
    const wrong = this.lockOf(part, floor) ?? (part.floors && !part.floors.includes(floor) ? "wrongFloor" : null);
    const cells = [], units = [];
    for (const v of alongX ? range(from.x, to.x, grid.width) : range(from.z, to.z, grid.depth)) {
      const at = alongX ? { x: v, z: lane.z } : { x: lane.x, z: v };
      const slice = map.railSlice(floor, at.x, at.z, rot);
      let reason = wrong ?? slice.reason;
      if (!reason && !this.canPay(this.price(part, units.length + 1))) reason = "noCoins";
      if (!reason) units.push(at);
      for (const c of slice.cells) if (grid.inBounds(c.x, c.z)) cells.push({ ...c, ok: !reason, reason });
    }
    return this.bulkPlan(part, { floor, rot, cells, count: units.length, replaces: [], units, items: map.railSegments(units, rot, part.size[0]).map((s) => ({ ...s, rot })) });
  }

  /** units は、プレビューで 1 つずつ見せる位置（左上のマス。rot があればその向き）。 */
  bulkPlan(part, { cells, count, items, ...rest }) {
    return {
      bulk: true, ok: count > 0, reason: count ? null : mostCommon(cells.map((c) => c.reason)) ?? "outside",
      partId: part.id, cells, count, cost: this.price(part, count), items: this.withPaid(part, items), ...rest,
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
      confirm: targets.length >= CONFIRM_FROM, // まとめて たくさん消すときは、たしかめる
    };
  }

  /** 計画のとおりにまとめて消す。もどすの 1 回分になる。 */
  eraseAll(plan) { if (plan.ok) this.apply(plan.targets, [], plan.refund); }

  apply(removed, items, coins) {
    const credits = structuredClone(this.progress.credits);
    for (const { part, len } of items) {
      const def = this.map.catalog.get(part), list = this.progress.credits[def.id];
      if (list && !this.progress.testMode) this.progress.credits[def.id] = list.slice(def.behavior === "rail" ? len ?? def.size[0] : 1);
    }
    this.keepCredit(removed);
    const added = this.map.change(removed, items);
    // 検証モードではコインが減らないので、もどすときにも増やさない。
    this.history.push({ added, removed, credits, coins: this.progress.testMode ? Math.max(0, coins) : coins });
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
    this.progress.credits = last.credits;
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
