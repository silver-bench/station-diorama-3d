import { QUEST_KINDS } from "./quests.js";

const emptyStats = () => ({ boarded: 0, alighted: 0, smiles: 0, coins: 0 });
const emptyHelped = () => Object.fromEntries(QUEST_KINDS.map((k) => [k, 0]));
const SHOPS_MAX = 2000; // こわれたセーブで、際限なく読まないため

/** コイン・笑顔・階級・1日の集計（お店の売上と、たすけたお客さんもふくむ）。 */
export class Progress {
  constructor(config, bus) {
    this.config = config;
    this.bus = bus;
    this.reset();
  }

  reset() {
    this.coins = this.config.economy.startCoins;
    this.smiles = 0;
    this.rank = 0;
    this.day = 1;
    this.trains = 0;
    this.helpedTotal = emptyHelped(); // これまでに たすけた回数（問題のむずかしさに使う）
    this.goal = null; // 次の目標。"elevator" か null
    this.clearDay();
    this.testMode = false;
  }

  clearDay() {
    this.stats = emptyStats();
    this.sales = new Map(); // お店の名札（shopKey）→ きょうの売上
    this.helped = emptyHelped(); // きょう たすけた回数
    this.closing = null; // 終電のあとの、お店ごとの収支（shopRows）
    this.rushes = 0; // きょう出た おしごとラッシュの回数
  }

  load(d) {
    this.testMode = false;
    const num = (v, def) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : def);
    this.coins = num(d.coins, this.config.economy.startCoins);
    this.smiles = num(d.smiles, 0);
    this.day = Math.max(1, num(d.day, 1));
    this.trains = num(d.trains, 0);
    this.clearDay();
    for (const k of Object.keys(this.stats)) this.stats[k] = num(d.stats?.[k], 0);
    for (const k of QUEST_KINDS) {
      this.helped[k] = num(d.helped?.[k], 0);
      this.helpedTotal[k] = num(d.helpedTotal?.[k], 0);
    }
    for (const row of Array.isArray(d.sales) ? d.sales.slice(0, SHOPS_MAX) : []) {
      if (Array.isArray(row) && typeof row[0] === "string" && num(row[1], 0)) this.sales.set(row[0], num(row[1], 0));
    }
    if (Array.isArray(d.closing)) {
      this.closing = d.closing.slice(0, SHOPS_MAX).filter((r) => r && typeof r.part === "string")
        .map((r) => ({ part: r.part, no: num(r.no, 0), floor: Number.isInteger(r.floor) ? r.floor : 0, sales: num(r.sales, 0), upkeep: num(r.upkeep, 0), profit: num(r.sales, 0) - num(r.upkeep, 0) }));
    }
    this.goal = d.goal === "elevator" ? d.goal : null;
    this.rushes = num(d.rushes, 0);
    this.rank = this.rankFor(this.smiles);
  }

  serialize() {
    const { smiles, day, trains, stats, helped, helpedTotal, closing, goal, rushes } = this;
    // 検証モードの 99999 は保存せず、本当の持ち数を残す。
    const coins = this.testMode ? this.realCoins : this.coins;
    return { coins, smiles, day, trains, stats, rank: this.rankName, sales: [...this.sales], helped, helpedTotal, closing, goal, rushes };
  }

  /** 階級の番号 unlock で解禁されるものを、もう使えるか。検証モードなら全部使える。 */
  canUse(unlock = 0) { return this.testMode || this.rank >= unlock; }

  rankFor(smiles) { return this.config.ranks.findLastIndex((r) => smiles >= r.min); }
  get rankName() { return this.config.ranks[this.rank].name; }
  /** いまの階級で使えるマップの広さと、次に広がる広さ（最大なら null）。 */
  get area() { return this.config.ranks[this.rank].area; }
  get nextArea() { return this.nextRank?.area ?? null; }
  get nextRank() { return this.config.ranks[this.rank + 1] ?? null; }

  /** お客さんから受け取ったコイン。レポートに集計する。 */
  earn(n) {
    if (!n || this.dayDone) return; // 夜間工事中の収入はない
    if (this.testMode) this.realCoins += n;
    else this.coins += n;
    this.stats.coins += n;
    this.bus.emit("progress");
  }

  /** お店で買ってもらった。コインは earn() で別に足す。 */
  sell(key, n) { if (n && !this.dayDone) this.sales.set(key, (this.sales.get(key) ?? 0) + n); }

  /** 接客イベントで、お客さんを たすけた。 */
  help(kind) {
    this.helped[kind]++;
    this.helpedTotal[kind]++;
  }

  /** 終電のあと、お店のじゅんびひを払う。コインが足りなければ 0 で止まり、借金にはならない。払った額を返す。 */
  closeShops(rows) {
    this.closing = rows;
    const paid = this.testMode ? 0 : Math.min(this.coins, rows.reduce((sum, r) => sum + r.upkeep, 0));
    this.adjustCoins(-paid);
    return paid;
  }

  /** 購入（負）と返金（正）。レポートには含めない。 */
  adjustCoins(n) {
    if (!this.testMode) this.coins += n;
    else if (n > 0) this.realCoins += n;
    this.bus.emit("progress");
  }

  /** ?debug=1 の検証モード。コインは 99999 のまま減らない。OFF で元の持ち数に戻る。 */
  setTestMode(on) {
    if (on === this.testMode) return;
    if (on) {
      this.realCoins = this.coins;
      this.coins = this.config.economy.testCoins;
    } else this.coins = this.realCoins;
    this.testMode = on;
    this.bus.emit("progress");
  }

  addSmiles(n) {
    if (!n) return;
    this.smiles += n;
    this.stats.smiles += n;
    const rank = this.rankFor(this.smiles);
    const up = rank > this.rank;
    this.rank = rank;
    this.bus.emit("progress");
    if (up) this.bus.emit("rank:up", { name: this.rankName });
  }

  countTrain() {
    this.trains++;
    this.bus.emit("progress");
  }

  /** 1日の営業が終わった（終電のあと、次の日まで）。夜間工事モードになる。 */
  get dayDone() { return this.trains >= this.config.day.trainsPerDay; }

  /** ?debug=1 の「よるにする」。 */
  skipToNight() { this.trains = this.config.day.trainsPerDay; }

  nextDay() {
    this.day++;
    this.trains = 0;
    this.clearDay();
    this.bus.emit("progress");
  }
}
