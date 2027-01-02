// 更地から始めるチュートリアル（7ステップ）。終わるまで、電車の自動運行・1日の本数・接客イベント・ラッシュ・いつもの助言は止まる。
// 進み具合は「駅がどうなっているか」で決めるので、置く場所は自由。画面の目じるし（cells）は、おすすめの場所。

export const STEPS = ["hello", "rail", "edge", "station", "train", "quest", "finish"];
const index = (id) => STEPS.indexOf(id);

/** おすすめの場所（24×16 の更地）。線路は z=6〜8、ホームは z=9、その手前が ゆか。 */
const LAYOUT = {
  rail: { x0: 0, x1: 23, z: 6, depth: 3 },
  edge: { x0: 7, x1: 16, z: 9, depth: 1 },
  floor: { x0: 7, x1: 16, z: 10, depth: 4 },
  gate: { x0: 11, x1: 11, z: 11, depth: 2 },
  exit: { x0: 13, x1: 14, z: 13, depth: 1 },
};

const cellsOf = ({ x0, x1, z, depth }) => {
  const out = [];
  for (let dz = 0; dz < depth; dz++) for (let x = x0; x <= x1; x++) out.push({ f: 0, x, z: z + dz });
  return out;
};

export class Tutorial {
  constructor(config) {
    this.cfg = config.tutorial;
    this.sim = null;
    this.done = true;
    this.step = 0;
    this.trainsLeft = 0;
  }

  get active() { return !this.done; }
  get id() { return STEPS[this.step]; }

  /** 新しいゲーム（更地）で始める。 */
  start() {
    this.done = false;
    this.step = 0;
    this.trainsLeft = 0;
  }

  /** 古いセーブ（undefined）には、チュートリアルを出さない。 */
  load(data) {
    this.done = !data || typeof data !== "object" || data.done !== false;
    this.trainsLeft = 0;
    this.step = !this.done && Number.isInteger(data.step) ? Math.max(0, Math.min(STEPS.length - 1, data.step)) : 0;
  }

  serialize() { return { done: this.done, step: this.step }; }

  /** Simulation とつなぐ。とちゅうから読み直したときは、そのステップを準備し直す。 */
  attach(sim) {
    this.sim = sim;
    sim.bus.on("train:departed", () => { if (this.active && this.id === "train") this.go(index("quest")); });
    sim.bus.on("quest:solved", () => { if (this.active && this.id === "quest") this.go(index("finish")); });
  }

  resume() {
    if (!this.active || !this.sim) return;
    this.enter();
    this.check();
  }

  go(step) {
    if (step === this.step) return;
    this.step = step;
    this.enter();
    this.sim.bus.emit("tutorial:step", { id: this.id });
    this.check();
  }

  /** 「つぎへ」（ごあいさつ）。 */
  next() { if (this.active && this.id === "hello") this.go(index("rail")); }

  enter() {
    const { sim } = this;
    this.trainsLeft = 0;
    if (this.id === "train") {
      // 練習の電車は1本だけ。乗る人は、出入口から すぐに歩き出す。
      sim.passengers.clear();
      for (const t of sim.trains.trains) { t.phase = "away"; t.t = t.wait = 0; }
      this.trainsLeft = 1;
      sim.trains.gap = this.cfg.trainWait;
      for (let i = 0; i < this.cfg.boarders; i++) sim.passengers.spawnBoarder("normal");
    }
  }

  /** 線路を走る電車があるか。 */
  get hasRail() { return this.sim.trains.trains.length > 0; }

  /** 線路のとなりに置いた「ホームの はし」の数。 */
  get edges() {
    const { sim } = this, beside = sim.map.railHalf + 1;
    let n = 0;
    for (const t of sim.trains.trains) for (let x = 0; x < sim.map.grid.width; x++) for (const s of [-1, 1]) if (sim.trains.isEdge(t.f, x, t.z + s * beside)) n++;
    return n;
  }

  /** 出入口から改札を通って、電車を待つ場所まで行けるか。 */
  get connected() {
    const { sim } = this;
    const slots = sim.trains.waitSlots().map((s) => ({ f: s.f, x: s.x, z: s.z, paid: true }));
    return !!slots.length && sim.passengers.exitGoals().some((c) => sim.nav.findPath({ ...c, paid: false }, slots));
  }

  /** まだできていない、いちばん前の建てるステップ。全部できていれば null。 */
  get missing() {
    if (!this.hasRail) return index("rail");
    if (this.edges < this.cfg.edges) return index("edge");
    return this.connected ? null : index("station");
  }

  /** 駅が変わったときと、毎フレーム。できたら進み、こわれたら戻る。 */
  check() {
    if (!this.active || !this.sim || this.id === "hello" || this.id === "finish") return;
    const missing = this.missing;
    if (missing !== null) this.go(missing);
    else if (this.step < index("train")) this.go(index("train"));
  }

  update() {
    if (!this.active) return;
    const { sim } = this;
    if (this.id === "train") {
      if (sim.trains.trains.some((t) => t.phase !== "away")) this.trainsLeft = 0;
    } else if (this.id === "quest" && !sim.service.waiting.length) {
      const p = sim.service.start(this.topic, true);
      if (p) p.quest.patient = true; // ずっと待つ
    }
  }

  /** 練習の問題は、いちばん やさしい国語（絵の3択）。 */
  get topic() { return this.sim.study?.topics("kokugo")[0] ?? "kanji"; }

  /** 駅の状態から、いまの案内。{ no, total, id, part, cells }。part は次に押すパーツ、cells は置くとよいマス（まだ空いている所）。 */
  guide() {
    const { sim } = this, { map } = sim;
    const out = { no: this.step + 1, total: STEPS.length, id: this.id, part: null, cells: [] };
    const empty = (cells, object) => cells.filter((c) => !(object ? map.objectAt(c.f, c.x, c.z) : map.floorAt(c.f, c.x, c.z)));
    if (this.id === "rail") Object.assign(out, { part: "rail_jr", cells: empty(cellsOf(LAYOUT.rail)) });
    else if (this.id === "edge") Object.assign(out, { part: "platform_edge", cells: empty(cellsOf(LAYOUT.edge)) });
    else if (this.id === "station") {
      const floor = empty(cellsOf(LAYOUT.floor));
      const has = (test) => [...map.placements.values()].some((pl) => test(map.part(pl)));
      if (floor.length > cellsOf(LAYOUT.floor).length / 2) Object.assign(out, { id: "floor", part: "floor_normal", cells: floor });
      else if (!sim.nav.links.some((l) => l.kind === "gate")) Object.assign(out, { id: "gate", part: "manual_gate", cells: empty(cellsOf(LAYOUT.gate), true) });
      else if (!has((p) => p.gate === "exit")) Object.assign(out, { id: "exit", part: "station_exit", cells: empty(cellsOf(LAYOUT.exit), true) });
      else Object.assign(out, { id: "connect", part: "floor_normal" });
    }
    return out;
  }

  /** いま置けるパーツ。パーツバーが空にならないよう、ごあいさつの間も 線路は出しておく。 */
  get allowed() {
    if (!this.active) return null;
    const list = ["rail_jr", "platform_edge", "floor_normal", "manual_gate", "station_exit"];
    return new Set(list.slice(0, [1, 1, 2, 5, 5, 5, 5][this.step]));
  }

  /** 完了して、いつもの営業へ。ごほうびのコインを返す。 */
  finish() {
    if (!this.active || this.id !== "finish") return 0;
    this.done = true;
    this.sim.progress.adjustCoins(this.cfg.reward);
    this.sim.restart();
    return this.cfg.reward;
  }

  /** スキップ。駅の入れかえは、呼ぶ側がする。 */
  skip() {
    this.done = true;
    this.trainsLeft = 0;
  }
}
