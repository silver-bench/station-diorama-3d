// リアルの1日に合わせた区切り。日付が変わったら次の日、じこしんこくは1日1回、しごとを おわった 次の日はボーナス。
// 7じ30ぷん までに、あそんだ時間が 30ぷん いないで おわれたら、ボーナスが増える（config.daily.early）。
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
    this.played = 0; // きょう あそんだ秒数（画面を見ている間）
    this.late = 0; // そのうち、early.time をすぎてからの秒数
  }

  /** 時刻が early.time（よる 7じ30ぷん）の何分前か。すぎていれば 0 以下。日付をまたいだ夜中も 0 以下。 */
  minutesLeft(now) {
    const [h, m] = this.cfg.early.time.split(":").map(Number);
    return this.date && dateKey(now) !== this.date ? -1 : h * 60 + m - (now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60);
  }

  /** sec 秒あそんだ。 */
  tick(now, sec) {
    this.played += sec;
    if (this.minutesLeft(now) < 0) this.late += sec;
  }

  get minutes() { return Math.floor(this.played / 60); }

  /** いま おわれば、ボーナスが増えるか。 */
  canEarly(now) { return this.minutesLeft(now) >= 0 && this.played <= this.cfg.early.minutes * 60; }

  /** もうすぐ おわりの時間。"play_late"（時刻）か "play_soon"（あそんだ時間）か null。 */
  warning(now) {
    const { minutes, warn } = this.cfg.early, left = this.minutesLeft(now), rest = minutes - this.played / 60;
    if (this.finished || left < 0 || rest < 0) return null;
    return left <= warn ? "play_late" : rest <= warn ? "play_soon" : null;
  }

  /** 壊れた値は捨てる。古いセーブ（undefined）なら、まだ何もしていない日として始める。 */
  load(d) {
    this.reset();
    if (!d || typeof d !== "object" || !DATE.test(d.date)) return;
    this.date = d.date;
    if (/^\d{2}:\d{2}$/.test(d.finished?.time)) this.finished = { time: d.finished.time, early: d.finished.early === true };
    const sec = (v) => (Number.isFinite(v) && v > 0 ? Math.min(86400, v) : 0);
    this.played = sec(d.played);
    this.late = sec(d.late);
    for (const { id } of this.cfg.claims) if (Array.isArray(d.claimed) && d.claimed.includes(id)) this.claimed.add(id);
    const text = (v) => (typeof v === "string" ? v.slice(0, 300) : "");
    if (d.report && typeof d.report === "object") this.report = { mood: text(d.report.mood), comment: text(d.report.comment), news: text(d.report.news) };
  }

  serialize() { return { date: this.date, finished: this.finished, claimed: [...this.claimed], report: this.report, played: Math.round(this.played), late: Math.round(this.late) }; }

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
    // おわったあとも あそびつづけていたら、増えるぶんは なし（少し ながめるのは よい）。
    const { minutes, grace } = this.cfg.early;
    const early = !!this.finished?.early && this.late <= grace && this.played <= minutes * 60 + grace;
    const bonus = this.finished ? finishBonus + (early ? earlyBonus : 0) : 0;
    this.date = dateKey(now);
    this.clearDay();
    return { bonus, early };
  }

  /** 「きょうの しごとを おわる」。その日の最初の1回だけを記録する。 */
  finish(now) {
    const early = this.canEarly(now);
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
