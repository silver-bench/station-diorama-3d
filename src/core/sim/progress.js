import { QUEST_KINDS } from "./quests.js";

/** たすけた回数を数える種類。study は、問題パックの問題。 */
export const HELP_KINDS = [...QUEST_KINDS, "study"];

const emptyStats = () => ({ boarded: 0, alighted: 0, smiles: 0, coins: 0 });
const emptyHelped = () => Object.fromEntries(HELP_KINDS.map((k) => [k, 0]));
/** えきチェックの記録。best は これまでで最高のランク（まだなら -1）、score は さいごの点、day は その日、before は その前の日の点。 */
const NO_CHECK = { best: -1, score: null, day: 0, before: null };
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
    this.dayTrains = this.config.day.base; // きょうの電車の本数。路線系統が増えると増える（setLines）
    this.served = []; // 電車を出した順の記録（TrainSystem が使う）
    this.helpedTotal = emptyHelped(); // これまでに たすけた回数
    this.credits = {}; // 消したパーツを、もとの値段で置き直せる分。パーツの id → 1個ずつの値段（core/build.js）
    this.station = { ...NO_CHECK, best: this.station?.best ?? NO_CHECK.best }; // とどいた駅のランクは「さいしょから」でも残す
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
    this.quests = 0; // きょう たすけた「❗」の数（おてほんの1問は入れない）
    this.gained = { guest: 0, study: 0 }; // きょう昇進に数えた えがお。上限は config.limits.smiles
  }

  load(d) {
    this.testMode = false;
    const num = (v, def) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : def);
    this.coins = num(d.coins, this.config.economy.startCoins);
    this.smiles = num(d.smiles, 0);
    this.day = Math.max(1, num(d.day, 1));
    this.trains = num(d.trains, 0);
    // 本数の記録がない古いセーブ（1日4本）では、4本出ていれば夜のまま。営業の途中なら、いまの本数に合わせる。
    const { base, max, legacy } = this.config.day, total = num(d.dayTrains, 0);
    this.dayTrains = total ? Math.max(1, Math.min(max, total)) : this.trains >= legacy ? Math.min(max, this.trains) : base;
    this.served = (Array.isArray(d.served) ? d.served : []).filter((k) => typeof k === "string" && k.length < 60).slice(-60);
    this.clearDay();
    for (const k of Object.keys(this.stats)) this.stats[k] = num(d.stats?.[k], 0);
    for (const k of HELP_KINDS) {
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
    this.credits = {};
    for (const [id, list] of Object.entries(d.credits && typeof d.credits === "object" ? d.credits : {}).slice(0, 100)) {
      if (Array.isArray(list)) this.credits[id] = list.filter((v) => Number.isFinite(v) && v >= 0).slice(0, 400);
    }
    const point = (v) => (Number.isFinite(v) && v >= 0 ? Math.min(999, Math.floor(v)) : null), st = d.station ?? {};
    this.station = { best: Number.isInteger(st.best) ? Math.max(-1, Math.min(99, st.best)) : -1, score: point(st.score), day: num(st.day, 0), before: point(st.before) };
    this.goal = d.goal === "elevator" ? d.goal : null;
    this.rushes = num(d.rushes, 0);
    this.quests = num(d.quests, Object.values(this.helped).reduce((a, b) => a + b, 0)); // 古いセーブは、たすけた回数から
    for (const k of Object.keys(this.gained)) this.gained[k] = num(d.gained?.[k], 0);
    this.rank = this.rankFor(this.smiles);
  }

  serialize() {
    const { smiles, day, trains, dayTrains, served, stats, helped, helpedTotal, closing, goal, rushes, quests, gained, credits, station } = this;
    // 検証モードの 99999 は保存せず、本当の持ち数を残す。
    const coins = this.testMode ? this.realCoins : this.coins;
    return { coins, smiles, day, trains, dayTrains, served, stats, rank: this.rankName, sales: [...this.sales], helped, helpedTotal, closing, goal, rushes, quests, gained, credits, station };
  }

  /** 階級の番号 unlock で解禁されるものを、もう使えるか。検証モードなら全部使える。 */
  canUse(unlock = 0) { return this.testMode || this.rank >= unlock; }

  /** パーツを、いまの階級と駅のランクで使えるか。 */
  canUsePart(part) { return this.canUse(part.unlock) && (this.testMode || this.station.best >= (part.stationRank ?? -1)); }

  /** えきチェックの点を記録する。diff は前の日の点との差、reached は はじめて とどいたランクの番号。最高のランクは下がらない。 */
  recordStation(score, rank) {
    const s = this.station, reached = [];
    if (s.score !== null && s.day !== this.day) s.before = s.score;
    for (let i = s.best + 1; i <= rank; i++) reached.push(i);
    Object.assign(s, { score, day: this.day, best: Math.max(s.best, rank) });
    return { diff: s.before === null ? null : score - s.before, reached };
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

  /** べんきょうで もらったコイン。夜のドリルでも もらえる。 */
  earnStudy(n) {
    if (!n) return;
    this.adjustCoins(n);
    this.stats.coins += n;
  }

  /** 1日の品数（カタログの stock）が売り切れたか。売上の額からわかるので、別には覚えない。 */
  soldOut(key, part) { return !!part.stock && (this.sales.get(key) ?? 0) >= part.stock * part.effect.coins; }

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

  /** えがおが増えた。source ごとの1日の上限まで数え、じっさいに増えた数を返す。 */
  gain(source, n) {
    const limits = this.config.limits.smiles, add = Math.min(n, Math.max(0, limits[source] - this.gained[source]));
    if (!add) return 0;
    this.gained[source] += add;
    this.addSmiles(add);
    if (Object.keys(limits).every((k) => this.gained[k] >= limits[k])) this.bus.emit("smiles:full");
    return add;
  }

  /** 上限を見ずに増やす（gain() の中と、検証用）。 */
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
  get dayDone() { return this.trains >= this.dayTrains; }

  /**
   * 開通している路線系統の数から、きょうの本数を決める。営業の途中では増やすだけで、減らさない（線路を1つ消しただけで、急に終電にならないように）。
   * 夜は変えない（夜の工事で線路をつないでも、夜のまま）。
   */
  setLines(n) {
    if (this.dayDone) return;
    const { base, perLine, max } = this.config.day, total = Math.min(max, base + perLine * Math.max(0, n - 1));
    if (total <= this.dayTrains) return;
    this.dayTrains = total;
    this.bus.emit("progress");
  }

  /** ?debug=1 の「よるにする」。 */
  skipToNight() { this.trains = this.dayTrains; }

  nextDay() {
    this.day++;
    this.trains = 0;
    this.dayTrains = this.config.day.base;
    this.clearDay();
    this.bus.emit("progress");
  }
}
