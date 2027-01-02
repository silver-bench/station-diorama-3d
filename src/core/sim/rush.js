import { createQuest, judgeQuest, rewardFor } from "./quests.js";
import { reducedReward, topicsOf } from "./topics.js";

/**
 * えきちょうの おしごとラッシュ。電車がついたとき、1日に 2〜3 回だけボタンが出る（offer）。おさなければ、そのまま消える。
 * おすと 3問つづけて出る。とちゅうで「あとで」を押しても、ボタンが残っている間は、同じ問題から続けられる。
 */
export class RushSystem {
  constructor({ trains, progress, book, study, settings, log, bus, config, random = Math.random }) {
    Object.assign(this, { trains, progress, book, study, settings, log, bus, random });
    this.mix = config.study;
    /** 出さない時間（チュートリアル中）。Simulation が登録する。 */
    this.quiet = () => false;
    this.cfg = config.rush;
    this.offer = null; // { left: のこりの秒数, quests, i }
    bus.on("train:stopped", () => this.arrive());
    this.begin();
  }

  /** その日、何本目の電車で出すかを決める。読み直したときは、もう出た分を引く。 */
  begin() {
    this.close();
    const [min, max] = this.cfg.perDay;
    const n = min + Math.floor(this.random() * (max - min + 1)) - this.progress.rushes;
    const rest = Array.from({ length: this.progress.dayTrains }, (_, i) => i).filter((i) => i >= this.progress.trains);
    while (rest.length > Math.max(0, n)) rest.splice(Math.floor(this.random() * rest.length), 1);
    this.plan = rest;
  }

  arrive() {
    if (this.progress.dayDone || this.quiet()) return;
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

  get total() { return this.cfg.slots.length; }

  /** ボタンをおした。いまの問題 { quest, no, total } を返す。ボタンがもう消えていれば null。 */
  open() {
    const o = this.offer;
    if (!o) return null;
    const { level } = this.settings, make = (slot) => createQuest(slot[Math.floor(this.random() * slot.length)], this.random, level, { book: this.book, study: this.study });
    if (!o.quests) {
      // 1回のラッシュの中では、できるだけ同じ topic を出さない。
      const used = new Set();
      o.topics = this.slots().map((slot) => {
        const fresh = slot.filter((t) => !used.has(t)), from = fresh.length ? fresh : slot;
        const topic = from[Math.floor(this.random() * from.length)];
        used.add(topic);
        return [topic];
      });
      o.quests = o.topics.map(make);
    }
    // とちゅうで むずかしさを変えたら、まだ答えていない問題から作り直す。
    if (o.quests[o.i].level !== level) o.quests = o.quests.map((q, i) => (i < o.i ? q : make(o.topics[i])));
    return { quest: o.quests[o.i], no: o.i + 1, total: this.total };
  }

  /** 3問それぞれの topic の候補。「さんすう メイン」は config.rush.slots のまま。 */
  slots() {
    const [first, second] = this.cfg.slots, kokugo = topicsOf("kokugo", this.study), math = topicsOf("math");
    if (this.settings.subject === "math") return this.cfg.slots;
    if (this.settings.subject === "balance") return [first, kokugo, this.random() < this.mix.balanceMath ? second : kokugo];
    return [kokugo, kokugo, this.random() < this.mix.rushMath ? math : kokugo];
  }

  /**
   * 答える。まちがいは { ok: false, hint }。正解なら { ok: true, done, char }。
   * done は 3問目までできたとき true で、そのときだけ coins と smiles がもらえる。char は、図鑑に入れる漢字（漢字の問題だけ）。
   */
  answer(value) {
    const o = this.offer;
    if (!o?.quests) return { ok: false, hint: "" };
    const quest = o.quests[o.i], result = judgeQuest(quest, value);
    if (!result.ok) {
      if (quest.input !== "coins") o.missed = true;
      o.wrong = true;
      this.log.miss(quest);
      return result;
    }
    this.log.solve(quest, !o.wrong, false);
    this.progress.help(quest.kind);
    o.wrong = false;
    const char = quest.char ?? null;
    if (++o.i < this.total) return { ok: true, done: false, char };
    // ボーナスは、3問のうちの いちばん低いレベルで決まる。
    const full = rewardFor(this.cfg.coins, Math.min(...o.quests.map((q) => q.level))), coins = o.missed ? reducedReward(full) : full;
    this.close();
    this.progress.earn(coins);
    const smiles = this.progress.gain("study", this.cfg.smiles);
    return { ok: true, done: true, coins, smiles, char, reduced: !!o.missed };
  }

  /** 「あとで」でやめた。駅にもどってすぐに消えないよう、少しだけ待つ。 */
  leave() { if (this.offer) this.offer.left = Math.max(this.offer.left, 12); }
}
