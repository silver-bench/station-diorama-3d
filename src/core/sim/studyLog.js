import { isKokugo } from "./topics.js";

const WEAK_MAX = 30;
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.min(99999, Math.floor(v)) : 0);

/** 出題の単位。漢字と算数は種類の名前、問題パックは "study:パックid"。 */
export const topicOf = (quest) => quest.topic ?? quest.kind;

/**
 * べんきょうの きろく。きょう何問といたか（コインの へりかたに使う）、単元ごとの正解数、まちがえた問題（ドリルで もういちど出す）。
 * topics は、単元 → { ok: 正解した数, first: 1かいで正解した数 }。「❗」・ラッシュ・ドリルの全部を数える。
 */
export class StudyLog {
  constructor(config) {
    this.steps = config.limits.coins;
    this.weak = []; // [topic, 問題の id, 文字での答え]
    this.begin();
  }

  /** 次の日。まちがえた問題は のこす。 */
  begin() {
    this.solved = 0;
    this.topics = new Map();
  }

  /** いま正解したら、満額 full のうち いくらもらえるか。 */
  pay(full) {
    const step = this.steps.find((s) => this.solved < s.upTo);
    if (!step || !full) return 0;
    if (step.flat !== undefined) return Math.min(full, step.flat);
    return step.rate === 1 ? full : Math.max(5, Math.floor((full * step.rate) / 5) * 5);
  }

  /** まちがえた。問題パックの問題は、ドリルで もういちど出す。 */
  miss(quest) {
    if (quest.kind !== "study" || this.weak.some(([t, id]) => t === quest.topic && id === quest.item)) return;
    this.weak.push([quest.topic, quest.item, quest.input === "choice" ? quest.options[quest.answer] : quest.answer[0].join(" ")]);
    if (this.weak.length > WEAK_MAX) this.weak.shift();
  }

  /** 正解した。first は、1かいも まちがえなかったとき true。counted は、コインの へりかたに数えるか（ラッシュは数えない）。 */
  solve(quest, first, counted = true) {
    const topic = topicOf(quest), row = this.topics.get(topic) ?? { ok: 0, first: 0 };
    row.ok++;
    if (first) {
      row.first++;
      this.weak = this.weak.filter(([t, id]) => t !== quest.topic || id !== quest.item);
    }
    this.topics.set(topic, row);
    if (counted) this.solved++;
  }

  /** レポート用。国語の合計と、単元ごとの行、あした ふくしゅうすることば（なければ null）。 */
  report() {
    const rows = [...this.topics].map(([topic, r]) => ({ topic, ...r, kokugo: isKokugo(topic) }));
    const sum = (k) => rows.filter((r) => r.kokugo).reduce((n, r) => n + r[k], 0);
    return { ok: sum("ok"), first: sum("first"), rows, review: this.weak.at(-1)?.[2] ?? null };
  }

  serialize() { return { solved: this.solved, topics: [...this.topics].map(([t, r]) => [t, r.ok, r.first]), weak: this.weak }; }

  /** こわれた値は捨てる。古いセーブ（undefined）なら、まだ何もといていない日として始める。 */
  load(d) {
    this.begin();
    this.weak = [];
    if (!d || typeof d !== "object") return;
    this.solved = count(d.solved);
    const name = (v) => typeof v === "string" && v.length > 0 && v.length < 60;
    for (const r of Array.isArray(d.topics) ? d.topics.slice(0, 60) : []) {
      if (Array.isArray(r) && name(r[0]) && count(r[1])) this.topics.set(r[0], { ok: count(r[1]), first: Math.min(count(r[1]), count(r[2])) });
    }
    this.weak = (Array.isArray(d.weak) ? d.weak : []).filter((w) => Array.isArray(w) && w.length === 3 && w.every(name)).slice(-WEAK_MAX);
  }
}
