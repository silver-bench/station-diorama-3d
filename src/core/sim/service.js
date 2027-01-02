import { QUEST_KINDS, createQuest, judgeQuest, rewardFor } from "./quests.js";

/**
 * 接客イベント。1日に 2〜3 回、お客さんの頭の上に「❗」が出る（p.quest）。
 * 出る時期は時間ではなく「その日の電車がどこまで進んだか」で決めるので、路線が多くて1日が短くても回数は変わらない。
 */
export class ServiceSystem {
  constructor({ passengers, trains, progress, nav, book, settings, bus, config, random = Math.random }) {
    Object.assign(this, { passengers, trains, progress, nav, book, settings, bus, random });
    this.cfg = config.service;
    this.trainCfg = config.train;
    this.coins = config.quest.coins;
    this.bag = [];
    this.begin();
  }

  /** その日の予定を決める。読み直したときは、もう たすけた分を引く。 */
  begin() {
    const [min, max] = this.cfg.perDay;
    const n = min + Math.floor(this.random() * (max - min + 1));
    const done = Object.values(this.progress.helped).reduce((a, b) => a + b, 0);
    // 1日を n こに分け、それぞれの前半のどこかで出す。さいごの「❗」にも、こたえる時間が残る。
    this.plan = Array.from({ length: n }, (_, i) => (i + 0.15 + this.random() * 0.45) / n).slice(done);
  }

  /** きょうの電車が、どこまで進んだか（0〜1）。 */
  get dayRatio() {
    const c = this.trainCfg;
    const part = (t) => (t.phase === "arriving" ? 0.3 * (t.t / c.arriveTime) : t.phase === "stopped" ? 0.3 + 0.5 * Math.min(1, t.t / c.dwell) : t.phase === "departing" ? 0.8 + 0.2 * (t.t / c.departTime) : 0);
    return (this.progress.trains + this.trains.trains.reduce((sum, t) => sum + part(t), 0)) / this.progress.dayTrains;
  }

  get waiting() { return this.passengers.list.filter((p) => p.quest); }
  get hasElevator() { return this.nav.links.some((l) => l.kind === "elevator"); }

  update() {
    if (!this.plan.length || this.progress.dayDone || this.dayRatio < this.plan[0]) return;
    if (this.start(this.nextKind())) {
      this.plan.shift();
      this.bag.shift();
    }
  }

  /** 9種がかたよらないよう、一回りするまで同じものを出さない。 */
  nextKind() {
    if (!this.bag.length) this.bag = [...QUEST_KINDS].sort(() => this.random() - 0.5);
    return this.bag[0];
  }

  /** kind の「❗」を出す。頼めるお客さんがいなければ null（次のこまでまた試す）。force なら、だれもいなくても来てもらう（検証用）。 */
  start(kind, force = false) {
    if (this.progress.dayDone) return null;
    const wheel = kind === "access";
    const ready = this.passengers.list.filter((p) => !p.quest && p.scale >= 1 && (p.type === "wheel") === wheel
      && (["walk", "wait"].includes(p.state) || (wheel && p.state === "stuck")) && p.goal?.type !== "use");
    // 車いすの人がいなければ、来てもらう。
    const p = ready.length ? ready[Math.floor(this.random() * ready.length)] : wheel || force ? this.passengers.spawnBoarder(wheel ? "wheel" : "normal") : null;
    if (!p) return null;
    this.passengers.ask(p, { kind });
    this.bus.emit("quest:new", { p, kind });
    return p;
  }

  /** 「❗」をタップした。問題を返す。「あとで」で閉じても、同じ問題のまま待っている。 */
  open(p) {
    if (!p.quest) return null;
    const { kind } = p.quest;
    const { level } = this.settings;
    // エレベーターは待たせている間に置けるので、この種類だけは開くたびに作る。むずかしさを変えたときも、作り直す。
    if (!p.quest.data || p.quest.data.level !== level || kind === "access") p.quest.data = createQuest(kind, this.random, level, { floor: p.cell.f, hasElevator: this.hasElevator, book: this.book });
    return p.quest.data;
  }

  /** 答える。正解なら報酬を足して { ok: true, coins, smiles, needsElevator, char } を返す（char は漢字の問題の字）。まちがいは { ok: false, hint }。 */
  answer(p, value) {
    if (!p.quest?.data) return { ok: false, hint: "" };
    const quest = p.quest.data, result = judgeQuest(quest, value);
    if (!result.ok) return result;
    const coins = rewardFor(this.coins[quest.kind], quest.level), { smiles } = this.cfg;
    this.passengers.endAsk(p);
    this.progress.help(quest.kind);
    const needsElevator = quest.kind === "access" && !this.hasElevator;
    if (needsElevator) this.progress.goal = "elevator";
    this.passengers.thank(p, smiles, coins);
    return { ok: true, coins, smiles, needsElevator, char: quest.char ?? null };
  }

  /** 「エレベーターを おく」という目標がかなったか、駅が変わるたびに調べる。 */
  checkGoal() {
    if (this.progress.goal !== "elevator" || !this.hasElevator) return;
    this.progress.goal = null;
    this.bus.emit("goal:done");
  }
}
