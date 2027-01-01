// リアルの1日に合わせた区切り。日付が変わったら次の日、じこしんこくは1日1回、しごとを おわった 次の日はボーナス。
// 時刻はかならず外から渡す（テストと検証モードのため）。

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, "0");

/** その端末の時刻での YYYY-MM-DD。 */
export const dateKey = (d) => `${String(d.getFullYear()).padStart(4, "0")}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export class Daily {
  constructor(config) {
    this.cfg = config.daily;
    this.reset();
  }

  reset() {
    this.date = null;
    this.clearDay();
  }

  clearDay() {
    this.finished = null; // { time: "HH:MM", early }
    this.claimed = new Set();
    this.report = null; // { mood, comment, news }
  }

  /** 壊れた値は捨てる。古いセーブ（undefined）なら、まだ何もしていない日として始める。 */
  load(d) {
    this.reset();
    if (!d || typeof d !== "object" || !DATE.test(d.date)) return;
    this.date = d.date;
    if (/^\d{2}:\d{2}$/.test(d.finished?.time)) this.finished = { time: d.finished.time, early: d.finished.early === true };
    for (const { id } of this.cfg.claims) if (Array.isArray(d.claimed) && d.claimed.includes(id)) this.claimed.add(id);
    const text = (v) => (typeof v === "string" ? v.slice(0, 300) : "");
    if (d.report && typeof d.report === "object") this.report = { mood: text(d.report.mood), comment: text(d.report.comment), news: text(d.report.news) };
  }

  serialize() { return { date: this.date, finished: this.finished, claimed: [...this.claimed], report: this.report }; }

  /**
   * いまの日付に合わせる。日付が進んでいたら次の日にして { bonus, early } を返す。同じ日なら null。
   * 時計が前にもどされたときは、日付だけ合わせて次の日にはしない（まちがった未来の日付のまま、ずっと進めなくなるのを防ぐ）。
   */
  sync(now) {
    const today = dateKey(now);
    if (this.date && today > this.date) return this.nextDay(now);
    this.date = today;
    return null;
  }

  /** 次の日を始める。bonus は、前の日に「しごとを おわる」を押していたときのコイン。 */
  nextDay(now) {
    const { finishBonus, earlyBonus } = this.cfg;
    const early = !!this.finished?.early;
    const bonus = this.finished ? finishBonus + (early ? earlyBonus : 0) : 0;
    this.date = dateKey(now);
    this.clearDay();
    return { bonus, early };
  }

  /** 「きょうの しごとを おわる」。その日の最初の1回だけを記録する。 */
  finish(now) {
    // 日付をまたいだ夜中は、時刻が小さくても早い切り上げにしない。
    const early = dateKey(now) === this.date && now.getHours() < this.cfg.earlyHour;
    this.finished ??= { time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, early };
    return this.finished;
  }

  /** じこしんこく。もらえるコインを返す。きょうの分が済んでいれば 0。 */
  claim(id) {
    const item = this.cfg.claims.find((c) => c.id === id);
    if (!item || this.claimed.has(id)) return 0;
    this.claimed.add(id);
    return item.coins;
  }

  /** きょうの できごと。judge() の結果を記録して、もらえるコインを返す。済んでいれば 0。 */
  submit({ mood = "", comment, news }) {
    if (this.report) return 0;
    this.report = { mood, comment, news };
    return this.cfg.reportCoins;
  }
}
