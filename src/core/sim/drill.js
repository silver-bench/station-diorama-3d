import { baseReward, createQuest, judgeQuest } from "./quests.js";
import { reducedReward, shuffled, topicsOf } from "./topics.js";

/**
 * こくごドリル。好きなときに（夜でも）、1セット5問をつづけてとく。問題と画面は「❗」やラッシュと同じ。
 * コインは1問ごとにもらえ、きょう たくさん とくほど少なくなる（studyLog.js）。さいごまで とくと えがおが増える。
 */
export class DrillSystem {
  constructor({ progress, book, study, settings, log, config, random = Math.random }) {
    Object.assign(this, { progress, book, study, settings, log, random });
    this.cfg = config.drill;
    this.config = config;
    this.set = null; // { quests, i, missed, coins, first }
  }

  get total() { return this.cfg.size; }

  /** えらべる単元。 */
  get topics() { return topicsOf("kokugo", this.study); }

  /** 1セットを作る。topic が null なら、まえに まちがえた問題と、いろいろな単元から。 */
  start(topic = null) {
    const { level } = this.settings, all = this.topics, { size, review } = this.cfg;
    if (topic && !all.includes(topic)) return false;
    const weak = this.log.weak.filter(([t, id]) => (!topic || t === topic) && this.study.packs.get(t.slice(6))?.items.some((i) => i.id === id)).slice(0, review);
    const quests = weak.map(([t, id]) => ({ ...this.study.make(t, this.random, level, id), level, review: true }));
    const mix = topic ? Array(size).fill(topic) : Array.from({ length: Math.ceil(size / all.length) }, () => shuffled(all, this.random)).flat();
    const key = (q) => q.char ?? `${q.topic}/${q.item}`, used = new Set(quests.map(key));
    for (const t of mix) {
      if (quests.length >= size) break;
      let q = null;
      // 1セットの中では、できるだけ同じ問題を出さない。
      for (let n = 0; n < 30 && (!q || used.has(key(q))); n++) q = createQuest(t, this.random, level, { book: this.book, study: this.study });
      used.add(key(q));
      quests.push(q);
    }
    this.set = { quests, i: 0, missed: false, coins: 0, first: 0 };
    return true;
  }

  open() {
    const s = this.set;
    return s && { quest: s.quests[s.i], no: s.i + 1, total: s.quests.length };
  }

  /** 答える。正解なら { ok, done, coins, char, reduced }。done のときは、えがお smiles と、セットの合計 total・first も返す。 */
  answer(value) {
    const s = this.set;
    if (!s) return { ok: false, hint: "" };
    const quest = s.quests[s.i], result = judgeQuest(quest, value);
    if (!result.ok) {
      s.missed = true;
      this.log.miss(quest);
      return result;
    }
    const full = baseReward(this.config, quest), reduced = s.missed, coins = this.log.pay(reduced ? reducedReward(full) : full);
    this.log.solve(quest, !s.missed);
    if (!s.missed) s.first++;
    s.missed = false;
    s.coins += coins;
    this.progress.earnStudy(coins);
    const out = { ok: true, done: false, coins, char: quest.char ?? null, reduced };
    if (++s.i < s.quests.length) return out;
    this.set = null;
    return { ...out, done: true, smiles: this.progress.gain("study", this.cfg.smiles), total: s.coins, first: s.first, size: s.quests.length };
  }

  leave() { this.set = null; }
}
