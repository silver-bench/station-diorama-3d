import { DIRS, frontCells, placementCenter } from "../world/grid.js";
import { shopKey, shopReach } from "./shops.js";

const QUEUE_GAP = 0.62;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const cellKey = (c) => `${c.f},${c.x},${c.z}`;

/**
 * 乗客の AI。1 人は「目的地 goal」と「経路 path」を持ち、着いたら plan() で次を決める。
 * state: enter / walk / link / ev / use / sit / wait / board / alight / stuck / ask / depart / leave
 * enter / depart は、街の歩道から出入口まで（出入口から街まで）歩いているところ。通り道は p.way（world/outside.js が決める）。
 * ask は「❗」を出して、えきちょうを待っているところ（p.quest がある間）。
 */
export class PassengerSystem {
  constructor({ map, nav, outside, trains, elevators, progress, bus, config, random = Math.random }) {
    Object.assign(this, { map, nav, outside, trains, elevators, progress, bus, random });
    this.grid = map.grid;
    this.cfg = config.passenger;
    this.limit = this.cfg.max; // いちどに駅にいる人数。かるい画質では減らす
    this.askTime = config.service.waitFor;
    this.shopRadius = config.shop.radius;
    this.reach = shopReach(map, nav, this.shopRadius);
    this.list = [];
    this.gates = new Map();
    this.nextId = 1;
    this.spawnT = 0;
    this.rush = this.cfg.openingRush;
    /** チュートリアル中は、自然には来ない。欲しい物も言わない。Simulation が登録する。 */
    this.quiet = () => false;
    trains.onAlight = (train, door) => this.spawnAlighter(train, door);
    trains.onRefit = (train) => { for (const p of this.list) if (p.goal?.slot?.train === train) p.replan = true; };
    nav.penalty = (link) => {
      if (link.kind !== "gate") return 0;
      const g = this.gates.get(link.pid);
      return g ? g.queue.length * 2.5 + (g.busy ? 1.5 : 0) : 0;
    };
  }

  clear() {
    for (const p of [...this.list]) this.remove(p);
    this.gates.clear();
    this.rush = this.cfg.openingRush;
    this.spawnT = 0;
  }

  // ---- 登場 ----

  create(kind, cell, paid, pos, wanted = null) {
    const { types } = this.cfg;
    let r = this.random();
    let type = wanted ?? "normal";
    for (const [k, t] of wanted ? [] : Object.entries(types)) {
      if (r < t.weight) { type = k; break; }
      r -= t.weight;
    }
    const T = types[type], calm = this.quiet();
    const p = {
      id: this.nextId++, type, kind, look: Math.floor(this.random() * 1000),
      cell, paid, pos: { ...pos }, heading: 0, moving: false, scale: 0,
      speed: T.speed * (0.9 + this.random() * 0.2), noStairs: !!T.noStairs,
      need: this.random() < T.needRate && !calm ? T.need : null, needT: 0,
      wantsTicket: kind === "board" && this.random() < this.cfg.ticketRate && !calm,
      jx: (this.random() - 0.5) * 0.4, jz: (this.random() - 0.5) * 0.4,
      state: "stuck", stuckKind: null, stuckT: 0, holdT: 0, t: 0,
      way: null, goal: null, path: [], i: 0, bubble: null, crowdHelp: false, thanked: false, replan: false,
      shopsSeen: new Set(), bought: false, quest: null, askT: 0,
    };
    this.list.push(p);
    return p;
  }

  /**
   * 街の歩道に現れて、出入口まで歩いてくる。
   * wanted を渡すと、その種類（"wheel" など）のお客さんにする。接客イベントですぐ話しかけられるよう、出入口から始める。
   */
  spawnBoarder(wanted = null) {
    const exits = [];
    for (const pl of this.map.byBehavior("gate")) {
      if (this.map.part(pl).gate !== "exit") continue;
      exits.push(...this.exitCells(pl).map((c) => ({ ...c, pid: pl.id })));
    }
    if (!exits.length) return null;
    const { pid, ...cell } = exits[Math.floor(this.random() * exits.length)];
    const p = this.create("board", cell, false, this.grid.center(cell.f, cell.x, cell.z), wanted);
    if (wanted || !this.startWay(p, pid, "enter")) this.plan(p);
    return p;
  }

  /** 出入口 pid と街の間を歩き始める。道がつながっていなければ false（これまでどおり、出入口で現れて消える）。 */
  startWay(p, pid, state) {
    const points = this.outside.way(pid, p.noStairs, { x: p.jx * 2.2, z: p.jz * 2.2 }, this.random);
    if (!points) return false;
    points.unshift(this.stepPoint(p, p.cell));
    if (state === "enter") points.reverse();
    p.way = { pid, points, i: 1, key: this.outside.signature(pid) };
    if (state === "enter") {
      p.pos = { ...points[0] };
      p.scale = 0;
      p.heading = Math.atan2(points[1].x - points[0].x, points[1].z - points[0].z);
    }
    p.state = state;
    return true;
  }

  /** 1歩進む。着いたら true。階段では少しゆっくり歩く。 */
  followWay(p, dt) {
    const w = p.way, to = w.points[w.i], from = w.points[w.i - 1];
    const slope = to.y !== from.y && (to.x !== from.x || to.z !== from.z);
    if (this.moveTo(p, to, dt, slope ? 0.75 : 1)) w.i++;
    return w.i >= w.points.length;
  }

  do_enter(p, dt) {
    if (!this.followWay(p, dt)) return;
    p.way = null;
    this.plan(p);
  }

  do_depart(p, dt) { if (this.followWay(p, dt)) this.leave(p); }

  spawnAlighter(train, door) {
    if (this.list.length >= this.limit) return;
    const c = this.grid.center(door.f, door.x, door.z);
    const p = this.create("alight", { f: door.f, x: door.x, z: door.z }, true, { x: c.x, y: c.y, z: c.z - door.side }, this.quiet() ? "normal" : null);
    p.state = "alight";
    p.target = c;
    p.heading = door.side > 0 ? 0 : Math.PI;
    this.progress.stats.alighted++;
  }

  exitCells(pl) {
    const part = this.map.part(pl);
    const [w, d] = pl.rot % 2 ? [part.size[1], part.size[0]] : part.size;
    const cells = [];
    for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) cells.push({ f: pl.floor, x: pl.x + i, z: pl.z + j });
    return cells.filter((c) => this.nav.walkable(c));
  }

  // ---- 行き先を決める ----

  plan(p) {
    this.release(p);
    p.replan = false;
    if (!this.nav.walkable(p.cell)) {
      const near = this.nav.nearestWalkable(p.cell);
      if (!near) return this.leave(p);
      p.cell = near;
      p.pos = this.grid.center(near.f, near.x, near.z);
    }
    if (p.kind === "board") {
      if (p.wantsTicket && !p.paid) {
        if (this.goUse(p, "ticket")) return;
        p.wantsTicket = false; // IC カードで入る
      }
      if (p.paid && p.need && this.goUse(p, p.need)) return;
      if (this.goPlatform(p)) return;
    } else {
      if (p.need && this.goUse(p, p.need)) return;
      if (this.goExit(p)) return;
    }
    this.getStuck(p);
  }

  setGoal(p, type, cells, extra = {}, opts = {}) {
    const path = this.nav.findPath({ ...p.cell, paid: p.paid }, cells, { noStairs: p.noStairs, ...opts });
    if (!path) return false;
    this.release(p);
    p.goal = { type, cells, cell: path.goal, ...extra };
    p.path = path.steps;
    p.i = 0;
    p.state = "walk";
    p.stuckKind = null;
    if (["stairs", "noroute"].includes(p.bubble)) p.bubble = null;
    return true;
  }

  /** need を満たす施設のうち、空いていて行けるところへ向かう。 */
  goUse(p, need) {
    const cells = [];
    let soldOut = false;
    for (const pl of this.map.placements.values()) {
      const part = this.map.part(pl);
      if (part.effect?.need !== need) continue;
      if (this.progress.soldOut(shopKey(pl), part)) { soldOut = true; continue; }
      frontCells(part, pl).forEach((c, seat) => {
        const taken = this.list.some((q) => q !== p && q.goal?.pid === pl.id && q.goal.seat === seat);
        if (!taken) cells.push({ f: pl.floor, ...c, paid: p.paid, pid: pl.id, seat });
      });
    }
    if (!cells.length) {
      if (soldOut) p.need = p.bubble = null; // きょうは売り切れ。困りごとにはしない
      return false;
    }
    const path = this.nav.findPath({ ...p.cell, paid: p.paid }, cells, { noStairs: p.noStairs });
    // 改札を出入りしてまでは行かない。
    if (!path || path.steps.some((s) => s.link?.kind === "gate")) return false;
    // 自販機は、遠すぎると あきらめる。人の通るところに置くほど使ってもらえる。
    const part = this.map.part(this.map.placements.get(path.goal.pid));
    if (path.cost > (part.effect.reach ?? Infinity)) return false;
    return this.setGoal(p, "use", [path.goal], { pid: path.goal.pid, seat: path.goal.seat, need });
  }

  /**
   * お店の近くを通った。お店ごとに1回だけ、lure の割合で立ち寄る。買うのは1人1回まで。立ち寄るなら true。
   * 通る人が多い場所のお店ほど、ためされる回数が増えて売上がのびる。
   */
  browse(p) {
    if (p.bought || !["platform", "exit"].includes(p.goal?.type)) return false;
    for (const pl of this.reach.get(this.grid.index(p.cell.f, p.cell.x, p.cell.z)) ?? []) {
      if (p.shopsSeen.has(pl.id)) continue;
      p.shopsSeen.add(pl.id);
      const part = this.map.part(pl);
      if (this.random() >= part.effect.lure || this.progress.soldOut(shopKey(pl), part)) continue;
      const taken = new Set(this.list.filter((q) => q !== p && q.goal?.pid === pl.id).map((q) => q.goal.seat));
      const cells = frontCells(part, pl).map((c, seat) => ({ f: pl.floor, ...c, paid: p.paid, pid: pl.id, seat })).filter((c) => !taken.has(c.seat));
      const path = cells.length && this.nav.findPath({ ...p.cell, paid: p.paid }, cells, { noStairs: p.noStairs });
      if (!path || path.cost > this.shopRadius * 2 || path.steps.some((s) => s.link)) continue;
      return this.setGoal(p, "use", [path.goal], { pid: pl.id, seat: path.goal.seat });
    }
    return false;
  }

  // ---- 接客イベント ----

  /** その場で立ち止まり、「❗」を出して待つ。 */
  ask(p, quest) {
    this.release(p);
    Object.assign(p, { quest, state: "ask", askT: 0, bubble: null, stuckKind: null });
  }

  /** 「❗」を消して、もとの行き先へもどる。 */
  endAsk(p) {
    p.quest = null;
    if (p.state === "ask") this.plan(p);
  }

  do_ask(p, dt) {
    p.askT += dt;
    if (p.askT > this.askTime && !p.quest.patient) this.endAsk(p);
  }

  goPlatform(p) {
    const slots = this.trains.waitSlots();
    const taken = new Set(this.list.filter((q) => q !== p && q.goal?.slot).map((q) => cellKey(q.goal.slot)));
    // きょう、もう電車の来ないホームには行かない。
    const coming = this.trains.comingToday(), open = slots.filter((s) => !taken.has(cellKey(s)));
    let free = open.filter((s) => coming.has(s.train));
    if (!free.length) free = open.length ? open : slots;
    // すいている車両を優先する。
    const load = (s) => this.list.filter((q) => q !== p && q.goal?.slot?.train === s.train && q.goal.slot.door.car === s.door.car).length;
    const loads = new Map();
    for (const s of free) {
      const k = `${s.train.key}:${s.door.car}`;
      if (!loads.has(k)) loads.set(k, load(s));
    }
    const min = Math.min(...loads.values());
    const best = free.filter((s) => loads.get(`${s.train.key}:${s.door.car}`) === min);
    for (const set of [best, free, slots]) {
      const goals = set.map((slot) => ({ f: slot.f, x: slot.x, z: slot.z, paid: true, slot }));
      const path = goals.length && this.nav.findPath({ ...p.cell, paid: p.paid }, goals, { noStairs: p.noStairs });
      if (path) return this.setGoal(p, "platform", [path.goal], { slot: path.goal.slot });
    }
    return false;
  }

  exitGoals() {
    return this.map.byBehavior("gate").filter((pl) => this.map.part(pl).gate === "exit").flatMap((pl) => this.exitCells(pl));
  }

  goExit(p) {
    return this.setGoal(p, "exit", this.exitGoals().map((c) => ({ ...c, paid: false })));
  }

  /** 行けないとき。階段しか道がない車いすの人は、階段の前まで行って困る。 */
  getStuck(p) {
    const from = { ...p.cell, paid: p.paid };
    const wanted = p.kind === "board"
      ? this.trains.waitSlots().map((s) => ({ f: s.f, x: s.x, z: s.z, paid: true }))
      : this.exitGoals().map((c) => ({ ...c, paid: false }));
    const kind = p.noStairs && this.nav.findPath(from, wanted) ? "stairs" : "noroute";
    if (kind === "stairs") {
      const ends = this.nav.links.filter((l) => l.kind === "stairs").flatMap((l) => [{ ...l.a }, { ...l.b }]);
      if (this.setGoal(p, "stairs", ends)) {
        p.stuckKind = kind;
        return;
      }
    }
    this.beStuck(p, kind);
  }

  beStuck(p, kind) {
    p.state = "stuck";
    p.stuckKind = kind;
    this.worry(p, kind);
  }

  worry(p, kind) {
    if (p.bubble === kind) return;
    p.bubble = kind;
    this.bus.emit("worry", { kind, p });
  }

  /** 予約（席・待つ場所・改札の列・エレベーター）を手放す。 */
  release(p) {
    p.goal = null;
    for (const g of this.gates.values()) {
      g.queue = g.queue.filter((q) => q !== p);
      if (g.busy === p) g.busy = null;
    }
    if (p.ev) this.elevators.leave(p);
    p.path = [];
    p.i = 0;
  }

  leave(p) {
    this.release(p);
    p.state = "leave";
    p.bubble = p.quest = null;
  }

  remove(p) {
    this.release(p);
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
    p.quest = null;
    p.gone = true;
  }

  /** お礼。source は、えがおの上限の種類（config.limits.smiles）。じっさいに増えた えがおを返す。 */
  thank(p, smiles, coins = 0, source = "guest") {
    this.progress.earn(coins);
    const gained = this.progress.gain(source, smiles);
    this.bus.emit("thanks", { p, smiles, coins });
    return gained;
  }

  // ---- 毎フレーム ----

  update(dt) {
    this.updateSpawn(dt);
    for (const p of [...this.list]) {
      p.moving = false;
      p.scale = p.state === "leave" ? p.scale - dt * 2.5 : Math.min(1, p.scale + dt * 3);
      if (p.state === "leave" && p.scale <= 0) { this.remove(p); continue; }
      this[`do_${p.state}`](p, dt);
    }
  }

  updateSpawn(dt) {
    if (this.progress.dayDone || this.quiet()) return; // 夜間工事中とチュートリアル中は、だれも来ない
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = this.rush > 0 ? 0.9 : this.cfg.spawnEvery * (0.7 + this.random() * 0.6);
    if (this.rush > 0) this.rush--;
    const boarders = this.list.filter((p) => p.kind === "board").length;
    if (boarders >= this.cfg.maxBoarders || this.list.length >= this.limit) return;
    if (this.trains.waitSlots().length) this.spawnBoarder();
  }

  /** target へ進む。着いたら true。 */
  moveTo(p, target, dt, rate = 1) {
    const dx = target.x - p.pos.x, dy = target.y - p.pos.y, dz = target.z - p.pos.z;
    const d = Math.hypot(dx, dy, dz);
    const step = p.speed * rate * dt;
    if (Math.hypot(dx, dz) > 0.02) this.face(p, Math.atan2(dx, dz), dt);
    if (d <= step) {
      p.pos.x = target.x; p.pos.y = target.y; p.pos.z = target.z;
      return true;
    }
    p.pos.x += (dx / d) * step; p.pos.y += (dy / d) * step; p.pos.z += (dz / d) * step;
    p.moving = true;
    return false;
  }

  face(p, angle, dt) {
    const diff = Math.atan2(Math.sin(angle - p.heading), Math.cos(angle - p.heading));
    p.heading += diff * Math.min(1, dt * 9);
  }

  stepPoint(p, s) {
    const c = this.grid.center(s.f, s.x, s.z);
    c.x += p.jx; c.z += p.jz;
    return c;
  }

  do_walk(p, dt) {
    if (p.replan) return this.plan(p);
    p.needT -= dt;
    const s = p.path[p.i];
    if (!s) return this.arrive(p);
    if (this.holdForGate(p)) {
      p.holdT += dt;
      if (p.holdT > this.cfg.crowdAfter && !p.bubble) this.worry(p, "crowd");
      return;
    }
    if (s.link) return this.startLink(p, s);
    if (this.moveTo(p, this.stepPoint(p, s), dt)) {
      p.cell = { f: s.f, x: s.x, z: s.z };
      p.i++;
      // 歩いている間も、ほしい施設やお店が近くにあれば向かう。マスの途中で向きを変えると角にめりこむので、着いたときだけ。
      if (p.need && p.goal?.type !== "use" && (p.kind === "alight" || p.paid) && this.checkNeed(p, 0)) return;
      this.browse(p);
    }
  }

  /** ときどき施設を探し直す。向かい始めたら true。 */
  checkNeed(p, dt) {
    p.needT -= dt;
    if (p.needT > 0) return false;
    p.needT = 1.5;
    if (this.goUse(p, p.need)) return true;
    if (!p.bubble && p.need) this.worry(p, p.need);
    return false;
  }

  gate(pid) {
    if (!this.gates.has(pid)) this.gates.set(pid, { queue: [], busy: null });
    return this.gates.get(pid);
  }

  /** 改札の列。先頭から順に QUEUE_GAP ずつ間をあけて待つ。待つなら true。 */
  holdForGate(p) {
    let d = 0, prev = p.pos, link = null;
    for (let i = p.i; i < p.path.length && i <= p.i + 4; i++) {
      const s = p.path[i];
      if (s.link) { link = s.link; break; }
      const pt = this.stepPoint(p, s);
      d += dist2(prev, pt);
      prev = pt;
    }
    if (link?.kind !== "gate") return false;
    const g = this.gate(link.pid);
    if (!g.queue.includes(p)) {
      if (g.queue.length >= 2 && !p.rebalanced) {
        p.rebalanced = true;
        this.plan(p); // 混んでいるので、すいている改札を選び直す
        return true;
      }
      g.queue.push(p);
    }
    const n = g.queue.indexOf(p);
    if (p.path[p.i].link) return n > 0 || !!g.busy;
    return n > 0 && d <= n * QUEUE_GAP;
  }

  startLink(p, s) {
    const { link } = s;
    p.holdT = 0;
    p.link = { step: s, link, seg: 1, points: link.points && (s.forward ? link.points : [...link.points].reverse()) };
    if (link.kind === "elevator") {
      const from = s.forward ? link.a : link.b;
      if (!this.elevators.call(link.pid, p, from.f, s.f)) return this.plan(p);
      p.state = "ev";
      return;
    }
    if (link.kind === "gate") {
      const g = this.gate(link.pid);
      g.queue = g.queue.filter((q) => q !== p);
      g.busy = p;
      p.link.pay = true;
      // 手動改札は、駅員さんが切符を見る分だけ待ち、通るのも ゆっくり。
      const pl = this.map.placements.get(link.pid), effect = (pl && this.map.part(pl).effect) || {};
      p.link.wait = effect.time ?? 0;
      p.link.rate = effect.rate ?? 1;
    }
    p.state = "link";
  }

  do_link(p, dt) {
    const L = p.link;
    const n = L.points.length;
    const start = L.points[0];
    if (!L.aligned) {
      // 改札は幅がせまいので、まず真ん中に寄る。
      L.aligned = L.link.kind !== "gate" || this.moveTo(p, start, dt);
      return;
    }
    if (L.wait > 0) { L.wait -= dt; return; }
    let target = L.points[L.seg];
    if (L.link.kind === "stairs") {
      // 横ずれだけを残して、左右の手すりに当たらないようにする。
      const alongX = Math.abs(L.points[n - 1].x - start.x) > Math.abs(L.points[n - 1].z - start.z);
      target = { x: target.x + (alongX ? 0 : p.jx), y: target.y, z: target.z + (alongX ? p.jz : 0) };
    }
    if (L.pay && L.link.kind === "gate" && dist2(p.pos, start) > 0.9) {
      L.pay = false;
      const pl = this.map.placements.get(L.link.pid);
      const coins = pl ? this.map.part(pl).effect?.coins ?? 0 : 0;
      this.progress.earn(coins);
      this.bus.emit("gate:pass", { p, coins, pid: L.link.pid });
    }
    if (!this.moveTo(p, target, dt, L.link.kind === "stairs" && L.seg === 2 ? 0.75 : L.rate ?? 1)) return;
    if (++L.seg >= n) this.finishLink(p);
  }

  finishLink(p) {
    const { step, link } = p.link;
    p.link = null;
    p.cell = { f: step.f, x: step.x, z: step.z };
    p.paid = step.paid;
    p.i++;
    p.state = "walk";
    if (link.kind === "gate") {
      const g = this.gate(link.pid);
      if (g.busy === p) g.busy = null;
      if (p.bubble === "crowd") p.bubble = null;
      if (p.crowdHelp) { p.crowdHelp = false; this.thank(p, 1); }
      if (p.need) p.needT = 0;
    }
    if (link.kind === "elevator") {
      if (p.bubble === "crowd") p.bubble = null;
      if (p.type === "wheel" && !p.thanked) { p.thanked = true; this.thank(p, 1); }
    }
  }

  do_ev(p, dt) {
    const ev = p.ev;
    const car = ev && this.elevators.cars.get(ev.pid);
    if (!car) { this.release(p); return this.plan(p); }
    const step = p.link.step;
    if (ev.phase === "wait") {
      p.holdT += dt;
      if (p.holdT > this.cfg.crowdAfter * 4 && !p.bubble) this.worry(p, "crowd");
      this.face(p, Math.atan2(car.x - p.pos.x, car.z - p.pos.z), dt);
    } else if (ev.phase === "in") {
      const o = [[-0.4, -0.35], [0.4, -0.35], [-0.4, 0.35], [0.4, 0.35]][ev.spot % 4];
      if (car.door > 0.7 && this.moveTo(p, { x: car.x + o[0], y: car.y, z: car.z + o[1] }, dt)) ev.phase = "ride";
    } else if (ev.phase === "ride") {
      p.pos.y = car.y;
      const c = this.grid.center(step.f, step.x, step.z);
      this.face(p, Math.atan2(c.x - p.pos.x, c.z - p.pos.z), dt);
    } else if (car.door > 0.7 || car.floor !== ev.to) {
      if (this.moveTo(p, this.stepPoint(p, step), dt)) {
        this.elevators.leave(p);
        p.holdT = 0;
        this.finishLink(p);
      }
    }
  }

  arrive(p) {
    const g = p.goal;
    if (!g) return this.plan(p);
    if (g.type === "use") {
      const pl = this.map.placements.get(g.pid);
      if (!pl) return this.plan(p);
      const part = this.map.part(pl);
      p.t = part.effect.time;
      p.useRot = pl.rot;
      if (part.behavior === "rest") {
        p.state = "sit";
        p.stand = { ...p.pos };
        const { dx, dz } = DIRS[pl.rot];
        const c = this.grid.center(g.cell.f, g.cell.x, g.cell.z);
        p.seatPos = { x: c.x - dx * 0.95, y: c.y + 0.22, z: c.z - dz * 0.95 };
        this.satisfy(p, pl);
      } else {
        const c = placementCenter(this.grid, part, pl);
        p.lookAt = Math.atan2(c.x - p.pos.x, c.z - p.pos.z);
        p.state = "use";
      }
    } else if (g.type === "platform") {
      p.state = "wait";
      p.needT = 0;
    } else if (g.type === "exit") {
      this.release(p);
      p.bubble = null;
      if (!this.startWay(p, this.map.objectAt(p.cell.f, p.cell.x, p.cell.z)?.id, "depart")) this.leave(p);
    } else {
      this.beStuck(p, "stairs");
    }
  }

  satisfy(p, pl) {
    const part = this.map.part(pl), { effect, upkeep } = part, empty = this.progress.soldOut(shopKey(pl), part); // ならんでいる間に売り切れたら、買えない
    if (effect.need === "ticket") p.wantsTicket = false;
    else if (effect.need) {
      p.need = null;
      p.bubble = null;
    } else p.bought = true;
    if (empty) return;
    if (upkeep) this.progress.sell(shopKey(pl), effect.coins ?? 0);
    if (this.progress.soldOut(shopKey(pl), part)) this.bus.emit("shop:soldout", { pl });
    this.bus.emit("use", { p, need: effect.need });
    if (effect.smiles || effect.coins) this.thank(p, effect.smiles ?? 0, effect.coins ?? 0);
  }

  do_use(p, dt) {
    const pl = this.map.placements.get(p.goal?.pid);
    if (!pl) return this.plan(p);
    this.face(p, p.lookAt, dt);
    p.t -= dt;
    if (p.t > 0) return;
    this.satisfy(p, pl);
    this.plan(p);
  }

  do_sit(p, dt) {
    if (!this.map.placements.has(p.goal?.pid)) { p.pos = { ...p.stand }; return this.plan(p); }
    p.t -= dt;
    // 電車を待つ人は、電車が近づくまで座っている。
    const stay = p.kind === "board" ? !this.trains.trains.some((t) => this.trains.isNear(t)) : p.t > 0;
    if (stay || p.t > 2) {
      p.pos.x += (p.seatPos.x - p.pos.x) * Math.min(1, dt * 6);
      p.pos.y += (p.seatPos.y - p.pos.y) * Math.min(1, dt * 6);
      p.pos.z += (p.seatPos.z - p.pos.z) * Math.min(1, dt * 6);
      this.face(p, p.useRot * (Math.PI / 2), dt);
    } else if (this.moveTo(p, p.stand, dt)) this.plan(p);
  }

  do_wait(p, dt) {
    if (p.replan) return this.plan(p);
    const { slot } = p.goal;
    this.face(p, slot.door.side > 0 ? Math.PI : 0, dt);
    if (this.trains.canBoard(slot.train, slot.door.car)) {
      const door = this.grid.center(slot.f, slot.door.x, slot.door.z);
      slot.train.seats[slot.door.car]--;
      slot.train.pending++;
      p.train = slot.train;
      p.route = [door, { ...door, z: door.z - slot.door.side }];
      p.bubble = null;
      p.state = "board";
      p.goal = null;
      return;
    }
    if (p.need && !this.trains.isNear(slot.train)) this.checkNeed(p, dt);
  }

  do_board(p, dt) {
    if (!this.moveTo(p, p.route[0], dt)) return;
    p.route.shift();
    if (p.route.length) return;
    p.train.pending--;
    this.progress.stats.boarded++;
    this.remove(p);
    this.bus.emit("boarded", { p });
  }

  do_alight(p, dt) { if (this.moveTo(p, p.target, dt)) this.plan(p); }

  do_stuck(p, dt) {
    if (p.replan) return this.plan(p);
    p.stuckT += dt;
    if (p.stuckT > this.cfg.giveUpAfter) this.leave(p);
  }

  do_leave() {}

  // ---- 駅が編集されたとき ----

  onMapChanged() {
    const linkIds = new Set(this.nav.links.map((l) => l.pid));
    for (const id of this.gates.keys()) if (!linkIds.has(id)) this.gates.delete(id);
    this.reach = shopReach(this.map, this.nav, this.shopRadius);
    for (const p of [...this.list]) {
      if (["walk", "wait", "stuck"].includes(p.state)) {
        // 並んでいた人が、増えた改札のおかげで別の列へ移れたら感謝してくれる。
        const before = p.bubble === "crowd" ? this.nextGate(p) : null;
        this.settle(p);
        this.plan(p);
        if (before && this.nextGate(p) && this.nextGate(p) !== before) p.crowdHelp = true;
      } else if (p.state === "ask") {
        // 足もとの床がなくなったときだけ、呼ぶのをやめて動く。
        this.settle(p);
        if (!this.nav.walkable(p.cell)) this.endAsk(p);
      } else if (p.state === "use") {
        if (!this.nav.walkable(p.cell)) this.plan(p); // お店の前の床がなくなった
      } else if (p.state === "link" || p.state === "ev") {
        if (!this.nav.hasLink(p.link.link)) this.dropFromLink(p);
        else p.replan = true;
      } else if (p.state === "enter" || p.state === "depart") this.fixWay(p);
    }
  }

  /** 街との道が変わったとき。来る人は新しい道の同じくらい進んだところへ移り、帰る人はその場で見えなくなる。 */
  fixWay(p) {
    const { pid, key } = p.way, done = this.wayDone(p);
    if (key === this.outside.signature(pid)) return;
    if (p.state === "depart" || !this.map.placements.has(pid)) return this.leave(p);
    if (this.startWay(p, pid, "enter")) return this.skipWay(p, done);
    p.way = null;
    p.pos = this.grid.center(p.cell.f, p.cell.x, p.cell.z);
    this.plan(p);
  }

  wayLength({ points }, to = points.length) {
    let n = 0;
    for (let i = 1; i < to; i++) n += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y, points[i].z - points[i - 1].z);
    return n;
  }

  /** 道をどこまで進んだか（0〜1）。 */
  wayDone({ way, pos }) {
    const a = way.points[way.i - 1];
    return Math.min(1, (this.wayLength(way, way.i) + Math.hypot(pos.x - a.x, pos.y - a.y, pos.z - a.z)) / this.wayLength(way));
  }

  /** 道の rate（0〜1）のところから歩き始める。みんなが同じ所に集まらないようにするため。 */
  skipWay(p, rate) {
    const { points } = p.way;
    let rest = this.wayLength(p.way) * rate;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (d && rest <= d) {
        const k = rest / d;
        p.way.i = i;
        p.pos = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
        return;
      }
      rest -= d;
    }
  }

  /** 歩いている途中のマスを現在地にする。そこに物が置かれたら、直前のマスへ戻す。 */
  settle(p) {
    const here = { f: p.cell.f, ...this.grid.cellAt(p.pos.x, p.pos.z) };
    if (this.nav.walkable(here)) p.cell = here;
    else if (this.nav.walkable(p.cell)) p.pos = this.grid.center(p.cell.f, p.cell.x, p.cell.z);
  }

  nextGate(p) { return p.path.slice(p.i).find((s) => s.link?.kind === "gate")?.link.pid ?? null; }

  /** 通っている途中の階段などが消えたら、出口側（だめなら入口側）へ移す。 */
  dropFromLink(p) {
    const { step } = p.link;
    const to = { f: step.f, x: step.x, z: step.z };
    if (this.nav.walkable(to)) { p.cell = to; p.paid = step.paid; }
    p.link = null;
    p.pos = this.grid.center(p.cell.f, p.cell.x, p.cell.z);
    this.plan(p);
  }
}
