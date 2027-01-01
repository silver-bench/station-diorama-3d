import { createQuest, judgeQuest } from "./quests.js";

/**
 * えきちょうの おしごとラッシュ。電車がついたとき、1日に 2〜3 回だけボタンが出る（offer）。おさなければ、そのまま消える。
 * おすと 3問つづけて出る。とちゅうで「あとで」を押しても、ボタンが残っている間は、同じ問題から続けられる。
 */
export class RushSystem {
  constructor({ trains, progress, book, bus, config, random = Math.random }) {
    Object.assign(this, { trains, progress, book, bus, random });
    this.cfg = config.rush;
    this.perDay = config.day.trainsPerDay;
    this.levelEvery = config.service.levelEvery;
    this.offer = null; // { left: のこりの秒数, quests, i }
    bus.on("train:stopped", () => this.arrive());
    this.begin();
  }

  /** その日、何本目の電車で出すかを決める。読み直したときは、もう出た分を引く。 */
  begin() {
    this.close();
    const [min, max] = this.cfg.perDay;
    const n = min + Math.floor(this.random() * (max - min + 1)) - this.progress.rushes;
    const rest = Array.from({ length: this.perDay }, (_, i) => i).filter((i) => i >= this.progress.trains);
    while (rest.length > Math.max(0, n)) rest.splice(Math.floor(this.random() * rest.length), 1);
    this.plan = rest;
  }

  arrive() {
    if (this.progress.dayDone) return;
    // 出発した本数と、いまホームにいる本数から、きょうの何本目かがわかる。
    const no = this.progress.trains + this.trains.trains.filter((t) => t.phase === "stopped").length - 1;
    if (!this.plan.length || this.plan[0] > no || this.offer) return;
    this.plan.shift();
    this.start();
  }

  /** ボタンを出す。出せなければ false（夜、またはもう出ているとき）。 */
  start() {
    if (this.progress.dayDone || this.offer) return false;
    this.progress.rushes++;
    this.offer = { left: this.cfg.showFor, quests: null, i: 0 };
    this.bus.emit("rush:offer");
    return true;
  }

  update(dt) {
    if (!this.offer) return;
    this.offer.left -= dt;
    if (this.offer.left <= 0) this.close();
  }

  close() {
    if (!this.offer) return;
    this.offer = null;
    this.bus.emit("rush:end");
  }

  get total() { return this.cfg.kinds.length; }

  /** ボタンをおした。いまの問題 { quest, no, total } を返す。ボタンがもう消えていれば null。 */
  open() {
    const o = this.offer;
    if (!o) return null;
    const level = (kind) => Math.floor((this.progress.helpedTotal[kind] ?? 0) / this.levelEvery);
    o.quests ??= this.cfg.kinds.map((kind) => createQuest(kind, this.random, level(kind), { book: this.book }));
    return { quest: o.quests[o.i], no: o.i + 1, total: this.total };
  }

  /**
   * 答える。まちがいは { ok: false, hint }。正解なら { ok: true, done, char }。
   * done は 3問目までできたとき true で、そのときだけ coins と smiles がもらえる。char は、図鑑に入れる漢字（漢字の問題だけ）。
   */
  answer(value) {
    const o = this.offer;
    if (!o?.quests) return { ok: false, hint: "" };
    const quest = o.quests[o.i], result = judgeQuest(quest, value);
    if (!result.ok) return result;
    const char = quest.char ?? null;
    if (++o.i < this.total) return { ok: true, done: false, char };
    const { coins, smiles } = this.cfg;
    this.close();
    this.progress.earn(coins);
    this.progress.addSmiles(smiles);
    return { ok: true, done: true, coins, smiles, char };
  }

  /** 「あとで」でやめた。駅にもどってすぐに消えないよう、少しだけ待つ。 */
  leave() { if (this.offer) this.offer.left = Math.max(this.offer.left, 12); }
}
