import { baseReward, createQuest, judgeQuest } from "./quests.js";
import { reducedReward, shuffled, topicsOf } from "./topics.js";

/**
 * 接客イベント。1日に 2〜3 回、お客さんの頭の上に「❗」が出る（p.quest）。
 * 出る時期は時間ではなく「その日の電車がどこまで進んだか」で決めるので、路線が多くて1日が短くても回数は変わらない。
 */
export class ServiceSystem {
  constructor({ passengers, trains, progress, nav, book, study, settings, log, bus, config, random = Math.random }) {
    Object.assign(this, { passengers, trains, progress, nav, book, study, settings, log, bus, config, random });
    /** 2F が使えるか。使えないうちは「2かいに いきたい」と聞かない。Simulation が登録する。 */
    this.upper = () => true;
    /** おてほん（チュートリアル）の1問か。きょうの「❗」の数に入れない。 */
    this.practice = () => false;
    this.weights = config.study.weights;
    this.cfg = config.service;
    this.trainCfg = config.train;
    this.bags = {}; // 教科ごとの、まだ出していない topic
    this.deck = []; // 教科の順番。割合どおりの枚数をまぜる
    this.deckMode = null;
    this.begin();
  }

  /** その日の予定を決める。読み直したときは、もう たすけた分を引く。 */
  begin() {
    this.used = new Set(); // きょう出した topic
    this.upcoming = null;
    const [min, max] = this.cfg.perDay;
    const n = min + Math.floor(this.random() * (max - min + 1));
    // 1日を n こに分け、それぞれの前半のどこかで出す。さいごの「❗」にも、こたえる時間が残る。
    this.plan = Array.from({ length: n }, (_, i) => (i + 0.15 + this.random() * 0.45) / n).slice(this.progress.quests);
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
      this.commit();
    }
  }

  /**
   * つぎに出す topic。教科は「べんきょうの しかた」の割合でえらび、教科の中は一回りするまで同じものを出さない。
   * きょう もう出した topic は さける。お客さんがいなくて出せなかったら、次も同じものをためす。
   */
  nextKind() {
    const mode = this.settings.subject;
    if (this.upcoming && this.deckMode === mode) return this.upcoming.topic;
    if (this.deckMode !== mode || !this.deck.length) {
      this.deckMode = mode;
      this.deck = shuffled(Object.entries(this.weights[mode]).flatMap(([subject, n]) => Array(n).fill(subject)), this.random);
    }
    const first = this.deck[this.deck.length - 1];
    for (const subject of [first, ...Object.keys(this.weights[mode]).filter((s) => s !== first)]) {
      const all = topicsOf(subject, this.study).filter((t) => t !== "access" || this.upper());
      let bag = (this.bags[subject] ?? []).filter((t) => all.includes(t));
      if (!bag.some((t) => !this.used.has(t))) bag = shuffled(all, this.random);
      this.bags[subject] = bag;
      const topic = bag.find((t) => !this.used.has(t));
      if (topic) return (this.upcoming = { topic, subject }).topic;
    }
    return "kanji";
  }

  /** nextKind() の topic を出した。 */
  commit() {
    const { topic, subject } = this.upcoming ?? {};
    if (!topic) return;
    this.used.add(topic);
    this.bags[subject] = this.bags[subject].filter((t) => t !== topic);
    this.deck.pop();
    this.upcoming = null;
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
    if (!p.quest.data || p.quest.data.level !== level || kind === "access") p.quest.data = createQuest(kind, this.random, level, { floor: p.cell.f, hasElevator: this.hasElevator, book: this.book, study: this.study });
    return p.quest.data;
  }

  /**
   * 答える。正解なら報酬を足して { ok: true, coins, smiles, needsElevator, char, reduced } を返す（char は漢字の問題の字）。まちがいは { ok: false, hint }。
   * 3択で まちがえたあとの正解は、コインが半分（reduced）。まちがえた数は、問題を作り直しても のこる。
   */
  answer(p, value) {
    if (!p.quest?.data) return { ok: false, hint: "" };
    const quest = p.quest.data, result = judgeQuest(quest, value);
    if (!result.ok) {
      if (quest.input !== "coins") p.quest.misses = (p.quest.misses ?? 0) + 1;
      this.log.miss(quest);
      return result;
    }
    const reduced = !!p.quest.misses, full = baseReward(this.config, quest), coins = this.log.pay(reduced ? reducedReward(full) : full);
    this.log.solve(quest, !reduced);
    if (!this.practice()) this.progress.quests++;
    this.passengers.endAsk(p);
    this.progress.help(quest.kind);
    const needsElevator = quest.kind === "access" && !this.hasElevator;
    if (needsElevator) this.progress.goal = "elevator";
    const smiles = this.passengers.thank(p, this.cfg.smiles, coins, "study");
    this.bus.emit("quest:solved", { p, kind: quest.kind });
    return { ok: true, coins, smiles, needsElevator, char: quest.char ?? null, reduced };
  }

  /** 「エレベーターを おく」という目標がかなったか、駅が変わるたびに調べる。 */
  checkGoal() {
    if (this.progress.goal !== "elevator" || !this.hasElevator) return;
    this.progress.goal = null;
    this.bus.emit("goal:done");
  }
}
