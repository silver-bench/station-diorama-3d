// 「そうえきちょうの えきチェック」。いまの駅を、data/station_check.json の きまりで採点する。
// きまり（rule）は { test, points, good, hint }。test は下の TESTS の名前で、知らない名前は読み飛ばす。

const clamp = (v) => Math.max(0, Math.min(1, v));
const FULL = 0.999;
const LINE_SHARE = [0, 1 / 3, 2 / 3, 5 / 6, 1]; // 路線の数 → 「にぎやかさ」の割合
const NEAR = 30, FAR = 70; // 出入口からホームまでの道のり（マス）。NEAR までなら満点

/** 採点に使う数を、いちどに調べる。 */
function survey(sim) {
  const { map, progress } = sim, { catalog } = map, trains = sim.trains.trains, slots = sim.trains.waitSlots();
  const placed = [...map.placements.values()].map((pl) => ({ pl, part: map.part(pl) }));
  const count = new Map();
  for (const { part } of placed) count.set(part.id, (count.get(part.id) ?? 0) + 1);
  const has = (id) => count.has(id), usable = (part) => progress.canUsePart(part);
  const connected = new Set(), exits = placed.filter((p) => p.part.gate === "exit").map((p) => p.pl);
  let reached = 0, wheel = 0, length = 0;
  for (const train of trains) {
    const goals = slots.filter((s) => s.train === train).map((s) => ({ f: s.f, x: s.x, z: s.z, paid: true }));
    let best = Infinity, flat = false;
    for (const exit of goals.length ? exits : []) {
      const cell = sim.passengers.exitCells(exit)[0], from = cell && { ...cell, paid: false };
      const path = from && sim.nav.findPath(from, goals);
      if (!path) continue;
      connected.add(exit);
      best = Math.min(best, path.cost);
      flat ||= !!sim.nav.findPath(from, goals, { noStairs: true });
    }
    if (best < Infinity) { reached++; length += best; }
    if (flat) wheel++;
  }
  const shops = catalog.parts.filter((p) => p.behavior === "shop" && p.effect?.coins);
  return {
    trains, n: Math.max(1, trains.length), count, connected, reached, wheel, placed, map, catalog, usable, has, shops,
    length: reached ? length / reached : Infinity, lines: new Set(trains.map((t) => t.line)), sides: sidesOf(sim, connected),
    sum: (test) => placed.reduce((s, p) => s + (test(p.part) ? 1 : 0), 0),
  };
}

/** つながっている出入口のうち、1F の線路の奥と手前の、どちらの道に出られるか。 */
function sidesOf(sim, connected) {
  const sides = new Set(), rows = sim.trains.trains.filter((t) => t.f === 0).map((t) => t.z);
  if (!rows.length) return sides;
  const lo = Math.min(...rows), hi = Math.max(...rows);
  for (const exit of connected) {
    const way = sim.outside.approaches.get(exit.id);
    if (!way) continue;
    const z = way.kind === "deck" ? way.stairs?.landing?.z ?? way.start.z : way.path.at(-1)?.z ?? exit.z;
    if (z < lo) sides.add("back");
    if (z > hi) sides.add("front");
  }
  return sides;
}

/**
 * それぞれ { now, next, part } を返す。now は できている割合（0〜1）、next は あと1手くふうしたときの割合、part は その1手で置くパーツの id。
 * いまは できない1手（まだ使えないパーツや階）なら、next を now と同じにする。
 */
const TESTS = {
  reach: (s) => ({ now: s.reached / s.n, next: s.trains.length ? (s.reached + 1) / s.n : 0 }),
  gates: (s) => {
    const power = s.reached ? s.sum((p) => p.gate === "ticket") + s.sum((p) => p.gate === "ticket" && !p.manual) : 0; // 自動は 2人分
    return { now: power / (2 * s.n), next: s.reached ? (power + 2) / (2 * s.n) : 0 };
  },
  distance: (s) => { const now = clamp((FAR - s.length) / (FAR - NEAR)); return { now, next: s.reached ? now + 0.3 : now }; },
  exits: (s, { count }) => ({ now: s.connected.size >= count ? 1 : 0, next: s.connected.size >= count - 1 && s.trains.length ? 1 : 0 }),
  sides: (s) => ({ now: s.sides.size > 1 ? 1 : 0, next: s.connected.size ? 1 : 0 }),
  /** 1F だけの駅は、くふうしなくても通れるので半分。 */
  wheel: (s) => s.map.usedTop > 0 ? { now: s.wheel / s.n, next: s.wheel < s.reached ? (s.wheel + 1) / s.n : s.wheel / s.n } : { now: s.wheel / s.n / 2, next: s.wheel / s.n / 2 },
  doors: (s) => {
    const now = s.trains.reduce((n, t) => n + t.doors.length, 0) / Math.max(1, s.trains.reduce((n, t) => n + (t.model?.cars ?? 2) * 2, 0));
    return { now, next: s.trains.length ? now + 0.25 : 0 };
  },
  benches: (s) => { const n = s.sum((p) => p.behavior === "rest"); return { now: n / (2 * s.n), next: (n + 1) / (2 * s.n) }; },
  fences: (s) => { const n = s.sum((p) => p.slot === "edge"); return { now: n / (10 * s.n), next: (n + 10) / (10 * s.n) }; },
  lines: (s) => {
    const n = s.lines.size, part = s.catalog.rails.find((p) => !s.lines.has(p.id) && s.usable(p) && (!p.floors || p.floors.some((f) => f <= s.map.openTop())));
    const share = (v) => LINE_SHARE[Math.min(v, LINE_SHARE.length - 1)];
    return { now: share(n), next: share(part ? n + 1 : n), part: part?.id };
  },
  shops: (s) => kindsOf(s, s.shops, s.shops.length),
  shopFloors: (s) => {
    const floors = new Set(s.placed.filter((p) => s.shops.some((v) => v.id === p.part.id)).map((p) => p.pl.floor));
    return { now: floors.size > 1 ? 1 : 0, next: floors.size && s.map.usedTop > 0 ? 1 : 0 };
  },
  signs: (s) => { const n = s.count.get("station_sign") ?? 0; return { now: n / s.n, next: (n + 1) / s.n }; },
  kinds: (s) => kindsOf(s, s.catalog.parts.filter((p) => !p.special), 13, 5),
  special: (s) => kindsOf(s, s.catalog.parts.filter((p) => p.special), 3),
};

/** parts のうち、置いた種類の数。from 種類までは 0、full 種類で満点。つぎの1手は、まだ置いていない いちばん安いもの。 */
function kindsOf(s, parts, full, from = 0) {
  const n = parts.filter((p) => s.has(p.id)).length, share = (v) => clamp((v - from) / (full - from));
  const part = parts.filter((p) => !s.has(p.id) && s.usable(p) && (!p.floors || p.floors[0] <= s.map.openTop())).sort((a, b) => a.cost - b.cost)[0];
  return { now: share(n), next: share(part ? n + 1 : n), part: part?.id };
}

const list = (v) => (Array.isArray(v) ? v : []);

export class StationCheck {
  constructor(json) {
    this.axes = list(json?.axes).map((a) => ({ ...a, rules: list(a.rules).filter((r) => TESTS[r.test] && r.points > 0) })).filter((a) => a.rules.length);
    this.combos = list(json?.combos).filter((c) => c.points > 0);
    this.ranks = list(json?.ranks);
  }

  /** ランク index に なると使えるようになるパーツ。 */
  rewards(catalog, index) { return catalog.parts.filter((p) => p.stationRank === index); }

  /**
   * いまの駅の点数。{ total, axes: [{ id, name, icon, score, max }], combos, rank（番号）, name, goods, hint }
   * goods は よかったところ（2つまで）、hint は いちばん点がのびる つぎの1手（なければ null）。
   */
  rate(sim) {
    const s = survey(sim), goods = [], hints = [], coins = sim.progress.coins;
    const axes = this.axes.map(({ id, name, icon, rules }) => {
      let score = 0, max = 0;
      for (const rule of rules) {
        const { now, next, part = rule.part } = TESTS[rule.test](s, rule), a = clamp(now), b = clamp(next), def = part && s.catalog.get(part);
        score += rule.points * a;
        max += rule.points;
        if (a > 0) goods.push({ text: rule.good, rate: a >= FULL ? 1 + rule.points : a });
        if (b > a && (!def || s.usable(def))) hints.push({ text: rule.hint.replace("{part}", def?.name ?? ""), gain: rule.points * (b - a), cheap: !def || def.cost <= coins });
      }
      return { id, name, icon, score: Math.round(score), max };
    });
    const combos = this.combos.filter((c) => Object.entries(c.needs ?? {}).every(([id, n]) => (s.count.get(id) ?? 0) >= n)
      && list(c.lines).every((id) => s.lines.has(id)) && list(c.tests).every((t) => TESTS[t] && TESTS[t](s, {}).now >= FULL));
    const total = axes.reduce((n, a) => n + a.score, 0) + combos.reduce((n, c) => n + c.points, 0);
    goods.sort((x, y) => y.rate - x.rate);
    hints.sort((x, y) => y.cheap - x.cheap || y.gain - x.gain); // いま買えるものを先に
    const rank = Math.max(0, this.ranks.findLastIndex((r) => total >= r.min));
    return { total, axes, combos, rank, name: this.ranks[rank]?.name ?? "", goods: goods.slice(0, 2).map((g) => g.text), hint: hints[0]?.text ?? null };
  }

  /** 採点して、進み具合に書きこむ。{ ...rate(), diff（前の日との差。なければ null）, reached（はじめて とどいたランクの番号）, next } */
  check(sim) {
    const result = this.rate(sim), { diff, reached } = sim.progress.recordStation(result.total, result.rank);
    return { ...result, diff, reached, next: this.nextGoal(sim) };
  }

  /** まだ とどいていない、つぎのランク。{ name, min, parts }。ぜんぶ とどいていれば null。 */
  nextGoal({ progress, map }) {
    const index = progress.station.best + 1, rank = this.ranks[index];
    return rank ? { name: rank.name, min: rank.min, parts: this.rewards(map.catalog, index) } : null;
  }
}
