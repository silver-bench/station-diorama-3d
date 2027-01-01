const emptyStats = () => ({ boarded: 0, alighted: 0, smiles: 0, coins: 0 });

/** コイン・笑顔・階級・1日の集計。 */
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
    this.stats = emptyStats();
    this.testMode = false;
  }

  load(d) {
    this.testMode = false;
    const num = (v, def) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : def);
    this.coins = num(d.coins, this.config.economy.startCoins);
    this.smiles = num(d.smiles, 0);
    this.day = Math.max(1, num(d.day, 1));
    this.trains = num(d.trains, 0);
    this.stats = emptyStats();
    for (const k of Object.keys(this.stats)) this.stats[k] = num(d.stats?.[k], 0);
    this.rank = this.rankFor(this.smiles);
  }

  serialize() {
    const { smiles, day, trains, stats } = this;
    // 検証モードの 99999 は保存せず、本当の持ち数を残す。
    const coins = this.testMode ? this.realCoins : this.coins;
    return { coins, smiles, day, trains, stats, rank: this.rankName };
  }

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
    this.stats = emptyStats();
    this.bus.emit("progress");
  }
}
